import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { appleTestKey, fakeProvider } from "../../server/fake-provider";
import { clientKeyOf, localWorker } from "../../server/local-fixture";
import { softAuthenticator } from "../../server/test-authenticator";

let worker: Awaited<ReturnType<typeof localWorker>>;
let fake: Awaited<ReturnType<typeof fakeProvider>>;
let devices = 0;
const device = () =>
  `00000000-0000-4000-8000-${String(++devices).padStart(12, "0")}`;
const site = {
  origin: "https://passkeys.example.test",
  rpId: "passkeys.example.test",
};
const hex = (value: string) => createHash("sha256").update(value).digest("hex");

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
    APPLE_SERVICES_ID: "app.cubehaus.web",
    APPLE_TEAM_ID: "TEAM123456",
    APPLE_KEY_ID: "KEY1234567",
    APPLE_KEY: apple.key,
    WEBAUTHN_ORIGIN: site.origin,
  });
});
afterAll(async () => {
  await worker?.close();
  await fake?.close();
});

/** The app's native code: no Origin, a bearer token once it has one. */
function app() {
  let token = "";
  let pending = "";
  return {
    get token() {
      return token;
    },
    remember(value: string) {
      token = value;
    },
    hold(verifier: string) {
      pending = verifier;
    },
    async api(
      path: string,
      body?: object,
      headers: Record<string, string> = {},
    ) {
      return fetch(`${worker.origin}/api/${path}`, {
        ...(body && { method: "POST", body: JSON.stringify(body) }),
        headers: {
          ...(body && { "Content-Type": "application/json" }),
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(pending && { "X-Cubehaus-Pending": pending }),
          ...headers,
        },
      });
    },
  };
}

/** A browser with its cookies. */
function browser() {
  const jar = new Map<string, string>();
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
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  return {
    jar,
    async get(url: string, headers: Record<string, string> = {}) {
      return keep(
        await fetch(url, {
          redirect: "manual",
          headers: { Cookie: cookie(), ...headers },
        }),
      );
    },
    async api(path: string, body?: object) {
      return keep(
        await fetch(`${worker.origin}/api/${path}`, {
          redirect: "manual",
          ...(body && { method: "POST", body: JSON.stringify(body) }),
          headers: {
            ...(body && { "Content-Type": "application/json" }),
            Origin: worker.origin,
            Cookie: cookie(),
          },
        }),
      );
    },
  };
}

/** The app opens the system browser, the provider answers, the browser comes back. */
async function browserSignIn(
  user: ReturnType<typeof app>,
  provider: string,
  options: { link?: boolean } = {},
) {
  const verifier = randomBytes(32).toString("hex");
  const start = await user.api("auth/native", {
    provider,
    challenge: hex(verifier),
    name: "iPhone",
    ...(options.link ? { link: true } : { device: device() }),
  });
  expect(start.status).toBe(200);
  const { url } = (await start.json()) as { url: string };
  const sheet = browser();
  const hop = await sheet.get(url);
  expect(hop.status).toBe(303);
  expect(sheet.jar.get("__Host-cubehaus-oauth")).toMatch(/^[a-f0-9]{64}$/);
  const location = hop.headers.get("location") ?? "";
  if (provider === "passkey") return { verifier, sheet, location, url };
  const answer = await fetch(location, { redirect: "manual" });
  const back = await sheet.get(answer.headers.get("location") ?? "", {
    "Sec-Fetch-Site": "cross-site",
  });
  expect(back.status).toBe(303);
  const returned = new URL(back.headers.get("location") ?? "");
  expect(returned.protocol).toBe("cubehaus:");
  expect(returned.host).toBe("auth");
  return {
    verifier,
    sheet,
    url,
    result: returned.searchParams.get("result"),
    code: returned.searchParams.get("code") ?? "",
  };
}

