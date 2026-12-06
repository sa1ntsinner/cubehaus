import {
  createHash,
  createPublicKey,
  createSign,
  generateKeyPairSync,
  verify,
} from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { appleTestKey } from "../../server/fake-provider";
import {
  appleClientSecret,
  clearKeyCache,
  verifyIdToken,
} from "../../server/jwt";
import { authorizeUrl } from "../../server/oauth";
import type { Env } from "../../server/platform";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256" };
const jwks = "https://keys.example.invalid/jwks";
const now = 1_800_000_000;
const check = {
  jwks,
  issuers: ["https://accounts.google.com"],
  audience: "client-1",
  nonce: "nonce-1",
  now,
};
const b64 = (value: string | Buffer) =>
  Buffer.from(value).toString("base64url");

function token(
  claims: Record<string, unknown>,
  header: Record<string, unknown> = { alg: "RS256", kid: "k1" },
) {
  const unsigned = `${b64(JSON.stringify(header))}.${b64(
    JSON.stringify({
      iss: "https://accounts.google.com",
      aud: "client-1",
      sub: "person-1",
      iat: now - 10,
      exp: now + 600,
      nonce: "nonce-1",
      ...claims,
    }),
  )}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  return `${unsigned}.${b64(signer.sign(privateKey))}`;
}

let fetches = 0;
beforeEach(() => {
  clearKeyCache();
  fetches = 0;
  vi.stubGlobal("fetch", async (url: string) => {
    fetches++;
    if (url !== jwks) throw new Error(`Unexpected fetch ${url}`);
    return Response.json(
      { keys: [jwk] },
      { headers: { "Cache-Control": "public, max-age=20000" } },
    );
  });
});
afterEach(() => vi.unstubAllGlobals());

it("accepts an ID token signed by a published key for this client and nonce", async () => {
  const claims = await verifyIdToken(
    token({ email: "a@example.invalid" }),
    check,
  );
  expect(claims.sub).toBe("person-1");
  expect(claims.email).toBe("a@example.invalid");
  // The key set is kept for the time the provider allows.
  await verifyIdToken(token({}), check);
  expect(fetches).toBe(1);
});

it("refuses a token with another issuer, audience, nonce, a past expiry or a future issue time", async () => {
  for (const claims of [
    { iss: "https://evil.example.invalid" },
    { aud: "someone-else" },
    { aud: ["client-1", "other"], azp: "other" },
    { nonce: "nonce-2" },
    { nonce: undefined },
    { exp: now - 600 },
    { iat: now + 600 },
    { sub: "" },
  ])
    await expect(verifyIdToken(token(claims), check)).rejects.toThrow();
});

it("refuses a changed body, a changed signature, an unknown key and other algorithms", async () => {
  const good = token({});
  const [head, body, signature] = good.split(".");
  const changed = b64(
    JSON.stringify({
      ...JSON.parse(Buffer.from(body ?? "", "base64url").toString()),
      sub: "person-2",
    }),
  );
  await expect(
    verifyIdToken(`${head}.${changed}.${signature}`, check),
  ).rejects.toThrow("Bad signature");
  const flipped = Buffer.from(signature ?? "", "base64url");
  flipped[5] = (flipped[5] ?? 0) ^ 1;
  await expect(
    verifyIdToken(`${head}.${body}.${b64(flipped)}`, check),
  ).rejects.toThrow("Bad signature");
  await expect(
    verifyIdToken(token({}, { alg: "RS256", kid: "k9" }), check),
  ).rejects.toThrow("Unknown signing key");
  await expect(
    verifyIdToken(token({}, { alg: "none", kid: "k1" }), check),
  ).rejects.toThrow("Unexpected algorithm");
  await expect(
    verifyIdToken(token({}, { alg: "HS256", kid: "k1" }), check),
  ).rejects.toThrow("Unexpected algorithm");
  await expect(verifyIdToken("a.b", check)).rejects.toThrow();
});

it("signs Apple's client secret as an ES256 token from the team for the Services ID", async () => {
  const apple = appleTestKey();
  for (const key of [apple.key, apple.pem]) {
    const secret = await appleClientSecret({
      teamId: "TEAM123456",
      keyId: "KEY1234567",
      clientId: "app.cubehaus.web",
      key,
      now,
    });
    const [head = "", body = "", signature = ""] = secret.split(".");
    expect(JSON.parse(Buffer.from(head, "base64url").toString())).toEqual({
      alg: "ES256",
      kid: "KEY1234567",
      typ: "JWT",
    });
    expect(JSON.parse(Buffer.from(body, "base64url").toString())).toEqual({
      iss: "TEAM123456",
      iat: now,
      exp: now + 300,
      aud: "https://appleid.apple.com",
      sub: "app.cubehaus.web",
    });
    // JWS wants r || s: 64 bytes, which a DER signature never is.
    expect(Buffer.from(signature, "base64url")).toHaveLength(64);
    expect(
      verify(
        "sha256",
        Buffer.from(`${head}.${body}`),
        {
          key: createPublicKey({
            key: apple.publicKey as never,
            format: "jwk",
          }),
          dsaEncoding: "ieee-p1363",
        },
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
  }
});

it("sends each provider to its authorize address with state, PKCE and the fixed callback", async () => {
  const env = {
    GOOGLE_CLIENT_ID: "g-id",
    GOOGLE_CLIENT_SECRET: "g-secret",
    GITHUB_CLIENT_ID: "gh-id",
    GITHUB_CLIENT_SECRET: "gh-secret",
    WCA_CLIENT_ID: "w-id",
    WCA_CLIENT_SECRET: "w-secret",
    APPLE_SERVICES_ID: "app.cubehaus.web",
    APPLE_TEAM_ID: "TEAM123456",
    APPLE_KEY_ID: "KEY1234567",
    APPLE_KEY: "key",
    // Ignored off a local host: the live site never follows a test setting.
    OAUTH_TEST_BASE: "http://127.0.0.1:9",
    SITE_ORIGIN: "https://evil.example.invalid",
  } as unknown as Env;
  const request = new Request("https://cubehaus.app/api/auth/oauth", {
    method: "POST",
  });
  const flow = { state: "s".repeat(64), verifier: "v".repeat(64), nonce: "n" };
  const challenge = createHash("sha256")
    .update(flow.verifier)
    .digest("base64url");
  const expected = {
    google: [
      "https://accounts.google.com/o/oauth2/v2/auth",
      "g-id",
      "openid email profile",
    ],
    github: ["https://github.com/login/oauth/authorize", "gh-id", "user:email"],
    wca: [
      "https://www.worldcubeassociation.org/oauth/authorize",
      "w-id",
      "public",
    ],
    apple: [
      "https://appleid.apple.com/auth/authorize",
      "app.cubehaus.web",
      "name email",
    ],
  } as const;
  for (const [provider, [base, client, scope]] of Object.entries(expected)) {
    const url = new URL(
      await authorizeUrl(env, request, provider as keyof typeof expected, flow),
    );
    const params = url.searchParams;
    expect(`${url.origin}${url.pathname}`).toBe(base);
    expect(params.get("client_id")).toBe(client);
    expect(params.get("redirect_uri")).toBe(
      `https://cubehaus.app/api/auth/${provider}/callback`,
    );
    expect(params.get("state")).toBe(flow.state);
    expect(params.get("scope")).toBe(scope);
    expect(params.get("response_type")).toBe("code");
    if (provider === "apple") {
      expect(params.get("response_mode")).toBe("form_post");
      expect(params.get("nonce")).toBe("n");
      expect(params.has("code_challenge")).toBe(false);
    } else {
      expect(params.get("code_challenge")).toBe(challenge);
      expect(params.get("code_challenge_method")).toBe("S256");
    }
    if (provider === "google") expect(params.get("nonce")).toBe("n");
  }
  await expect(
    authorizeUrl(
      { ...env, GITHUB_CLIENT_SECRET: undefined } as unknown as Env,
      request,
      "github",
      flow,
    ),
  ).rejects.toThrow("provider_unavailable");
});
