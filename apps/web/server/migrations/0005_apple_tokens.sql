-- Sign in with Apple refresh tokens, kept only to revoke them when the account is deleted
-- or Apple is unlinked. One per person and client (the Services ID for the web, the bundle
-- ID for the iPhone app), encrypted with AES-GCM under a Worker secret; the subject and
-- client are bound into the ciphertext.
CREATE TABLE auth_apple_token (
  subject TEXT NOT NULL,
  client TEXT NOT NULL,
  token TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (subject, client)
) STRICT;
