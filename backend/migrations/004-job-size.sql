-- Quota checks must not deserialize archived projects on every library request.
ALTER TABLE jobs ADD COLUMN size INTEGER NOT NULL DEFAULT 0 CHECK(size >= 0);
UPDATE jobs SET size = coalesce(CAST(json_extract(metadata,'$.size') AS INTEGER), 0);
CREATE INDEX files_recent ON files(created DESC);
