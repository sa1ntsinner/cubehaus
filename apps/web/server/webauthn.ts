/**
 * WebAuthn with WebCrypto only: a passkey's registration (attestation "none": the
 * statement is not trusted, only the key inside the authenticator data) and its
 * assertions, ES256 and RS256. The CBOR reader covers what authenticators send.
 */
import { base64url, equalText, fromBase64url } from "./jwt";

const text = new TextEncoder();

export type CborValue =
  | number
  | string
  | boolean
  | null
  | undefined
  | Uint8Array
  | CborValue[]
  | Map<CborValue, CborValue>;

/** Reads one CBOR item at `start`; returns it and where the next one begins. */
export function readCbor(
  bytes: Uint8Array,
  start = 0,
  depth = 0,
): [CborValue, number] {
  if (depth > 16) throw new Error("CBOR too deep");
  let at = start;
  const byte = (): number => {
    const value = bytes[at++];
    if (value === undefined) throw new Error("CBOR ends early");
    return value;
  };
  const head = byte();
  const major = head >> 5;
  const info = head & 31;
  let length: number;
  if (info < 24) length = info;
  else if (info === 24) length = byte();
  else if (info === 25) length = byte() * 256 + byte();
  else if (info === 26)
    length = ((byte() * 256 + byte()) * 256 + byte()) * 256 + byte();
  else if (info === 27) {
    length = 0;
    for (let i = 0; i < 8; i++) length = length * 256 + byte();
    if (!Number.isSafeInteger(length)) throw new Error("CBOR number too large");
  } else throw new Error("CBOR length not supported");
  const take = (size: number) => {
    if (size > bytes.length - at) throw new Error("CBOR ends early");
    const part = bytes.slice(at, at + size);
    at += size;
    return part;
  };
  switch (major) {
    case 0:
      return [length, at];
    case 1:
      return [-1 - length, at];
    case 2:
      return [take(length), at];
    case 3:
      return [
        new TextDecoder("utf-8", { fatal: true }).decode(take(length)),
        at,
      ];
    case 4: {
      if (length > 1024) throw new Error("CBOR array too long");
      const items: CborValue[] = [];
      for (let i = 0; i < length; i++) {
        const [item, next] = readCbor(bytes, at, depth + 1);
        items.push(item);
        at = next;
      }
      return [items, at];
    }
    case 5: {
      if (length > 1024) throw new Error("CBOR map too long");
      const map = new Map<CborValue, CborValue>();
      for (let i = 0; i < length; i++) {
        const [key, afterKey] = readCbor(bytes, at, depth + 1);
        if (typeof key !== "number" && typeof key !== "string")
          throw new Error("CBOR key not supported");
        if (map.has(key)) throw new Error("CBOR key repeated");
        const [value, next] = readCbor(bytes, afterKey, depth + 1);
        map.set(key, value);
        at = next;
      }
      return [map, at];
    }
    case 7:
      if (info === 20) return [false, at];
      if (info === 21) return [true, at];
      if (info === 22) return [null, at];
      if (info === 23) return [undefined, at];
      throw new Error("CBOR value not supported");
    default:
      throw new Error("CBOR tag not supported");
  }
}

export type PasskeyKey = { jwk: JsonWebKey; algorithm: -7 | -257 };

function bytesOf(map: Map<CborValue, CborValue>, key: number) {
  const value = map.get(key);
  if (!(value instanceof Uint8Array)) throw new Error("COSE key incomplete");
  return value;
}

/** A COSE public key (RFC 9053) as a JWK, for the two algorithms accepted here. */
export function coseKey(value: CborValue): PasskeyKey {
  if (!(value instanceof Map)) throw new Error("COSE key unreadable");
  const kty = value.get(1);
  const alg = value.get(3);
  if (kty === 2 && alg === -7) {
    if (value.get(-1) !== 1) throw new Error("Curve not supported");
    const x = bytesOf(value, -2);
    const y = bytesOf(value, -3);
    if (x.length !== 32 || y.length !== 32) throw new Error("Bad EC key");
    return {
      algorithm: -7,
      jwk: { kty: "EC", crv: "P-256", x: base64url(x), y: base64url(y) },
    };
  }
  if (kty === 3 && alg === -257) {
    const n = bytesOf(value, -1);
    const e = bytesOf(value, -2);
    if (n.length < 256 || n.length > 512) throw new Error("RSA key size");
    return {
      algorithm: -257,
      jwk: { kty: "RSA", n: base64url(n), e: base64url(e) },
    };
  }
  throw new Error("Algorithm not supported");
}

export function importPasskey(key: PasskeyKey) {
  return key.algorithm === -7
    ? crypto.subtle.importKey(
        "jwk",
        { ...key.jwk, ext: true },
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["verify"],
      )
    : crypto.subtle.importKey(
        "jwk",
        { ...key.jwk, ext: true },
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      );
}

/** An ECDSA signature as authenticators give it (DER) in the r || s form WebCrypto takes. */
export function derToRaw(der: Uint8Array) {
  let at = 0;
  const next = () => {
    const value = der[at++];
    if (value === undefined) throw new Error("Bad signature");
    return value;
  };
  if (next() !== 0x30) throw new Error("Bad signature");
  const total = next();
  if (total & 0x80 || total !== der.length - 2)
    throw new Error("Bad signature");
  const out = new Uint8Array(64);
  for (const offset of [0, 32]) {
    if (next() !== 0x02) throw new Error("Bad signature");
    const size = next();
    if (size < 1 || size > 33 || at + size > der.length)
      throw new Error("Bad signature");
    let part = der.slice(at, at + size);
    at += size;
    if (part.length === 33) {
      if (part[0] !== 0) throw new Error("Bad signature");
      part = part.slice(1);
    }
    out.set(part, offset + 32 - part.length);
  }
  if (at !== der.length) throw new Error("Bad signature");
  return out;
}

