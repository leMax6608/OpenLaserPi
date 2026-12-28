import os

import pytest
from openlaserpi.configuration.profiles import seed_profiles
from openlaserpi.core import Problem
from openlaserpi.database.store import Store


def test_versions_rollback_and_persistence(tmp_path):
    db = Store(tmp_path)
    seed_profiles(db)
    with pytest.raises(ValueError), db.atomic():
        db.set("rollback", True)
        raise ValueError
    assert db.setting("rollback") is None
    assert db.record("profiles", "simulator")["revision"] == 1
    with pytest.raises(Problem, match="conflict"):
        db.save("profiles", "simulator", "updated", {}, "user", 10)
    db.set("persistent", {"lang": "de"})
    db.close()
    db = Store(tmp_path)
    seed_profiles(db)
    assert db.setting("persistent") == {"lang": "de"}
    assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    db.close()


@pytest.mark.skipif(os.name != "posix", reason="POSIX lock")
def test_exclusive_store(tmp_path):
    db = Store(tmp_path)
    with pytest.raises(RuntimeError, match="already in use"):
        Store(tmp_path)
    db.close()
