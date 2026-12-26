import { afterAll, beforeAll, expect, it } from "vitest";
import { clientKeyOf, localWorker } from "../../server/local-fixture";

let worker: Awaited<ReturnType<typeof localWorker>>;
const email = "account-test@example.invalid";
const password = "test-password-only";
const device = "b51affa0-83db-4f01-a4d7-dfaca24c1371";
const other = "901113d2-d866-4523-992c-dfd866effb9a";

beforeAll(async () => {
  worker = await localWorker();
});
afterAll(async () => {
  await worker?.close();
});

it("verifies email, exchanges ordered batches, resets credentials, revokes devices and deletes the account", async () => {
  const { request, token } = worker;
  const key = await clientKeyOf(password, email);
  const unverified = await clientKeyOf("unverified-password", email);
  // The password itself is never accepted, only the key derived from it.
  expect((await request("auth/register", { email, password })).status).toBe(
    400,
  );
  expect(
    (await request("auth/register", { email, key: unverified })).status,
  ).toBe(202);
  // The mail goes after the answer; the link in the log says the account exists.
  const verification = await token("verify");
  expect(
    (await request("auth/login", { email, key: unverified, device })).status,
  ).toBe(403);
  // The link names the address the key is derived with, and only for its own purpose.
  const linked = await request("auth/link", {
    purpose: "verify",
    token: verification,
  });
  expect(await linked.json()).toEqual({ email });
  for (const wrong of [
    { purpose: "reset", token: verification },
    { purpose: "verify", token: "0".repeat(64) },
  ])
    expect((await request("auth/link", wrong)).status).toBe(400);
  expect(
    (await request("auth/verify", { token: verification, key: "wrong" }))
      .status,
  ).toBe(400);
  expect(
    (await request("auth/verify", { token: verification, password })).status,
  ).toBe(400);
  expect(
    (await request("auth/verify", { token: verification, key })).status,
  ).toBe(200);
  expect(
    (await request("auth/verify", { token: verification, key })).status,
  ).toBe(400);
  expect(worker.query("SELECT scheme FROM account")).toEqual([{ scheme: 2 }]);
  // A known address answers exactly as an unknown one: a malformed key is refused for both.
  for (const address of [email, "unknown@example.invalid"]) {
    expect(
      (await request("auth/register", { email: address, key: `${key}A` }))
        .status,
    ).toBe(400);
    expect(
      (await request("auth/forgot", { email: `x${address}` })).status,
    ).toBe(202);
  }
  expect((await request("auth/register", { email, key })).status).toBe(202);
  // A wrong key and an unknown address get the same answer.
  const wrongKey = await request("auth/login", {
    email,
    key: await clientKeyOf("not-the-password", email),
    device,
  });
  const unknown = await request("auth/login", {
    email: "nobody@example.invalid",
    key,
    device,
  });
  expect([wrongKey.status, unknown.status]).toEqual([401, 401]);
  expect(await wrongKey.text()).toBe(await unknown.text());
  // The server normalizes the address as the client did when deriving.
  const response = await request("auth/login", {
    email: `  ${email.toUpperCase()} `,
    key,
    device,
  });
  expect(response.status).toBe(200);
  const cookie = response.headers.get("Set-Cookie");
  expect(cookie).toContain("HttpOnly; Secure; SameSite=Lax");
  const first = cookie?.split(";")[0];
  const second = (
    await request("auth/login", { email, key, device: other })
  ).headers
    .get("Set-Cookie")
    ?.split(";")[0];
  const loggedIn = await (
    await request("auth/account", undefined, first)
  ).json();
  expect(loggedIn.devices).toHaveLength(2);
  const [otherDevice] = loggedIn.devices.filter(
    (item: { current: boolean }) => !item.current,
  );
  // Each device's sync id, which its changes carry: the choice of sources names them by it.
  expect(
    loggedIn.devices.map((item: { device: string }) => item.device).sort(),
  ).toEqual([device, other].sort());
  expect(otherDevice.device).toBe(other);
  expect(
    (
      await request(
        "auth/rename",
        { id: otherDevice.id, name: "Other browser" },
        first,
      )
    ).status,
  ).toBe(200);

  // A name the person typed is theirs even when it reads like one the app gives: `PC`
  // typed on one device shows on every device, and the app's own correction of a name
  // (`auto`) never replaces it. The app may still correct a name nobody typed.
  const own = loggedIn.devices.find(
    (item: { current: boolean }) => item.current,
  );
  expect(own.named).toBe(false);
  await request("auth/rename", { id: own.id, name: "Mac", auto: true }, first);
  await request("auth/rename", { id: otherDevice.id, name: "PC" }, first);
  await request(
    "auth/rename",
    { id: otherDevice.id, name: "Windows PC · Chrome", auto: true },
    first,
  );
  const renamed = await (
    await request("auth/account", undefined, first)
  ).json();
  expect(
    renamed.devices
      .map((item: { name: string; named: boolean }) => [item.name, item.named])
      .sort(),
  ).toEqual([
    ["Mac", false],
    ["PC", true],
  ]);
  await request(
    "auth/rename",
    { id: otherDevice.id, name: "Other browser" },
    first,
  );

  const changes = [
    {
      table: "setting",
      key: ["progress.target.333"],
      stamp: `101:0:${device}`,
      fields: { value: "10000" },
    },
    {
      table: "setting",
      key: ["progress.target.333"],
      stamp: `101:1:${device}`,
      fields: { value: "9000" },
    },
  ];
  expect(
    (await request("sync/push", { changes: changes.toReversed() }, first))
      .status,
  ).toBe(400);
  expect(
    (await request("sync/push", { changes: changes.slice(0, 1) }, first))
      .status,
  ).toBe(200);
  expect((await request("sync/push", { changes }, first)).status).toBe(200);
  expect((await request("sync/push", { changes }, first)).status).toBe(200);
  // Another device's stamps are never taken from this session.
  const foreign = await request("sync/push", { changes }, second);
  expect(foreign.status).toBe(200);
  expect(await foreign.json()).toEqual({
    rejected: changes.map((change) => change.stamp),
  });
  const deviceSettings = [
    { ...changes[0], key: ["keymap.v1"] },
    {
      ...changes[0],
      key: ["settings.global"],
      fields: { value: '{"language":"en","startMode":"space"}' },
    },
  ];
  // A change the server cannot take is named back; the others in the batch are kept.
  const kept = {
    ...changes[0],
    key: ["progress.target.222"],
    stamp: `103:0:${device}`,
  };
  const mixed = [
    { ...deviceSettings[0], stamp: `102:0:${device}` },
    { ...deviceSettings[1], stamp: `102:1:${device}` },
    kept,
  ];
  const answer = await request("sync/push", { changes: mixed }, first);
  expect(answer.status).toBe(200);
  expect(await answer.json()).toEqual({
    rejected: [`102:0:${device}`, `102:1:${device}`],
  });
  for (const cursor of ["", "0x0", "1e0", "0.5", "-1"]) {
    const response = await request(
      `sync/pull?cursor=${encodeURIComponent(cursor)}`,
      undefined,
      second,
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_cursor" });
  }
  const read = async (cursor: number) => {
    const response = await request(
      `sync/pull?cursor=${cursor}`,
      undefined,
      second,
    );
    expect(response.headers.get("Content-Type")).toBe("application/gzip");
    if (!response.body) throw new Error("Expected sync body");
    return new Response(
      response.body.pipeThrough(new DecompressionStream("gzip")),
    ).json();
  };
  // A page is every batch that fits it, in order, so a long history is a few requests.
  const page = await read(0);
  expect(page).toMatchObject({
    changes: [...changes, kept],
    more: false,
  });
  expect(await read(page.cursor)).toEqual({
    account: loggedIn.id,
    cursor: page.cursor,
    more: false,
    changes: [],
  });
  expect(
    (await request("auth/revoke", { id: otherDevice.id }, first)).status,
  ).toBe(200);
  expect((await request("auth/account", undefined, second)).status).toBe(401);

  expect((await request("auth/forgot", { email })).status).toBe(202);
  const reset = await token("reset");
  expect(
    await (
      await request("auth/link", { purpose: "reset", token: reset })
    ).json(),
  ).toEqual({ email });
  const replacement = await clientKeyOf("replacement-password", email);
  expect(
    (await request("auth/reset", { token: reset, key: replacement })).status,
  ).toBe(200);
  expect((await request("auth/account", undefined, first)).status).toBe(401);
  expect((await request("auth/login", { email, key, device })).status).toBe(
    401,
  );
  const fresh = (
    await request("auth/login", { email, key: replacement, device })
  ).headers
    .get("Set-Cookie")
    ?.split(";")[0];
  const owned = `SELECT
    (SELECT count(*) FROM account) AS accounts,
    (SELECT count(*) FROM auth_session) AS sessions,
    (SELECT count(*) FROM auth_link) AS links,
    (SELECT count(*) FROM sync_batch) AS batches,
    (SELECT count(*) FROM sync_device) AS devices,
    (SELECT count(*) FROM sync_usage) AS usage`;
  expect(worker.query(owned)[0]).toMatchObject({ accounts: 1, batches: 3 });
  expect(
    (await request("auth/delete", { password: "replacement-password" }, fresh))
      .status,
  ).toBe(400);
  expect((await request("auth/delete", { key }, fresh)).status).toBe(401);
  expect(
    (await request("auth/delete", { key: replacement }, fresh)).status,
  ).toBe(200);
  // Everything the account held goes in the same request.
  expect(worker.query(owned)).toEqual([
    { accounts: 0, sessions: 0, links: 0, batches: 0, devices: 0, usage: 0 },
  ]);
  expect((await request("auth/account", undefined, fresh)).status).toBe(401);
  expect(
    (await request("auth/login", { email, key: replacement, device })).status,
  ).toBe(401);
});

it("turns away an account still on the old scheme until its password is reset", async () => {
  const { request, token } = worker;
  const address = "old-scheme@example.invalid";
  const key = await clientKeyOf(password, address);
  expect((await request("auth/register", { email: address, key })).status).toBe(
    202,
  );
  expect(
    (await request("auth/verify", { token: await token("verify"), key }))
      .status,
  ).toBe(200);
  worker.query(`UPDATE account SET scheme = 1 WHERE email = '${address}'`);
  // The same answer as a wrong password: nothing says the account exists.
  const refused = await request("auth/login", { email: address, key, device });
  expect(refused.status).toBe(401);
  expect(await refused.json()).toEqual({ error: "credentials" });
  expect((await request("auth/forgot", { email: address })).status).toBe(202);
  const replacement = await clientKeyOf("a-fresh-password", address);
  expect(
    (
      await request("auth/reset", {
        token: await token("reset"),
        key: replacement,
      })
    ).status,
  ).toBe(200);
  expect(
    (await request("auth/login", { email: address, key: replacement, device }))
      .status,
  ).toBe(200);
});

it("writes each mail in the language of the request, and in English when it makes no sense", async () => {
  const { request, token, letter } = worker;
  const link = async (purpose: "verify" | "reset") => {
    const text = await letter(await token(purpose));
    return text.replace(/\S+#token=\S+/, "LINK");
  };
  const russian =
    "Откройте ссылку, чтобы подтвердить почту. Она действует 24 часа.\n\nLINK\n\nЕсли вы не создавали аккаунт, ничего делать не нужно.";
  const english =
    "Open the link to verify your email. It works for 24 hours.\n\nLINK\n\nIf you did not create an account, you can ignore this message.";
  const address = "language@example.invalid";
  const key = await clientKeyOf(password, address);
  const mail = async (endpoint: string, more: object) =>
    expect(
      (await request(`auth/${endpoint}`, { email: address, ...more })).status,
    ).toBe(202);
  await mail("register", { key, language: "ru" });
  expect(await link("verify")).toBe(russian);
  await mail("resend", { language: "en" });
  expect(await link("verify")).toBe(english);
  await mail("resend", { language: "ru\r\nBcc: x@example.invalid" });
  expect(await link("verify")).toBe(english);
  await mail("resend", { language: { ru: true } });
  const last = await token("verify");
  expect(await letter(last)).toContain("Open the link to verify your email.");
  expect((await request("auth/verify", { token: last, key })).status).toBe(200);
  await mail("forgot", { language: "ru" });
  expect(await link("reset")).toBe(
    "Откройте ссылку, чтобы задать новый пароль. Она действует 30 минут.\n\nLINK\n\nЕсли вы этого не просили, пароль останется прежним.",
  );
}, 60_000);

it("rejects cross-origin requests and rate limits repeated authentication attempts", async () => {
  const response = await fetch(`${worker.origin}/api/auth/register`, {
    method: "POST",
    headers: { Origin: "https://example.invalid" },
  });
  expect(response.status).toBe(403);
  const data = {
    email: "limited@example.invalid",
    key: await clientKeyOf(password, "limited@example.invalid"),
    device,
  };
  for (let i = 0; i < 8; i++)
    expect((await worker.request("auth/login", data)).status).toBe(401);
  expect((await worker.request("auth/login", data)).status).toBe(429);
});

it("limits how often one account pushes", async () => {
  const { request, token } = worker;
  const address = "pusher@example.invalid";
  const key = await clientKeyOf(password, address);
  expect((await request("auth/register", { email: address, key })).status).toBe(
    202,
  );
  expect(
    (
      await request("auth/verify", {
        token: await token("verify"),
        key,
      })
    ).status,
  ).toBe(200);
  const cookie = (
    await request("auth/login", { email: address, key, device })
  ).headers
    .get("Set-Cookie")
    ?.split(";")[0];
  const statuses: number[] = [];
  for (let i = 0; i < 121; i++) {
    const change = {
      table: "setting",
      key: ["progress.target.333"],
      stamp: `${200 + i}:0:${device}`,
      fields: { value: String(i) },
    };
    statuses.push(
      (await request("sync/push", { changes: [change] }, cookie)).status,
    );
  }
  expect(statuses.slice(0, 120).every((status) => status === 200)).toBe(true);
  expect(statuses[120]).toBe(429);
});

it("reports unavailable email when the Worker has no sender", async () => {
  const production = await localWorker(0, false);
  try {
    for (const endpoint of ["register", "resend", "forgot"]) {
      const response = await production.request(`auth/${endpoint}`, {
        email,
        key: await clientKeyOf(password, email),
      });
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "email_unavailable" });
    }
  } finally {
    await production.close();
  }
});

it("the hourly Worker deletes expired rooms and keeps active ones", async () => {
  worker.query(`INSERT INTO solve_room(id, expires, state) VALUES
    ('expired', ${Date.now() - 1}, '{}'),
    ('active', ${Date.now() + 86400000}, '{}')`);
  const result = await fetch(
    `${worker.origin}/cdn-cgi/local/scheduled?cron=17+*+*+*+*`,
  );
  expect(result.status).toBe(200);
  expect(worker.query("SELECT id FROM solve_room ORDER BY id")).toEqual([
    { id: "active" },
  ]);
}, 60000);
