import {
  createHash,
  createPublicKey,
  createSign,
  generateKeyPairSync,
  verify,
} from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { deflateSync } from "node:zlib";

/**
 * A stand-in for Google, GitHub, the WCA and Apple in tests: it signs in whoever the test
 * names next, checks PKCE, client secrets and single-use codes as the real ones do, and
 * signs ID tokens with a key of its own that it publishes as a JWKS.
 */
type Person = {
  sub: string;
  email?: string;
  email_verified?: boolean;
  hd?: string;
  login?: string;
  wcaId?: string;
  name?: string;
  /**
   * The picture the service shows: a small PNG in this colour (`#rrggbb`), `jpeg` (a JPEG's
   * first bytes), `big` (a PNG past the size kept), `html` (not a picture), or none.
   */
  picture?: string;
};

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Buffer) {
  let c = 0xffffffff;
  for (const byte of bytes) c = (crcTable[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
/** A square PNG: the colour, with a lighter disc a little above the middle, like a face. */
export function testPicture(colour: string, size = 64) {
  const [r, g, b] = [1, 3, 5].map((at) =>
    Number.parseInt(colour.slice(at, at + 2), 16),
  ) as [number, number, number];
  const rows: number[] = [];
  for (let y = 0; y < size; y++) {
    rows.push(0);
    for (let x = 0; x < size; x++) {
      const dx = x - size / 2;
      const dy = y - size * 0.42;
      const lift = dx * dx + dy * dy < (size * 0.22) ** 2 ? 70 : 0;
      rows.push(
        Math.min(255, r + lift),
        Math.min(255, g + lift),
        Math.min(255, b + lift),
      );
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.from(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
function pictureBody(kind: string): [string, Buffer] {
  if (kind === "jpeg")
    return [
      "image/jpeg",
      Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60)]),
    ];
  if (kind === "big")
    return [
      "image/png",
      Buffer.concat([testPicture("#808080"), Buffer.alloc(70_000)]),
    ];
  if (kind === "html")
    return [
      "image/png",
      Buffer.from("<!doctype html><script>alert(1)</script>"),
    ];
  return ["image/png", testPicture(kind)];
}
type Grant = {
  provider: string;
  person: Person;
  nonce: string | null;
  challenge: string | null;
  redirect: string;
  clientId: string;
  scope: string;
};

const b64 = (value: Buffer | string) =>
  Buffer.from(value).toString("base64url");

export async function fakeProvider(apple: {
  publicKey: JsonWebKey;
  teamId: string;
  keyId: string;
}) {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const kid = "fake-key";
  const jwk = {
    ...publicKey.export({ format: "jwk" }),
    kid,
    alg: "RS256",
    use: "sig",
  };
  const applePublic = createPublicKey({
    key: apple.publicKey as never,
    format: "jwk",
  });
  const next = new Map<string, Person>();
  const codes = new Map<string, Grant>();
  const tokens = new Map<string, Person>();
  const persons = new Map<string, unknown>();
  /** Pictures by `<provider>/<subject>`, kept once a person signs in (or set by a test). */
  const pictures = new Map<string, string>();
  /** How many times each picture was fetched. */
  const pictureHits = new Map<string, number>();
  const log: string[] = [];
  /** Apple's refresh tokens as issued, and the revocations Apple was asked for. */
  const refreshTokens: { sub: string; clientId: string; token: string }[] = [];
  const revoked: { clientId: string; token: string; hint: string }[] = [];
  let failRevoke = false;
  let counter = 0;
  /** What the tests ask the next token answer to break. */
  let tamper: "signature" | "audience" | "nonce" | "expired" | null = null;

  function idToken(grant: Grant) {
    const now = Math.floor(Date.now() / 1000);
    const issuer =
      grant.provider === "google"
        ? "https://accounts.google.com"
        : "https://appleid.apple.com";
    const claims: Record<string, unknown> = {
      iss: issuer,
      aud: tamper === "audience" ? "someone-else" : grant.clientId,
      sub: grant.person.sub,
      iat: now,
      exp: tamper === "expired" ? now - 3600 : now + 600,
      nonce: tamper === "nonce" ? "other-nonce" : grant.nonce,
      ...(grant.person.email && {
        email: grant.person.email,
        email_verified: grant.person.email_verified ?? false,
      }),
      ...(grant.person.hd && { hd: grant.person.hd }),
      ...(grant.provider === "google" &&
        grant.person.picture &&
        grant.scope.split(" ").includes("profile") && {
          picture: `${origin()}/google/picture/${grant.person.sub}=s96-c`,
        }),
      // Google puts the name in the ID token only for the `profile` scope.
      ...(grant.provider === "google" &&
        grant.person.name &&
        grant.scope.split(" ").includes("profile") && {
          name: grant.person.name,
        }),
    };
    const unsigned = `${b64(JSON.stringify({ alg: "RS256", kid, typ: "JWT" }))}.${b64(JSON.stringify(claims))}`;
    const signer = createSign("RSA-SHA256");
    signer.update(unsigned);
    let signature = signer.sign(privateKey);
    if (tamper === "signature")
      signature = Buffer.from(
        signature.map((byte, i) => (i === 0 ? byte ^ 1 : byte)),
      );
    tamper = null;
    return `${unsigned}.${b64(signature)}`;
  }

  function checkAppleSecret(secret: string, clientId: string) {
    const [head = "", body = "", signature = ""] = secret.split(".");
    const header = JSON.parse(Buffer.from(head, "base64url").toString());
    const claims = JSON.parse(Buffer.from(body, "base64url").toString());
    const now = Date.now() / 1000;
    return (
      header.alg === "ES256" &&
      header.kid === apple.keyId &&
      claims.iss === apple.teamId &&
      claims.sub === clientId &&
      claims.aud === "https://appleid.apple.com" &&
      claims.exp > now &&
      claims.iat <= now + 5 &&
      verify(
        "sha256",
        Buffer.from(`${head}.${body}`),
        { key: applePublic, dsaEncoding: "ieee-p1363" },
        Buffer.from(signature, "base64url"),
      )
    );
  }

  async function read(request: IncomingMessage) {
    let body = "";
    for await (const chunk of request) body += chunk;
    return new URLSearchParams(body);
  }

  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://fake");
    const [, provider = "", action = "", extra] = url.pathname.split("/");
    log.push(`${request.method} /${provider}/${action}`);
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    const bearer = (request.headers.authorization ?? "").replace(
      /^Bearer /,
      "",
    );
    if (action === "avatar" || action === "picture") {
      // GitHub's /u/<id>, Google's <id>=s256-c, the WCA's <id>: the size is ignored here.
      const id = `${provider}/${(extra ?? "").replace(/=s\d+(-c)?$/, "")}`;
      const kind = pictures.get(id);
      pictureHits.set(id, (pictureHits.get(id) ?? 0) + 1);
      if (!kind) return send(404, {});
      const [type, body] = pictureBody(kind);
      response.writeHead(200, { "Content-Type": type });
      response.end(body);
      return;
    }
    if (action === "authorize") {
      const person = next.get(provider);
      const redirect = url.searchParams.get("redirect_uri") ?? "";
      const state = url.searchParams.get("state") ?? "";
      if (!person) {
        response.writeHead(302, {
          Location: `${redirect}?error=access_denied&state=${state}`,
        });
        response.end();
        return;
      }
      const code = `code-${++counter}`;
      codes.set(code, {
        provider,
        person,
        nonce: url.searchParams.get("nonce"),
        challenge: url.searchParams.get("code_challenge"),
        redirect,
        clientId: url.searchParams.get("client_id") ?? "",
        scope: url.searchParams.get("scope") ?? "",
      });
      if (provider === "apple") {
        // Apple answers with a page that posts the code back (response_mode=form_post).
        const user = person.name
          ? JSON.stringify({ name: { firstName: person.name, lastName: "" } })
          : "";
        response.writeHead(200, { "Content-Type": "text/html" });
        response.end(`<!doctype html><form method="post" action="${redirect}">
          <input type="hidden" name="code" value="${code}">
          <input type="hidden" name="state" value="${state}">
          <input type="hidden" name="user" value='${user}'>
          </form><script>document.forms[0].submit()</script>`);
        return;
      }
      response.writeHead(302, {
        Location: `${redirect}?code=${code}&state=${state}`,
      });
      response.end();
      return;
    }
    if (action === "token" && request.method === "POST") {
      const form = await read(request);
      const code = form.get("code") ?? "";
      const grant = codes.get(code);
      // A code works once, for the client and address it was given to.
      codes.delete(code);
      if (
        !grant ||
        grant.provider !== provider ||
        // An app's code was asked for without a redirect address, and is traded without one.
        (form.get("redirect_uri") ?? "") !== grant.redirect
      )
        return send(400, { error: "invalid_grant" });
      if (form.get("client_id") !== grant.clientId)
        return send(401, { error: "invalid_client" });
      const secret = form.get("client_secret") ?? "";
      if (
        provider === "apple"
          ? !checkAppleSecret(secret, grant.clientId)
          : secret !== `${provider}-secret`
      )
        return send(401, { error: "invalid_client" });
      if (grant.challenge) {
        const verifier = form.get("code_verifier") ?? "";
        if (
          b64(createHash("sha256").update(verifier).digest()) !==
          grant.challenge
        )
          return send(400, { error: "invalid_grant" });
      } else if (provider !== "apple")
        return send(400, { error: "pkce_required" });
      const access = `token-${++counter}`;
      tokens.set(access, grant.person);
      const refresh =
        provider === "apple" ? `apple-refresh-${++counter}` : undefined;
      if (refresh)
        refreshTokens.push({
          sub: grant.person.sub,
          clientId: grant.clientId,
          token: refresh,
        });
      return send(200, {
        access_token: access,
        token_type: "bearer",
        ...(refresh && { refresh_token: refresh }),
        ...((provider === "google" || provider === "apple") && {
          id_token: idToken(grant),
        }),
      });
    }
    if (provider === "apple" && action === "revoke") {
      // Apple's revoke: the client and a secret signed for it, the token and its hint.
      const form = await read(request);
      const clientId = form.get("client_id") ?? "";
      if (!checkAppleSecret(form.get("client_secret") ?? "", clientId))
        return send(400, { error: "invalid_client" });
      if (failRevoke) return send(400, { error: "invalid_request" });
      revoked.push({
        clientId,
        token: form.get("token") ?? "",
        hint: form.get("token_type_hint") ?? "",
      });
      response.writeHead(200);
      response.end();
      return;
    }
    if (action === "jwks") return send(200, { keys: [jwk] });
    const person = tokens.get(bearer);
    if (provider === "github" && action === "user") {
      if (!person) return send(401, {});
      return send(200, {
        id: Number(person.sub),
        login: person.login ?? "octo",
        avatar_url: `${origin()}/github/avatar/${person.sub}?v=4`,
      });
    }
    if (provider === "github" && action === "emails") {
      if (!person) return send(401, {});
      return send(
        200,
        person.email
          ? [
              {
                email: person.email,
                primary: true,
                verified: person.email_verified ?? false,
              },
            ]
          : [],
      );
    }
    if (provider === "wca" && action === "user") {
      if (!person) return send(401, {});
      return send(200, {
        me: {
          id: Number(person.sub),
          wca_id: person.wcaId ?? null,
          name: person.name ?? "Cuber",
          avatar: person.picture
            ? {
                url: `${origin()}/wca/avatar/${person.sub}-full`,
                thumb_url: `${origin()}/wca/avatar/${person.sub}`,
                is_default: false,
              }
            : {
                url: `${origin()}/wca/avatar/missing`,
                thumb_url: `${origin()}/wca/avatar/missing`,
                is_default: true,
              },
        },
      });
    }
    if (provider === "wca" && action === "persons" && extra) {
      const body = persons.get(extra);
      return body ? send(200, body) : send(404, {});
    }
    send(404, {});
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No port");
  const port = address.port;
  function origin() {
    return `http://127.0.0.1:${port}`;
  }
  return {
    origin: origin(),
    log,
    /** The person the provider signs in next (until changed); none answers access_denied. */
    as(provider: string, person: Person | null) {
      if (person) {
        next.set(provider, person);
        if (person.picture)
          pictures.set(`${provider}/${person.sub}`, person.picture);
        else pictures.delete(`${provider}/${person.sub}`);
      } else next.delete(provider);
    },
    /** The picture a service shows for a subject from now on (none: undefined). */
    picture(provider: string, subject: string, kind: string | undefined) {
      if (kind) pictures.set(`${provider}/${subject}`, kind);
      else pictures.delete(`${provider}/${subject}`);
    },
    /** How many times the server fetched a service's picture of a subject. */
    pictureHits: (provider: string, subject: string) =>
      pictureHits.get(`${provider}/${subject}`) ?? 0,
    breakNextToken(how: typeof tamper) {
      tamper = how;
    },
    /** An identity token as the iPhone's Sign in with Apple sheet gives the app. */
    nativeAppleToken(person: Person, nonce: string, audience: string) {
      return idToken({
        provider: "apple",
        person,
        nonce,
        challenge: null,
        redirect: "",
        clientId: audience,
        scope: "",
      });
    },
    /** A one-time code as the iPhone's sheet gives it, for the app's bundle ID. */
    nativeAppleCode(person: Person, audience: string) {
      const code = `code-${++counter}`;
      codes.set(code, {
        provider: "apple",
        person,
        nonce: null,
        challenge: null,
        redirect: "",
        clientId: audience,
        scope: "",
      });
      return code;
    },
    refreshTokens,
    revoked,
    /** Apple's revoke answers with an error until set back. */
    breakRevoke(broken: boolean) {
      failRevoke = broken;
    },
    person(wcaId: string, body: unknown) {
      persons.set(wcaId, body);
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** A P-256 key pair standing in for the Sign in with Apple key (.p8). */
export function appleTestKey() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  const pem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  return {
    // The body alone: a value that fits on a command line.
    key: pem.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, ""),
    pem,
    publicKey: publicKey.export({ format: "jwk" }) as JsonWebKey,
  };
}
