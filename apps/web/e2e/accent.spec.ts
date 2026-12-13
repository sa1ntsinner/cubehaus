import { expect, test } from "@playwright/test";

// The accent (DESIGN.md section 17c): the colour of the value in use and of the main
// action, picked in Settings › Appearance.
const at = (theme: string) =>
  `/?state=today&lang=en&theme=${theme}&now=2026-11-22T12:00#/settings/look`;
const choice = '[data-part="setting-accent-choice"]';

for (const theme of ["dark", "light"])
  test(`the accent is picked in Appearance and colours the value in use (${theme})`, async ({
    page,
  }) => {
    await page.goto(at(theme));
    const group = page.locator(choice);
    await expect(group).toBeVisible();
    await expect(group.locator('[role="radio"]')).toHaveCount(6);
    await expect(
      group.locator('[role="radio"][data-value="green"]'),
    ).toHaveAttribute("aria-checked", "true");
    const used = () =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement)
          .getPropertyValue("--accent")
          .trim(),
      );
    const green = await used();
    // Each sticker is read by its colour's name, and shows no word.
    const violet = group.locator('[role="radio"][data-value="violet"]');
    await expect(violet).toHaveAccessibleName("Violet");
    await violet.click();
    await expect(page.locator("html")).toHaveAttribute("data-accent", "violet");
    await expect(violet).toHaveAttribute("aria-checked", "true");
    expect(await used()).not.toBe(green);
    // No colour: the accent is the ink.
    await group.locator('[role="radio"][data-value="ink"]').click();
    await expect(page.locator("html")).toHaveAttribute("data-accent", "ink");
    const ink = await page.evaluate(() => {
      const probe = document.createElement("i");
      probe.style.color = "var(--accent)";
      document.body.append(probe);
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    });
    expect(ink).toBe(theme === "dark" ? "rgb(255, 255, 255)" : "rgb(0, 0, 0)");
  });
