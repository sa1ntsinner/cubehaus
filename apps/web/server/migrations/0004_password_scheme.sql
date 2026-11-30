-- How the stored password hash was made. 1: PBKDF2 of the password on the server (no longer
-- accepted: it cost the Worker more than 100 ms). 2: HMAC of the key the client derived
-- (server/password.ts). A scheme-1 row signs in again after a password reset.
ALTER TABLE account ADD COLUMN scheme INTEGER NOT NULL DEFAULT 1;
