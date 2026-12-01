-- A device's name is either the one the app gave (its platform, corrected by the app when
-- the platform's wording changes) or one the person typed. A typed name is the person's
-- and is never corrected, whatever it says: `PC` typed on a Windows computer stays `PC`.
ALTER TABLE auth_session ADD COLUMN named INTEGER NOT NULL DEFAULT 0;
