-- Bound retained versions per living profile. Deleting a profile deletes its history.
CREATE TABLE profile_history (
    profile TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK (revision > 0),
    updated INTEGER NOT NULL,
    data TEXT NOT NULL,
    checksum TEXT NOT NULL,
    PRIMARY KEY (profile, revision)
) WITHOUT ROWID;
