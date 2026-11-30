/**
 * The password never leaves the device. Every client (web, desktop, phone) turns it into a
 * client key, and only that key is sent:
 *
 *   clientKey = PBKDF2-SHA256(UTF-8(password), SHA-256(UTF-8("cubehaus-v2:" + email)),
 *                             600 000 iterations, 32 bytes), base64url without padding
 *
 * where `email` is the address as the server normalizes it (`normalizeEmail`). The server
 * keeps only one keyed hash of the client key under a random per-account salt, so the
 * 600 000 iterations a guess costs are paid on the device, not by the Worker.
 *
 * The salt comes from the email so a client can derive the key before it asks the server
 * anything (a salt fetched per address would tell which addresses exist). It is unique per
 * account and, through the "cubehaus-v2:" prefix, per site, so no table serves two
 * accounts or another service. What it cannot stop is grinding guesses for one known
 * address before a leak; that work is still 600 000 iterations a guess, for that one
 * account only. An account's email is fixed: changing it would need a new client key.
 *
 * Dependency-free on purpose: only WebCrypto, so a native client can carry it as is or
 * check its own port against the vectors in credential.test.ts.
 */

export const clientKeyIterations = 600_000;
export const clientKeyPrefix = "cubehaus-v2:";
/** The limits the server used to check on the password, now checked before deriving. */
export const passwordLimits = { min: 12, max: 1024 } as const;

const utf8 = new TextEncoder();

/** Exactly the server's normalization of an email address. */
export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

/**
 * The reason a password cannot be used, or null. A new password follows the full policy;
 * one being checked (sign-in, deleting the account) only needs to exist.
 */
export function passwordProblem(
  password: string,
  purpose: "new" | "current",
): "invalid_password" | null {
  const min = purpose === "new" ? passwordLimits.min : 1;
  return password.length < min || password.length > passwordLimits.max
    ? "invalid_password"
    : null;
}

export function base64url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/** 32 bytes in canonical unpadded base64url: 43 characters, the last with no spare bits. */
const clientKeyPattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
export function isClientKey(value: unknown): value is string {
  return typeof value === "string" && clientKeyPattern.test(value);
}

export async function clientKeySalt(email: string) {
  return new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      utf8.encode(clientKeyPrefix + normalizeEmail(email)),
    ),
  );
}

export async function deriveClientKey(password: string, email: string) {
  const material = await crypto.subtle.importKey(
    "raw",
    utf8.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      iterations: clientKeyIterations,
      salt: await clientKeySalt(email),
    },
    material,
    256,
  );
  return base64url(new Uint8Array(bits));
}
