import { expect, test } from "./fixtures";

const at = (part: string) =>
  `/?state=train-learn&lang=en#/trainers/f2l/practice/${part}`;

test("the keys 1 to 4 of Order of the pairs are the plates as they stand, each with its digit", async ({
  page,
}) => {
  await page.goto(at("first"));
  const plates = page.locator('[data-part="f2l-slots-map"] > button');
  await expect(plates).toHaveCount(4);
  const order = await plates.evaluateAll((all) =>
    all.map((each) => ({
      slot: (each as HTMLElement).dataset.slot,
      open: !(each as HTMLButtonElement).disabled,
      digit: each.querySelector('[data-part="rec-option-key"]')?.textContent,
    })),
  );
  expect(order.map(({ slot }) => slot)).toEqual(["BL", "BR", "FL", "FR"]);
  for (const [i, { open, digit }] of order.entries())
    expect(digit).toBe(open ? String(i + 1) : undefined);
  const first = order.findIndex(({ open }) => open);
  await page.keyboard.press(`Digit${first + 1}`);
  await expect(plates.nth(first)).toHaveAttribute("data-picked", "");
});

for (const part of ["keyhole", "free"])
  test(`Space held down in ${part} is one press`, async ({ page }) => {
    await page.goto(at(part));
    const task = page.locator('main[data-trainers] [data-phase="asking"]');
    await expect(task).toBeVisible();
    await page.keyboard.down("Space");
    for (let i = 0; i < 9; i++) await page.keyboard.down("Space");
    await page.keyboard.up("Space");
    // One press shows the answer; ten would have gone on to other questions.
    await expect(
      page.locator('main[data-trainers] [data-phase="shown"]'),
    ).toBeVisible();
  });