async function sha256(data: Uint8Array) {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", data as Uint8Array<ArrayBuffer>),
  );
}

function sameBytes(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return difference === 0;
}

export type Expected = {
  /** The challenge as sent (base64url). */
  challenge: string;
  origin: string;
  rpId: string;
};

/** The client data's type, challenge and origin. Returns its challenge. */
export function clientChallenge(clientDataJSON: Uint8Array) {
  const data = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(clientDataJSON),
  ) as {
    challenge?: unknown;
  };
  if (
    typeof data.challenge !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(data.challenge)
  )
    throw new Error("No challenge");
  return data.challenge;
}

function checkClient(
  clientDataJSON: Uint8Array,
  type: "webauthn.create" | "webauthn.get",
  expected: Expected,
) {
  const data = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(clientDataJSON),
  ) as {
    type?: unknown;
    challenge?: unknown;
    origin?: unknown;
    crossOrigin?: unknown;
  };
  if (data.type !== type) throw new Error("Wrong ceremony");
  if (
    typeof data.challenge !== "string" ||
    !equalText(data.challenge, expected.challenge)
  )
    throw new Error("Wrong challenge");
  if (data.origin !== expected.origin) throw new Error("Wrong origin");
  if (data.crossOrigin === true) throw new Error("Cross-origin");
}

type AuthData = {
  flags: number;
  counter: number;
  credentialId?: Uint8Array;
  key?: PasskeyKey;
};

const UP = 0x01;
const UV = 0x04;
const AT = 0x40;

async function readAuthData(data: Uint8Array, rpId: string): Promise<AuthData> {
  if (data.length < 37) throw new Error("Authenticator data too short");
  if (!sameBytes(data.slice(0, 32), await sha256(text.encode(rpId))))
    throw new Error("Wrong relying party");
  const flags = data[32] ?? 0;
  if (!(flags & UP)) throw new Error("User not present");
  if (!(flags & UV)) throw new Error("User not verified");
  const counter = new DataView(data.buffer, data.byteOffset + 33, 4).getUint32(
    0,
  );
  if (!(flags & AT)) return { flags, counter };
  if (data.length < 55) throw new Error("Credential data too short");
  const idLength = ((data[53] ?? 0) << 8) | (data[54] ?? 0);
  if (idLength < 16 || idLength > 1023 || 55 + idLength > data.length)
    throw new Error("Bad credential ID");
  const credentialId = data.slice(55, 55 + idLength);
  const [cose] = readCbor(data, 55 + idLength);
  return { flags, counter, credentialId, key: coseKey(cose) };
}

/** A new passkey: the credential to keep, after every check a registration needs. */
export async function verifyRegistration(
  input: {
    id: string;
    clientDataJSON: Uint8Array;
    attestationObject: Uint8Array;
  },
  expected: Expected,
) {
  checkClient(input.clientDataJSON, "webauthn.create", expected);
  const [object] = readCbor(input.attestationObject);
  if (!(object instanceof Map)) throw new Error("Attestation unreadable");
  const authData = object.get("authData");
  if (
    typeof object.get("fmt") !== "string" ||
    !(authData instanceof Uint8Array)
  )
    throw new Error("Attestation unreadable");
  const parsed = await readAuthData(authData, expected.rpId);
  if (!parsed.credentialId || !parsed.key) throw new Error("No credential");
  if (base64url(parsed.credentialId) !== input.id)
    throw new Error("ID mismatch");
  // The key must import: a point off the curve or a broken modulus fails here.
  await importPasskey(parsed.key);
  return { id: input.id, key: parsed.key, counter: parsed.counter };
}

/** An assertion by a known passkey; returns its new counter. */
export async function verifyAssertion(
  input: {
    clientDataJSON: Uint8Array;
    authenticatorData: Uint8Array;
    signature: Uint8Array;
  },
  expected: Expected,
  stored: PasskeyKey & { counter: number },
) {
  checkClient(input.clientDataJSON, "webauthn.get", expected);
  const parsed = await readAuthData(input.authenticatorData, expected.rpId);
  const signed = new Uint8Array(input.authenticatorData.length + 32);
  signed.set(input.authenticatorData);
  signed.set(
    await sha256(input.clientDataJSON),
    input.authenticatorData.length,
  );
  const key = await importPasskey(stored);
  const valid =
    stored.algorithm === -7
      ? await crypto.subtle.verify(
          { name: "ECDSA", hash: "SHA-256" },
          key,
          derToRaw(input.signature),
          signed,
        )
      : await crypto.subtle.verify(
          "RSASSA-PKCS1-v1_5",
          key,
          input.signature as Uint8Array<ArrayBuffer>,
          signed,
        );
  if (!valid) throw new Error("Bad signature");
  // A counter that does not move forward means a copied authenticator; zero means none kept.
  if (
    (parsed.counter !== 0 || stored.counter !== 0) &&
    parsed.counter <= stored.counter
  )
    throw new Error("Counter went back");
  return parsed.counter;
}

export function bytesFrom(value: unknown, max = 16_384) {
  if (typeof value !== "string" || value.length > max)
    throw new Error("Bad field");
  return fromBase64url(value);
}
