import { expect, test } from "./fixtures";
import { action, choose, createSession, switchSession } from "./helpers";

// One menu of choices for every system (screens/Choice.tsx; DESIGN.md section 17a).
const list = '[data-part="choice-list"]';

test("the keys open the list, move, find a line by its letters, choose and leave", async ({
  page,
}) => {
  await page.goto("/#/settings/look");
  const control = page.locator("#setting-holdingTop");
  await expect(control).toBeEnabled();
  await expect(control).toHaveAttribute("data-value", "D");
  // A screen reader hears a combobox named by its row, with the chosen word as its value.
  await expect(page.getByRole("combobox", { name: "Top colour" })).toHaveText(
    "Yellow",
  );
  await control.focus();
  await page.keyboard.press("ArrowDown");
  const lines = page.locator(`${list} [role="option"]`);
  await expect(page.locator(list)).toBeVisible();
  await expect(control).toHaveAttribute("aria-expanded", "true");
  await expect(lines).toHaveText([
    "White",
    "Yellow",
    "Green",
    "Red",
    "Blue",
    "Orange",
  ]);
  // It opens on the chosen line, and the control keeps the keyboard.
  await expect(lines.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(lines.nth(1)).toHaveAttribute("data-active", "true");
  await expect(control).toBeFocused();
  await expect(control).toHaveAttribute(
    "aria-activedescendant",
    (await lines.nth(1).getAttribute("id")) ?? "",
  );
  await page.keyboard.press("ArrowDown");
  await expect(lines.nth(2)).toHaveAttribute("data-active", "true");
  // No further than the ends.
  await page.keyboard.press("End");
  await expect(lines.nth(5)).toHaveAttribute("data-active", "true");
  await page.keyboard.press("ArrowDown");
  await expect(lines.nth(5)).toHaveAttribute("data-active", "true");
  await page.keyboard.press("Home");
  await expect(lines.nth(0)).toHaveAttribute("data-active", "true");
  // A letter finds a line.
  await page.keyboard.press("r");
  await expect(lines.nth(3)).toHaveAttribute("data-active", "true");
  // (Letters typed close together are one run: `rx` finds nothing and changes nothing.)
  await page.keyboard.press("x");
  await expect(lines.nth(3)).toHaveAttribute("data-active", "true");
  await page.waitForTimeout(800);
  await page.keyboard.press("b");
  await expect(lines.nth(4)).toHaveAttribute("data-active", "true");
  // Escape closes the list only: Settings stays, and nothing is chosen.
  await page.keyboard.press("Escape");
  await expect(page.locator(list)).toHaveCount(0);
  await expect(page.locator('[data-part="settings"]')).toBeVisible();
  await expect(control).toHaveAttribute("data-value", "D");
  await expect(control).toBeFocused();
  // Enter opens, Enter chooses.
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page.locator(list)).toHaveCount(0);
  await expect(control).toHaveAttribute("data-value", "U");
  await expect(control).toHaveText("White");
  await expect(control).toBeFocused();
  // Space opens and chooses too, and its release is not a second press.
  await page.keyboard.press("Space");
  await expect(page.locator(list)).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  await expect(page.locator(list)).toHaveCount(0);
  await expect(control).toHaveAttribute("data-value", "D");
  await choose(control, "U");
  await control.focus();
  // A letter on the closed control opens the list on the line it finds.
  await page.waitForTimeout(800);
  await page.keyboard.press("g");
  await expect(lines.nth(2)).toHaveAttribute("data-active", "true");
  // Tab leaves and takes the list with it.
  await page.keyboard.press("Tab");
  await expect(page.locator(list)).toHaveCount(0);
  await expect(control).toHaveAttribute("data-value", "U");
});

test("a press beside the list closes it and reaches nothing under it; the row's name opens it", async ({
  page,
}) => {
  await page.goto("/#/settings/look");
  const control = page.locator("#setting-holdingTop");
  await expect(control).toBeEnabled();
  await control.click();
  await expect(page.locator(list)).toBeVisible();
  // On another row's control: only this list closes.
  const other = await page.locator("#setting-holdingFront").boundingBox();
  if (!other) throw new Error("no control");
  await page.mouse.click(other.x + other.width / 2, other.y + other.height / 2);
  await expect(page.locator(list)).toHaveCount(0);
  await expect(page.locator("#setting-holdingFront")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await page.getByText("Top colour", { exact: true }).click();
  await expect(page.locator(list)).toBeVisible();
  await page.locator(`${list} [role="option"][data-value="U"]`).click();
  await expect(control).toHaveAttribute("data-value", "U");
  await expect(page.locator(list)).toHaveCount(0);
});

test("a mouse press after a touch keeps the list open and the tap chooses", async ({
  page,
}) => {
  await page.goto("/#/settings/timer");
  const control = page.locator("#setting-holdMs");
  await expect(control).toBeEnabled();
  await control.click();
  const line = page.locator(`${list} [role="option"][data-value="500"]`);
  await expect(line).toBeVisible();
  // iOS: the pointer's press is refused, and its mouse press still follows the touch. The
  // mouse press, refused too, leaves the keyboard on the control, so the list stays for
  // the click that chooses (a press that took the focus closed it first).
  const refused = await line.evaluate((element) => {
    const press = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
    });
    element.dispatchEvent(press);
    return press.defaultPrevented;
  });
  expect(refused).toBe(true);
  await line.dispatchEvent("click");
  await expect(control).toHaveAttribute("data-value", "500");
  await expect(page.locator(list)).toHaveCount(0);
});

