-- Bytes each account keeps in sync_batch: one account cannot fill the shared database.
ALTER TABLE sync_usage ADD COLUMN bytes INTEGER NOT NULL DEFAULT 0 CHECK (bytes <= 400000000);
DROP TRIGGER sync_count_solves;
-- A solve counts once, when it is new to the account; a solve removed for good counts no more.
CREATE TRIGGER sync_count_usage AFTER INSERT ON sync_batch
BEGIN
  INSERT OR IGNORE INTO sync_usage (account, solves, bytes) VALUES (NEW.account, 0, 0);
  UPDATE sync_usage SET
    solves = max(0, solves
      + (SELECT count(*) FROM json_each(NEW.changes)
        WHERE value->>'table' = 'solve' AND value->>'create' = 1)
      - (SELECT count(*) FROM json_each(NEW.changes)
        WHERE value->>'table' = 'solve' AND value->>'purge' = 1)),
    bytes = bytes + length(CAST(NEW.changes AS BLOB))
  WHERE account = NEW.account;
END;

-- When an account was made, so one never verified can be removed once its link expired.
ALTER TABLE account ADD COLUMN created INTEGER NOT NULL DEFAULT 0;
-- A session ends two years after sign-in even while it is used.
ALTER TABLE auth_session ADD COLUMN created INTEGER NOT NULL DEFAULT 0;
UPDATE auth_session SET created = expires - 31536000;
CREATE INDEX auth_rate_until ON auth_rate (until);
