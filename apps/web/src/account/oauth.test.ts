import { afterAll, beforeAll, expect, it } from "vitest";
import { appleTestKey, fakeProvider } from "../../server/fake-provider";
import { clientKeyOf, localWorker } from "../../server/local-fixture";

let worker: Awaited<ReturnType<typeof localWorker>>;
let fake: Awaited<ReturnType<typeof fakeProvider>>;
let devices = 0;
const device = () =>
  `00000000-0000-4000-8000-${String(++devices).padStart(12, "0")}`;

beforeAll(async () => {
  const apple = appleTestKey();
  fake = await fakeProvider({
    publicKey: apple.publicKey,
    teamId: "TEAM123456",
    keyId: "KEY1234567",
  });
  worker = await localWorker(0, true, {
    OAUTH_TEST_BASE: fake.origin,
    GOOGLE_CLIENT_ID: "google-id",
    GOOGLE_CLIENT_SECRET: "google-secret",
    GITHUB_CLIENT_ID: "github-id",
    GITHUB_CLIENT_SECRET: "github-secret",
    WCA_CLIENT_ID: "wca-id",
    WCA_CLIENT_SECRET: "wca-secret",
    APPLE_SERVICES_ID: "app.cubehaus.web",
    APPLE_TEAM_ID: "TEAM123456",
    APPLE_KEY_ID: "KEY1234567",
    APPLE_KEY: apple.key,
  });
});
afterAll(async () => {
  await worker?.close();
  await fake?.close();
});

/** One browser: its cookies, kept as a browser keeps them. */
function browser() {
  const jar = new Map<string, string>();
  function keep(response: Response) {
    for (const line of response.headers.getSetCookie()) {
      const [pair = ""] = line.split(";");
      const at = pair.indexOf("=");
      const name = pair.slice(0, at);
      const value = pair.slice(at + 1);
      if (!value || /Max-Age=0/.test(line)) jar.delete(name);
      else jar.set(name, value);
    }
    return response;
  }
  const header = () =>
    [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
  return {
    jar,
    async api(path: string, body?: object, init: RequestInit = {}) {
      return keep(
        await fetch(`${worker.origin}/api/${path}`, {
          redirect: "manual",
          ...(body && {
            method: "POST",
            body: JSON.stringify(body),
          }),
          ...init,
          headers: {
            ...(body && { "Content-Type": "application/json" }),
            Cookie: header(),
            ...(init.headers as Record<string, string>),
          },
        }),
      );
    },
    async raw(url: string, init: RequestInit = {}) {
      return keep(
        await fetch(url, {
          redirect: "manual",
          ...init,
          headers: { Cookie: header(), ...(init.headers as object) },
        }),
      );
    },
  };
}
type Browser = ReturnType<typeof browser>;

/** Starts a sign-in, lets the fake provider answer, and returns the callback request. */
async function toCallback(
  user: Browser,
  provider: string,
  options: { link?: boolean } = {},
) {
  const start = await user.api("auth/oauth", {
    provider,
    ...(options.link ? { link: true } : { device: device() }),
  });
  expect(start.status).toBe(200);
  const { url } = (await start.json()) as { url: string };
  const answer = await fetch(url, { redirect: "manual" });
  if (provider === "apple") {
    const page = await answer.text();
    const field = (name: string) =>
      new RegExp(`name="${name}" value=(?:"([^"]*)"|'([^']*)')`)
        .exec(page)
        ?.slice(1)
        .find((value) => value !== undefined) ?? "";
    const action = /action="([^"]+)"/.exec(page)?.[1] ?? "";
    const body = new URLSearchParams({
      code: field("code"),
      state: field("state"),
      ...(field("user") && { user: field("user") }),
    });
    return {
      url: action,
      init: {
        method: "POST",
        body: body.toString(),
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: "https://appleid.apple.com",
          "Sec-Fetch-Site": "cross-site",
        },
      } satisfies RequestInit,
    };
  }
  const location = answer.headers.get("location") ?? "";
  return {
    url: location,
    init: { headers: { "Sec-Fetch-Site": "cross-site" } } as RequestInit,
  };
}