for (const scheme of ["dark", "light"] as const)
  test(`the list takes its colours from the ${scheme} theme and stays on the screen`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 390, height: 560 });
    await page.goto("/#/settings/look");
    // At the foot of a short screen: little room under it, so the list stands over it.
    const control = page.locator("#setting-language");
    await expect(control).toBeEnabled();
    await control.evaluate((menu) => menu.scrollIntoView({ block: "end" }));
    await control.click();
    const lines = page.locator(list);
    await expect(lines).toBeVisible();
    const colours = await lines.evaluate((element) => {
      const root = getComputedStyle(document.documentElement);
      const probe = document.createElement("i");
      document.body.append(probe);
      const resolved = (value: string) => {
        probe.style.color = value;
        return getComputedStyle(probe).color;
      };
      const out = {
        ground: getComputedStyle(element).backgroundColor,
        // The ground itself, inside the plates' line (DESIGN.md section 17a, *A choice*).
        expected: resolved(root.getPropertyValue("--ground")),
        chosen: getComputedStyle(
          element.querySelector('[aria-selected="true"]') as Element,
        ).color,
        ink: resolved(root.getPropertyValue("--ink")),
      };
      probe.remove();
      return out;
    });
    expect(colours.ground).toBe(colours.expected);
    expect(colours.chosen).toBe(colours.ink);
    const box = await lines.boundingBox();
    const anchor = await control.boundingBox();
    if (!box || !anchor) throw new Error("no boxes");
    expect(box.x).toBeGreaterThanOrEqual(8);
    expect(box.x + box.width).toBeLessThanOrEqual(390 - 8 + 1);
    expect(box.y).toBeGreaterThanOrEqual(8);
    expect(box.y + box.height).toBeLessThanOrEqual(560 - 8 + 1);
    // Clear of the control it belongs to, over or under it.
    expect(
      box.y + box.height <= anchor.y + 1 ||
        box.y >= anchor.y + anchor.height - 1,
    ).toBe(true);
  });

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  test("a tap opens the list, its lines are a finger tall, a tap chooses", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "firefox", "no touch emulation");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/settings/timer");
    const control = page.locator("#setting-holdMs");
    await expect(control).toBeEnabled();
    await control.tap();
    const lines = page.locator(`${list} [role="option"]`);
    await expect(lines.first()).toBeVisible();
    // It comes in a little smaller: measured once it stands.
    await page
      .locator(list)
      .evaluate((element) =>
        Promise.all(element.getAnimations().map(({ finished }) => finished)),
      );
    for (const box of await lines.evaluateAll((all) =>
      all.map((line) => line.getBoundingClientRect().height),
    ))
      expect(box).toBeGreaterThanOrEqual(44);
    await page.locator(`${list} [role="option"][data-value="500"]`).tap();
    await expect(control).toHaveAttribute("data-value", "500");
    await expect(page.locator(list)).toHaveCount(0);
  });
});

test("a setting of solving holds for every session; one session can be set apart and brought back", async ({
  page,
}) => {
  // Inspection and the row that sets a session apart stand in the same list.
  await page.goto("/#/settings/timer");
  const inspection = page.locator("#setting-inspection");
  await expect(inspection).toBeEnabled();
  // No heading names a session: the rows are every session's.
  await expect(page.locator('[data-part="settings-scope"]')).toHaveCount(0);
  await expect(
    page.locator('[data-part="settings-section"] h2', { hasText: /session/i }),
  ).toHaveCount(0);
  await choose(inspection, "off");
  // One session: nothing to set apart from.
  await page.goto("/#/settings/timer");
  await expect(page.locator("#setting-apart")).toHaveCount(0);
  await page.locator('[data-place="timer"]').click();
  // A second session, of another puzzle, starts with it.
  await createSession(page, "Two", "222");
  await expect(page.locator("main")).toHaveAttribute("data-inspection", "off");
  await page.goto("/#/settings/timer");
  const apart = page.locator("#setting-apart");
  await expect(apart).toHaveAttribute("data-value", "off");
  // Set apart, nothing changes at that moment; from then on its changes are its own.
  await choose(apart, "on");
  await page.goto("/#/settings/timer");
  await expect(inspection).toHaveAttribute("data-value", "off");
  await choose(inspection, "official");
  await page.locator('[data-place="timer"]').click();
  await expect(page.locator("main[data-phase]")).not.toHaveAttribute(
    "data-inspection",
    "off",
  );
  await switchSession(page, "3×3");
  await expect(page.locator("main")).toHaveAttribute("data-inspection", "off");
  await page.goto("/#/settings/timer");
  await expect(inspection).toHaveAttribute("data-value", "off");
  await page.goto("/#/settings/timer");
  await expect(apart).toHaveAttribute("data-value", "off");
  // Brought back, the second session follows the others again.
  await page.locator('[data-place="timer"]').click();
  await switchSession(page, "Two");
  await page.goto("/#/settings/timer");
  await expect(apart).toHaveAttribute("data-value", "on");
  await choose(apart, "off");
  await page.goto("/#/settings/timer");
  await expect(inspection).toHaveAttribute("data-value", "off");
});

test("a line pressed with the mouse lies on the pressed ground, not on the pointer's", async ({
  page,
}) => {
  await page.goto("/#/settings/look");
  await page.locator("#setting-holdingTop").click();
  const line = page.locator(`${list} [role="option"]`).first();
  await line.hover();
  await expect(line).toHaveAttribute("data-active");
  const ground = () =>
    line.evaluate((option) => getComputedStyle(option).backgroundColor);
  const under = await ground();
  await page.mouse.down();
  await expect.poll(ground).not.toBe(under);
  await page.mouse.move(2, 2);
  await page.mouse.up();
});
