import type { Browser, CDPSession, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, arrived, tourSeen } from "./helpers";

// An open case turned like a page (feel/page-turn.ts): a finger drawn sideways on a phone,
// the arrow keys at a keyboard. The order is the list's, the address names the case, and
// one step back is the list.

async function phone(browser: Browser, hash: string) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await tourSeen(context);
  const page = await context.newPage();
  await page.goto(`/?state=session&algorithms=1&lang=en${hash}`);
  await expect(list(page).first()).toBeVisible();
  return { context, page, cdp: await context.newCDPSession(page) };
}

const list = (page: Page) =>
  page.locator('[data-part="train-case-list"] > li[data-case-id]');
const opened = (page: Page) => page.locator('[data-part="train-case"]');
const isCase = (page: Page, id: string | undefined) =>
  expect(opened(page)).toHaveAttribute("data-case-id", id ?? "");
const ids = (page: Page) =>
  list(page).evaluateAll((items) =>
    items.map((item) => (item as HTMLElement).dataset.caseId ?? ""),
  );

/**
 * A finger drawn from one point to another, as real touch input. The app reads its speed
 * from the times of its touches: with `ms` they are a finger's, `ms` from first to last,
 * and not as far apart as the machine is busy.
 */
async function draw(
  cdp: CDPSession,
  from: { x: number; y: number },
  to: { x: number; y: number },
  {
    steps = 8,
    lift = true,
    ms,
  }: { steps?: number; lift?: boolean; ms?: number } = {},
) {
  const start = Date.now() / 1000;
  let sent = 0;
  const send = (type: string, points: { x: number; y: number }[]) =>
    cdp.send("Input.dispatchTouchEvent", {
      type: type as "touchStart",
      touchPoints: points,
      ...(ms === undefined
        ? {}
        : { timestamp: start + (sent++ * ms) / 1000 / (steps + 1) }),
    });
  await send("touchStart", [from]);
  for (let i = 1; i <= steps; i += 1)
    await send("touchMove", [
      {
        x: from.x + ((to.x - from.x) * i) / steps,
        y: from.y + ((to.y - from.y) * i) / steps,
      },
    ]);
  if (lift) await send("touchEnd", []);
  // The next finger comes after this one.
  if (ms !== undefined) await new Promise((done) => setTimeout(done, ms));
}
const left = [
  { x: 330, y: 420 },
  { x: 70, y: 424 },
] as const;
const right = [
  { x: 70, y: 420 },
  { x: 330, y: 424 },
] as const;
const still = (page: Page) =>
  expect(page.locator('[data-part="page-beside"]')).toHaveCount(0);

test("a finger drawn over the case's cube goes to the next case and does not turn the cube", async ({
  browser,
}) => {
  const { context, page, cdp } = await phone(browser, "#/train/f2l/learn");
  const order = await ids(page);
  await list(page).nth(0).locator("button").first().tap();
  await isCase(page, order[0]);
  await arrived(page);
  const cube = page.locator(
    '[data-part="train-case"] [data-part="cube-3d"][data-locked]',
  );
  const box = await cube.first().boundingBox();
  if (!box) throw new Error("no cube");
  const y = box.y + box.height / 2;
  await draw(cdp, { x: 330, y }, { x: 70, y: y + 4 });
  await isCase(page, order[1]);
  await still(page);
  await context.close();
});

for (const set of [
  "f2l",
  "pll",
  "oll",
  "coll",
  "ls-right",
  "sb",
  "vls",
  "zbll",
] as const)
  test(`a swipe turns to the next case and back, one step from the list: ${set}`, async ({
    browser,
  }) => {
    const { context, page, cdp } = await phone(
      browser,
      `#/train/${set}/learn${{ vls: "/ub-ul", zbll: "/pi" }[set as string] ?? ""}`,
    );
    const order = await ids(page);
    const at = Math.min(order.length - 3, 12);
    await list(page).nth(at).locator("button").first().tap();
    await isCase(page, order[at]);
    await arrived(page);
    const entries = await page.evaluate(() => history.length);
    await draw(cdp, ...left);
    await isCase(page, order[at + 1]);
    await still(page);
    await expect(page).toHaveURL(new RegExp(`/c/${order[at + 1]}$`));
    await draw(cdp, ...left);
    await isCase(page, order[at + 2]);
    await draw(cdp, ...right);
    await isCase(page, order[at + 1]);
    await still(page);
    expect(await page.evaluate(() => history.length)).toBe(entries);
    // One Back is the list, with the case last seen in sight.
    await page.goBack();
    await expect(opened(page)).toHaveCount(0);
    await expect(
      page.locator(`li[data-case-id="${order[at + 1]}"]`),
    ).toBeInViewport();
    await context.close();
  });

