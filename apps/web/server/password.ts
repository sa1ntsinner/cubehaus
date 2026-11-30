/**
 * What the server keeps of a password: one HMAC-SHA-256 of the client key, keyed by the
 * account's random salt. Scheme 2; the expensive stretch (600 000 PBKDF2 iterations) ran
 * on the client (packages/sync/src/credential.ts), so this costs the Worker microseconds.
 *
 * Why one cheap step is enough here: the client key is 32 bytes from a slow function, not
 * something a person chose. Someone holding the database has the salt and the hash; to
 * find the password they must still run all 600 000 iterations for each guess, and to sign
 * in they would need a preimage of HMAC, which they cannot get. The hash is not the client
 * key, so a leaked database is not a list of logins. The client key itself works like a
 * password for this site only (it travels over TLS as a password would); whoever steals it
 * in transit can sign in here but learns nothing to try elsewhere without that same work.
 *
 * Imports nothing, so a script under Node can use it as the Worker does.
 */
export const passwordScheme = 2;

function bytes(hex: string) {
  return Uint8Array.from(hex.match(/../g) ?? [], (byte) =>
    Number.parseInt(byte, 16),
  );
}

/** `key` is a client key already checked with isClientKey; `salt` is hex. */
export async function storedHash(key: string, salt: string) {
  const raw = Uint8Array.from(
    atob(key.replaceAll("-", "+").replaceAll("_", "/")),
    (char) => char.charCodeAt(0),
  );
  const hmac = await crypto.subtle.importKey(
    "raw",
    bytes(salt),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return Array.from(
    new Uint8Array(await crypto.subtle.sign("HMAC", hmac, raw)),
    (value) => value.toString(16).padStart(2, "0"),
  ).join("");
}
