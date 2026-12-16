-- Anonymous usage counts (server/usage.ts): sums per UTC day of each named action, by app
-- surface (web, ios, desktop), version, language and country. No address, browser name or
-- account is ever stored here. Visitors are added as the event 'visitors' when a day ends.
CREATE TABLE usage_count (
  day TEXT NOT NULL,
  surface TEXT NOT NULL,
  version TEXT NOT NULL,
  language TEXT NOT NULL,
  country TEXT NOT NULL,
  event TEXT NOT NULL,
  count INTEGER NOT NULL CHECK (count >= 0),
  PRIMARY KEY (day, surface, version, language, country, event)
);

-- Today's random salt only: replaced when the UTC day turns, the old one deleted.
CREATE TABLE usage_salt (
  day TEXT PRIMARY KEY,
  salt TEXT NOT NULL
);

-- Today's visitors, as salted one-way hashes, only to count each once that day; deleted
-- with the day's salt when the day turns.
CREATE TABLE usage_visitor (
  day TEXT NOT NULL,
  surface TEXT NOT NULL,
  hash TEXT NOT NULL,
  PRIMARY KEY (day, surface, hash)
);
