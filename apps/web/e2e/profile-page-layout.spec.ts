// The public page of a profile as the server writes it, on phones: with long times beside
// the longest names of puzzles, and for a person who gave no name.
import { profilePage } from "../server/profile-page";
import type { PublicProfile } from "../server/social";
import { expect, test } from "./fixtures";

const past = { s: 72_340, a5: 80_120, a12: 83_110, a100: 246_360 };
const profile: PublicProfile = {
  handle: "anna_cubes",
  name: "Anna",
  photo: null,
  wcaId: null,
  times: true,
  summary: {
    v: 1,
    off: 60,
    streak: 0,
    last: null,
    longest: 3,
    solves: 1200,
    cal: "0".repeat(371),
    end: "2026-11-22",
    ach: [],
    bests: [
      { e: "minx", ...past },
      { e: "pyram", ...past },
      { e: "sq1", ...past },
    ],
    pb: null,
  },
};
const page = (shown: PublicProfile) =>
  profilePage(shown, "en", "http://127.0.0.1", Date.UTC(2026, 10, 22, 12));

for (const width of [320, 360, 375, 390])
  test(`at ${width} px a puzzle's name and its times stand clear of each other`, async ({
    page: tab,
  }) => {
    await tab.setViewportSize({ width, height: 844 });
    await tab.route("**/u/anna_cubes", (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: page(profile),
      }),
    );
    await tab.goto("/u/anna_cubes");
    await expect(
      tab.locator('[data-part="profile-bests"] tbody tr'),
    ).toHaveCount(3);
    await tab.evaluate(() => document.fonts.ready.then(() => undefined));
    const gaps = await tab
      .locator('[data-part="profile-bests"] tbody tr')
      .evaluateAll((rows) =>
        rows.flatMap((row) => {
          const words = [...row.children].map((cell) => {
            const text = document.createRange();
            text.selectNodeContents(cell);
            return text.getBoundingClientRect();
          });
          return words
            .slice(1)
            .map((word, at) => word.left - (words[at]?.right ?? 0));
        }),
      );
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(3);
    expect(
      await tab.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });

test("a person without a name is called by the handle once", async ({
  page: tab,
}) => {
  await tab.route("**/u/anna_cubes", (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: page({ ...profile, name: "" }),
    }),
  );
  await tab.goto("/u/anna_cubes");
  await expect(tab.locator("h1")).toHaveText("@anna_cubes");
  await expect(
    tab.locator("main").getByText("@anna_cubes", { exact: true }),
  ).toHaveCount(1);
});

test("the reading setting leaves room for ao100 on the phone profile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?seed=4800&history=heavy&type=1.3&lang=ru#/profile");
  for (const name of ["profile-bests", "profile-barriers"]) {
    const section = page.locator(`[data-part="${name}"]`);
    await section.waitFor();
    await expect(section.locator("thead th").last()).toHaveText("ao100");
    expect(
      await section.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBe(0);
  }
});

test("enlarged times scroll with the milestones and keep their puzzle names", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?seed=4800&history=heavy&type=1.3&lang=ru#/profile");
  const bests = page.locator('[data-part="profile-bests"]');
  const barriers = page.locator('[data-part="profile-barriers"]');
  await barriers.waitFor();
  // The reading scale leaves tables alone. Enlarge their actual type as well.
  await page
    .locator('[data-part="profile-view"] table')
    .evaluateAll((tables) => {
      for (const table of tables)
        (table as HTMLElement).style.fontSize = "18.2px";
    });
  await bests.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  const end = await bests.evaluate((el) => el.scrollLeft);
  expect(end).toBeGreaterThan(0);
  await expect.poll(() => barriers.evaluate((el) => el.scrollLeft)).toBe(end);
  for (const section of [bests, barriers]) {
    const inset = await section.evaluate((el) => {
      const name = el.querySelector("tbody th");
      if (!name) throw Error("Missing puzzle");
      return (
        name.getBoundingClientRect().left - el.getBoundingClientRect().left
      );
    });
    expect(inset).toBe(0);
  }
});
