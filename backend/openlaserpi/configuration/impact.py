"""Read-only dependencies visible to the person editing a machine profile."""

from openlaserpi.database.store import Store
from openlaserpi.materials.library import VISIBLE


def affected(db: Store, actor: str, key: str):
    profile = db.get("SELECT revision FROM records WHERE kind='profiles' AND id=?", key)
    # Personal recipes of another operator must also stay out of aggregate counts.
    materials = db.all(
        """SELECT id,name,revision, coalesce(json_extract(data,'$.settings.profileRevision'),1) profileRevision
           FROM ("""
        + VISIBLE
        + """) WHERE json_extract(data,'$.settings.profileId')=? ORDER BY name,id""",
        actor,
        actor,
        key,
    )
    jobs = db.all(
        """SELECT id,name,state,created,json_extract(profile,'$.revision') profileRevision
             FROM jobs WHERE state IN ('queued','running','paused','aborting')
             AND json_extract(profile,'$.id')=? ORDER BY created DESC,rowid DESC""",
        key,
    )
    return {**profile, "jobs": jobs, "materials": materials}
