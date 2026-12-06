import type { Page } from "@playwright/test";
import { appleTestKey, fakeProvider } from "../server/fake-provider";
import { clientKeyOf, localWorker } from "../server/local-fixture";
import { expect, test } from "./fixtures";
import { chooseDataFile } from "./helpers";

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
  await expect(page.locator('[data-part="data-result"]')).toHaveText(
    new RegExp(`^Added ${count} solves`),
  );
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
    await expect(page.locator('[data-part="account-lead"]')).toHaveText(
      "Keeps your solves on all your devices, and safe if one is lost. The timer works without it.",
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
      `If ${address} is new here, we sent it a link to create your account. If you have an account, check the password.`,
    );
    await page.goto(
      `/#/settings/account/verify/${await worker.token("verify")}`,
    );
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Verify email" }).click();
    await expect(page.getByRole("status")).toHaveText("Email verified");
    if (!sessions(browserName)) return;
    await page.getByLabel("Email", { exact: true }).fill(address);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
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
      "An account keeps your solves on all your devices.",
    );
  } finally {
    await worker.close();
  }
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
    await expect(page.locator('[data-setting="picture"]')).toHaveCount(0);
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
