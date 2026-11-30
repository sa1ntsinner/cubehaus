import { createDecipheriv, createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { appleTestKey, fakeProvider } from "../../server/fake-provider";
import { localWorker } from "../../server/local-fixture";

/**
 * Sign in with Apple tokens are revoked at Apple when the account is deleted or Apple is
 * unlinked, with the client each token was issued to (App Store Review Guideline 5.1.1(v)).
 */
let worker: Awaited<ReturnType<typeof localWorker>>;
let fake: Awaited<ReturnType<typeof fakeProvider>>;
let devices = 0;
let people = 0;
const device = () =>
  `00000000-0000-4000-8000-${String(++devices).padStart(12, "0")}`;
const hex = (value: string) => createHash("sha256").update(value).digest("hex");
const tokenKey = randomBytes(32);
const web = "app.cubehaus.web";
const bundle = "app.cubehaus.mobile";

beforeAll(async () => {
  const apple = appleTestKey();
  fake = await fakeProvider({
    publicKey: apple.publicKey,
    teamId: "TEAM123456",
    keyId: "KEY1234567",
  });
  worker = await localWorker(0, true, {
    OAUTH_TEST_BASE: fake.origin,
    GITHUB_CLIENT_ID: "github-id",
    GITHUB_CLIENT_SECRET: "github-secret",
    APPLE_SERVICES_ID: web,
    APPLE_TEAM_ID: "TEAM123456",
    APPLE_KEY_ID: "KEY1234567",
    APPLE_KEY: apple.key,
    APPLE_TOKEN_KEY: tokenKey.toString("base64"),
  });
});
afterAll(async () => {
  await worker?.close();
  await fake?.close();
});

/** A browser with its cookies, or the app with its bearer token. */
function client() {
  const jar = new Map<string, string>();
  let bearer = "";
  const keep = (response: Response) => {
    for (const line of response.headers.getSetCookie()) {
      const [pair = ""] = line.split(";");
      const at = pair.indexOf("=");
      const value = pair.slice(at + 1);
      if (!value || /Max-Age=0/.test(line)) jar.delete(pair.slice(0, at));
      else jar.set(pair.slice(0, at), value);
    }
    return response;
  };
  const headers = () => ({
    Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
    ...(bearer && { Authorization: `Bearer ${bearer}` }),
  });
  return {
    remember(token: string) {
      bearer = token;
    },
    async api(path: string, body?: object) {
      return keep(
        await fetch(`${worker.origin}/api/${path}`, {
          redirect: "manual",
          ...(body && { method: "POST", body: JSON.stringify(body) }),
          headers: {
            ...(body && { "Content-Type": "application/json" }),
            ...headers(),
          },
        }),
      );
    },
    async raw(url: string, init: RequestInit = {}) {
      return keep(
        await fetch(url, {
          redirect: "manual",
          ...init,
          headers: { ...headers(), ...(init.headers as object) },
        }),
      );
    },
  };
}
type Client = ReturnType<typeof client>;

/** The web flow: Apple's page posts the code back to the callback. */
async function webSignIn(user: Client, provider: string, link = false) {
  const start = await user.api("auth/oauth", {
    provider,
    ...(link ? { link: true } : { device: device() }),
  });
  expect(start.status).toBe(200);
  const { url } = (await start.json()) as { url: string };
  const answer = await fetch(url, { redirect: "manual" });
  let back: Response;
  if (provider === "apple") {
    const page = await answer.text();
    const field = (name: string) =>
      new RegExp(`name="${name}" value="([^"]*)"`).exec(page)?.[1] ?? "";
    back = await user.raw(/action="([^"]+)"/.exec(page)?.[1] ?? "", {
      method: "POST",
      body: new URLSearchParams({
        code: field("code"),
        state: field("state"),
      }).toString(),
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Sec-Fetch-Site": "cross-site",
      },
    });
  } else
    back = await user.raw(answer.headers.get("location") ?? "", {
      headers: { "Sec-Fetch-Site": "cross-site" },
    });
  expect(back.status).toBe(303);
  return (back.headers.get("location") ?? "").replace(
    "/#/settings/account/oauth/",
    "",
  );
}

