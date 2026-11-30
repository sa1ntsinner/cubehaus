CREATE TABLE account (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  password TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE auth_link (
  token TEXT PRIMARY KEY,
  account TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify', 'reset')),
  expires INTEGER NOT NULL,
  UNIQUE (account, purpose)
) STRICT;

CREATE TABLE auth_session (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  account TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  device TEXT NOT NULL,
  name TEXT NOT NULL,
  expires INTEGER NOT NULL,
  UNIQUE (account, device)
) STRICT;

CREATE TABLE auth_rate (
  bucket TEXT PRIMARY KEY,
  until INTEGER NOT NULL,
  hits INTEGER NOT NULL
) STRICT;

CREATE TABLE sync_batch (
  cursor INTEGER PRIMARY KEY AUTOINCREMENT,
  account TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  changes TEXT NOT NULL CHECK (json_valid(changes))
) STRICT;
CREATE INDEX sync_batch_account_cursor ON sync_batch (account, cursor);

CREATE TABLE sync_device (
  account TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  device TEXT NOT NULL,
  last_ms INTEGER NOT NULL,
  last_counter INTEGER NOT NULL,
  PRIMARY KEY (account, device)
) STRICT;

CREATE TABLE sync_usage (
  account TEXT PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
  solves INTEGER NOT NULL CHECK (solves <= 1000000)
) STRICT;
CREATE TRIGGER sync_count_solves AFTER INSERT ON sync_batch
WHEN EXISTS (SELECT 1 FROM json_each(NEW.changes)
  WHERE value->>'table' = 'solve' AND value->>'create' = 1)
BEGIN
  INSERT INTO sync_usage (account, solves)
  VALUES (NEW.account, (SELECT count(*) FROM json_each(NEW.changes)
    WHERE value->>'table' = 'solve' AND value->>'create' = 1))
  ON CONFLICT (account) DO UPDATE SET solves = solves + excluded.solves;
END;
