import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * The signed-out account screen (DESIGN.md section 5): one block in the middle of the
 * window, one step at a time. The server's answers are given in the page.
 */

const address = "anna.petrova@example.invalid";
const block = (page: Page) => page.locator("[data-enter]");
const main = (page: Page) => page.locator('[data-part="account-submit"]');
const box = async (page: Page, selector: string) => {
  const found = await page.locator(selector).boundingBox();
  if (!found) throw new Error(`${selector} is not on screen`);
  return found;
};

async function enter(page: Page, login = "credentials") {
  const answer = (path: string, json: object, status = 200) =>
    page.route(`**/api/auth/${path}`, (route) =>
      route.fulfill({ status, json }),
    );
  await answer("providers", {
    providers: ["google", "apple", "github", "wca"],
    email: true,
  });
  await answer("login", { error: login }, 403);
  await answer("link", { error: "link_expired" }, 400);
  await answer("register", {});
  await answer("forgot", {});
  await answer("resend", {});
  await page.goto("/#/settings/account");
  await expect(page.getByLabel("Email", { exact: true })).toBeEnabled();
  await expect(page.locator('[data-part="provider-button"]')).not.toHaveCount(
    0,
  );
}

for (const [width, height] of [
  [1440, 900],
  [820, 1180],
  [390, 844],
  [844, 390],
  [320, 568],
] as const)
  test(`signing in is one block in the middle at ${width}×${height}, every control on its edges`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await enter(page);
    const all = await box(page, "[data-enter]");
    // In the middle of what the rail leaves.
    const rail = width >= 700 && height > 500 ? 80 : 0;
    expect(
      Math.abs(all.x + all.width / 2 - (width + rail) / 2),
    ).toBeLessThanOrEqual(8);
    const form = await box(page, '[data-part="account-form"]');
    const go = await box(page, '[data-part="account-submit"]');
    expect(go.width).toBeCloseTo(form.width, 0);
    // Apple's is the first of the services: the white one leads.
    await expect(
      page.locator('[data-part="provider-button"]').first(),
    ).toHaveAttribute("data-provider", "apple");
    // The way out for a forgotten password stands between its field and the main action.
    const forgot = await box(page, '[data-action="account-forgot"]');
    const field = await box(page, '[data-part="account-field"]:last-of-type');
    expect(forgot.y).toBeGreaterThanOrEqual(field.y + field.height - 1);
    expect(forgot.y + forgot.height).toBeLessThanOrEqual(go.y + 1);
    // No small plate left over in a corner.
    for (const plate of await block(page).locator('[data-look="plate"]').all())
      expect((await plate.boundingBox())?.width).toBeCloseTo(form.width, 0);
    // On its side the services stand beside the address and the main action is in sight.
    if (height === 390) expect(go.y + go.height).toBeLessThanOrEqual(height);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });

test("a forgotten password is its own step, and once the link has gone the screen says where", async ({
  page,
}) => {
  await enter(page);
  await page.getByLabel("Email", { exact: true }).fill(address);
  await page.getByRole("button", { name: "Forgot password?" }).click();
  const heading = block(page).getByRole("heading");
  await expect(heading).toHaveText("Set a new password");
  // The keyboard goes on from the step's name; the address typed before is there.
  await expect(heading).toBeFocused();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue(address);
  await expect(page.locator('[data-part="provider-button"]')).toHaveCount(0);
  await page.getByLabel("Email", { exact: true }).press("Enter");
  await expect(heading).toHaveText("Check your email");
  await expect(page.getByRole("status")).toHaveText(
    `If ${address} has an account, we sent it a link to set a new password.`,
  );
  // Nothing left to type; the link can be sent again, or the person goes back.
  await expect(page.locator("[data-enter] input")).toHaveCount(0);
  const asked = page.waitForRequest("**/api/auth/forgot");
  await main(page).click();
  expect((await asked).postDataJSON()).toEqual({
    email: address,
    language: "en",
  });
  await expect(heading).toHaveText("Check your email");
  await expect(page.locator('[data-part="account-message"]')).toHaveText(
    "Sent again",
  );
  await page.getByRole("button", { name: "Back to sign in" }).click();
  await expect(heading).toHaveText("Sign in or sign up");
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue(address);
});

test("an address not verified yet leads to its mail, not to an error", async ({
  page,
}) => {
  await enter(page, "verify_email");
  await page.getByLabel("Email", { exact: true }).fill(address);
  await page.getByLabel("Password", { exact: true }).fill("a long password");
  await page.getByLabel("Password", { exact: true }).press("Enter");
  await expect(block(page).getByRole("heading")).toHaveText("Verify email");
  await expect(page.locator('[data-part="account-about"]')).toContainText(
    address,
  );
  await expect(page.getByRole("alert")).toHaveCount(0);
  const asked = page.waitForRequest("**/api/auth/resend");
  await main(page).click();
  expect((await asked).postDataJSON()).toEqual({
    email: address,
    language: "en",
  });
  await expect(page.getByRole("status")).toHaveText(
    `If ${address} is not verified yet, we sent it a new link.`,
  );
});