function result(response: Response) {
  expect(response.status).toBe(303);
  return (response.headers.get("location") ?? "").replace(
    "/#/settings/account/oauth/",
    "",
  );
}

async function signIn(user: Browser, provider: string, link = false) {
  const { url, init } = await toCallback(user, provider, { link });
  return result(await user.raw(url, init));
}

async function account(user: Browser) {
  const response = await user.api("auth/account");
  expect(response.status).toBe(200);
  return (await response.json()) as {
    id: string;
    email: string | null;
    methods: {
      provider: string;
      email?: string | null;
      name?: string | null;
      wcaId?: string | null;
    }[];
  };
}

async function registered(email: string, password: string) {
  const key = await clientKeyOf(password, email);
  expect((await worker.request("auth/register", { email, key })).status).toBe(
    202,
  );
  expect(
    (
      await worker.request("auth/verify", {
        token: await worker.token("verify"),
        key,
      })
    ).status,
  ).toBe(200);
}

it("signs in with Google, comes back to the same account, and refuses forged, missing and replayed state", async () => {
  const user = browser();
  fake.as("google", {
    sub: "g-1",
    email: "first@example.invalid",
    email_verified: true,
    hd: "example.invalid",
  });
  const { url, init } = await toCallback(user, "google");
  expect(new URL(url).pathname).toBe("/api/auth/google/callback");
  expect(user.jar.get("__Host-cubehaus-oauth")).toMatch(/^[a-f0-9]{64}$/);
  const done = await user.raw(url, init);
  expect(result(done)).toBe("ok");
  expect(done.headers.getSetCookie().join("\n")).toContain("__Host-cubehaus=");
  const first = await account(user);
  expect(first.email).toBe("first@example.invalid");
  expect(first.methods).toEqual([
    {
      provider: "google",
      email: "first@example.invalid",
      name: null,
      wcaId: null,
    },
  ]);
  // The same answer again: the state was used once and is gone.
  expect(result(await user.raw(url, init))).toBe("failed");

  const again = browser();
  expect(await signIn(again, "google")).toBe("ok");
  expect((await account(again)).id).toBe(first.id);

  // A state no browser started, no state, and the right state from another browser.
  const stranger = browser();
  const forged = new URL(url);
  forged.searchParams.set("state", "a".repeat(64));
  expect(result(await stranger.raw(forged.toString()))).toBe("failed");
  forged.searchParams.delete("state");
  expect(result(await stranger.raw(forged.toString()))).toBe("failed");
  const victim = browser();
  const pending = await toCallback(victim, "google");
  expect(result(await stranger.raw(pending.url, pending.init))).toBe("failed");
  // A browser with a sign-in of its own under way cannot finish another's either.
  await toCallback(stranger, "google");
  expect(result(await stranger.raw(pending.url, pending.init))).toBe("failed");
  expect((await stranger.api("auth/account")).status).toBe(401);

  // A provider callback answered with GET where Apple posts, and the reverse.
  expect(
    (await user.raw(`${worker.origin}/api/auth/apple/callback`)).status,
  ).toBe(405);
  expect(
    (
      await user.raw(`${worker.origin}/api/auth/google/callback`, {
        method: "POST",
      })
    ).status,
  ).toBe(405);
});

it("refuses ID tokens that are tampered, for another client, with another nonce or expired", async () => {
  fake.as("google", {
    sub: "g-2",
    email: "second@example.invalid",
    email_verified: true,
    hd: "example.invalid",
  });
  for (const how of ["signature", "audience", "nonce", "expired"] as const) {
    const user = browser();
    const { url, init } = await toCallback(user, "google");
    fake.breakNextToken(how);
    expect(result(await user.raw(url, init))).toBe("failed");
    expect((await user.api("auth/account")).status).toBe(401);
  }
  // A code is good once at the provider too.
  const user = browser();
  const { url, init } = await toCallback(user, "google");
  expect(result(await user.raw(url, init))).toBe("ok");
});