it("hands a provider sign-in to the app once, only with the app's secret, before it expires", async () => {
  fake.as("github", { sub: "4001", login: "native-user" });
  const user = app();
  // A wrong secret spends the code: the right one cannot use it afterwards.
  const stolen = await browserSignIn(user, "github");
  expect(stolen.result).toBe("ok");
  expect(
    (
      await user.api("auth/handoff", {
        code: stolen.code,
        verifier: randomBytes(32).toString("hex"),
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await user.api("auth/handoff", {
        code: stolen.code,
        verifier: stolen.verifier,
      })
    ).status,
  ).toBe(400);
  // The hop address opens once.
  const again = await browser().get(stolen.url);
  expect(
    new URL(again.headers.get("location") ?? "").searchParams.get("result"),
  ).toBe("failed");

  const signed = await browserSignIn(user, "github");
  const exchange = await user.api("auth/handoff", {
    code: signed.code,
    verifier: signed.verifier,
  });
  expect(exchange.status).toBe(200);
  expect(exchange.headers.get("set-cookie")).toBeNull();
  const { token } = (await exchange.json()) as { token: string };
  expect(token).toMatch(/^[a-f0-9]{64}$/);
  user.remember(token);
  const account = (await (await user.api("auth/account")).json()) as {
    devices: { name: string; current: boolean }[];
    methods: { provider: string }[];
  };
  expect(account.methods.map((m) => m.provider)).toEqual(["github"]);
  expect(account.devices.find((d) => d.current)?.name).toBe("iPhone");
  // Replayed: gone.
  expect(
    (
      await user.api("auth/handoff", {
        code: signed.code,
        verifier: signed.verifier,
      })
    ).status,
  ).toBe(400);
  // Expired: gone.
  const late = await browserSignIn(app(), "github");
  worker.query("UPDATE auth_handoff SET expires = 0");
  expect(
    (
      await app().api("auth/handoff", {
        code: late.code,
        verifier: late.verifier,
      })
    ).status,
  ).toBe(400);
  // Tokens are kept hashed.
  expect(
    worker.query(
      `SELECT count(*) AS n FROM auth_session WHERE token = '${token}'`,
    )[0]?.n,
  ).toBe(0);
});

it("keeps browsers out of the app's endpoints", async () => {
  const page = browser();
  for (const path of ["auth/native", "auth/handoff", "auth/apple/native"])
    expect((await page.api(path, { provider: "github" })).status).toBe(403);
});

it("signs in with Apple's native sheet for the app's bundle ID and the nonce's hash only", async () => {
  const user = app();
  const nonce = randomBytes(32).toString("base64url");
  const person = {
    sub: "apple-native-1",
    email: "native@privaterelay.example.invalid",
    email_verified: true,
  };
  const body = (token: string, raw = nonce) => ({
    token,
    nonce: raw,
    device: device(),
    name: "iPad",
  });
  for (const [token, raw] of [
    [fake.nativeAppleToken(person, hex(nonce), "app.cubehaus.web"), nonce],
    [fake.nativeAppleToken(person, nonce, "app.cubehaus.mobile"), nonce],
    [
      fake.nativeAppleToken(person, hex(nonce), "app.cubehaus.mobile"),
      randomBytes(32).toString("base64url"),
    ],
  ] as const)
    expect((await user.api("auth/apple/native", body(token, raw))).status).toBe(
      400,
    );
  const ok = await user.api(
    "auth/apple/native",
    body(fake.nativeAppleToken(person, hex(nonce), "app.cubehaus.mobile")),
  );
  expect(ok.status).toBe(200);
  const answer = (await ok.json()) as { result: string; token: string };
  expect(answer.result).toBe("ok");
  user.remember(answer.token);
  const account = (await (await user.api("auth/account")).json()) as {
    email: string;
    methods: { provider: string }[];
  };
  expect(account.email).toBe(person.email);
  expect(account.methods.map((m) => m.provider)).toEqual(["apple"]);
});

it("asks before linking a provider to an existing account, and links once the app signs in there", async () => {
  const email = "native-confirm@example.invalid";
  const password = "native-confirm-password";
  expect(
    (
      await worker.request("auth/register", {
        email,
        key: await clientKeyOf(password, email),
      })
    ).status,
  ).toBe(202);
  expect(
    (
      await worker.request("auth/verify", {
        token: await worker.token("verify"),
        key: await clientKeyOf(password, email),
      })
    ).status,
  ).toBe(200);
  fake.as("github", {
    sub: "4002",
    login: "confirm",
    email,
    email_verified: true,
  });
  const user = app();
  const asked = await browserSignIn(user, "github");
  expect(asked.result).toBe("confirm");
  expect(asked.code).toBe("");
  user.hold(asked.verifier);
  const question = await user.api("auth/pending");
  expect(await question.json()).toEqual({ provider: "github", email });
  const login = await user.api("auth/login", {
    email,
    key: await clientKeyOf(password, email),
    device: device(),
    native: true,
  });
  expect(login.status).toBe(200);
  const body = (await login.json()) as { token: string; linked: string };
  expect(body.linked).toBe("github");
  user.remember(body.token);
  const account = (await (await user.api("auth/account")).json()) as {
    methods: { provider: string }[];
  };
  expect(account.methods.map((m) => m.provider)).toEqual(["email", "github"]);
});

it("adds a passkey only to the signed-in account, signs in with it, and keeps the last way in", async () => {
  fake.as("github", { sub: "4003", login: "passkey-user" });
  // A browser signed in through GitHub (the web flow).
  const owner = browser();
  const start = await owner.api("auth/oauth", {
    provider: "github",
    device: device(),
  });
  const { url } = (await start.json()) as { url: string };
  const answer = await fetch(url, { redirect: "manual" });
  const done = await owner.get(answer.headers.get("location") ?? "", {
    "Sec-Fetch-Site": "cross-site",
  });
  expect(done.headers.get("location")).toBe("/#/settings/account/oauth/ok");
  const key = await softAuthenticator(site);

  // Signed out, nothing is added.
  expect(
    (await browser().api("auth/passkey/options", { purpose: "register" }))
      .status,
  ).toBe(401);

  const options = (await (
    await owner.api("auth/passkey/options", { purpose: "register" })
  ).json()) as { challenge: string; user: { id: string }; rp: { id: string } };
  expect(options.rp.id).toBe(site.rpId);
  const made = await key.create(options);
  // Another signed-in browser cannot use this browser's challenge.
  fake.as("github", { sub: "4004", login: "intruder" });
  const intruder = browser();
  const other = (await (
    await intruder.api("auth/oauth", { provider: "github", device: device() })
  ).json()) as { url: string };
  const otherAnswer = await fetch(other.url, { redirect: "manual" });
  await intruder.get(otherAnswer.headers.get("location") ?? "", {
    "Sec-Fetch-Site": "cross-site",
  });
  expect((await intruder.api("auth/passkey/register", made)).status).toBe(400);
  // That attempt spent the challenge; the owner asks again.
  const fresh = (await (
    await owner.api("auth/passkey/options", { purpose: "register" })
  ).json()) as { challenge: string; user: { id: string } };
  // Made on another site: refused.
  expect(
    (
      await owner.api(
        "auth/passkey/register",
        await key.create(fresh, "https://evil.example.test"),
      )
    ).status,
  ).toBe(400);
  const good = (await (
    await owner.api("auth/passkey/options", { purpose: "register" })
  ).json()) as { challenge: string; user: { id: string } };
  expect(
    (await owner.api("auth/passkey/register", await key.create(good))).status,
  ).toBe(200);
  const methods = (await (await owner.api("auth/account")).json()) as {
    methods: { provider: string; id?: string }[];
  };
  expect(methods.methods.map((m) => m.provider)).toEqual(["github", "passkey"]);

  // Sign in with it in a new browser.
  const visitor = browser();
  const login = (await (
    await visitor.api("auth/passkey/options", { purpose: "login" })
  ).json()) as { challenge: string; rpId: string };
  expect(login.rpId).toBe(site.rpId);
  const assertion = await key.get(login);
  const signedIn = await visitor.api("auth/passkey/login", {
    ...assertion,
    device: device(),
  });
  expect(signedIn.status).toBe(200);
  expect(visitor.jar.get("__Host-cubehaus")).toMatch(/^[a-f0-9]{64}$/);
  // The same assertion again: its challenge is spent.
  expect(
    (
      await visitor.api("auth/passkey/login", {
        ...assertion,
        device: device(),
      })
    ).status,
  ).toBe(401);
  // An old counter with a fresh challenge: a copied authenticator.
  const replay = (await (
    await visitor.api("auth/passkey/options", { purpose: "login" })
  ).json()) as { challenge: string };
  expect(
    (
      await visitor.api("auth/passkey/login", {
        ...(await key.get(replay, { counter: 1 })),
        device: device(),
      })
    ).status,
  ).toBe(401);

  // The passkey counts as a way in: GitHub can go, then the passkey cannot.
  expect((await owner.api("auth/unlink", { provider: "github" })).status).toBe(
    200,
  );
  const id = methods.methods.find((m) => m.provider === "passkey")?.id;
  expect((await owner.api("auth/passkey/remove", { id })).status).toBe(409);
  // Another account cannot remove it.
  expect((await intruder.api("auth/passkey/remove", { id })).status).toBe(409);
});

it("hands a passkey sign-in in the app's browser sheet to the app", async () => {
  fake.as("github", { sub: "4005", login: "sheet-user" });
  const owner = browser();
  const start = (await (
    await owner.api("auth/oauth", { provider: "github", device: device() })
  ).json()) as { url: string };
  const answer = await fetch(start.url, { redirect: "manual" });
  await owner.get(answer.headers.get("location") ?? "", {
    "Sec-Fetch-Site": "cross-site",
  });
  const key = await softAuthenticator(site);
  const options = (await (
    await owner.api("auth/passkey/options", { purpose: "register" })
  ).json()) as { challenge: string; user: { id: string } };
  expect(
    (await owner.api("auth/passkey/register", await key.create(options)))
      .status,
  ).toBe(200);

  const user = app();
  const opened = await browserSignIn(user, "passkey");
  expect(opened.location).toBe("/#/settings/account/passkey");
  const sheet = opened.sheet;
  const login = (await (
    await sheet.api("auth/passkey/options", { purpose: "login" })
  ).json()) as { challenge: string };
  const done = await sheet.api("auth/passkey/login", {
    ...(await key.get(login)),
    handoff: true,
  });
  expect(done.status).toBe(200);
  // The browser gets no session; the app does.
  expect(sheet.jar.has("__Host-cubehaus")).toBe(false);
  const back = new URL(((await done.json()) as { url: string }).url);
  expect(back.protocol).toBe("cubehaus:");
  const exchange = await user.api("auth/handoff", {
    code: back.searchParams.get("code"),
    verifier: opened.verifier,
  });
  expect(exchange.status).toBe(200);
});