test("what went wrong is said without moving the button that was pressed", async ({
  page,
}) => {
  // The whole block in sight: a press then scrolls nothing.
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page);
  await page.getByLabel("Email", { exact: true }).fill(address);
  await page.getByLabel("Password", { exact: true }).fill("short");
  const before = await main(page).boundingBox();
  await main(page).click();
  await expect(page.getByRole("alert")).toBeVisible();
  const after = await main(page).boundingBox();
  expect([after?.x, after?.y, after?.width]).toEqual([
    before?.x,
    before?.y,
    before?.width,
  ]);
});

for (const [width, height] of [
  [1440, 900],
  [844, 390],
  [320, 568],
] as const)
  test(`a new address gets a step of its own at ${width}×${height}, and a password tried again an answer in sight`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await enter(page);
    await page.getByLabel("Email", { exact: true }).fill(address);
    await page.getByLabel("Password", { exact: true }).fill("a long password");
    await page.getByLabel("Password", { exact: true }).press("Enter");
    const heading = block(page).getByRole("heading");
    await expect(heading).toHaveText("Check your email");
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("status")).toContainText(
      `If ${address} is new here`,
    );
    await expect(page.locator('[data-part="provider-button"]')).toHaveCount(0);
    // Who has an account goes on from here: the address stays, the password is asked anew.
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue(
      address,
    );
    await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
    await expect(page.locator('[data-action="account-forgot"]')).toBeVisible();
    await page.getByLabel("Password", { exact: true }).fill("a long passwords");
    await page.getByLabel("Password", { exact: true }).press("Enter");
    const wrong = page.getByRole("alert");
    await expect(wrong).toHaveText("Check your email and password");
    // Seen whole, over a phone's row of places.
    await expect(async () => {
      const said = await wrong.boundingBox();
      const bar = await page
        .locator('[data-part="bar"]')
        .boundingBox({ timeout: 100 })
        .catch(() => null);
      expect((said?.y ?? height) + (said?.height ?? 0)).toBeLessThanOrEqual(
        (bar?.y ?? height) + 1,
      );
    }).toPass({ timeout: 5000 });
    await page.getByRole("button", { name: "Sign in another way" }).click();
    await expect(heading).toHaveText("Sign in or sign up");
  });

test("a used link that made the account leads to signing in, and says why", async ({
  page,
}) => {
  await enter(page);
  await page.goto(`/#/settings/account/verify/${"a".repeat(64)}`);
  await expect(block(page).getByRole("heading")).toHaveText("Link expired");
  await expect(page.locator('[data-part="account-about"]')).toHaveText(
    "This link was used or has expired. If you have set a password, sign in. If not, enter your email and a new password, and a new link will come.",
  );
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  // Come back to from another place, it is the account and not the link again.
  await page.locator('[data-place="timer"]:visible').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("#/");
  await page.locator('[data-place="settings"]:visible').click();
  await expect
    .poll(() => page.evaluate(() => location.hash))
    .toMatch(/^#\/settings(\/account)?$/);
  await expect(page.getByText("Link expired")).toHaveCount(0);
});

for (const [purpose, path] of [["reset", "forgot"]] as const)
  test(`a mailed link to ${purpose} that no longer works asks for a new one before anything is typed`, async ({
    page,
  }) => {
    await enter(page);
    await page.goto(`/#/settings/account/${purpose}/${"a".repeat(64)}`);
    const heading = block(page).getByRole("heading");
    await expect(heading).toHaveText("Link expired");
    await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
    await page.getByLabel("Email", { exact: true }).fill(address);
    const asked = page.waitForRequest(`**/api/auth/${path}`);
    await page.getByRole("button", { name: "Send link" }).click();
    expect((await asked).postDataJSON()).toEqual({
      email: address,
      language: "en",
    });
    await expect(heading).toHaveText("Check your email");
  });

test("a mailed link says whose password it sets, to the reader and to a password manager", async ({
  page,
}) => {
  await enter(page);
  await page.route("**/api/auth/link", (route) =>
    route.fulfill({ json: { email: address } }),
  );
  await page.goto(`/#/settings/account/reset/${"a".repeat(64)}`);
  const email = page.getByLabel("Email", { exact: true });
  await expect(email).toHaveValue(address);
  await expect(email).toHaveAttribute("autocomplete", "username");
  await expect(email).not.toBeEditable();
  await expect(
    page.getByLabel("New password", { exact: true }),
  ).toHaveAttribute("autocomplete", "new-password");
});
