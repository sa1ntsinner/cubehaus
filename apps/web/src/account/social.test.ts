import { afterAll, beforeAll, expect, it } from "vitest";
import { barriers } from "../../../../packages/social/src/achievements";
import { socialStats } from "../../../../packages/social/src/compute";
import { clientKeyOf, localWorker } from "../../server/local-fixture";

let worker: Awaited<ReturnType<typeof localWorker>>;
const adminKey = "local-admin-key-0123456789abcdef-test";
const password = "social-test-password";

beforeAll(async () => {
  worker = await localWorker(0, true, { ADMIN_KEY: adminKey });
});
afterAll(async () => {
  await worker?.close();
});

async function person(name: string) {
  const email = `${name}@example.invalid`;
  const key = await clientKeyOf(password, email);
  await worker.request("auth/register", { email, key });
  await worker.request("auth/verify", {
    token: await worker.token("verify"),
    key,
  });
  const login = await worker.request("auth/login", {
    email,
    key,
    device: crypto.randomUUID(),
  });
  const cookie = login.headers.get("Set-Cookie")?.split(";")[0] ?? "";
  return {
    email,
    key,
    get: (path: string) => worker.request(`social/${path}`, undefined, cookie),
    post: (path: string, body: object) =>
      worker.request(`social/${path}`, body, cookie),
    auth: (path: string, body: object) =>
      worker.request(`auth/${path}`, body, cookie),
  };
}

const page = (handle: string) => fetch(`${worker.origin}/u/${handle}`);
const admin = (body: object, key = adminKey) =>
  fetch(`${worker.origin}/api/admin/profile`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(body),
  });

// A 1×1 WebP and the first bytes of a JPEG, as the device would send them.
const webp = "UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=";
const noon = (back: number) => Date.now() - back * 86_400_000;
const summary = socialStats({
  series: [
    {
      event: "333",
      kind: "time",
      values: Float64Array.from([12_340, 9_870, 11_000, 10_500, 10_900, 9_990]),
      startedAt: Float64Array.from([5, 4, 3, 2, 1, 0].map(noon)),
      session: new Float64Array(6),
    },
  ],
  trainer: { pll: 21, oll: 0 },
  now: Date.now(),
}).summary;

