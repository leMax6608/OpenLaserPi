-- Existing stars were shared workshop metadata. Keep what existing accounts
-- saw and allow each of them to change their own selection independently.
CREATE TABLE material_favorites (
    user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    material TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
    PRIMARY KEY (user, material)
) WITHOUT ROWID;
CREATE INDEX favorites_by_material ON material_favorites(material);
INSERT INTO material_favorites(user, material)
  SELECT u.id, r.id FROM users u CROSS JOIN records r
  WHERE r.kind='materials' AND json_extract(r.data,'$.favorite')=1;
UPDATE records SET data=json_set(data,'$.favorite',json('false'))
  WHERE kind='materials' AND json_extract(data,'$.favorite')=1;
