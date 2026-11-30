/**
 * JSON Web Tokens with WebCrypto only: ID tokens from Google and Apple are checked against
 * the provider's published keys, and Apple's client secret is signed here with ES256.
 */

const text = new TextEncoder();

export function base64url(bytes: Uint8Array | string) {
  const data = typeof bytes === "string" ? text.encode(bytes) : bytes;
  let binary = "";
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function fromBase64url(value: string) {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) throw new Error("Not base64url");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function decodeJson(part: string): Record<string, unknown> {
  const value: unknown = JSON.parse(
    new TextDecoder().decode(fromBase64url(part)),
  );
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Not an object");
  return value as Record<string, unknown>;
}

type Jwk = JsonWebKey & { kid?: string; alg?: string; use?: string };
type KeySet = { keys: Jwk[]; until: number; fetched: number };

/** Each isolate keeps a provider's keys for as long as the provider says, up to a day. */
const keySets = new Map<string, KeySet>();

export function clearKeyCache() {
  keySets.clear();
}

async function loadKeys(url: string, now: number): Promise<KeySet> {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error("Key set unavailable");
  const body = (await response.json()) as { keys?: unknown };
  if (!Array.isArray(body.keys)) throw new Error("Key set unreadable");
  const age = /max-age=(\d+)/.exec(response.headers.get("cache-control") ?? "");
  const seconds = Math.min(Math.max(Number(age?.[1] ?? 3600), 300), 86400);
  const set = {
    keys: body.keys as Jwk[],
    until: now + seconds * 1000,
    fetched: now,
  };
  keySets.set(url, set);
  return set;
}

async function keyFor(url: string, kid: string) {
  const now = Date.now();
  let set = keySets.get(url);
  if (!set || set.until <= now) set = await loadKeys(url, now);
  let key = set.keys.find((candidate) => candidate.kid === kid);
  // A key the cache does not hold may be a fresh rotation; ask again at most once a minute.
  if (!key && now - set.fetched > 60_000) {
    set = await loadKeys(url, now);
    key = set.keys.find((candidate) => candidate.kid === kid);
  }
  if (
    key?.kty !== "RSA" ||
    (key.alg && key.alg !== "RS256") ||
    typeof key.n !== "string" ||
    typeof key.e !== "string"
  )
    throw new Error("Unknown signing key");
  const jwk: JsonWebKey = { kty: "RSA", n: key.n, e: key.e, ext: true };
  return crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
}

export type IdTokenCheck = {
  jwks: string;
  issuers: readonly string[];
  audience: string;
  /** null only where no nonce was asked for: a code traded by the server itself. */
  nonce: string | null;
  /** Seconds since the epoch; tests pass their own. */
  now?: number;
};

/** Verifies an RS256 ID token's signature, issuer, audience, times and nonce. */
export async function verifyIdToken(token: string, check: IdTokenCheck) {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Malformed token");
  const [head = "", body = "", signature = ""] = parts;
  const header = decodeJson(head);
  if (header.alg !== "RS256" || typeof header.kid !== "string")
    throw new Error("Unexpected algorithm");
  const key = await keyFor(check.jwks, header.kid);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    fromBase64url(signature),
    text.encode(`${head}.${body}`),
  );
  if (!valid) throw new Error("Bad signature");
  const claims = decodeJson(body);
  const now = check.now ?? Math.floor(Date.now() / 1000);
  const skew = 120;
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (typeof claims.iss !== "string" || !check.issuers.includes(claims.iss))
    throw new Error("Wrong issuer");
  if (!audience.includes(check.audience)) throw new Error("Wrong audience");
  if (audience.length > 1 && claims.azp !== check.audience)
    throw new Error("Wrong party");
  if (typeof claims.exp !== "number" || claims.exp + skew < now)
    throw new Error("Expired");
  if (typeof claims.iat !== "number" || claims.iat - skew > now)
    throw new Error("Issued in the future");
  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 255)
    throw new Error("No subject");
  if (
    check.nonce !== null &&
    (typeof claims.nonce !== "string" || !equalText(claims.nonce, check.nonce))
  )
    throw new Error("Wrong nonce");
  return claims as Record<string, unknown> & { sub: string };
}

export function equalText(a: string, b: string) {
  let difference = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return difference === 0;
}

/** A PKCS #8 key as Apple hands it out (.p8), with or without its PEM lines. */
export function pemBody(pem: string) {
  return fromBase64url(
    pem
      .replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "")
      .replace(/\s+/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, ""),
  );
}

/** Apple's client secret: an ES256 token from the team, for the Services ID, short-lived. */
export async function appleClientSecret(input: {
  teamId: string;
  keyId: string;
  clientId: string;
  key: string;
  now?: number;
  audience?: string;
}) {
  const now = input.now ?? Math.floor(Date.now() / 1000);
  const header = { alg: "ES256", kid: input.keyId, typ: "JWT" };
  const claims = {
    iss: input.teamId,
    iat: now,
    exp: now + 300,
    aud: input.audience ?? "https://appleid.apple.com",
    sub: input.clientId,
  };
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemBody(input.key),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  // WebCrypto gives ECDSA signatures as r || s, which is what JWS wants.
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      text.encode(unsigned),
    ),
  );
  return `${unsigned}.${base64url(signature)}`;
}