it("a profile is private until made public, and a private one is not there for anyone", async () => {
  const ann = await person("ann");
  const missing = await page("nobody_here");
  expect(missing.status).toBe(404);

  expect((await (await ann.get("me")).json()).profile).toMatchObject({
    handle: null,
    public: false,
    times: false,
    photo: null,
  });
  // The name and handle are checked: form, reserved words, the filter.
  for (const [body, error] of [
    [{ handle: "ab" }, "handle_form"],
    [{ handle: "admin" }, "handle_reserved"],
    [{ handle: "fuck_this" }, "handle_refused"],
    [{ name: "x".repeat(41) }, "name_form"],
    [{ name: "shit" }, "name_refused"],
  ] as const) {
    const answer = await ann.post("profile", body);
    expect([answer.status, (await answer.json()).error]).toEqual([400, error]);
  }
  // Going public needs a handle and the rule accepted.
  expect(
    (await (await ann.post("profile", { public: true })).json()).error,
  ).toBe("handle_needed");
  const saved = await ann.post("profile", {
    name: " Ann  Lee ",
    handle: "@Ann_Lee",
  });
  expect((await saved.json()).profile).toMatchObject({
    name: "Ann Lee",
    handle: "ann_lee",
    public: false,
  });
  expect(
    (await (await ann.post("profile", { public: true })).json()).error,
  ).toBe("terms_needed");
  // A summary is not kept for a private profile.
  expect((await ann.post("summary", { summary })).status).toBe(409);
  expect(
    (await ann.post("photo", { type: "image/webp", data: webp })).status,
  ).toBe(200);
  const mine = (await (await ann.get("me")).json()).profile;
  expect(mine.photo).toMatch(/^[a-f0-9]{32}$/);

  // Still private: the page, the photo and the profile answer exactly as a missing one.
  const hiddenPage = await page("ann_lee");
  expect(hiddenPage.status).toBe(404);
  expect(await hiddenPage.text()).toBe(await missing.text());
  const privateUser = await worker.request("social/user?h=ann_lee");
  const missingUser = await worker.request("social/user?h=nobody_here");
  expect([privateUser.status, await privateUser.text()]).toEqual([
    missingUser.status,
    await missingUser.text(),
  ]);
  expect((await worker.request(`social/photo/${mine.photo}`)).status).toBe(404);
  // The owner still reads their own photo.
  expect((await (await ann.get("myphoto")).json()).data).toBe(webp);

  // Public, times hidden.
  const open = await ann.post("profile", { public: true, accept: true });
  expect((await open.json()).profile).toMatchObject({
    public: true,
    accepted: true,
  });
  // Exercise the full set of timed barriers, including all three averages.
  const full = socialStats({
    series: Object.keys(barriers)
      .filter((event) => event !== "333fm")
      .map((event) => ({
        event,
        kind: "time",
        values: new Float64Array(100).fill(990),
        startedAt: Float64Array.from({ length: 100 }, (_, i) => noon(99 - i)),
        session: new Float64Array(100),
      })),
    trainer: { pll: 21, oll: 57 },
    now: Date.now(),
  }).summary;
  expect((await ann.post("summary", { summary: full })).status).toBe(200);
  expect((await ann.post("summary", { summary })).status).toBe(200);
  expect((await ann.post("summary", { summary: { v: 1 } })).status).toBe(400);
  const shown = await page("ann_lee");
  expect(shown.status).toBe(200);
  expect(shown.headers.get("content-type")).toContain("text/html");
  expect(shown.headers.get("cache-control")).toBe("public, max-age=60");
  const html = await shown.text();
  expect(html).toContain("<title>Ann Lee · cubehaus</title>");
  expect(html).toContain('property="og:title" content="Ann Lee"');
  expect(html).toContain("@ann_lee");
  expect(html).toContain("Full PLL");
  // No time, no barrier, no address and no way of signing in is on the page.
  expect(html).not.toContain("9.87");
  expect(html).not.toContain("sub-10");
  expect(html).not.toContain("example.invalid");
  expect(html).not.toMatch(/<script/i);
  const photo = await worker.request(`social/photo/${mine.photo}`);
  expect(photo.status).toBe(200);
  expect(photo.headers.get("content-type")).toBe("image/webp");
  expect(photo.headers.get("cache-control")).toBe("no-store");
  expect(photo.headers.get("x-content-type-options")).toBe("nosniff");
  expect(photo.headers.get("content-security-policy")).toBe(
    "default-src 'none'; sandbox",
  );
  const seen = await (await worker.request("social/user?h=ann_lee")).json();
  expect(seen.profile).toMatchObject({
    handle: "ann_lee",
    name: "Ann Lee",
    times: false,
  });
  expect(seen.profile.summary.bests).toEqual([]);
  expect(seen.profile.summary.pb).toBeNull();
  expect(JSON.stringify(seen)).not.toContain("example.invalid");
  expect(Object.keys(seen.profile).sort()).toEqual(
    ["handle", "name", "photo", "summary", "times", "wcaId"].sort(),
  );

  // With times shown the bests and barriers appear.
  await ann.post("profile", { times: true });
  const timed = await (await page("ann_lee")).text();
  expect(timed).toContain("9.87");
  expect(timed).toContain("sub-10");
  const russian = await fetch(`${worker.origin}/u/ann_lee`, {
    headers: { "Accept-Language": "ru-RU,ru;q=0.9" },
  });
  expect(await russian.text()).toContain("Весь PLL");

  // A photo that is not what it says, or too large, is refused.
  expect(
    (await ann.post("photo", { type: "image/jpeg", data: webp })).status,
  ).toBe(400);
  expect(
    (await ann.post("photo", { type: "image/svg+xml", data: webp })).status,
  ).toBe(400);
  expect(
    (
      await ann.post("photo", {
        type: "image/webp",
        data: btoa(`RIFF0000WEBP${"x".repeat(64_100)}`),
      })
    ).status,
  ).toBe(413);

  // Private again: gone at once, and what was published is not kept.
  await ann.post("profile", { public: false });
  expect((await page("ann_lee")).status).toBe(404);
  expect((await worker.request(`social/photo/${mine.photo}`)).status).toBe(404);
  expect(worker.query("SELECT summary FROM profile")).toEqual([
    { summary: null },
  ]);
  await ann.post("profile", { public: true });

  // The handle: changed once, then it rests; the old one is held for its owner.
  const bob = await person("bob");
  expect(
    (await (await bob.post("profile", { handle: "ann_lee" })).json()).error,
  ).toBe("handle_taken");
  expect((await ann.post("profile", { handle: "annlee" })).status).toBe(200);
  expect(
    (await (await ann.post("profile", { handle: "ann3" })).json()).error,
  ).toBe("handle_wait");
  expect(
    (await (await bob.post("profile", { handle: "ann_lee" })).json()).error,
  ).toBe("handle_taken");
  expect((await page("ann_lee")).status).toBe(404);
  expect((await page("annlee")).status).toBe(200);

  // Follow by exact handle; a private profile cannot be followed, nor oneself.
  await bob.post("profile", { handle: "bob", name: "Bob" });
  expect((await ann.post("follow", { handle: "bob" })).status).toBe(404);
  expect((await ann.post("follow", { handle: "annlee" })).status).toBe(404);
  await bob.post("profile", { public: true, accept: true, times: true });
  await bob.post("summary", { summary });
  expect((await ann.post("follow", { handle: "@Bob" })).status).toBe(200);
  const people = await (await ann.get("people")).json();
  expect(people.people).toHaveLength(1);
  expect(people.people[0]).toMatchObject({
    handle: "bob",
    name: "Bob",
    streak: summary.streak,
    last: summary.last,
  });
  expect(people.people[0].pb).toMatchObject({ e: "333" });
  // Nobody is told who follows them: nothing Bob can read names Ann.
  for (const path of ["me", "people", "export"])
    expect(JSON.stringify(await (await bob.get(path)).json())).not.toContain(
      "ann",
    );
  expect((await (await ann.auth("delete", {})).json()).error).toBeDefined();

  // Signed out, none of the account's own endpoints answer.
  for (const path of ["me", "people", "export", "myphoto"])
    expect((await worker.request(`social/${path}`)).status).toBe(401);
  expect(
    (await worker.request("social/follow", { handle: "bob" })).status,
  ).toBe(401);

  // Report, kept for the administrator; block: gone for the blocker, follow removed.
  expect(
    (await ann.post("report", { handle: "bob", reason: "nonsense" })).status,
  ).toBe(400);
  expect(
    (
      await ann.post("report", {
        handle: "bob",
        reason: "name",
        note: "Not a real name",
      })
    ).status,
  ).toBe(200);
  expect(
    worker.query("SELECT handle, reason, note FROM profile_report"),
  ).toEqual([{ handle: "bob", reason: "name", note: "Not a real name" }]);
  expect((await ann.post("block", { handle: "bob" })).status).toBe(200);
  const after = await (await ann.get("people")).json();
  expect(after).toEqual({ people: [], blocked: ["bob"] });
  expect((await ann.get("user?h=bob")).status).toBe(404);
  expect((await ann.post("follow", { handle: "bob" })).status).toBe(404);
  // The one blocked cannot follow the blocker either.
  expect((await bob.post("follow", { handle: "annlee" })).status).toBe(404);
  expect((await ann.post("unblock", { handle: "bob" })).status).toBe(200);
  expect((await ann.post("follow", { handle: "bob" })).status).toBe(200);

  // Download my data holds the profile, the photo, follows, blocks and reports made.
  const exported = await (await ann.get("export")).json();
  expect(exported.profile.handle).toBe("annlee");
  expect(exported.photo).toEqual({ type: "image/webp", data: webp });
  expect(
    exported.following.map((row: { handle: string }) => row.handle),
  ).toEqual(["bob"]);
  expect(exported.reports).toHaveLength(1);

  // The administrator: only with the key; hides a profile, removes a photo.
  expect((await admin({ action: "hide", handle: "bob" }, "wrong")).status).toBe(
    404,
  );
  expect((await admin({ action: "reports" })).status).toBe(200);
  expect((await admin({ action: "hide", handle: "bob" })).status).toBe(200);
  expect((await page("bob")).status).toBe(404);
  expect((await (await bob.get("me")).json()).profile.hidden).toBe(true);
  expect((await (await ann.get("people")).json()).people).toEqual([]);
  expect((await admin({ action: "show", handle: "bob" })).status).toBe(200);
  expect((await page("bob")).status).toBe(200);
  expect((await admin({ action: "photo", handle: "annlee" })).status).toBe(200);
  expect((await (await ann.get("me")).json()).profile.photo).toBeNull();

  // Deleting the account takes all of it.
  expect((await ann.auth("delete", { key: ann.key })).status).toBe(200);
  expect((await page("annlee")).status).toBe(404);
  expect(
    worker.query(`SELECT (SELECT count(*) FROM profile) AS profiles,
      (SELECT count(*) FROM profile_follow) AS follows,
      (SELECT count(*) FROM profile_block) AS blocks,
      (SELECT count(*) FROM profile_report) AS reports,
      (SELECT count(*) FROM profile_handle_hold) AS holds`),
  ).toEqual([{ profiles: 1, follows: 0, blocks: 0, reports: 0, holds: 0 }]);
}, 120_000);