test("a drag up scrolls the case, a short drag gives it back, the first has none before it", async ({
  browser,
}) => {
  const { context, page, cdp } = await phone(browser, "#/train/pll/learn");
  await page.setViewportSize({ width: 390, height: 560 });
  const order = await ids(page);
  await list(page).first().locator("button").first().tap();
  await isCase(page, order[0]);
  await arrived(page);
  await draw(cdp, { x: 200, y: 420 }, { x: 206, y: 120 });
  await expect
    .poll(() =>
      page
        .locator('[data-part="train-case-room"]')
        .evaluate((room) => room.scrollTop),
    )
    .toBeGreaterThan(40);
  await isCase(page, order[0]);
  await draw(cdp, ...right);
  await still(page);
  await isCase(page, order[0]);
  await draw(cdp, { x: 260, y: 300 }, { x: 215, y: 300 }, { steps: 20 });
  await page.waitForTimeout(400);
  await isCase(page, order[0]);
  await context.close();
});

test("a second finger's swipe does not wait for the first to settle", async ({
  browser,
}) => {
  const { context, page, cdp } = await phone(browser, "#/train/pll/learn");
  const order = await ids(page);
  await list(page).nth(2).locator("button").first().tap();
  await isCase(page, order[2]);
  await arrived(page);
  for (let i = 0; i < 4; i += 1) await draw(cdp, ...left, { steps: 3, ms: 60 });
  await isCase(page, order[6]);
  await still(page);
  await context.close();
});

test("a press made right after a swipe is heard", async ({ browser }) => {
  const { context, page, cdp } = await phone(browser, "#/train/pll/learn");
  const order = await ids(page);
  await list(page).nth(3).locator("button").first().tap();
  await isCase(page, order[3]);
  await arrived(page);
  // The press comes in the frame the page stands still: the moment a turn's own click is
  // waited for is not over yet.
  await page.evaluate(() => {
    const press = () => {
      if (document.querySelector('[data-part="page-beside"]'))
        return requestAnimationFrame(press);
      const button = [
        ...document.querySelectorAll<HTMLElement>(
          '[data-part="train-case"] [data-action="know"][data-know="learning"]',
        ),
      ].at(-1);
      const touch = { bubbles: true, isPrimary: true, clientX: 200 };
      button?.dispatchEvent(new PointerEvent("pointerdown", touch));
      button?.dispatchEvent(new PointerEvent("pointerup", touch));
      button?.click();
    };
    addEventListener("pointerup", () => requestAnimationFrame(press), {
      once: true,
    });
  });
  await draw(cdp, ...left, { steps: 3 });
  await isCase(page, order[4]);
  await still(page);
  await expect(
    list(page).nth(4).locator('button[data-know="learning"]'),
  ).toHaveCount(1);
  await context.close();
});

test("the state said of a case holds on it after a swipe, and shows on the list", async ({
  browser,
}) => {
  const { context, page, cdp } = await phone(browser, "#/train/pll/learn");
  const order = await ids(page);
  await list(page).nth(3).locator("button").first().tap();
  const learning = page
    .locator(
      '[data-part="train-case"] [data-action="know"][data-know="learning"]:not([inert] *)',
    )
    .last();
  await expect(learning).toHaveAttribute("aria-checked", "false");
  await learning.tap();
  await expect(learning).toHaveAttribute("aria-checked", "true");
  await isCase(page, order[3]);
  await arrived(page);
  await draw(cdp, ...left);
  await isCase(page, order[4]);
  await draw(cdp, ...right);
  await isCase(page, order[3]);
  await still(page);
  await expect(learning).toHaveAttribute("aria-checked", "true");
  await expect(
    list(page).nth(3).locator('button[data-know="learning"]'),
  ).toHaveCount(1);
  await context.close();
});

test("the arrow keys turn the open case beside the list", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=session&algorithms=1&lang=en#/train/pll/learn");
  await expect(list(page).first()).toBeVisible();
  const order = await ids(page);
  await list(page).nth(1).locator("button").first().click();
  await isCase(page, order[1]);
  await page.keyboard.press("ArrowRight");
  await isCase(page, order[2]);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await isCase(page, order[0]);
  await expect(action(page, "train-case-close")).toBeHidden();
});

test("a swipe in an algorithm being edited keeps the case and its text", async ({
  browser,
}) => {
  const { context, page, cdp } = await phone(browser, "#/train/zbll/learn/pi");
  const order = await ids(page);
  await list(page).nth(12).locator("button").first().tap();
  await isCase(page, order[12]);
  await arrived(page);
  const field = page.locator('[data-action="own-alg"]');
  await field.fill("R U R'");
  const box = await field.boundingBox();
  if (!box) throw Error("Missing algorithm field");
  await draw(
    cdp,
    { x: box.x + box.width - 10, y: box.y + box.height / 2 },
    { x: box.x + 10, y: box.y + box.height / 2 },
  );
  await still(page);
  await isCase(page, order[12]);
  await expect(field).toHaveValue("R U R'");
  await context.close();
});
