CREATE TABLE captures (
 id TEXT PRIMARY KEY, camera TEXT NOT NULL, job TEXT NOT NULL, kind TEXT NOT NULL,
 created INTEGER NOT NULL, size INTEGER NOT NULL, hash TEXT NOT NULL
);
CREATE INDEX captures_recent ON captures(camera, created DESC);
CREATE INDEX captures_job ON captures(job, camera);
