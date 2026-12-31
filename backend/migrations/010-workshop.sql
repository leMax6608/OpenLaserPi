-- Library metadata has its own revision. Editing tags does not change a
-- design digest, a program or the revision used by an open Studio editor.
CREATE TABLE project_labels (
    project_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK (version > 0),
    tags TEXT NOT NULL,
    pinned INTEGER NOT NULL CHECK (pinned IN (0, 1))
) WITHOUT ROWID;

-- A test observation belongs to the reviewed material and profile revisions.
-- Deleting a capture never copies or retains its image in this journal.
CREATE TABLE material_tests (
    id TEXT PRIMARY KEY,
    material_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
    material_revision INTEGER NOT NULL CHECK (material_revision > 0),
    profile_id TEXT NOT NULL,
    profile_revision INTEGER NOT NULL CHECK (profile_revision > 0),
    profile_name TEXT NOT NULL,
    created INTEGER NOT NULL,
    cell TEXT NOT NULL,
    note TEXT NOT NULL,
    capture TEXT REFERENCES captures(id) ON DELETE SET NULL,
    job TEXT,
    has_photo INTEGER NOT NULL CHECK (has_photo IN (0, 1)),
    simulation INTEGER NOT NULL CHECK (simulation IN (0, 1))
);
CREATE INDEX material_tests_lookup ON material_tests(material_id, created DESC);
CREATE INDEX job_file_lookup ON jobs(file_id,created DESC);
