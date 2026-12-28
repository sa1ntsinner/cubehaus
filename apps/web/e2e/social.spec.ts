// The profile from end to end against the local worker: a name, a handle and a cropped
// photo, the public switch behind the rules, the page others open, and following,
// reporting and blocking another person by their handle.
import type { Page } from "@playwright/test";
import { clientKeyOf, localWorker } from "../server/local-fixture";
import { expect, test } from "./fixtures";

const password = "browser-test-password";

/** A picture as a phone's camera would give it: large, taller than wide. */
function picture(page: Page) {
  return page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 1200;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    context.fillStyle = "#7755aa";
    context.fillRect(0, 0, 900, 1200);
    context.fillStyle = "#ddccaa";
    context.fillRect(300, 300, 300, 300);
    const blob = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, "image/jpeg", 0.9),
    );
    if (!blob) throw new Error("no picture");
    let text = "";
    for (const byte of new Uint8Array(await blob.arrayBuffer()))
      text += String.fromCharCode(byte);
    return btoa(text);
  });
}

test("a malformed profile link shows the missing profile screen", async ({
  page,
}) => {
  await page.goto("/?state=session&lang=en#/u/%");
  await expect(page.locator('[data-part="profile-missing"]')).toHaveText(
    "No such profile",
  );
  await page.locator('[data-screen="profile"] [data-back]').click();
  await expect(page).toHaveURL(/#\/people$/);
});

test("signed out, the profile is found by its name, and reloaded it keeps its way back", async ({
  page,
}) => {
  await page.goto("/?state=session&lang=en");
  await page.locator('[data-place="settings"]').click();
  await page.locator('[data-section="data"]').click();
  await expect(page.locator('[data-action="profile"]')).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+KeyK");
  await page.locator('[data-part="palette-query"]').fill("prof");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/profile$/);
  const back = page.locator('[data-screen="profile"] [data-back]');
  await expect(back).toHaveAttribute("href", "#/");

  await page.reload();
  await expect(back).toHaveAttribute("href", "#/");
  await back.click();
  await expect(page.locator('[data-screen="profile"]')).toHaveCount(0);
  await expect(page.locator("main[data-timer-surface]")).toBeVisible();
  await page.goForward();
  await expect(back).toHaveAttribute("href", "#/");
});

