import { readFile } from "node:fs/promises";
import { expect, test } from "./fixtures";

test.describe.configure({ timeout: 60_000 });
test("practice checks each position and exports only the local turn history", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/#/rooms/practice");
  const file = page.locator('[data-part="cube-way"] input[type="file"]');
  const moves = "R U F D B L R U F D B L".split(" ");
  const solves = Array.from({ length: 10 }, (_, i) => {
    const offsets = moves.map(
      (_, j) => j * (i < 5 ? 200 : 150) + (j >= 8 ? 900 : 0),
    );
    return {
      moves,
      offsets,
      ms: offsets.at(-1),
      scramble: "L' B' D' F' U' R' L' B' D' F' U' R'",
    };
  });
  const load = (rows: unknown[]) =>
    file.setInputFiles({
      name: "practice.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({ format: "cubehaus-turns-v1", solves: rows }),
      ),
    });
  await load([...solves, { ...solves[0], scramble: "R" }]);
  await expect(
    page.locator('[data-part="cube-way"] [role=alert]'),
  ).toBeVisible();
  await load(solves);
  const review = page.locator('[data-part="cube-review"]');
  // The session first, then the last solve's own rhythm.
  await expect(review).toContainText("3.10 s");
  await expect(review).toContainText("2.55 s");
  await review.getByRole("radio", { name: "Rhythm" }).click();
  await expect(review).toContainText("1.05 s");
  await review.getByRole("radio", { name: "Session" }).click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const save = page.waitForEvent("download");
  await review.getByRole("button", { name: "Save practice" }).click();
  expect(JSON.parse(await readFile(await (await save).path(), "utf8"))).toEqual(
    { format: "cubehaus-turns-v1", solves },
  );
  await page.reload();
  await expect(file).toBeAttached();
  await expect(review).toHaveCount(0);
});
