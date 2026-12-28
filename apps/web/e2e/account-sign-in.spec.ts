import type { Page } from "@playwright/test";
import { appleTestKey, fakeProvider } from "../server/fake-provider";
import { clientKeyOf, localWorker } from "../server/local-fixture";
import { expect, test } from "./fixtures";
import {
  choose,
  chooseDataFile,
  createSession,
  switchSession,
} from "./helpers";

// One local Worker on the preview's API port at a time: these never run side by side.
test.describe.configure({ mode: "serial" });

const DAY = 86_400_000;
const apiPort = (baseURL: string) => Number(new URL(baseURL).port) + 2;

/** A csTimer file of `count` solves in one 3×3 session. */
function solvesFile(count: number) {
  const rows = Array.from({ length: count }, (_, i) => [
    [0, 10_000 + i * 37],
    "R U R' U'",
    "",
    1_700_000_000 + i * 60,
  ]);
  return {
    name: "cstimer.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      JSON.stringify({
        session1: rows,
        properties: {
          sessionData: JSON.stringify({ 1: { name: "3x3", scrType: "333" } }),
        },
      }),
    ),
  };
}

/** The first visit this device remembers, `days` ago (account/offer.ts). */
async function firstSeen(page: Page, days: number) {
  await page.addInitScript(
    (first) => {
      if (!localStorage.getItem("cubehaus.account.offer"))
        localStorage.setItem(
          "cubehaus.account.offer",
          JSON.stringify({ first, offered: [], refused: [] }),
        );
    },
    Date.now() - days * DAY,
  );
}

async function withSolves(page: Page, count: number) {
  await page.goto("/#/settings/data");
  await chooseDataFile(page, solvesFile(count));
  await expect(
    page.locator('[data-part="data-result"][data-from="import"]'),
  ).toHaveText(new RegExp(`^Added ${count} solves`));
  await page.goto("/#/");
}

const offer = (page: Page) => page.locator('[data-kind="account"]');
/**
 * Playwright's WebKit keeps no `Secure` cookie on the preview's plain http address, so a
 * session never holds there (the account specs run in Chromium for that reason). In
 * WebKit these tests stop where a session would begin.
 */
const sessions = (browserName: string) => browserName !== "webkit";

test("the sign-in screen offers only what the server is set up for, and one form for every address", async ({
  page,
  baseURL,
  browserName,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.setTimeout(90_000);
  const worker = await localWorker(apiPort(baseURL), true, {
    GOOGLE_CLIENT_ID: "google-id",
    GOOGLE_CLIENT_SECRET: "google-secret",
  });
  try {
    await page.goto("/#/settings/account");
    await expect(
      page.getByRole("button", { name: "Continue with Google" }),
    ).toBeVisible();
    // No Apple, GitHub or WCA client on this server: no button that leads nowhere.
    for (const provider of ["apple", "github", "wca"])
      await expect(page.locator(`[data-provider="${provider}"]`)).toHaveCount(
        0,
      );
    // No choosing between signing in and creating an account.
    await expect(
      page.getByRole("button", { name: "Create account" }),
    ).toHaveCount(0);

    // A new address: the same form sends the link that creates the account.
    const address = "one-form@example.invalid";
    const password = "a-new-password-here";
    await page.getByLabel("Email", { exact: true }).fill(address);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText(
      `If ${address} is new here, we sent it a link to create your account. If you already have one, enter the password again.`,
    );
    await page.goto(
      `/#/settings/account/verify/${await worker.token("verify")}`,
    );
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading")).toHaveText("Email verified");
    if (!sessions(browserName)) return;
    // The address is there: only the password is left to type.
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue(
      address,
    );
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.locator('[data-sync="synced"]')).toHaveCount(1, {
      timeout: 15_000,
    });
    await page
      .getByRole("button", { name: "Sign out", exact: true })
      .last()
      .click();

    // Too short for a new account, and wrong for any: said in plain words.
    await page.getByLabel("Email", { exact: true }).fill(address);
    await page.getByLabel("Password", { exact: true }).fill("short");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Check your email and password. A new account needs at least 12 characters",
    );
  } finally {
    await worker.close();
  }
});