it("asks before linking a provider to an account with the same email, and links once the person signs in there", async () => {
  const email = "linked-person@example.invalid";
  const password = "linking-password-1";
  await registered(email, password);
  const user = browser();
  fake.as("google", {
    sub: "g-3",
    email,
    email_verified: true,
    hd: "example.invalid",
  });
  expect(await signIn(user, "google")).toBe("confirm");
  expect((await user.api("auth/account")).status).toBe(401);
  const question = await user.api("auth/pending");
  expect(await question.json()).toEqual({ provider: "google", email });
  // Not anyone's browser: the question belongs to this one.
  expect((await browser().api("auth/pending")).status).toBe(404);

  const login = await user.api("auth/login", {
    email,
    key: await clientKeyOf(password, email),
    device: device(),
  });
  expect(login.status).toBe(200);
  expect(await login.json()).toEqual({ linked: "google" });
  const linked = await account(user);
  expect(linked.methods.map((method) => method.provider)).toEqual([
    "email",
    "google",
  ]);
  expect((await user.api("auth/pending")).status).toBe(404);

  const later = browser();
  expect(await signIn(later, "google")).toBe("ok");
  expect((await account(later)).id).toBe(linked.id);
});

it("drops the question when the person signs in to another account, and never trusts an unvouched email", async () => {
  const email = "two-accounts@example.invalid";
  const other = "someone-else@example.invalid";
  const password = "linking-password-2";
  await registered(email, password);
  await registered(other, password);
  const user = browser();
  fake.as("google", {
    sub: "g-4",
    email,
    email_verified: true,
    hd: "example.invalid",
  });
  expect(await signIn(user, "google")).toBe("confirm");
  const login = await user.api("auth/login", {
    email: other,
    key: await clientKeyOf(password, other),
    device: device(),
  });
  expect(await login.json()).toEqual({});
  expect(
    (await account(user)).methods.map((method) => method.provider),
  ).toEqual(["email"]);
  expect((await user.api("auth/pending")).status).toBe(404);

  // GitHub says the address is not verified, Google does not speak for an address
  // outside Gmail without hd: each gets an account of its own and the existing one is untouched.
  fake.as("github", { sub: "41", email, email_verified: false, login: "octo" });
  const viaGithub = browser();
  expect(await signIn(viaGithub, "github")).toBe("ok");
  const separate = await account(viaGithub);
  expect(separate.email).toBeNull();
  expect(separate.methods).toEqual([
    { provider: "github", email: null, name: "octo", wcaId: null },
  ]);
  fake.as("google", { sub: "g-5", email, email_verified: true });
  const viaGoogle = browser();
  expect(await signIn(viaGoogle, "google")).toBe("ok");
  expect((await account(viaGoogle)).email).toBeNull();
});

it("replaces a registration nobody verified when Apple vouches for the address", async () => {
  const email = "never-verified@example.invalid";
  expect(
    (
      await worker.request("auth/register", {
        email,
        key: await clientKeyOf("attackers-password", email),
      })
    ).status,
  ).toBe(202);
  await worker.token("verify");
  const user = browser();
  fake.as("apple", {
    sub: "apple.1",
    email,
    email_verified: true,
    name: "Ann",
  });
  expect(await signIn(user, "apple")).toBe("ok");
  const created = await account(user);
  expect(created.email).toBe(email);
  expect(created.methods).toEqual([
    { provider: "apple", email, name: "Ann", wcaId: null },
  ]);
  expect(
    (
      await worker.request("auth/login", {
        email,
        key: await clientKeyOf("attackers-password", email),
        device: device(),
      })
    ).status,
  ).toBe(401);
  // Apple gives the name only the first time; it is kept.
  fake.as("apple", { sub: "apple.1", email, email_verified: true });
  const again = browser();
  expect(await signIn(again, "apple")).toBe("ok");
  expect((await account(again)).methods[0]?.name).toBe("Ann");
});

