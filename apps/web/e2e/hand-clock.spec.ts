import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The clock by hand in rooms and in Smart cube practice (DESIGN.md section 14e): a touch
// anywhere and any key stop it, as on the timer, and what stopped it does nothing more.

/** A finger put down at a point for `ms`, or until `held` says it was long enough. */
async function finger(
  page: Page,
  x: number,
  y: number,
  held: number | (() => Promise<void>),
) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y }],
  });
  if (typeof held === "number") await page.waitForTimeout(held);
  else await held();
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await cdp.detach();
}

const ID = "b".repeat(32);
async function room(page: Page) {
  const player = (i: number, name: string) => ({
    i,
    name,
    profile: false,
    times: [] as number[],
    results: [],
    sources: [],
    cubeReady: false,
  });
  const sent: Record<string, unknown>[] = [];
  const now = {
    id: ID,
    seat: 0,
    host: 0,
    round: 0,
    count: 5,
    limit: 5,
    format: "ao5",
    smart: false,
    scramble: "R U R' U' F2 L D2 B R2 U L2 D B2 U2 F R D L U2 B",
    receipts: [],
    expiresAt: Date.now() + 3_600_000,
    players: [player(0, "Guest zero"), player(1, "Player 1")],
  };
  await page.route("**/api/rooms", async (route) => {
    const asked = route.request().postDataJSON() as Record<string, unknown>;
    if (asked.action === "solve") {
      sent.push(asked);
      now.players[0]?.times.push(asked.ms as number);
    }
    await route.fulfill({ json: now });
  });
  await page.goto(`/?lang=en#/rooms/${ID}`);
  const attempt = page.locator('[data-part="room-attempt"]');
  await expect(attempt.locator("button[data-clock]")).toBeVisible();
  return { attempt, sent };
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  for (const [where, y] of [
    ["the middle", 420],
    ["the foot, over the button of the next solve", 800],
    ["the very top", 24],
  ] as const)
    test(`Smart cube practice by hand: a touch in ${where} stops the clock and the time stays`, async ({
      page,
    }) => {
      await page.goto("/?lang=en#/rooms/practice");
      await page.getByRole("button", { name: "Time by hand" }).click();
      const main = page.locator('main[data-part="cube-room"]');
      await expect(main.locator("button[data-clock]")).toBeVisible();
      await expect(main.locator("[data-move]").first()).toBeVisible({
        timeout: 15_000,
      });
      // The view has slid in: the clock lies where the finger comes down.
      await expect
        .poll(
          async () =>
            (await main.locator("button[data-clock]").boundingBox())?.x,
        )
        .toBe(16);
      await finger(page, 195, 420, () =>
        expect(main.locator("button[data-clock]")).toHaveAttribute(
          "data-phase",
          "ready",
        ),
      );
      await expect(main).toHaveAttribute("data-solving", "true");
      await page.waitForTimeout(700);
      await finger(page, 195, y, 80);
      await expect(main).toHaveAttribute("data-view", "result");
      const time = await main.locator("strong[data-clock]").textContent();
      await page.waitForTimeout(700);
      await expect(main).toHaveAttribute("data-view", "result");
      await expect(main.locator("strong[data-clock]")).toHaveText(time ?? "");
      expect(Number(time)).toBeGreaterThan(0.5);
      // The next press is the next solve.
      await main.getByRole("button", { name: /^Next solve/ }).tap();
      await expect(main).toHaveAttribute("data-view", "hand");
    });

  test("in a room a touch anywhere stops the clock, and nothing else can be pressed meanwhile", async ({
    page,
  }) => {
    const { attempt, sent } = await room(page);
    // The start is said as a phone has it.
    await expect(
      attempt.getByText("Hold the timer, then lift to start"),
    ).toBeVisible();
    await expect(attempt.getByText("Space")).toBeHidden();
    const pad = await attempt.locator("button[data-clock]").boundingBox();
    if (!pad) throw new Error("no clock");
    await finger(page, pad.x + pad.width / 2, pad.y + pad.height / 2, () =>
      expect(attempt).toHaveAttribute("data-phase", "ready"),
    );
    await expect(attempt).toHaveAttribute("data-phase", "running");
    for (const name of ["Transfer host", "Close round"])
      await expect(page.getByRole("button", { name })).toHaveCount(0);
    await expect(page.locator("main [data-back]").first()).toBeHidden();
    await page.waitForTimeout(500);
    // Where the way back stands at rest.
    await finger(page, 40, 30, 80);
    await expect(attempt.getByRole("button", { name: "Submit" })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`#/rooms/${ID}$`));
    await expect(page.locator("main [data-back]").first()).toBeVisible();
    expect(sent).toEqual([]);
  });

  test("in a room the other hand coming down after the stop does not send the result", async ({
    page,
  }) => {
    const { attempt, sent } = await room(page);
    const pad = await attempt.locator("button[data-clock]").boundingBox();
    if (!pad) throw new Error("no clock");
    await finger(page, pad.x + pad.width / 2, pad.y + pad.height / 2, () =>
      expect(attempt).toHaveAttribute("data-phase", "ready"),
    );
    await expect(attempt).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(500);
    await finger(page, 195, 420, 30);
    // Wherever Submit has come to stand, a second touch at once lands on it.
    const submit = attempt.getByRole("button", { name: "Submit" });
    const box = await submit.boundingBox();
    if (!box) throw new Error("no Submit");
    await finger(page, box.x + box.width / 2, box.y + box.height / 2, 30);
    await page.waitForTimeout(700);
    expect(sent).toEqual([]);
    await submit.tap();
    await expect.poll(() => sent.length).toBe(1);
  });
});

