-- Local, administrator-only observations. Never a source of machine permissions.
-- Keeping a small tombstone after a reset prevents stale edits from recreating notes.
CREATE TABLE hardware_logs (
    profile_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
    profile_revision INTEGER NOT NULL CHECK (profile_revision > 0),
    revision INTEGER NOT NULL CHECK (revision > 0),
    updated INTEGER NOT NULL,
    data TEXT NOT NULL,
    checksum TEXT NOT NULL,
    PRIMARY KEY (profile_id, profile_revision)
) WITHOUT ROWID;
