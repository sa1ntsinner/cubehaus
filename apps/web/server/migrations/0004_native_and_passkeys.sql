-- Passkeys (WebAuthn): a credential's public key as a JWK, its algorithm (-7 ES256,
-- -257 RS256) and its signature counter. Added only to an account that is signed in.
CREATE TABLE auth_passkey (
  id TEXT PRIMARY KEY,
  account TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  algorithm INTEGER NOT NULL CHECK (algorithm IN (-7, -257)),
  counter INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL,
  used INTEGER
) STRICT;
CREATE INDEX auth_passkey_account ON auth_passkey (account);

-- A passkey ceremony under way: its challenge (hashed), bound to the browser that asked
-- by a cookie's hash, to the account when it adds a passkey. Used once, gone in 5 min.
CREATE TABLE auth_challenge (
  challenge TEXT PRIMARY KEY,
  binder TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('register', 'login')),
  account TEXT REFERENCES account(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX auth_challenge_expires ON auth_challenge (expires);

-- A sign-in the iPhone or desktop app started in the system browser: the one-time address
-- the app opens (hashed) and the hash of a secret only the app holds (PKCE between the app
-- and this server). Used once, gone in 10 min.
CREATE TABLE auth_native (
  hop TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  challenge TEXT NOT NULL,
  account TEXT REFERENCES account(id) ON DELETE CASCADE,
  device TEXT,
  name TEXT,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX auth_native_expires ON auth_native (expires);

-- The app's flows carry its secret's hash and its device name through the provider.
ALTER TABLE auth_flow ADD COLUMN challenge TEXT;
ALTER TABLE auth_flow ADD COLUMN name TEXT;

-- What the browser hands back to the app: a one-time code (hashed) that only the app's
-- secret turns into a session. Gone in 2 min.
CREATE TABLE auth_handoff (
  code TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  account TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  device TEXT NOT NULL,
  name TEXT,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX auth_handoff_expires ON auth_handoff (expires);
