import { expect, test } from "./fixtures";

test("Escape leaves the first screen of rooms as it leaves any other, and the tab has its name", async ({
  page,
}) => {
  await page.goto("/#/competition");
  await page.locator('a[href="#/rooms"]').click();
  await expect(page.locator('main[data-part="room"] h1')).toHaveText("Compete");
  await expect(page).toHaveTitle("Compete · cubehaus");
  // An open menu takes the first Escape.
  await page.locator("#room-seats").click();
  await expect(page.locator('[data-part="choice-list"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-part="choice-list"]')).toHaveCount(0);
  await expect(page).toHaveURL(/#\/rooms$/);
  await page.keyboard.press("Escape");
  await expect(page.locator("main[data-timer-surface]")).toBeVisible();
  await expect(page).not.toHaveURL(/rooms|competition/);
});

test("Create room without a name puts the keys into the name", async ({
  page,
}) => {
  await page.goto("/#/rooms");
  const create = page.getByRole("button", { name: "Create room" });
  const name = page.locator("#room-name");
  await expect(create).toBeEnabled();
  await create.click();
  await expect(name).toBeFocused();
  // Spaces are no name either, and nothing is asked of the server.
  let asked = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/rooms")) asked++;
  });
  await name.fill("   ");
  await create.click();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("");
  expect(asked).toBe(0);
});

test("a room says what it waits for: itself, then the others", async ({
  page,
}) => {
  const id = "a".repeat(32);
  let answer = () => {};
  const asked = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const player = (i: number, name: string) => ({
    i,
    name,
    profile: false,
    times: [],
    results: [],
    sources: [],
    cubeReady: false,
  });
  let players = [player(0, "Guest zero")];
  await page.route("**/api/rooms", async (route) => {
    await asked;
    await route.fulfill({
      json: {
        id,
        seat: 0,
        host: 0,
        round: -1,
        count: 5,
        limit: 5,
        format: "ao5",
        smart: false,
        scramble: null,
        receipts: [],
        expiresAt: Date.now() + 3_600_000,
        players,
      },
    });
  });
  await page.goto(`/#/rooms/${id}`);
  const room = page.locator('main[data-part="room"]');
  await expect(room.getByRole("status")).toHaveText("Opening the room…");
  answer();
  // Alone, there is nobody to start with: no grey button, but the reason.
  await expect(room.getByText("Waiting for others")).toBeVisible();
  const start = room.getByRole("button", { name: "Start match" });
  await expect(start).toHaveCount(0);
  players = [...players, player(1, "Player 1")];
  await expect(start).toBeEnabled({ timeout: 10_000 });
  await expect(room.getByText("Waiting for others")).toHaveCount(0);
  // A seat is not left by a key.
  for (const key of ["Backquote", "Slash", "ControlOrMeta+KeyK", "Escape"])
    await page.keyboard.press(key);
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(new RegExp(`#/rooms/${id}$`));
});