/** The iPhone's own sheet: an identity token for the bundle ID and a one-time code. */
async function nativeApple(
  user: Client,
  person: { sub: string },
  link = false,
) {
  const nonce = randomBytes(32).toString("base64url");
  const response = await user.api("auth/apple/native", {
    token: fake.nativeAppleToken(person, hex(nonce), bundle),
    code: fake.nativeAppleCode(person, bundle),
    nonce,
    name: "iPhone",
    ...(link ? { link: true } : { device: device() }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { result: string; token?: string };
}

function issued(sub: string, clientId: string) {
  const found = fake.refreshTokens.filter(
    (token) => token.sub === sub && token.clientId === clientId,
  );
  expect(found.length).toBeGreaterThan(0);
  return found.at(-1)?.token;
}

function stored(sub: string) {
  return worker.query(
    `SELECT client, token FROM auth_apple_token WHERE subject = '${sub}'`,
  ) as { client: string; token: string }[];
}

async function remove(user: Client) {
  expect((await user.api("auth/delete", {})).status).toBe(200);
  expect((await user.api("auth/account")).status).toBe(401);
}

async function signedInWithGitHub() {
  const user = client();
  fake.as("github", { sub: String(7000 + ++people), login: "cuber" });
  expect(await webSignIn(user, "github")).toBe("ok");
  return user;
}

it("revokes the web flow's token with the Services ID when the account is deleted", async () => {
  const sub = "apple.revoke.web.delete";
  const user = client();
  fake.as("apple", { sub });
  expect(await webSignIn(user, "apple")).toBe("ok");
  const token = issued(sub, web);
  expect(stored(sub).map((row) => row.client)).toEqual([web]);
  await remove(user);
  expect(fake.revoked).toContainEqual({
    clientId: web,
    token,
    hint: "refresh_token",
  });
  expect(stored(sub)).toEqual([]);
});

it("revokes the web flow's token with the Services ID when Apple is unlinked", async () => {
  const sub = "apple.revoke.web.unlink";
  const user = await signedInWithGitHub();
  fake.as("apple", { sub });
  expect(await webSignIn(user, "apple", true)).toBe("linked");
  const token = issued(sub, web);
  expect((await user.api("auth/unlink", { provider: "apple" })).status).toBe(
    200,
  );
  expect(fake.revoked).toContainEqual({
    clientId: web,
    token,
    hint: "refresh_token",
  });
  expect(stored(sub)).toEqual([]);
});

it("revokes the app's token with the bundle ID when the account is deleted", async () => {
  const sub = "apple.revoke.native.delete";
  const user = client();
  const answer = await nativeApple(user, { sub });
  expect(answer.result).toBe("ok");
  user.remember(answer.token ?? "");
  const token = issued(sub, bundle);
  expect(stored(sub).map((row) => row.client)).toEqual([bundle]);
  await remove(user);
  expect(fake.revoked).toContainEqual({
    clientId: bundle,
    token,
    hint: "refresh_token",
  });
  expect(
    fake.revoked.some(
      (entry) => entry.clientId === web && entry.token === token,
    ),
  ).toBe(false);
});

it("revokes the app's token with the bundle ID when Apple is unlinked", async () => {
  const sub = "apple.revoke.native.unlink";
  const user = await signedInWithGitHub();
  expect((await nativeApple(user, { sub }, true)).result).toBe("linked");
  const token = issued(sub, bundle);
  expect((await user.api("auth/unlink", { provider: "apple" })).status).toBe(
    200,
  );
  expect(fake.revoked).toContainEqual({
    clientId: bundle,
    token,
    hint: "refresh_token",
  });
  expect(stored(sub)).toEqual([]);
});

it("refuses to unlink Apple when it is the last way in, and revokes nothing", async () => {
  const sub = "apple.revoke.last";
  const user = client();
  fake.as("apple", { sub });
  expect(await webSignIn(user, "apple")).toBe("ok");
  const before = fake.revoked.length;
  expect((await user.api("auth/unlink", { provider: "apple" })).status).toBe(
    409,
  );
  expect(fake.revoked.length).toBe(before);
  expect(stored(sub).length).toBe(1);
  await remove(user);
});

it("deletes the account even when Apple's revoke fails", async () => {
  const sub = "apple.revoke.broken";
  const user = client();
  fake.as("apple", { sub });
  expect(await webSignIn(user, "apple")).toBe("ok");
  const before = fake.revoked.length;
  fake.breakRevoke(true);
  try {
    await remove(user);
  } finally {
    fake.breakRevoke(false);
  }
  expect(fake.revoked.length).toBe(before);
  expect(stored(sub)).toEqual([]);
  expect(
    worker.query(
      `SELECT 1 FROM auth_identity WHERE provider = 'apple' AND subject = '${sub}'`,
    ),
  ).toEqual([]);
});

it("keeps the token sealed: not readable without the key, and bound to its row", async () => {
  const sub = "apple.revoke.sealed";
  const user = client();
  fake.as("apple", { sub });
  expect(await webSignIn(user, "apple")).toBe("ok");
  const token = issued(sub, web) ?? "";
  const [row] = stored(sub);
  expect(row?.token).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  expect(row?.token).not.toContain(token);
  const [, iv = "", sealed = ""] = (row?.token ?? "").split(".");
  const open = (key: Buffer, bound: string) => {
    const data = Buffer.from(sealed, "base64url");
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(iv, "base64url"),
    );
    decipher.setAAD(Buffer.from(bound));
    decipher.setAuthTag(data.subarray(-16));
    return Buffer.concat([
      decipher.update(data.subarray(0, -16)),
      decipher.final(),
    ]).toString();
  };
  expect(open(tokenKey, `${sub}\n${web}`)).toBe(token);
  expect(() => open(randomBytes(32), `${sub}\n${web}`)).toThrow();
  expect(() => open(tokenKey, `someone-else\n${web}`)).toThrow();
  await remove(user);
});
