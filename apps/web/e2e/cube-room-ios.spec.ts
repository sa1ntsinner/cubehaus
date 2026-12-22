import { fakeGan } from "./fake-gan";
import { expect, test } from "./fixtures";

// The smart cube's room where the engine decides: Safari and the iPhone app give no focus
// to a button that is pressed, and send a tap's click after the finger is up.
test.use({ hasTouch: true });
const url = `/?test-scramble=${encodeURIComponent("R U")}#/rooms/practice`;

test("Escape closes the cube's menu first, wherever the focus is", async ({
  page,
}) => {
  await fakeGan(page);
  await page.goto(url);
  const room = page.locator('[data-part="cube-room"]');
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Packet log" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(room).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(room).toHaveCount(0);
});

test("a tap beside the menu only closes it", async ({ page }) => {
  const cube = await fakeGan(page, { advert: true });
  await page.goto(url);
  await page.getByRole("button", { name: "Connect GAN i4" }).tap();
  await expect(page.locator("[data-turn]")).toBeVisible();
  await cube.turn("R U U' R'");
  const late = page.getByRole("button", { name: "+2", exact: true });
  const cubeMenu = page.getByRole("button", { name: /^GAN i4, battery/ });
  await cubeMenu.tap();
  await expect(page.getByRole("menu")).toBeVisible();
  await late.tap();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(late).toHaveAttribute("aria-pressed", "false");
  await late.tap();
  await expect(late).toHaveAttribute("aria-pressed", "true");
});
