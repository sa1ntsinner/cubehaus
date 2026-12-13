import { expect, test } from "./fixtures";

const KEY = "cubehaus.account.invite";
const plate = '[data-part="invite"]';

/** The plate's marks as a first visit has them (the fixture keeps it closed elsewhere). */
const open = (marks: { shown: number[]; closed: boolean }) =>
  `localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(JSON.stringify(marks))})`;

test("signed out, the app opens with a plate at the top that offers an account and leaves at the first key", async ({
  page,
}) => {
  await page.addInitScript(open({ shown: [], closed: false }));
  await page.goto("/");
  await expect(page.locator(plate)).toBeVisible();
  // It stands over the timer's top and takes none of its room.
  const box = await page.locator(plate).boundingBox();
  expect(box?.y ?? 99).toBeLessThan(40);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(plate)).toHaveCount(0);
  const marks = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? "{}"),
    KEY,
  );
  expect(marks.shown).toHaveLength(1);
  expect(marks.closed).toBe(false);
});

test("the plate's Sign in opens the account's sign-in, and its cross ends it for good", async ({
  page,
}) => {
  await page.addInitScript(
    `if (!sessionStorage.getItem("once")) { sessionStorage.setItem("once", "1"); ${open({ shown: [], closed: false })} }`,
  );
  await page.goto("/");
  await page.locator('[data-action="invite-close"]').click();
  await expect(page.locator(plate)).toHaveCount(0);
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) ?? "{}").closed,
      KEY,
    ),
  ).toBe(true);
  await page.reload();
  await page.waitForTimeout(2500);
  await expect(page.locator(plate)).toHaveCount(0);

  await page.evaluate(open({ shown: [], closed: false }));
  await page.reload();
  await page.locator('[data-action="invite-sign-in"]').click();
  await expect(page).toHaveURL(/#\/settings\/account/);
});

test("the plate rests a day after a visit that showed it", async ({ page }) => {
  await page.addInitScript(open({ shown: [Date.now() - 1000], closed: false }));
  await page.goto("/");
  await page.waitForTimeout(2500);
  await expect(page.locator(plate)).toHaveCount(0);
});

test("the plate never arrives over inspection or a running solve", async ({
  page,
}) => {
  await page.addInitScript(open({ shown: [], closed: false }));
  await page.goto("/");
  // Inspection is on by default: the first press starts it before the plate is due.
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.keyboard.press("Space");
  await expect(
    page.locator('[data-part="time"][data-phase="inspecting"]'),
  ).toBeVisible();
  await page.waitForTimeout(3500);
  await expect(page.locator(plate)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(plate)).toBeVisible();
});
