import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * The app's five places (DESIGN.md section 17h): one press from any screen to any other,
 * each kept as it was left, and nothing of them while something is timed.
 */
const at = (hash = "#/") =>
  `/?state=session&algorithms=1&lang=en&theme=dark${hash}`;
const places = (page: Page) => page.locator("[data-place]:visible");
const place = (page: Page, name: string) =>
  page.locator(`[data-place="${name}"]:visible`);
const here = (page: Page) => page.evaluate(() => location.hash);
const steady = (page: Page) =>
  expect(page.locator("html")).not.toHaveAttribute("data-nav", /./);

/** The screen asked for is in view: one given up before it came was not left anywhere. */
const come = async (page: Page) => {
  await expect(
    page.locator('[data-part="screen-layer"] main h1').last(),
  ).toBeVisible();
  await steady(page);
};

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the rail stands on the timer and on every screen, always in the same spots", async ({
    page,
  }) => {
    await page.goto(at());
    await expect(places(page)).toHaveCount(5);
    const spots = () =>
      places(page).evaluateAll((all) =>
        all.map((each) => {
          const { x, y } = each.getBoundingClientRect();
          return [each.getAttribute("data-place"), x, y];
        }),
      );
    const first = await spots();
    for (const [name, hash] of [
      ["practice", "#/trainers"],
      ["progress", "#/progress"],
      ["compete", "#/competition"],
      ["settings", "#/settings"],
    ] as const) {
      await place(page, name).click();
      await expect(page.locator("main h1").last()).toBeVisible();
      expect(await here(page)).toBe(hash);
      await expect(place(page, name)).toHaveAttribute("aria-current", "page");
      // Pressed, a place gives under the hand until its screen is in.
      await expect.poll(spots).toEqual(first);
      // Nothing of the screen lies under the rail.
      const left = await page
        .locator('[data-part="screen-layer"] > main')
        .evaluate((main) => main.getBoundingClientRect().left);
      expect(left).toBeGreaterThanOrEqual(80);
    }
    await place(page, "timer").click();
    expect(await here(page)).toBe("#/");
  });

  test("only a first screen opened directly uses the rail alone to go back", async ({
    page,
  }) => {
    const back = page.locator("main a[data-back]:visible");
    for (const hash of [
      "#/trainers",
      "#/progress",
      "#/progress/days",
      "#/competition",
      "#/competition/results",
      "#/people",
      "#/settings",
      "#/settings/data",
    ]) {
      // Changing only the hash from the timer pushes a screen in this document.
      await page.goto("about:blank");
      await page.goto(at(hash));
      // The screen itself, not the one that waits for its code.
      await expect(
        page.locator(
          'main :is([data-action="find"], [data-action="practice-find"], [data-action="settings-search"])',
        ),
        hash,
      ).toBeVisible();
      await expect(place(page, "timer")).toBeVisible();
      await expect(back, hash).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect.poll(() => here(page), hash).toMatch(/^(#\/)?$/);
      // Build 111 keeps Back on a push so the header still works while
      // the next exercise loads, even when the places are hidden.
      await page.goto(at(hash));
      await expect(back, hash).toHaveCount(1);
      await expect(back, hash).toHaveAttribute("href", "#/");
    }
    for (const hash of [
      "#/train/pll/learn",
      "#/settings/look/shown",
      "#/settings/account",
      "#/profile",
    ]) {
      await page.goto(at(hash));
      await expect(back, hash).toHaveCount(1);
    }
  });

  test("the open place stands on a ground of its own", async ({ page }) => {
    await page.goto(at("#/progress"));
    const ground = (name: string) =>
      place(page, name).evaluate(
        (link) => getComputedStyle(link).backgroundColor,
      );
    await expect(place(page, "progress")).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(await ground("compete")).toBe("rgba(0, 0, 0, 0)");
    expect(await ground("progress")).not.toBe("rgba(0, 0, 0, 0)");
  });

  test("the rail leaves with a hold and a solve, and comes back in its place", async ({
    page,
  }) => {
    await page.goto(at());
    await expect(places(page)).toHaveCount(5);
    const timer = page.locator("main[data-timer-surface]");
    const rail = page.locator('[data-part="rail"]');
    // No attempt starts without a scramble on screen.
    await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
      "data-ready",
      "true",
    );
    await page.keyboard.press("Space");
    await expect(timer).toHaveAttribute("data-phase", "inspecting");
    await expect(rail).toBeHidden();
    await page.keyboard.down("Space");
    await expect(timer).toHaveAttribute("data-phase", "ready");
    await page.keyboard.up("Space");
    await expect(timer).toHaveAttribute("data-phase", "running");
    await expect(rail).toBeHidden();
    await page.waitForTimeout(200);
    await page.keyboard.press("Space");
    await expect(rail).toBeVisible();
  });

  // `ready` is a held finger on the timer and a cube not yet looked at in these two: the
  // places were gone before the attempt, and stood there during the X-cross one.
  for (const [name, during] of [
    ["cross", "inspect"],
    ["xcross", "plan"],
  ] as const)
    test(`the rail stands until the inspection of ${name} begins`, async ({
      page,
    }) => {
      for (const [width, height] of [
        [1440, 900],
        [768, 1024],
      ] as const) {
        await page.setViewportSize({ width, height });
        await page.goto("about:blank");
        await page.goto(at(`#/trainers/${name}/practice`));
        const task = page.locator(`[data-trainer="${name}"]`);
        const rail = page.locator('[data-part="rail"]');
        await expect(task).toHaveAttribute("data-phase", "ready");
        await page.waitForTimeout(400);
        await expect(rail).toBeVisible();
        await page.locator('[data-action="tr-primary"]').click();
        await expect(task).toHaveAttribute("data-phase", during);
        await expect(rail).toBeHidden();
        await page.keyboard.press("Backquote");
        await page.waitForTimeout(300);
        await expect(task).toHaveAttribute("data-phase", during);
        await page.goto("about:blank");
        await page.goto(at(`#/trainers/${name}/practice`));
        await expect(task).toHaveAttribute("data-phase", "ready");
        await page.keyboard.press("Backquote");
        await expect.poll(() => here(page)).toBe("#/");
      }
    });

  test("a place is come back to where it was left, and Back stays in it", async ({
    page,
  }) => {
    await page.goto(at());
    await place(page, "settings").click();
    await come(page);
    await page.goto(at("#/settings/look"));
    await page.evaluate(() => {
      location.hash = "#/settings/look/sizes";
    });
    await expect.poll(() => here(page)).toBe("#/settings/look/sizes");
    await come(page);
    await place(page, "progress").click();
    await expect.poll(() => here(page)).toBe("#/progress");
    await place(page, "settings").click();
    await expect.poll(() => here(page)).toBe("#/settings/look/sizes");
    // One level up in Settings, then the timer: never Progress.
    await page.goBack();
    await expect.poll(() => here(page)).toBe("#/settings/look");
    await page.keyboard.press("Escape");
    await expect.poll(() => here(page)).toBe("#/");
    // Pressed where it is open: its first screen.
    await place(page, "settings").click();
    await page.evaluate(() => {
      location.hash = "#/settings/account";
    });
    await expect.poll(() => here(page)).toBe("#/settings/account");
    await place(page, "settings").click();
    await expect.poll(() => here(page)).toMatch(/^#\/settings(\/look)?$/);
  });

  test("a reload keeps the screen and what each place was left at", async ({
    page,
  }) => {
    await page.goto(at());
    await place(page, "practice").click();
    await page.evaluate(() => {
      location.hash = "#/train/pll/learn";
    });
    await expect.poll(() => here(page)).toBe("#/train/pll/learn");
    await come(page);
    await place(page, "progress").click();
    await expect.poll(() => here(page)).toBe("#/progress");
    await page.reload();
    await expect(place(page, "progress")).toHaveAttribute(
      "aria-current",
      "page",
    );
    await place(page, "practice").click();
    await expect.poll(() => here(page)).toBe("#/train/pll/learn");
    await page.keyboard.press("Backquote");
    await expect.poll(() => here(page)).toBe("#/");
  });

  test("the timer key and the rail's Timer lead to the timer while another place is on its way", async ({
    page,
  }) => {
    for (const [from, name, hash] of [
      ["#/progress", "practice", "#/trainers"],
      ["#/settings", "progress", "#/progress"],
    ] as const)
      for (const by of ["key", "link"]) {
        await page.goto("about:blank");
        await page.goto(at(from));
        await come(page);
        // In the very turn the address changes: nothing of the place is in view yet.
        const asked = await page.evaluate(
          ([name, by]) =>
            new Promise<string>((done) => {
              const link = (place: string) =>
                document.querySelector<HTMLElement>(
                  `[data-part="rail"] [data-place="${place}"]`,
                );
              window.addEventListener(
                "hashchange",
                () => {
                  const { hash } = location;
                  if (by === "link") link("timer")?.click();
                  else
                    document.body.dispatchEvent(
                      new KeyboardEvent("keydown", {
                        code: "Backquote",
                        key: "`",
                        bubbles: true,
                        cancelable: true,
                      }),
                    );
                  done(hash);
                },
                { once: true },
              );
              link(name)?.click();
            }),
          [name, by] as const,
        );
        expect(asked).toBe(hash);
        await expect
          .poll(() => here(page), `${from}, ${name}, ${by}`)
          .toBe("#/");
        await expect(page.locator('[data-part="screen-layer"]')).toHaveCount(0);
        await expect(place(page, "timer")).toHaveAttribute(
          "aria-current",
          "page",
        );
        // The place given up stays given up, and one Back does not find it.
        await steady(page);
        expect(await here(page)).toBe("#/");
      }
  });

  test("two presses at once open the last of them, and never leave the app", async ({
    page,
  }) => {
    await page.goto(at());
    for (const [first, second, hash] of [
      ["compete", "compete", /^#\/competition/],
      ["compete", "settings", /^#\/settings/],
      ["settings", "timer", /^(#\/)?$/],
      ["timer", "timer", /^(#\/)?$/],
    ] as const) {
      await place(page, "progress").click();
      await expect.poll(() => here(page)).toBe("#/progress");
      await steady(page);
      await page.evaluate(
        (names) => {
          for (const name of names)
            document
              .querySelector<HTMLElement>(
                `[data-part="rail"] [data-place="${name}"]`,
              )
              ?.click();
        },
        [first, second],
      );
      await expect.poll(() => here(page)).toMatch(hash);
      await page.waitForTimeout(300);
      expect(await here(page)).toMatch(hash);
      await expect(places(page)).toHaveCount(5);
      // One place over the timer, whatever was pressed.
      if (second !== "timer") await page.goBack();
      await expect.poll(() => here(page)).toMatch(/^(#\/)?$/);
    }
  });

  test("between the solves of a competition no key leaves it but its own", async ({
    page,
  }) => {
    await page.goto(at("#/competition"));
    await expect(page.locator("main h1").last()).toBeVisible();
    await expect(page.locator('main[data-part="competition"]')).toHaveAttribute(
      "data-stage",
      "start",
    );
    // The stage as the screen marks it (competition/Competition.tsx).
    await page.evaluate(() => {
      const main = document.querySelector('main[data-part="competition"]');
      main?.setAttribute("data-stage", "pause");
    });
    for (const key of ["Backquote", "Slash", "ControlOrMeta+KeyK"]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(150);
      expect(await here(page)).toBe("#/competition");
    }
  });

  test("a page is where it was scrolled to", async ({ page }) => {
    await page.goto(at("#/progress"));
    await expect(page.locator("main h1").last()).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollHeight -
            document.documentElement.clientHeight,
        ),
      )
      .toBeGreaterThan(300);
    await page.mouse.move(900, 500);
    await page.mouse.wheel(0, 300);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(300);
    await place(page, "compete").click();
    await expect.poll(() => here(page)).toBe("#/competition");
    await place(page, "progress").click();
    await expect.poll(() => here(page)).toBe("#/progress");
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(300);
    await place(page, "progress").click();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  });

  test("the keys: W and the comma from the timer, ` back to it, a letter when one types", async ({
    page,
  }) => {
    await page.goto(at());
    await expect(places(page)).toHaveCount(5);
    for (const [key, hash] of [
      ["KeyW", "#/competition"],
      ["Comma", "#/settings"],
      ["KeyT", "#/progress"],
      ["KeyQ", "#/trainers"],
    ] as const) {
      await page.keyboard.press(key);
      await expect.poll(() => here(page)).toBe(hash);
      await expect(page.locator("main h1").last()).toBeVisible();
      await page.keyboard.press("Backquote");
      await expect.poll(() => here(page)).toBe("#/");
      await expect(place(page, "timer")).toHaveAttribute(
        "aria-current",
        "page",
      );
    }
  });
});

test.describe("on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("the phone bar is the only way to Timer on a place's first screen", async ({
    page,
  }) => {
    for (const name of ["practice", "progress", "compete", "settings"]) {
      await page.goto(at());
      await place(page, name).tap();
      await come(page);
      await expect(
        page.locator('[data-part="screen-layer"]'),
      ).not.toHaveAttribute("data-moving", "");
      await expect(place(page, "timer")).toBeInViewport();
      await expect(
        page.locator('main [data-back][href="#/"]:visible'),
      ).toHaveCount(0);
      await place(page, "timer").tap();
      await expect(page.locator('[data-part="screen-layer"]')).toHaveCount(0);
    }
  });

  test("opened from the timer a place slides in over it, and stands where it was scrolled to", async ({
    page,
  }) => {
    await page.goto("/?state=session&lang=en&theme=dark#/progress");
    await expect(page.locator("main h1").last()).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => {
          window.scrollTo(0, 200);
          return scrollY;
        }),
      )
      .toBe(200);
    await page.waitForTimeout(100);
    await place(page, "timer").tap();
    await expect(page.locator('[data-part="screen-layer"]')).toHaveCount(0);
    await page.evaluate(() => {
      const seen = window as unknown as { offs: number };
      seen.offs = 0;
      const look = () => {
        const over = document.querySelector('[data-part="screen-layer"]');
        const left = over?.getBoundingClientRect().left ?? 0;
        if (left > 1 && left < innerWidth - 1) seen.offs++;
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await place(page, "progress").tap();
    await expect(page.locator("main h1").last()).toBeVisible();
    await page.waitForFunction(() => !document.documentElement.dataset.nav);
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { offs: number }).offs),
      )
      .toBeGreaterThan(3);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(200);
  });

  test("while a place is still loading the timer stays as it is", async ({
    page,
  }) => {
    await page.goto("/?state=session&lang=en&theme=light");
    await expect(place(page, "practice")).toBeVisible();
    // What is not here yet takes its time.
    await page.route("**/assets/**", async (route) => {
      await new Promise((done) => setTimeout(done, 600));
      await route.continue();
    });
    await page.evaluate(() => {
      const seen = window as unknown as { dims: number[] };
      seen.dims = [];
      const look = () => {
        const over = document.querySelector('[data-part="screen-layer"]');
        const dim = document.querySelector('[data-part="under-dim"]');
        if (over && dim && !over.querySelector("main"))
          seen.dims.push(Number(getComputedStyle(dim).opacity));
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await place(page, "practice").tap();
    await expect(
      page.locator('[data-part="screen-layer"] main').first(),
    ).toBeVisible();
    const dims = await page.evaluate(
      () => (window as unknown as { dims: number[] }).dims,
    );
    expect(dims.length).toBeGreaterThan(3);
    expect(Math.max(...dims)).toBe(0);
  });

  for (const width of [320, 360, 375, 390, 414, 430])
    test(`at ${width} px the names under the glyphs are read and never touch`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 740 });
      await page.goto("/?state=session&lang=ru&theme=dark#/progress");
      await expect(places(page)).toHaveCount(5);
      const names = await page
        .locator('[data-part="bar"] [data-part="place-name"]')
        .evaluateAll((all) =>
          all.map((name) => {
            const words = document.createRange();
            words.selectNodeContents(name);
            const { left, right, width } = words.getBoundingClientRect();
            return {
              left,
              right,
              width,
              size: Number.parseFloat(getComputedStyle(name).fontSize),
            };
          }),
        );
      if (width < 360) {
        expect(names.every((name) => name.width === 0)).toBe(true);
        return;
      }
      for (const [i, name] of names.entries()) {
        expect(name.size).toBeGreaterThanOrEqual(11);
        expect(name.right).toBeLessThanOrEqual(width - 3);
        const before = names[i - 1];
        if (before) expect(name.left - before.right).toBeGreaterThanOrEqual(3);
      }
    });

  test("the row at the foot has the glyphs where the timer has them, with words", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "One engine's touches are enough");
    await page.goto(at());
    await expect(places(page)).toHaveCount(4);
    const centre = async (name: string) => {
      const box = await place(page, name)
        .locator('[data-part="nav-icon"]')
        .boundingBox();
      if (!box) throw new Error(`no ${name}`);
      return box.x + box.width / 2;
    };
    const four = ["practice", "progress", "compete", "settings"];
    const before = await Promise.all(four.map(centre));
    await place(page, "progress").tap();
    await expect.poll(() => here(page)).toBe("#/progress");
    await steady(page);
    await expect(places(page)).toHaveCount(5);
    const after = await Promise.all(four.map(centre));
    for (const [i, x] of before.entries()) expect(after[i]).toBeCloseTo(x, 0);
    await expect(place(page, "practice")).toContainText("Practice");
    // From one place to another at once, and home by the first of them.
    await place(page, "settings").tap();
    await expect.poll(() => here(page)).toBe("#/settings");
    await place(page, "timer").tap();
    await expect.poll(() => here(page)).toBe("#/");
  });

  test("the last thing on a page stands clear of the row, and a drill has the foot to itself", async ({
    page,
  }) => {
    for (const hash of [
      "#/settings",
      "#/progress",
      "#/competition",
      "#/today",
      "#/trainers",
      "#/train/pll/learn",
    ]) {
      await page.goto(at(hash));
      await expect(places(page)).toHaveCount(5);
      await expect(page.locator("main h1").last()).toBeAttached();
      if (hash === "#/trainers" || hash === "#/train/pll/learn") {
        // The next step stands over the row before anything is scrolled too.
        const foot = page.locator('[data-part="part-foot"] > a').last();
        await expect(foot).toBeVisible();
        const [end, row] = await Promise.all([
          foot.evaluate((each) => each.getBoundingClientRect().bottom),
          page
            .locator('[data-part="bar"]')
            .evaluate((each) => each.getBoundingClientRect().top),
        ]);
        expect(end, hash).toBeLessThanOrEqual(row);
      }
      // Read again until what the screen counts has come and the end is the end.
      const under = () =>
        page.evaluate(() => {
          window.scrollTo(0, document.documentElement.scrollHeight);
          const bar = document
            .querySelector('[data-part="bar"]')
            ?.getBoundingClientRect();
          if (!bar) throw new Error("no row");
          return [
            ...document.querySelectorAll<HTMLElement>(
              '[data-part="screen-layer"] :is(a, button, input)',
            ),
          ]
            .filter((each) => each.checkVisibility())
            .filter((each) => each.getBoundingClientRect().bottom > bar.top + 1)
            .map((each) => each.outerHTML.slice(0, 90));
        });
      await expect.poll(under, hash).toEqual([]);
    }
    await page.goto(at("#/trainers/cross/practice"));
    await expect(page.locator('[data-part="tr-task"]')).toBeVisible();
    await expect(places(page)).toHaveCount(0);
  });

  for (const width of [360, 390, 430])
    test(`the words of the row stand apart from each other and from the edge at ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 700 });
      for (const language of ["en", "ru"]) {
        await page.goto(
          at("#/progress").replace("lang=en", `lang=${language}`),
        );
        await expect(places(page)).toHaveCount(5);
        await page.evaluate(() => document.fonts.ready);
        const words = await page
          .locator('[data-part="bar"] [data-part="place-name"]')
          .evaluateAll((all) =>
            all.map((each) => {
              const { left, right } = each.getBoundingClientRect();
              return { left, right };
            }),
          );
        expect(words).toHaveLength(5);
        expect(words[0]?.left, language).toBeGreaterThanOrEqual(3);
        expect(words[4]?.right, language).toBeLessThanOrEqual(width - 3);
        for (const [i, word] of words.entries())
          if (i > 0)
            expect(
              word.left - (words[i - 1]?.right ?? 0),
              `${language} ${i}`,
            ).toBeGreaterThanOrEqual(3);
      }
    });
});
