-- Profile and material versions share retention, digest checks and deletion by cascade.
-- Existing profile revisions keep their IDs and content digests.
ALTER TABLE profile_history RENAME TO record_history;
ALTER TABLE record_history RENAME COLUMN profile TO record_id;