test("a profile goes public, is followed, reported and blocked, and goes private again", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const worker = await localWorker(Number(new URL(baseURL ?? "").port) + 2);
  const account = async (name: string) => {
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
      post: (path: string, body: object) =>
        worker.request(`social/${path}`, body, cookie),
    };
  };
  try {
    const ann = await account("ann");
    const bob = await account("bob");
    await bob.post("profile", { name: "Bob Stone", handle: "bob_stone" });
    await bob.post("profile", { public: true, accept: true, times: true });

    // Signed out, the profile still stands: the streak and achievements are local.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/profile");
    await expect(page.locator('[data-part="profile-slots"]')).toBeVisible();

    await page.goto("/#/settings/account");
    await page.locator('input[name="email"]').fill(ann.email);
    await page.locator('input[name="password"]').fill(password);
    await page.locator('[data-part="account-submit"]').click();
    await expect(page.locator('[data-sync="synced"]')).toHaveCount(1, {
      timeout: 30_000,
    });
    await page
      .locator('[data-setting="profile"] [data-action="profile"]')
      .click();
    await expect(page).toHaveURL(/#\/profile$/);

    await page.goto("/#/profile/edit");
    await page.locator('input[name="name"]').fill("Ann Lee");
    await page.locator('input[name="handle"]').fill("ann_lee");
    await page.locator('[data-part="account-submit"]').click();
    await expect(page.getByText("Saved")).toBeVisible();

    // The photo: chosen, moved and zoomed in the square, then stored small.
    await page.locator('[data-action="photo-choose"] input').setInputFiles({
      name: "photo.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from(await picture(page), "base64"),
    });
    await expect(
      page.locator('[data-part="photo-crop-stage"][data-ready]'),
    ).toBeVisible();
    await page.locator('[data-part="photo-crop-zoom"]').fill("200");
    await page.locator('[data-action="photo-use"]').click();
    await expect(page.locator('[data-part="photo-crop"]')).toHaveCount(0);
    await expect(page.locator('[data-action="photo-remove"]')).toBeVisible();

    // Private until the rules are accepted: the page is the one a missing handle gets.
    const missing = await page.request.get("/u/nobody_here");
    const hidden = await page.request.get("/u/ann_lee");
    expect(hidden.status()).toBe(404);
    expect(await hidden.text()).toBe(await missing.text());

    await page.locator("#profile-public").click();
    await expect(page.locator("#profile-public")).toHaveAttribute(
      "aria-checked",
      "false",
    );
    // The rules are a page of their own. Reading them loses nothing: its way back, and
    // the browser's, return to the open question with what was typed and the switch off.
    await page.locator('input[name="name"]').fill("Ann B. Lee");
    const rules = page.locator(
      '[data-part="profile-ask"] a[href^="terms.html"]',
    );
    for (const back of ["link", "history"] as const) {
      await rules.click();
      await expect(page).toHaveURL(/\/terms(\.html)?#from-profile$/);
      await expect(page.locator("h1")).toHaveText("Rules");
      const way = page.locator("#from-profile");
      await expect(way).toBeVisible();
      await expect(page.locator("header .name").first()).toBeHidden();
      if (back === "link") await way.click();
      else await page.goBack();
      await expect(page).toHaveURL(/#\/profile\/edit$/);
      await expect(page.locator('[data-part="profile-ask"]')).toBeVisible();
      await expect(page.locator('input[name="name"]')).toHaveValue(
        "Ann B. Lee",
      );
      await expect(page.locator("#profile-public")).toHaveAttribute(
        "aria-checked",
        "false",
      );
    }
    await page.locator('input[name="name"]').fill("Ann Lee");
    const preview = page.locator('[data-part="profile-ask"] details');
    await preview.getByText("Preview as a visitor").click();
    await expect(preview.locator('[data-part="profile-view"] h1')).toHaveText(
      "Ann Lee",
    );
    expect((await page.request.get("/u/ann_lee")).status()).toBe(404);
    await page.locator('[data-action="profile-make-public"]').click();
    await expect(page.locator("#profile-public")).toHaveAttribute(
      "aria-checked",
      "true",
    );
    const shown = await page.request.get("/u/ann_lee");
    expect(shown.status()).toBe(200);
    const body = await shown.text();
    expect(body).toContain("Ann Lee");
    expect(body).toContain("/api/social/photo/");
    expect(body).not.toContain("example.invalid");
    expect(body).not.toContain("<script");
    const photo = await page.request.get(
      /\/api\/social\/photo\/[0-9a-f]{32}/.exec(body)?.[0] ?? "/none",
    );
    expect(photo.status()).toBe(200);
    expect(photo.headers()["x-content-type-options"]).toBe("nosniff");
    expect(photo.headers()["content-type"]).toMatch(/^image\/(webp|jpeg)$/);
    expect((await photo.body()).byteLength).toBeLessThanOrEqual(61_440);

    // People: by the exact handle only.
    await page.goto("/#/people");
    await page.locator('input[name="handle"]').fill("nobody_here");
    await page.locator('[data-action="people-follow"]').click();
    await expect(
      page.locator('[data-view="people"] [data-error]'),
    ).toBeVisible();
    const handle = page.locator('input[name="handle"]');
    const follow = page.locator('[data-action="people-follow"]');
    await handle.fill("bob_stone");
    // A second handle typed while the first follow is on its way stays in the field.
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route(
      "**/api/social/follow",
      async (route) => {
        await held;
        await route.continue();
      },
      { times: 1 },
    );
    try {
      await follow.click();
      await handle.fill("next_handle");
    } finally {
      answer();
    }
    await expect(page.locator('[data-part="people"] li')).toHaveCount(1);
    await expect(follow).not.toHaveAttribute("aria-busy", "true");
    await expect(handle).toHaveValue("next_handle");
    await page.locator('[data-part="people"] li a').first().click();
    await expect(page.locator('[data-part="profile-view"] h1')).toHaveText(
      "Bob Stone",
    );

    await page.locator('[data-action="profile-report"]').click();
    await page.locator('[data-part="profile-report"] textarea').fill("test");
    await page.locator('[data-action="profile-report-send"]').click();
    await expect(page.locator('[data-action="profile-report"]')).toBeDisabled();

    await page.locator('[data-action="profile-block"]').click();
    await expect(page).toHaveURL(/#\/people$/);
    await expect(page.locator('[data-part="people"] li')).toHaveCount(0);
    await expect(page.locator('[data-part="people-blocked"] li')).toHaveCount(
      1,
    );

    // Off again: the page is gone at once.
    await page.goto("/#/profile/edit");
    await page.locator("#profile-public").click();
    await expect(page.locator("#profile-public")).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await expect
      .poll(async () => (await page.request.get("/u/ann_lee")).status())
      .toBe(404);
  } finally {
    await worker.close();
  }
});