test("a server with no provider shows the email form alone", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(90_000);
  if (!baseURL) throw new Error("Expected a local preview");
  const worker = await localWorker(apiPort(baseURL));
  try {
    await page.goto("/#/settings/account");
    await expect(page.getByLabel("Email", { exact: true })).toBeEnabled();
    await expect(
      page.locator('[data-provider]:not([data-provider="passkey"])'),
    ).toHaveCount(0);
  } finally {
    await worker.close();
  }
});

test("the timer offers an account once there are solves to miss, signs in with Google and comes back", async ({
  page,
  baseURL,
  browserName,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.setTimeout(120_000);
  const apple = appleTestKey();
  const fake = await fakeProvider({
    publicKey: apple.publicKey,
    teamId: "TEAM123456",
    keyId: "KEY1234567",
  });
  const worker = await localWorker(apiPort(baseURL), true, {
    OAUTH_TEST_BASE: fake.origin,
    SITE_ORIGIN: new URL(baseURL).origin,
    GOOGLE_CLIENT_ID: "google-id",
    GOOGLE_CLIENT_SECRET: "google-secret",
  });
  try {
    await firstSeen(page, 2);
    await withSolves(page, 60);
    await expect(offer(page)).toHaveText(
      "Your solves are kept only in this browser. Sign in Not now",
      { timeout: 10_000 },
    );
    // Never while a solve is under way: inspection takes the line away.
    await page.keyboard.press("Space");
    await expect(page.locator("main[data-phase]")).toHaveAttribute(
      "data-phase",
      "inspecting",
    );
    await expect(offer(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(offer(page)).toBeVisible();

    await offer(page).getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/#\/settings\/account$/);
    fake.as("google", {
      sub: "offer-1",
      email: "offer@example.invalid",
      email_verified: true,
      name: "Offer Person",
    });
    if (!sessions(browserName)) return;
    await page.getByRole("button", { name: "Continue with Google" }).click();
    // Back where the offer was, signed in, with nothing more offered.
    await expect(page).toHaveURL(/#\/$/, { timeout: 20_000 });
    await expect(offer(page)).toHaveCount(0);
    await page.goto("/#/settings/account");
    await expect(page.locator('[data-method="google"]')).toContainText(
      "Offer Person",
    );
  } finally {
    await worker.close();
    await fake.close();
  }
});

test("the offer waits out the first day, and Not now is kept", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.setTimeout(90_000);
  const worker = await localWorker(apiPort(baseURL));
  try {
    // A first visit today: nothing is offered, however many solves.
    await withSolves(page, 60);
    await page.waitForTimeout(2500);
    await expect(offer(page)).toHaveCount(0);
    // The first visit was days ago: offered; Not now holds over a reload.
    await page.evaluate(
      (first) => {
        const marks = JSON.parse(
          localStorage.getItem("cubehaus.account.offer") ?? "{}",
        );
        localStorage.setItem(
          "cubehaus.account.offer",
          JSON.stringify({ ...marks, first }),
        );
      },
      Date.now() - 3 * DAY,
    );
    await page.reload();
    await expect(offer(page)).toBeVisible({ timeout: 10_000 });
    await offer(page).getByRole("button", { name: "Not now" }).click();
    await expect(offer(page)).toHaveCount(0);
    await page.reload();
    await page.waitForTimeout(2500);
    await expect(offer(page)).toHaveCount(0);
    // Settings › Data still has the way in, quietly, for whoever looks for it.
    await page.goto("/#/settings/data");
    await expect(page.locator('[data-setting="account-offer"]')).toContainText(
      "Sign in to sync your solves.",
    );
  } finally {
    await worker.close();
  }
});

test.describe("on a small phone", () => {
  // Inside a browser's bars: with the whole 568 px the offer, 70 px tall, fits under the time.
  test.use({
    viewport: { width: 320, height: 520 },
    hasTouch: true,
    isMobile: ({ browserName }, use) => use(browserName === "chromium"),
  });

  test("an offer that finds no room by the time is not made, nor counted", async ({
    page,
    baseURL,
  }) => {
    if (!baseURL) throw new Error("Expected a local preview");
    test.setTimeout(90_000);
    const worker = await localWorker(apiPort(baseURL));
    try {
      await firstSeen(page, 3);
      await page.goto("/");
      await createSession(page, "Big", "777");
      await withSolves(page, 60);
      const made = () =>
        page.evaluate(
          () =>
            JSON.parse(localStorage.getItem("cubehaus.account.offer") ?? "{}")
              .offered,
        );
      const name = await page
        .locator('[data-action="session-switch"]')
        .textContent();
      if (!name?.includes("Big")) await switchSession(page, "Big");
      await page.reload();
      await expect(
        page.locator('main > [data-part="scramble"][data-event="777"]'),
      ).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
      await page.waitForTimeout(3000);
      // It may be there to be measured, never to be seen.
      await expect(offer(page)).toBeHidden();
      expect(await made()).toEqual([]);
      // With a short scramble there is room.
      await switchSession(page, "3x3");
      await expect(offer(page)).toBeVisible({ timeout: 10_000 });
      expect(await made()).toHaveLength(1);
    } finally {
      await worker.close();
    }
  });
});

test("who is signed in shows as a picture and a nickname, never the email", async ({
  page,
  baseURL,
  browserName,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.skip(!sessions(browserName), "No session holds in Playwright's WebKit");
  test.setTimeout(120_000);
  const apple = appleTestKey();
  const fake = await fakeProvider({
    publicKey: apple.publicKey,
    teamId: "TEAM123456",
    keyId: "KEY1234567",
  });
  const worker = await localWorker(apiPort(baseURL), true, {
    OAUTH_TEST_BASE: fake.origin,
    SITE_ORIGIN: new URL(baseURL).origin,
    GOOGLE_CLIENT_ID: "google-id",
    GOOGLE_CLIENT_SECRET: "google-secret",
    GITHUB_CLIENT_ID: "github-id",
    GITHUB_CLIENT_SECRET: "github-secret",
  });
  const pill = page.locator('[data-action="settings-account"]');
  const picture = pill.locator('[data-part="account-picture"]');
  const nickname = pill.locator('[data-part="account-name"]');
  const choice = (from: string) =>
    page.locator(`[data-part="picture-choice"] input[value="${from}"]`);
  try {
    // A service that gives a login and a picture: both show at once.
    fake.as("github", {
      sub: "9901",
      login: "pic_person",
      email: "pic.person@example.invalid",
      email_verified: true,
      picture: "#3d6b8f",
    });
    await page.goto("/#/settings/account");
    await page.getByRole("button", { name: "Continue with GitHub" }).click();
    await expect(choice("github")).toBeChecked({ timeout: 20_000 });
    await page.goto("/#/settings");
    await expect(nickname).toHaveText("pic_person");
    await expect(picture).toHaveAttribute("src", /^data:image\/png;base64,/);
    await expect(pill).toHaveAccessibleName("Account, pic_person");
    await expect(pill).not.toContainText("@");
    const github = await picture.getAttribute("src");

    // Another service's picture, chosen; then none, and the nickname's first letter.
    await page.goto("/#/settings/account");
    fake.as("google", {
      sub: "g-pic-person",
      email: "pic.person@example.invalid",
      email_verified: true,
      name: "Pic Person",
      picture: "#8f5a3d",
    });
    await page.getByRole("button", { name: "Link Google" }).click();
    await expect(choice("google")).toHaveCount(1, { timeout: 20_000 });
    await expect(choice("github")).toBeChecked();
    await choice("google").check();
    await expect(choice("google")).toBeChecked();
    await page.goto("/#/settings");
    await expect(picture).not.toHaveAttribute("src", github ?? "");
    await page.goto("/#/settings/account");
    await choice("none").check();
    await expect(choice("none")).toBeChecked();
    await page.goto("/#/settings");
    await expect(picture).toHaveCount(0);
    await expect(pill.locator('[data-part="account-initial"]')).toHaveText("P");

    // The nickname, set in place on the account screen.
    await page.goto("/#/settings/account");
    await page.locator('[data-action="account-nickname"]').click();
    const field = page.locator('[data-setting="profile"] input[name="handle"]');
    await expect(field).toHaveValue("pic_person");
    await field.fill("ab");
    await field.press("Enter");
    await expect(page.locator('[data-setting="identity-error"]')).toHaveText(
      "3 to 20 characters: a–z, 0–9 and _",
    );
    await field.fill("Cube_Fan");
    await field.press("Enter");
    await expect(page.locator('[data-setting="profile"]')).toContainText(
      "cube_fan",
    );
    await page.goto("/#/settings");
    await expect(nickname).toHaveText("cube_fan");
    await expect(pill.locator('[data-part="account-initial"]')).toHaveText("C");

    // Signed out: nothing of the person stays.
    await page.goto("/#/settings/account");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.goto("/#/settings");
    await expect(pill).toHaveText("Sign in");
    expect(
      await page.evaluate(() => localStorage.getItem("cubehaus.profile.v1")),
    ).toBeNull();

    // An account with an email alone: its first part and its first letter.
    const email = "only.mail@example.invalid";
    const password = "only-mail-password-1";
    const key = await clientKeyOf(password, email);
    await worker.request("auth/register", { email, key });
    await worker.request("auth/verify", {
      token: await worker.token("verify"),
      key,
    });
    await page.goto("/#/settings/account");
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(password);
    await page.locator('[data-part="account-submit"]').click();
    await expect(page.locator('[data-method="email"]')).toBeVisible({
      timeout: 20_000,
    });
    // No service's picture to choose: no picture, and the way to upload one's own.
    await expect(
      page.locator('[data-part="picture-choice"] input[type="radio"]'),
    ).toHaveCount(1);
    await expect(choice("none")).toBeChecked();
    await expect(page.locator('[data-action="picture-upload"]')).toBeVisible();
    // The address itself stays where the account's ways in are listed.
    await expect(page.getByText(email).first()).toBeVisible();
    await page.goto("/#/settings");
    await expect(nickname).toHaveText("only.mail");
    await expect(pill.locator('[data-part="account-initial"]')).toHaveText("O");
  } finally {
    await worker.close();
    await fake.close();
  }
});

/** A picture as a phone's camera gives it, in two colours: large, taller than wide. */
function cameraPicture(page: Page, ground: string, middle: string) {
  return page.evaluate(
    async ({ ground, middle }) => {
      const canvas = document.createElement("canvas");
      canvas.width = 900;
      canvas.height = 1200;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("no canvas");
      context.fillStyle = ground;
      context.fillRect(0, 0, 900, 1200);
      context.fillStyle = middle;
      context.fillRect(300, 300, 300, 300);
      const blob = await new Promise<Blob | null>((done) =>
        canvas.toBlob(done, "image/jpeg", 0.9),
      );
      if (!blob) throw new Error("no picture");
      let text = "";
      for (const byte of new Uint8Array(await blob.arrayBuffer()))
        text += String.fromCharCode(byte);
      return btoa(text);
    },
    { ground, middle },
  );
}

test("an account with an email alone uploads its own photo, replaces it and removes it", async ({
  page,
  baseURL,
  browserName,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.skip(!sessions(browserName), "No session holds in Playwright's WebKit");
  test.setTimeout(120_000);
  const worker = await localWorker(apiPort(baseURL));
  const pill = page.locator('[data-action="settings-account"]');
  const pillPicture = pill.locator('[data-part="account-picture"]');
  const choice = (from: string) =>
    page.locator(`[data-part="picture-choice"] input[value="${from}"]`);
  const thumb = page.locator('[data-picture="upload"] img');
  const upload = page.locator('[data-action="picture-upload"]');
  const crop = page.locator('[data-part="photo-crop"]');
  const problem = page.locator('[data-setting="identity-error"]');
  const photo = async (ground: string, middle: string) => ({
    name: "photo.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(await cameraPicture(page, ground, middle), "base64"),
  });
  try {
    const email = "own.photo@example.invalid";
    const password = "own-photo-password-1";
    const key = await clientKeyOf(password, email);
    await worker.request("auth/register", { email, key });
    await worker.request("auth/verify", {
      token: await worker.token("verify"),
      key,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/settings/account");
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(password);
    await page.locator('[data-part="account-submit"]').click();
    await expect(page.locator('[data-method="email"]')).toBeVisible({
      timeout: 20_000,
    });
    await expect(choice("none")).toBeChecked();
    await expect(upload).toHaveAccessibleName("Upload photo");

    // What is no picture is said at once, and nothing opens.
    await upload.setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("not a picture at all"),
    });
    await expect(problem).toHaveText("That photo didn’t work. Choose another");
    await expect(crop).toHaveCount(0);
    // A picture this browser cannot show (a HEIC in Chromium) likewise.
    await upload.setInputFiles({
      name: "photo.heic",
      mimeType: "image/heic",
      buffer: Buffer.from("ftypheic and nothing a browser can draw"),
    });
    await expect(problem).toHaveText("That photo didn’t work. Choose another");
    await expect(crop).toHaveCount(0);

    // Picked, then left: nothing is sent, and the keyboard is back on the round.
    await upload.setInputFiles(await photo("#7755aa", "#ddccaa"));
    await expect(problem).toHaveCount(0);
    await expect(
      page.locator('[data-part="photo-crop-stage"][data-ready]'),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(crop).toHaveCount(0);
    await expect(upload).toBeFocused();
    await expect(choice("upload")).toHaveCount(0);

    // Sending fails without a connection: the crop stays and says so.
    await page.route("**/api/social/photo", (route) => route.abort());
    await upload.setInputFiles(await photo("#7755aa", "#ddccaa"));
    await expect(
      page.locator('[data-part="photo-crop-stage"][data-ready]'),
    ).toBeVisible();
    await page.locator('[data-action="photo-use"]').click();
    await expect(page.locator('[data-part="photo-crop-message"]')).toHaveText(
      "No connection",
    );
    await expect(crop).toBeVisible();
    await page.unroute("**/api/social/photo");

    // Sent: it is the picture at once, here and in the pill.
    await page.locator('[data-action="photo-use"]').click();
    await expect(crop).toHaveCount(0);
    await expect(upload).toBeFocused();
    await expect(choice("upload")).toBeChecked();
    await expect(choice("upload")).toHaveAccessibleName("Your photo");
    await expect(thumb).toHaveAttribute("src", /^data:image\/(webp|jpeg);/);
    const first = await thumb.getAttribute("src");
    await expect(
      page.locator('[data-setting="profile"] img[data-part="profile-photo"]'),
    ).toHaveAttribute("src", first ?? "");
    await page.goto("/#/settings");
    await expect(pillPicture).toHaveAttribute("src", first ?? "");

    // Another, in its place; still the one shown.
    await page.goto("/#/settings/account");
    await upload.setInputFiles(await photo("#2f8a5c", "#f0e0a0"));
    await page.locator('[data-action="photo-use"]').click();
    await expect(crop).toHaveCount(0);
    await expect(thumb).not.toHaveAttribute("src", first ?? "");
    await expect(choice("upload")).toBeChecked();
    const second = await thumb.getAttribute("src");
    await page.goto("/#/settings");
    await expect(pillPicture).toHaveAttribute("src", second ?? "");

    // Kept by the server: a new load shows it too.
    await page.reload();
    await page.goto("/#/settings/account");
    await expect(choice("upload")).toBeChecked();

    // Removed: no picture, the nickname's first letter in the pill.
    await page.getByRole("button", { name: "Remove your photo" }).click();
    await expect(choice("upload")).toHaveCount(0);
    await expect(choice("none")).toBeChecked();
    await expect(page.locator('[data-action="picture-remove"]')).toHaveCount(0);
    await page.goto("/#/settings");
    await expect(pillPicture).toHaveCount(0);
    await expect(pill.locator('[data-part="account-initial"]')).toHaveText("O");
  } finally {
    await worker.close();
  }
});

test("the signed-in account screen is a calm list of groups: one column on a small phone, two on a wide window", async ({
  page,
  baseURL,
  browserName,
}) => {
  if (!baseURL) throw new Error("Expected a local preview");
  test.skip(!sessions(browserName), "No session holds in Playwright's WebKit");
  test.setTimeout(120_000);
  const worker = await localWorker(apiPort(baseURL));
  const group = (id: string) =>
    page.locator(`[data-group="${id}"] > ul[data-look="group"]`);
  try {
    const email = "calm.list@example.invalid";
    const password = "calm-list-password-1";
    const key = await clientKeyOf(password, email);
    await worker.request("auth/register", { email, key });
    await worker.request("auth/verify", {
      token: await worker.token("verify"),
      key,
    });
    await page.setViewportSize({ width: 320, height: 568 });
    // In Russian, the longer words.
    await page.goto("/#/settings/look");
    await choose(page.locator("#setting-language"), "ru");
    await page.goto("/#/settings/account");
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(password);
    await page.locator('[data-part="account-submit"]').click();
    await expect(page.locator('[data-method="email"]')).toBeVisible({
      timeout: 20_000,
    });

    // Settings' own groups: no list marks, nothing wider than the screen.
    for (const id of ["account-identity", "account-methods", "account-devices"])
      await expect(group(id)).toBeVisible();
    const leave = group("account-leave");
    await expect(leave.locator('> li[data-row="link"]')).toHaveCount(3);
    const marks = await page
      .locator('[data-screen="account"] li')
      .evaluateAll(
        (items) =>
          items.filter((li) => getComputedStyle(li).listStyleType !== "none")
            .length,
      );
    expect(marks).toBe(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
    // Each way out is the whole row.
    const row = await leave.locator("> li").first().boundingBox();
    const download = await page
      .locator('[data-action="account-download"]')
      .boundingBox();
    expect(download?.width).toBeGreaterThan((row?.width ?? 0) - 2);

    // Deleting asks first, on a plate in the error colour; asked again, it goes away.
    await page.locator('[data-action="account-delete"]').click();
    const confirm = page.locator('[data-action="account-delete-confirm"]');
    await expect(confirm).toHaveAttribute("data-tone", "danger");
    await expect(confirm).toHaveAttribute("data-look", "plate");
    const [colour, error] = await confirm.evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--error)";
      el.append(probe);
      const resolved = getComputedStyle(probe).color;
      probe.remove();
      return [getComputedStyle(el).color, resolved];
    });
    expect(colour).toBe(error);
    await page.locator('[data-action="account-delete"]').click();
    await expect(confirm).toHaveCount(0);

    // A wide window: who and how at the start, the devices beside them (this device
    // first), the whole no wider than Settings' two columns.
    await page.setViewportSize({ width: 1440, height: 900 });
    const box = async (id: string) => {
      const found = await page.locator(`[data-group="${id}"]`).boundingBox();
      if (!found) throw new Error(`No ${id}`);
      return found;
    };
    await expect(async () => {
      const identity = await box("account-identity");
      const devices = await box("account-devices");
      expect(devices.x).toBeGreaterThan(identity.x + identity.width);
      expect(Math.abs(devices.y - identity.y)).toBeLessThan(40);
      expect(devices.x + devices.width - identity.x).toBeLessThanOrEqual(1121);
      expect(devices.x + devices.width - identity.x).toBeGreaterThan(900);
    }).toPass();
    await expect(
      page.locator('[data-group="account-devices"] li').first(),
    ).toContainText("Это устройство");

    // Sign out is its own row, and it signs out; the sign-in form keeps its narrow
    // column on the wide window.
    await page.locator('[data-action="account-logout"]').click();
    await expect(page.locator('input[name="email"]')).toBeVisible({
      timeout: 20_000,
    });
    const form = await page
      .locator('[data-screen="account"] [data-part="settings-section"]')
      .boundingBox();
    expect(form?.width).toBeLessThanOrEqual(448);
  } finally {
    await worker.close();
  }
});