test("a long hold on a room's clock opens no menu", async ({ page }) => {
  const { attempt } = await room(page);
  const kept = await attempt.locator("button[data-clock]").evaluate((clock) => {
    const menu = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    });
    clock.dispatchEvent(menu);
    return menu.defaultPrevented;
  });
  expect(kept).toBe(true);
});

test("in a room the keys go from the start to the sent result", async ({
  page,
}) => {
  const { attempt, sent } = await room(page);
  await page.keyboard.press("Shift+Slash");
  const list = page.locator('[data-part="keys-help"]');
  await expect(list).toContainText("Submit");
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await page.keyboard.down("Space");
  await expect(attempt).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(attempt).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(400);
  await page.keyboard.press("Escape");
  await expect(attempt).toHaveAttribute("data-phase", "running");
  // Any other key stops, and the same hand's second press sends nothing.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  const shown = attempt.locator("strong[data-clock]");
  await expect(shown).toBeVisible();
  await page.waitForTimeout(600);
  expect(sent).toEqual([]);
  const time = Number(await shown.textContent());
  await page.keyboard.press("Digit2");
  await expect(shown).toHaveText((time + 2).toFixed(2));
  await page.keyboard.press("Space");
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.keyboard.press("Enter");
  await expect(page.getByText("Waiting for others")).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ action: "solve", penalty: true });
});

for (const [width, height] of [
  [844, 390],
  [568, 320],
] as const)
  test(`on a phone on its side a room's clock is in sight whole, ${width}×${height}`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width, height },
      hasTouch: true,
    });
    const page = await context.newPage();
    const { attempt } = await room(page);
    await expect(attempt.locator("button[data-clock]")).toBeInViewport({
      ratio: 1,
    });
    await expect(attempt.locator("[data-scramble]")).toBeInViewport({
      ratio: 1,
    });
    await context.close();
  });

test("in a room Cancel clicked under DNF leaves Space to the clock", async ({
  page,
}) => {
  const { attempt, sent } = await room(page);
  await attempt.getByRole("button", { name: "DNF" }).click();
  await attempt.getByRole("button", { name: "Cancel" }).click();
  await expect(attempt.getByText("Record DNF?")).toBeHidden();
  await page.keyboard.down("Space");
  await expect(attempt).toHaveAttribute("data-phase", "ready");
  await expect(attempt.getByText("Record DNF?")).toBeHidden();
  await page.keyboard.up("Space");
  await expect(attempt).toHaveAttribute("data-phase", "running");
  expect(sent).toEqual([]);
});

test("a room's address cut short says the link is wrong, and asks nobody", async ({
  page,
}) => {
  let asked = 0;
  await page.route("**/api/rooms", (route) => {
    asked++;
    return route.abort();
  });
  await page.goto("/?lang=en#/rooms/abc123");
  await expect(page.getByRole("alert")).toHaveText(
    "Room expired or link invalid",
  );
  await expect(page.getByRole("link", { name: "New room" })).toBeVisible();
  expect(asked).toBe(0);
});

test("Smart cube practice by hand: 2 sets +2, as in a room", async ({
  page,
}) => {
  await page.goto("/?lang=en#/rooms/practice");
  await page.getByRole("button", { name: "Time by hand" }).click();
  const main = page.locator('main[data-part="cube-room"]');
  await expect(main.locator("[data-move]").first()).toBeVisible({
    timeout: 15_000,
  });
  await page.keyboard.down("Space");
  await expect(main.locator("button[data-clock]")).toHaveAttribute(
    "data-phase",
    "ready",
  );
  await page.keyboard.up("Space");
  await expect(main).toHaveAttribute("data-solving", "true");
  await page.waitForTimeout(300);
  await page.keyboard.press("Enter");
  const shown = main.locator("strong[data-clock]");
  await expect(shown).toBeVisible();
  const time = Number(await shown.textContent());
  await page.waitForTimeout(600);
  await page.keyboard.press("Digit2");
  await expect(shown).toContainText((time + 2).toFixed(2));
});
