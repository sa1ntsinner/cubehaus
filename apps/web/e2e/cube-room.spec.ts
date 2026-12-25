import type { Page } from "@playwright/test";
import { fakeGan, MAC } from "./fake-gan";
import { expect, test } from "./fixtures";

// The whole path of a GAN i4 through the smart cube's room, over a stand-in for the
// browser's Bluetooth (fake-gan.ts): everything above it is the app's own.
test.describe.configure({ timeout: 60_000 });

const SCRAMBLE = "R U F2 L' D";
const SOLUTION = "D' L F2 U' R'";
const open = async (page: Page) => {
  await page.goto(
    `/?test-scramble=${encodeURIComponent(SCRAMBLE)}#/rooms/practice`,
  );
  await expect(page.locator('[data-part="cube-panel"]')).toBeVisible();
};
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const field = (page: Page) => page.getByLabel("Cube MAC address");
const turn = (page: Page) => page.locator("[data-turn]");
/** Nothing in the room is off the screen. */
const fits = async (page: Page) =>
  expect(
    await page.evaluate(() => {
      const root = document.documentElement;
      return [
        root.scrollWidth <= innerWidth,
        root.scrollHeight <= innerHeight + 1,
      ];
    }),
  ).toEqual([true, true]);
async function connect(page: Page) {
  await button(page, "Connect GAN i4").click();
  await field(page).fill(MAC);
  await button(page, "Connect").click();
  await expect(turn(page)).toHaveText("R");
}

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [1440, 900],
] as const)
  test(`from a solved cube to the next scramble on one screen, ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const cube = await fakeGan(page, { battery: 12 });
    await open(page);
    await fits(page);
    await connect(page);
    await expect(
      page.getByRole("button", { name: "GAN i4, battery low, 12 %" }),
    ).toBeVisible();
    await expect(page.locator('[data-part="cube-count"]')).toHaveText("1 of 5");
    await fits(page);

    await cube.turn("R");
    await expect(turn(page)).toHaveText("U");
    // A wrong turn is taken back by name.
    await cube.turn("B L");
    const guide = page.locator('[data-part="cube-guide"]');
    await expect(guide).toHaveAttribute("data-state", "undo");
    await expect(turn(page)).toHaveText("L'");
    await cube.turn("L'");
    await expect(turn(page)).toHaveText("B'");
    await cube.turn("B'");
    await expect(turn(page)).toHaveText("U");
    await expect(page.locator('[data-turned="now"]')).toHaveText("U");
    // A half turn is made in two.
    await cube.turn("U F");
    await expect(turn(page)).toHaveText("F");
    await cube.turn("F L' D");
    await expect(guide).toHaveText("Ready. Turn to start");
    await fits(page);

    await cube.turn(SOLUTION.split(" ")[0] ?? "");
    await expect(page.locator('[data-part="cube-running"]')).toBeVisible();
    await expect(page.locator('[data-look="back"]')).toHaveCount(0);
    await cube.turn(SOLUTION.split(" ").slice(1).join(" "));
    const review = page.locator('[data-part="cube-review"]');
    await expect(page.locator('[data-part="cube-facts"]')).toContainText(
      "6 turns",
    );
    await expect(
      review.getByRole("button", { name: /Scramble/ }),
    ).toBeVisible();
    await fits(page);
    await review.getByRole("button", { name: /Scramble/ }).click();
    await expect(review).toContainText(SCRAMBLE);

    // The keyboard goes through the views and on to the next scramble.
    await page.locator('[data-part="cube-result"]').hover();
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press("ArrowRight");
    await expect(review).toHaveAttribute("data-view", "rhythm");
    await page.keyboard.press("Space");
    await expect(turn(page)).toHaveText("R");
  });

test("a press on the ground round the time goes on", async ({ page }) => {
  const cube = await fakeGan(page);
  await open(page);
  await connect(page);
  await cube.turn(`${SCRAMBLE} ${SOLUTION}`);
  await page
    .locator('[data-part="cube-result"]')
    .click({ position: { x: 5, y: 5 } });
  await expect(turn(page)).toHaveText("R");
});

test("the address is asked only when the browser hides it, and once", async ({
  page,
}) => {
  await fakeGan(page);
  await open(page);
  await expect(field(page)).toHaveCount(0);
  await button(page, "Connect GAN i4").click();
  await expect(field(page)).toBeFocused();
  await expect(button(page, "Connect")).toBeDisabled();
  // Whatever stands round it, the address is what is kept.
  await field(page).evaluate((input) => {
    const data = new DataTransfer();
    data.setData("text", "MAC address: 02-00-00-00-ee-fe (GANi4)");
    input.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(field(page)).toHaveValue(MAC);
  await page.keyboard.press("Enter");
  await expect(turn(page)).toBeVisible();
  await page.getByRole("button", { name: /^GAN i4, battery/ }).click();
  await page.getByRole("menuitem", { name: "Disconnect" }).click();
  await button(page, "Connect GAN i4").click();
  await expect(turn(page)).toBeVisible();
  await expect(field(page)).toHaveCount(0);
});

test("a cube that tells its address is never asked about", async ({ page }) => {
  await fakeGan(page, { advert: true });
  await open(page);
  await button(page, "Connect GAN i4").click();
  await expect(turn(page)).toBeVisible();
});

test("each way it can fail says what happened and offers the same action", async ({
  page,
}) => {
  const cube = await fakeGan(page);
  await open(page);
  const panel = page.locator('[data-part="cube-panel"]');
  await button(page, "Connect GAN i4").click();
  await field(page).fill("02:00:00:00:EE:F0");
  await button(page, "Connect").click();
  await expect(panel).toContainText("Checking the address");
  await expect(panel).toContainText("No answer at this address", {
    timeout: 12_000,
  });
  await connect(page);
  await cube.turn(SCRAMBLE);
  await cube.turn("D'");
  await expect(page.locator('[data-part="cube-running"]')).toBeVisible();
  // A cube in the middle of a solve is called back first: it may have kept the turns. The
  // time runs on where it stood, and a line under it says so.
  const time = page.locator('[data-part="cube-running"] [data-clock]');
  const line = page.locator('[data-part="cube-running"] [role="status"]');
  const stood = (await time.boundingBox())?.y;
  await cube.drop(true);
  await expect(line).toHaveText("Reconnecting to the cube…");
  await expect(line).toBeInViewport({ ratio: 1 });
  expect((await line.boundingBox())?.height).toBeGreaterThan(10);
  expect((await time.boundingBox())?.y).toBe(stood);
  await expect(panel).toContainText("This solve is not counted.", {
    timeout: 25_000,
  });
  await expect(button(page, "Connect GAN i4")).toBeVisible();
});

test("a link that drops for a moment costs a running solve nothing", async ({
  page,
}) => {
  const cube = await fakeGan(page, { advert: true });
  await open(page);
  await button(page, "Connect GAN i4").click();
  await expect(turn(page)).toBeVisible();
  await cube.turn(SCRAMBLE);
  const [first = "", ...rest] = SOLUTION.split(" ");
  await cube.turn(first);
  await expect(page.locator('[data-part="cube-running"]')).toBeVisible();
  await cube.drop();
  await expect.poll(() => cube.links()).toBe(1);
  await expect(
    page.locator('[data-part="cube-running"] [role="status"]'),
  ).toHaveText("Solving…");
  await cube.turn(rest.join(" "));
  await expect(page.locator('[data-part="cube-facts"]')).toContainText(
    "6 turns",
  );
});

test("a chooser that was closed or left open leads back to the start", async ({
  page,
}) => {
  await fakeGan(page, { chooser: "dismiss" });
  await open(page);
  const panel = page.locator('[data-part="cube-panel"]');
  // Nothing connects before there is a scramble (cube-room-edges.spec.ts).
  await expect(button(page, "Connect GAN i4")).toBeEnabled();
  await page.keyboard.press("Enter");
  await expect(panel).toContainText("No cube chosen");
  await page.evaluate(() =>
    Object.assign((navigator as unknown as { bluetooth: object }).bluetooth, {
      requestDevice: () => new Promise(() => {}),
    }),
  );
  await page.keyboard.press("Enter");
  await expect(panel).toContainText("Connecting…");
  await page.keyboard.press("Escape");
  await expect(panel).toContainText("Start with a solved cube");
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/$/);
});

test("a press the moment the scramble has come connects like any other", async ({
  page,
}) => {
  await fakeGan(page, { chooser: "dismiss" });
  // Pressed as soon as the button can be, before anything else has its turn.
  await page.addInitScript(() => {
    const seen = new MutationObserver(() => {
      const on = [
        ...document.querySelectorAll<HTMLButtonElement>(
          '[data-part="cube-panel"] button:enabled',
        ),
      ].find((b) => b.textContent?.startsWith("Connect GAN i4"));
      if (!on) return;
      seen.disconnect();
      on.click();
    });
    seen.observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  });
  await open(page);
  await expect(page.locator('[data-part="cube-panel"]')).toContainText(
    "No cube chosen",
  );
});

test("the packet log waits in the menu and is saved from there", async ({
  page,
}) => {
  await fakeGan(page);
  await open(page);
  await expect(page.getByText("Packet log")).toHaveCount(0);
  await button(page, "More").click();
  await page.getByRole("menuitemcheckbox", { name: "Packet log" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-part="cube-panel"]')).toBeVisible();
  await connect(page);
  await page.getByRole("button", { name: /^GAN i4, battery/ }).click();
  const saved = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Save log" }).click();
  expect((await saved).suggestedFilename()).toBe("cubehaus-gan-i4.json");
});

test("timing by hand is one level in, the whole ground its button", async ({
  page,
}) => {
  await fakeGan(page);
  await open(page);
  await button(page, "Time by hand").click();
  const pad = page.locator('[data-part="cube-hand"]');
  const box = await pad.boundingBox();
  expect(box?.height).toBeGreaterThan(300);
  await page.keyboard.down("Space");
  await expect(pad).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(pad).toHaveAttribute("data-phase", "running");
  // A stop this soon would be no solve (60 ms).
  await page.waitForTimeout(150);
  await page.keyboard.press("Space");
  await expect(button(page, "Next solve")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button(page, "Connect GAN i4")).toBeVisible();
});
