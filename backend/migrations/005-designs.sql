-- Store each immutable Studio design once. Keep process, project and profile metadata
-- alongside the corresponding program. Uploaded machine files have no design.
CREATE TABLE designs (
 hash TEXT PRIMARY KEY CHECK(length(hash)=64),
 body TEXT NOT NULL,
 size INTEGER NOT NULL CHECK(size>0)
);
ALTER TABLE files ADD COLUMN design_hash TEXT REFERENCES designs(hash);
ALTER TABLE jobs ADD COLUMN design_hash TEXT REFERENCES designs(hash);
CREATE INDEX files_design ON files(design_hash);
CREATE INDEX jobs_design ON jobs(design_hash);
ALTER TABLE records ADD COLUMN data_bytes INTEGER NOT NULL DEFAULT 0 CHECK(data_bytes>=0);
UPDATE records SET data_bytes=length(CAST(data AS BLOB)) WHERE kind='projects';
CREATE INDEX projects_bytes ON records(kind,data_bytes);

INSERT OR IGNORE INTO designs(hash,body,size)
SELECT olp_digest(design),design,length(CAST(design AS BLOB))
FROM (SELECT json_extract(source,'$.design') design FROM files
      WHERE json_type(source,'$.design')='object');
UPDATE files SET design_hash=olp_digest(json_extract(source,'$.design')),
                 source=json_remove(source,'$.design')
WHERE json_type(source,'$.design')='object';

INSERT OR IGNORE INTO designs(hash,body,size)
SELECT olp_digest(design),design,length(CAST(design AS BLOB))
FROM (SELECT json_extract(metadata,'$.source.design') design FROM jobs
      WHERE json_type(metadata,'$.source.design')='object');
UPDATE jobs SET design_hash=olp_digest(json_extract(metadata,'$.source.design')),
                metadata=json_remove(metadata,'$.source.design')
WHERE json_type(metadata,'$.source.design')='object';
