-- The picture a sign-in service shows for the person (Google's photo, GitHub's avatar, the
-- WCA's photo). `picture` is the address the service's own verified answer gave; the
-- server fetches it once into a small copy (at most 64 KB of JPEG, PNG or WebP, as base64)
-- and pages show only that copy, from this site. `picture_tried` is when it last tried
-- (0: not yet; a sign-in through the service sets it back to 0 so the copy is renewed).
-- The copy goes with the identity: unlinking the service or deleting the account drops it.
ALTER TABLE auth_identity ADD COLUMN picture TEXT;
ALTER TABLE auth_identity ADD COLUMN picture_id TEXT;
ALTER TABLE auth_identity ADD COLUMN picture_type TEXT;
ALTER TABLE auth_identity ADD COLUMN picture_data TEXT
  CHECK (picture_data IS NULL OR length(picture_data) <= 90000);
ALTER TABLE auth_identity ADD COLUMN picture_tried INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX auth_identity_picture_id ON auth_identity (picture_id);

-- A service waiting to be linked keeps the address of its picture until then.
ALTER TABLE auth_pending ADD COLUMN picture TEXT;

-- Which picture the account shows: 'upload' (the photo in `photo`), a service's ('google',
-- 'github', 'wca'), or 'none'. NULL: never chosen; then the account shows the picture of
-- the service linked first, to its owner only: such a picture is never shown to others
-- until chosen (or until the profile is made public with it on show).
ALTER TABLE profile ADD COLUMN photo_from TEXT
  CHECK (photo_from IS NULL OR photo_from IN ('upload', 'google', 'github', 'wca', 'none'));
