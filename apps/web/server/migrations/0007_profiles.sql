-- A profile: a name, a handle and a photo, private until its owner makes it public.
-- `summary` is the small document the owner's device publishes (streak, bests, the year
-- of practice days, achievements): the server shows it and never counts it from solves.
-- `hidden` is the administrator's: a hidden profile is not public whatever its owner set.
CREATE TABLE profile (
  account TEXT PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
  handle TEXT UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  public INTEGER NOT NULL DEFAULT 0,
  times INTEGER NOT NULL DEFAULT 0,
  -- When the owner accepted the rule on objectionable content (0: never).
  terms INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  -- The photo's public id; it changes with every upload, so a copy never goes stale.
  photo TEXT UNIQUE,
  photo_type TEXT,
  -- At most about 60 KB of WebP or JPEG, as base64.
  photo_data TEXT CHECK (photo_data IS NULL OR length(photo_data) <= 90000),
  summary TEXT CHECK (summary IS NULL OR (json_valid(summary) AND length(summary) <= 16000)),
  handle_changed INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL DEFAULT 0
) STRICT;

-- A handle its owner gave up stays theirs for a while, so nobody can pass as them the
-- day after.
CREATE TABLE profile_handle_hold (
  handle TEXT PRIMARY KEY,
  account TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  until INTEGER NOT NULL
) STRICT;
CREATE INDEX profile_handle_hold_until ON profile_handle_hold (until);
CREATE INDEX profile_handle_hold_account ON profile_handle_hold (account);

-- Whom an account follows. Nobody is told who follows them, and it is never counted.
CREATE TABLE profile_follow (
  account TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  target TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  created INTEGER NOT NULL,
  PRIMARY KEY (account, target)
) STRICT;
CREATE INDEX profile_follow_target ON profile_follow (target);

CREATE TABLE profile_block (
  account TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  target TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  created INTEGER NOT NULL,
  PRIMARY KEY (account, target)
) STRICT;
CREATE INDEX profile_block_target ON profile_block (target);

-- A profile reported to the administrator. It goes with either account.
CREATE TABLE profile_report (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  target TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  -- The handle, name and photo id as they stood when reported.
  handle TEXT NOT NULL,
  name TEXT NOT NULL,
  photo TEXT,
  reason TEXT NOT NULL CHECK (reason IN ('photo', 'name', 'impersonation', 'other')),
  note TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX profile_report_reporter ON profile_report (reporter);
CREATE INDEX profile_report_target ON profile_report (target);