it("links and unlinks from a signed-in account, never takes another account's identity, and keeps the last method", async () => {
  const user = browser();
  fake.as("wca", { sub: "9001", wcaId: "2015ABCD01", name: "Cuber" });
  expect(await signIn(user, "wca")).toBe("ok");
  const first = await account(user);
  expect(first.email).toBeNull();
  expect(first.methods).toEqual([
    { provider: "wca", email: null, name: "Cuber", wcaId: "2015ABCD01" },
  ]);
  expect((await user.api("auth/unlink", { provider: "wca" })).status).toBe(409);
  // An account without an email cannot add a password.
  expect(
    (
      await user.api("auth/password", {
        key: await clientKeyOf("a-new-password-1", "none"),
      })
    ).status,
  ).toBe(409);

  fake.as("github", {
    sub: "77",
    email: "gh@example.invalid",
    email_verified: true,
    login: "gh",
  });
  expect(await signIn(user, "github", true)).toBe("linked");
  expect(
    (await account(user)).methods.map((method) => method.provider),
  ).toEqual(["wca", "github"]);

  const other = browser();
  fake.as("google", {
    sub: "g-6",
    email: "other@example.invalid",
    email_verified: true,
    hd: "example.invalid",
  });
  expect(await signIn(other, "google")).toBe("ok");
  // The GitHub identity is the first account's: linking it elsewhere is refused.
  expect(await signIn(other, "github", true)).toBe("taken");
  expect(
    (await account(other)).methods.map((method) => method.provider),
  ).toEqual(["google"]);
  // Linking needs a session; a signed-out browser cannot start one.
  expect(
    (await browser().api("auth/oauth", { provider: "github", link: true }))
      .status,
  ).toBe(401);

  expect((await user.api("auth/unlink", { provider: "wca" })).status).toBe(200);
  expect(
    (await account(user)).methods.map((method) => method.provider),
  ).toEqual(["github"]);
  expect((await user.api("auth/unlink", { provider: "github" })).status).toBe(
    409,
  );

  // A Google account with a vouched Gmail address can add a password, and then drop Google.
  // The password itself is never accepted, only a key derived from it with the address.
  const otherEmail = "other@example.invalid";
  expect(
    (await other.api("auth/password", { password: "a-new-password-2" })).status,
  ).toBe(400);
  expect(
    (
      await other.api("auth/password", {
        key: await clientKeyOf("a-new-password-2", otherEmail),
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await other.api("auth/password", {
        key: await clientKeyOf("a-new-password-3", otherEmail),
      })
    ).status,
  ).toBe(409);
  expect((await other.api("auth/unlink", { provider: "google" })).status).toBe(
    200,
  );
  expect(
    (
      await worker.request("auth/login", {
        email: otherEmail,
        key: await clientKeyOf("a-new-password-2", otherEmail),
        device: device(),
      })
    ).status,
  ).toBe(200);
  expect((await other.api("auth/unlink", { provider: "email" })).status).toBe(
    409,
  );
});

it("serves the official records of the account's WCA ID and nothing without one", async () => {
  fake.person("2016WXYZ02", {
    person: { wca_id: "2016WXYZ02" },
    personal_records: {
      "333": { single: { best: 812 }, average: { best: 1003 } },
      "333fm": { single: { best: 27 }, average: { best: 3033 } },
      "<b>": { single: { best: 1 } },
    },
  });
  const user = browser();
  fake.as("wca", { sub: "9002", wcaId: "2016WXYZ02" });
  expect(await signIn(user, "wca")).toBe("ok");
  const response = await user.api("wca/records");
  expect(await response.json()).toEqual({
    wcaId: "2016WXYZ02",
    records: {
      "333": { single: 812, average: 1003 },
      "333fm": { single: 27, average: 3033 },
    },
  });
  const google = browser();
  fake.as("google", {
    sub: "g-7",
    email: "nowca@example.invalid",
    email_verified: true,
    hd: "example.invalid",
  });
  expect(await signIn(google, "google")).toBe("ok");
  expect(await (await google.api("wca/records")).json()).toEqual({
    wcaId: null,
    records: {},
  });
  expect((await browser().api("wca/records")).status).toBe(401);
});

it("refuses starts from another site, unknown providers and a cancelled consent", async () => {
  const user = browser();
  expect(
    (
      await user.api(
        "auth/oauth",
        { provider: "google", device: device() },
        {
          headers: { Origin: "https://evil.example.invalid" },
        },
      )
    ).status,
  ).toBe(403);
  expect(
    (await user.api("auth/oauth", { provider: "myspace", device: device() }))
      .status,
  ).toBe(400);
  expect(
    (await user.api("auth/oauth", { provider: "google", device: "x" })).status,
  ).toBe(400);
  fake.as("github", null);
  expect(await signIn(user, "github")).toBe("cancelled");
  // Apple's posted answer is small; a large body is refused before it is read in full.
  const large = await user.raw(`${worker.origin}/api/auth/apple/callback`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `state=${"a".repeat(64)}&code=${"x".repeat(40_000)}`,
  });
  expect(result(large)).toBe("failed");
});

it("deletes an account that signs in only through providers, with its identities, without a password", async () => {
  const user = browser();
  fake.as("github", { sub: "4242", login: "gone" });
  expect(await signIn(user, "github")).toBe("ok");
  const { id } = await account(user);
  const owned = `SELECT
    (SELECT count(*) FROM account WHERE id = '${id}') AS accounts,
    (SELECT count(*) FROM auth_identity WHERE account = '${id}') AS identities,
    (SELECT count(*) FROM auth_session WHERE account = '${id}') AS sessions`;
  expect(worker.query(owned)).toEqual([
    { accounts: 1, identities: 1, sessions: 1 },
  ]);
  expect((await user.api("auth/delete", {})).status).toBe(200);
  expect(worker.query(owned)).toEqual([
    { accounts: 0, identities: 0, sessions: 0 },
  ]);
  expect((await user.api("auth/account")).status).toBe(401);
});

it("names the sign-ins this server is set up for, and whether it can send email", async () => {
  const answer = await browser().api("auth/providers");
  expect(answer.status).toBe(200);
  expect(answer.headers.get("cache-control")).toBe("no-store");
  expect(await answer.json()).toEqual({
    providers: ["google", "apple", "github", "wca"],
    email: true,
  });
  expect((await browser().api("auth/providers", {})).status).toBe(405);
  // A server with no provider and no way to send mail says so, and starts none.
  const bare = await localWorker(0, false);
  try {
    const response = await fetch(`${bare.origin}/api/auth/providers`);
    expect(await response.json()).toEqual({ providers: [], email: false });
    const start = await fetch(`${bare.origin}/api/auth/oauth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "google", device: device() }),
    });
    expect(start.status).toBe(503);
  } finally {
    await bare.close();
  }
});

it("asks Google for openid, email and profile only, and keeps the name it gives", async () => {
  const user = browser();
  const start = await user.api("auth/oauth", {
    provider: "google",
    device: device(),
  });
  const { url } = (await start.json()) as { url: string };
  expect(new URL(url).searchParams.get("scope")).toBe("openid email profile");
  // An address Google does not speak for (no Gmail, no Workspace domain): the name is
  // what the account shows.
  fake.as("google", {
    sub: "g-named",
    email: "named@example.invalid",
    email_verified: true,
    name: "  Ada   Example ",
  });
  expect(await signIn(user, "google")).toBe("ok");
  const shown = await account(user);
  expect(shown.email).toBeNull();
  expect(shown.methods).toEqual([
    { provider: "google", email: null, name: "Ada Example", wcaId: null },
  ]);
});

type OwnProfile = {
  handle: string | null;
  photo: string | null;
  photoFrom: string | null;
  pictures: { from: string; id: string }[];
};
async function me(user: Browser) {
  const response = await user.api("social/me");
  expect(response.status).toBe(200);
  return ((await response.json()) as { profile: OwnProfile }).profile;
}
async function myPhoto(user: Browser, id?: string) {
  const response = await user.api(`social/myphoto${id ? `?id=${id}` : ""}`);
  return response.ok
    ? ((await response.json()) as { id: string; type: string; data: string })
    : null;
}
const publicPhoto = (id: string) =>
  fetch(`${worker.origin}/api/social/photo/${id}`);
/** These tests sign in more often than the hour's limit on starts from one address. */
const unlimited = () => worker.query("DELETE FROM auth_rate");
const copies = (account: string) =>
  worker.query(`SELECT provider, picture_type AS type,
    length(picture_data) AS size FROM auth_identity
    WHERE account = '${account}' AND picture_id IS NOT NULL ORDER BY provider`);

it("keeps a small copy of the picture a service shows, fetched once, and shows it to its owner only", async () => {
  unlimited();
  const user = browser();
  fake.as("github", { sub: "5101", login: "pic_owner", picture: "#3a6ea5" });
  expect(await signIn(user, "github")).toBe("ok");
  const { id } = await account(user);
  const first = await me(user);
  expect(first.photo).toMatch(/^[a-f0-9]{32}$/);
  expect(first.photoFrom).toBe("github");
  expect(first.pictures).toEqual([{ from: "github", id: first.photo }]);
  // Fetched at the first load after the sign-in, never again on the next loads.
  await me(user);
  expect(fake.pictureHits("github", "5101")).toBe(1);
  const photo = await myPhoto(user);
  expect(photo?.type).toBe("image/png");
  expect(photo?.data.startsWith("iVBORw0KGgo")).toBe(true);
  expect(copies(id)).toEqual([
    { provider: "github", type: "image/png", size: photo?.data.length },
  ]);
  // Never chosen, so nobody else sees it, even with the address.
  expect((await publicPhoto(first.photo ?? "")).status).toBe(404);
  // Another account cannot read it.
  const other = browser();
  fake.as("github", { sub: "5102", login: "other_one" });
  expect(await signIn(other, "github")).toBe("ok");
  expect(await myPhoto(other, first.photo ?? "")).toBeNull();
  expect((await me(other)).photo).toBeNull();
});

it("keeps nothing that is not a picture, too big, or not where the service said", async () => {
  unlimited();
  for (const [provider, sub, kind] of [
    ["google", "g-pic-html", "html"],
    ["github", "5201", "big"],
  ] as const) {
    const user = browser();
    fake.as(provider, {
      sub,
      email: `${sub}@gmail.com`,
      email_verified: true,
      name: "Pic Test",
      login: "pic_test",
      picture: kind,
    });
    expect(await signIn(user, provider)).toBe("ok");
    expect((await me(user)).photo).toBeNull();
    // Tried once: not again on every load.
    await me(user);
    expect(fake.pictureHits(provider, sub)).toBe(1);
  }
  // A JPEG by its bytes is kept as a JPEG, whatever the answer called it.
  const user = browser();
  fake.as("google", {
    sub: "g-pic-jpeg",
    email: "g-pic-jpeg@example.invalid",
    email_verified: true,
    picture: "jpeg",
  });
  expect(await signIn(user, "google")).toBe("ok");
  expect((await myPhoto(user))?.type).toBe("image/jpeg");
});

it("renews the copy at the next sign-in, and drops it when the service shows none", async () => {
  unlimited();
  const user = browser();
  fake.as("github", { sub: "5301", login: "renewed", picture: "#aa3344" });
  expect(await signIn(user, "github")).toBe("ok");
  const before = await me(user);
  fake.as("github", { sub: "5301", login: "renewed", picture: "#33aa44" });
  expect(await signIn(user, "github")).toBe("ok");
  const after = await me(user);
  expect(after.photo).toMatch(/^[a-f0-9]{32}$/);
  expect(after.photo).not.toBe(before.photo);
  expect((await myPhoto(user))?.data).not.toBe(
    (await myPhoto(user, before.photo ?? ""))?.data,
  );

  const wca = browser();
  fake.as("wca", { sub: "5302", name: "Wca Person", picture: "#202020" });
  expect(await signIn(wca, "wca")).toBe("ok");
  expect((await me(wca)).photoFrom).toBe("wca");
  // The person took their photo off the WCA's site: the copy goes at the next sign-in.
  fake.as("wca", { sub: "5302", name: "Wca Person" });
  expect(await signIn(wca, "wca")).toBe("ok");
  expect((await me(wca)).photo).toBeNull();
  const { id } = await account(wca);
  expect(copies(id)).toEqual([]);
});

it("finds the picture of a GitHub or WCA identity kept before pictures were, at the next load", async () => {
  unlimited();
  const user = browser();
  fake.as("github", { sub: "5401", login: "old_timer" });
  expect(await signIn(user, "github")).toBe("ok");
  fake.as("wca", { sub: "5402", wcaId: "2010OLDT01", name: "Old Timer" });
  expect(await signIn(user, "wca", true)).toBe("linked");
  const { id } = await account(user);
  // As a database migrated with this account in it: no address, never tried.
  worker.query(`UPDATE auth_identity SET picture = NULL, picture_id = NULL,
    picture_type = NULL, picture_data = NULL, picture_tried = 0 WHERE account = '${id}'`);
  fake.picture("github", "5401", "#445566");
  fake.picture("wca", "5402", "#665544");
  const wcaPerson = {
    person: {
      wca_id: "2010OLDT01",
      avatar: {
        url: `${fake.origin}/wca/avatar/5402-full`,
        thumb_url: `${fake.origin}/wca/avatar/5402`,
        is_default: false,
      },
    },
  };
  fake.person("2010OLDT01", {
    ...wcaPerson,
    competitionHistory: "results ".repeat(9_000),
  });
  const oversized = await me(user);
  expect(oversized.pictures.map((picture) => picture.from)).toEqual(["github"]);

  worker.query(`UPDATE auth_identity SET picture_tried = 0
    WHERE account = '${id}' AND provider = 'wca'`);
  fake.person("2010OLDT01", wcaPerson);
  const found = await me(user);
  expect(found.pictures.map((picture) => picture.from)).toEqual([
    "github",
    "wca",
  ]);
  // The service linked first is the one shown until another is chosen.
  expect(found.photoFrom).toBe("github");
});

it("shows the picture chosen, none, or an upload, and others see only a chosen one on a public profile", async () => {
  unlimited();
  const user = browser();
  fake.as("github", { sub: "5501", login: "chooser", picture: "#0a5f38" });
  expect(await signIn(user, "github")).toBe("ok");
  fake.as("google", {
    sub: "g-chooser",
    email: "chooser@example.invalid",
    email_verified: true,
    picture: "#5f0a38",
  });
  expect(await signIn(user, "google", true)).toBe("linked");
  const both = await me(user);
  expect(both.pictures.map((picture) => picture.from)).toEqual([
    "github",
    "google",
  ]);
  const google = both.pictures[1]?.id ?? "";
  const choose = async (choice: string) =>
    user.api("social/photo", { choose: choice });

  // Made public while GitHub's picture shows unchosen: it was on show, so it is the one.
  expect(
    (
      await user.api("social/profile", {
        handle: "chooser",
        accept: true,
        public: true,
      })
    ).status,
  ).toBe(200);
  const seen = async () =>
    (
      (await (await user.api("social/user?h=chooser")).json()) as {
        profile: { photo: string | null };
      }
    ).profile.photo;
  expect(await seen()).toBe(both.photo);

  expect((await choose("google")).status).toBe(200);
  expect((await me(user)).photoFrom).toBe("google");
  expect((await myPhoto(user))?.id).toBe(google);
  expect(await seen()).toBe(google);
  const served = await publicPhoto(google);
  expect(served.status).toBe(200);
  expect(served.headers.get("content-type")).toBe("image/png");
  expect(served.headers.get("x-content-type-options")).toBe("nosniff");

  expect((await choose("none")).status).toBe(200);
  expect((await me(user)).photo).toBeNull();
  expect(await seen()).toBeNull();
  expect((await publicPhoto(google)).status).toBe(404);
  // Only a picture there is can be chosen.
  for (const wrong of ["apple", "upload", "https://example.com/a.png", 3])
    expect((await choose(wrong as string)).status).toBe(400);

  // An upload is the picture from then on; removed, none (not a service's) shows.
  const webp = "UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=";
  expect(
    (await user.api("social/photo", { type: "image/webp", data: webp })).status,
  ).toBe(200);
  const uploaded = await me(user);
  expect(uploaded.photoFrom).toBe("upload");
  expect(uploaded.pictures.map((picture) => picture.from)).toEqual([
    "upload",
    "github",
    "google",
  ]);
  expect((await choose("github")).status).toBe(200);
  expect((await choose("upload")).status).toBe(200);
  expect(await seen()).toBe(uploaded.photo);
  expect((await user.api("social/photo", { remove: true })).status).toBe(200);
  expect((await me(user)).photo).toBeNull();
});

it("never shows others a service's picture that arrives at a profile already public", async () => {
  unlimited();
  const email = "public-first@example.invalid";
  const password = "public-first-pass-1";
  await registered(email, password);
  const user = browser();
  expect(
    (
      await user.api("auth/login", {
        email,
        key: await clientKeyOf(password, email),
        device: device(),
      })
    ).status,
  ).toBe(200);
  await user.api("social/profile", {
    handle: "public_first",
    accept: true,
    public: true,
  });
  fake.as("github", { sub: "5601", login: "public_first", picture: "#123456" });
  expect(await signIn(user, "github", true)).toBe("linked");
  const own = await me(user);
  expect(own.photoFrom).toBe("github");
  const seen = (await (
    await browser().api("social/user?h=public_first")
  ).json()) as { profile: { photo: string | null } };
  expect(seen.profile.photo).toBeNull();
  expect((await publicPhoto(own.photo ?? "")).status).toBe(404);
});

it("drops a service's picture with the service, and every copy with the account", async () => {
  unlimited();
  const user = browser();
  fake.as("github", { sub: "5701", login: "leaver", picture: "#777777" });
  expect(await signIn(user, "github")).toBe("ok");
  fake.as("google", {
    sub: "g-leaver",
    email: "leaver@example.invalid",
    email_verified: true,
    picture: "#999999",
  });
  expect(await signIn(user, "google", true)).toBe("linked");
  await me(user);
  const { id } = await account(user);
  expect(copies(id)).toHaveLength(2);
  expect((await user.api("auth/unlink", { provider: "github" })).status).toBe(
    200,
  );
  const left = await me(user);
  expect(left.photoFrom).toBe("google");
  expect(
    copies(id).map((row) => (row as { provider: string }).provider),
  ).toEqual(["google"]);
  expect((await user.api("auth/delete", {})).status).toBe(200);
  expect(
    worker.query(
      "SELECT count(*) AS n FROM auth_identity WHERE picture_data IS NOT NULL AND subject IN ('5701', 'g-leaver')",
    ),
  ).toEqual([{ n: 0 }]);
});

it("brings the picture of a service that waited to be linked", async () => {
  unlimited();
  const email = "waiting-picture@example.invalid";
  const password = "linking-password-3";
  await registered(email, password);
  const user = browser();
  fake.as("google", {
    sub: "g-waiting",
    email,
    email_verified: true,
    hd: "example.invalid",
    picture: "#2b2b80",
  });
  expect(await signIn(user, "google")).toBe("confirm");
  const login = await user.api("auth/login", {
    email,
    key: await clientKeyOf(password, email),
    device: device(),
  });
  expect(await login.json()).toEqual({ linked: "google" });
  expect((await me(user)).photoFrom).toBe("google");
});
