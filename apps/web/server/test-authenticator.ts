/**
 * Tests only: a software authenticator that makes passkeys (ES256 or RS256) and signs
 * assertions the way a real one does, with attestation "none".
 */
const base64url = (bytes: Uint8Array) =>
  Buffer.from(bytes).toString("base64url");

const text = new TextEncoder();

type Cbor = number | string | Uint8Array | Map<number | string, Cbor>;

function head(major: number, length: number) {
  if (length < 24) return [(major << 5) | length];
  if (length < 256) return [(major << 5) | 24, length];
  if (length < 65536) return [(major << 5) | 25, length >> 8, length & 255];
  return [
    (major << 5) | 26,
    (length >>> 24) & 255,
    (length >> 16) & 255,
    (length >> 8) & 255,
    length & 255,
  ];
}

export function writeCbor(value: Cbor): Uint8Array {
  const out: number[] = [];
  const put = (item: Cbor) => {
    if (typeof item === "number") {
      out.push(...(item >= 0 ? head(0, item) : head(1, -1 - item)));
    } else if (typeof item === "string") {
      const bytes = text.encode(item);
      out.push(...head(3, bytes.length), ...bytes);
    } else if (item instanceof Uint8Array) {
      out.push(...head(2, item.length), ...item);
    } else {
      out.push(...head(5, item.size));
      for (const [key, entry] of item) {
        put(key);
        put(entry);
      }
    }
  };
  put(value);
  return Uint8Array.from(out);
}

function rawToDer(raw: Uint8Array) {
  const int = (part: Uint8Array) => {
    let at = 0;
    while (at < part.length - 1 && part[at] === 0) at++;
    let bytes = part.slice(at);
    if ((bytes[0] ?? 0) & 0x80) bytes = Uint8Array.from([0, ...bytes]);
    return [0x02, bytes.length, ...bytes];
  };
  const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
  return Uint8Array.from([0x30, body.length, ...body]);
}

async function sha256(data: Uint8Array) {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", data as Uint8Array<ArrayBuffer>),
  );
}

export type Options = {
  origin: string;
  rpId: string;
  algorithm?: -7 | -257;
  /** Leave out user verification (UV), to see it refused. */
  noUv?: boolean;
};

export async function softAuthenticator(options: Options) {
  const algorithm = options.algorithm ?? -7;
  const pair =
    algorithm === -7
      ? await crypto.subtle.generateKey(
          { name: "ECDSA", namedCurve: "P-256" },
          true,
          ["sign", "verify"],
        )
      : await crypto.subtle.generateKey(
          {
            name: "RSASSA-PKCS1-v1_5",
            modulusLength: 2048,
            publicExponent: new Uint8Array([1, 0, 1]),
            hash: "SHA-256",
          },
          true,
          ["sign", "verify"],
        );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const fromJwk = (value: string | undefined) =>
    Uint8Array.from(Buffer.from(value ?? "", "base64url"));
  const cose =
    algorithm === -7
      ? new Map<number, Cbor>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, fromJwk(jwk.x)],
          [-3, fromJwk(jwk.y)],
        ])
      : new Map<number, Cbor>([
          [1, 3],
          [3, -257],
          [-1, fromJwk(jwk.n)],
          [-2, fromJwk(jwk.e)],
        ]);
  const credentialId = crypto.getRandomValues(new Uint8Array(32));
  const id = base64url(credentialId);
  let counter = 0;
  let userHandle = "";
  const flags = (attested: boolean) =>
    0x01 | (options.noUv ? 0 : 0x04) | (attested ? 0x40 : 0);
  async function authData(attested: boolean, count: number) {
    const parts = [
      ...(await sha256(text.encode(options.rpId))),
      flags(attested),
      (count >>> 24) & 255,
      (count >> 16) & 255,
      (count >> 8) & 255,
      count & 255,
    ];
    if (attested)
      parts.push(
        ...new Uint8Array(16),
        credentialId.length >> 8,
        credentialId.length & 255,
        ...credentialId,
        ...writeCbor(cose),
      );
    return Uint8Array.from(parts);
  }
  function clientData(
    type: string,
    challenge: string,
    origin = options.origin,
  ) {
    return text.encode(JSON.stringify({ type, challenge, origin }));
  }
  return {
    id,
    /** What navigator.credentials.create gives, as the page sends it. */
    async create(
      publicKey: { challenge: string; user: { id: string } },
      origin?: string,
    ) {
      userHandle = publicKey.user.id;
      const data = clientData("webauthn.create", publicKey.challenge, origin);
      const attestation = writeCbor(
        new Map<string, Cbor>([
          ["fmt", "none"],
          ["attStmt", new Map()],
          ["authData", await authData(true, counter)],
        ]),
      );
      return {
        id,
        clientDataJSON: base64url(data),
        attestationObject: base64url(attestation),
      };
    },
    /** What navigator.credentials.get gives; `counter` set by hand to replay an old one. */
    async get(
      publicKey: { challenge: string },
      tweak: { counter?: number; origin?: string } = {},
    ) {
      if (tweak.counter === undefined) counter += 1;
      const count = tweak.counter ?? counter;
      const data = clientData(
        "webauthn.get",
        publicKey.challenge,
        tweak.origin,
      );
      const auth = await authData(false, count);
      const signed = new Uint8Array([...auth, ...(await sha256(data))]);
      const signature = new Uint8Array(
        algorithm === -7
          ? await crypto.subtle.sign(
              { name: "ECDSA", hash: "SHA-256" },
              pair.privateKey,
              signed,
            )
          : await crypto.subtle.sign(
              "RSASSA-PKCS1-v1_5",
              pair.privateKey,
              signed,
            ),
      );
      return {
        id,
        clientDataJSON: base64url(data),
        authenticatorData: base64url(auth),
        signature: base64url(
          algorithm === -7 ? rawToDer(signature) : signature,
        ),
        userHandle,
      };
    },
  };
}
