-- Sign-in through Google, GitHub, the WCA and Apple. An account holds at most one of each.
-- An account made through a provider has no password (an empty one never matches) and an
-- email only when the provider vouched for it; otherwise its email is a placeholder
-- without an @, which no sign-in form accepts.
CREATE TABLE auth_identity (
  provider TEXT NOT NULL CHECK (provider IN ('google', 'github', 'wca', 'apple')),
  subject TEXT NOT NULL,
  account TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  email TEXT,
  verified INTEGER NOT NULL DEFAULT 0,
  name TEXT,
  wca_id TEXT,
  created INTEGER NOT NULL,
  PRIMARY KEY (provider, subject),
  UNIQUE (account, provider)
) STRICT;

-- A provider sign-in under way: the state, the PKCE verifier and the nonce, kept here
-- and bound to the browser that started it by a cookie's hash. Used once, gone in 10 min.
CREATE TABLE auth_flow (
  state TEXT PRIMARY KEY,
  binder TEXT NOT NULL,
  provider TEXT NOT NULL,
  verifier TEXT NOT NULL,
  nonce TEXT NOT NULL,
  account TEXT REFERENCES account(id) ON DELETE CASCADE,
  device TEXT,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX auth_flow_expires ON auth_flow (expires);

-- A provider whose vouched email belongs to an existing account waits here (15 min) until
-- the person signs in to that account in the same browser; then it is linked.
CREATE TABLE auth_pending (
  binder TEXT PRIMARY KEY,
  target TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  email TEXT,
  verified INTEGER NOT NULL,
  name TEXT,
  wca_id TEXT,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX auth_pending_expires ON auth_pending (expires);
