import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action } from "./helpers";

/** Every set's page and its cases on the smallest phone (DESIGN.md section 14c). */
test.use({ viewport: { width: 320, height: 568 }, hasTouch: true });

const open = (page: Page, route: string, lang = "ru") =>
  page.goto(`/?state=learn-ten&algorithms=1&lang=${lang}&theme=dark#/${route}`);
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
/** How many lines each of the words stands on. */
const lines = (page: Page, name: string) =>
  part(page, name).evaluateAll((all) =>
    all.map((each) => {
      const range = document.createRange();
      range.selectNodeContents(each);
      const tops = [...range.getClientRects()].map((r) => Math.round(r.top));
      return `${each.textContent}: ${new Set(tops).size}`;
    }),
  );

test("a case's name under its picture stands on one line", async ({ page }) => {
  for (const set of [
    "f2l",
    "sb",
    "ls-right",
    "ls-front",
    "coll",
    "oh-oll",
    "two-oll",
    "two-pbl",
    "two-adj",
    "four-parity",
    "five-l2e",
  ]) {
    await open(page, `train/${set}/learn`);
    await expect(part(page, "tile-name").first()).toBeVisible();
    const broken = (await lines(page, "tile-name")).filter(
      (each) => !each.endsWith(": 1"),
    );
    expect(broken, set).toEqual([]);
  }
});

test("the steps of the cross are named on two lines at most, no letter alone", async ({
  page,
}) => {
  await open(page, "train/cross/learn");
  const last = page.getByText("Закрыв глаза", { exact: true });
  await expect(last).toBeVisible();
  const { height, line } = await last.evaluate((each) => ({
    height: each.getBoundingClientRect().height,
    line: Number.parseFloat(getComputedStyle(each).lineHeight),
  }));
  expect(height).toBeLessThan(line * 2.5);
});

test("the two pictures of a case are squares side by side", async ({
  page,
}) => {
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const set of ["two-anti", "ls-right"]) {
      await open(page, `train/${set}/learn`);
      await page.locator("li[data-case-id] button").first().click();
      const head = part(page, "train-case-head").first();
      const second = head.locator('> [data-part="case-diagram"]');
      await expect(second).toBeVisible();
      const boxes = await head
        .locator("> *")
        .evaluateAll((all) =>
          all.map((each) => each.getBoundingClientRect().toJSON()),
        );
      expect(boxes).toHaveLength(2);
      for (const box of boxes)
        expect(Math.abs(box.width - box.height), set).toBeLessThan(2);
    }
  }
});

test("the button of a group names its set with it", async ({ page }) => {
  for (const [group, word] of [
    ["vls/learn/none", "Учить VLS без рёбер"],
    ["zbll/learn/t", "Учить ZBLL T"],
    ["ollcp/learn/27", "Учить OLLCP 27"],
    ["sb/learn", "Учить второй блок"],
  ] as const) {
    await open(page, `train/${group}`);
    await expect(action(page, "part-go")).toHaveText(word);
  }
});

test("a new case of another puzzle can be told from its neighbours on a dark page", async ({
  page,
}) => {
  await open(page, "train/four-parity/learn");
  const picture = part(page, "know-diagram").first();
  await expect(picture).toHaveAttribute("data-know", "new");
  // Its sides say which case it is; the blue ones are the darkest.
  const contrast = await picture.evaluate((each) => {
    const probe = each.appendChild(document.createElement("i"));
    probe.style.color = "var(--pz-blue)";
    const rgb = (value: string) =>
      (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const blue = rgb(getComputedStyle(probe).color);
    probe.remove();
    const clear = Number(getComputedStyle(each).opacity);
    const light = (of: number[]) =>
      of
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((sum, v, i) => sum + v * ([0.2126, 0.7152, 0.0722][i] ?? 0), 0);
    return (light(blue.map((v) => v * clear)) + 0.05) / 0.05;
  });
  expect(contrast).toBeGreaterThan(2);
});

test("an exercise's name on the first screen breaks at a space, never inside a word", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    "/?state=learn-known&algorithms=1&lang=ru&theme=dark#/trainers",
  );
  const name = part(page, "cell-word").filter({ hasText: "тайм-атака" });
  await expect(name).toBeVisible();
  const tops = await name.evaluate((each) => {
    const text = document.createTreeWalker(each, NodeFilter.SHOW_TEXT);
    while (text.nextNode()) {
      const from = text.currentNode.textContent?.indexOf("тайм-атака") ?? -1;
      if (from < 0) continue;
      const range = document.createRange();
      range.setStart(text.currentNode, from);
      range.setEnd(text.currentNode, from + "тайм-атака".length);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top)))
        .size;
    }
    return 0;
  });
  expect(tops).toBe(1);
});

test("on a desktop every row of a set begins under the one above it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=empty&algorithms=1&lang=ru&theme=dark#/train/f2l");
  const left = (what: string) =>
    page
      .locator(what)
      .first()
      .evaluate((each) => Math.round(each.getBoundingClientRect().left));
  await expect(page.locator("li[data-case-id] svg").first()).toBeVisible();
  const cases = await left("li[data-case-id] svg");
  expect(
    Math.abs((await left('[data-part="ideas"] svg')) - cases),
  ).toBeLessThan(5);
  // The slots come with the first case known.
  await page.goto(
    "/?state=learn-fast&algorithms=1&lang=ru&theme=dark#/train/f2l",
  );
  await expect(part(page, "slot-choice")).toBeVisible();
  const row = await left("li[data-case-id] button");
  expect(
    Math.abs((await left('[data-part="slot-choice"]')) - row),
  ).toBeLessThan(5);
  // The mark of a heading that is a door stays by its last word.
  await page.goto(
    "/?state=empty&algorithms=1&lang=ru&theme=dark#/train/oll/learn",
  );
  const door = part(page, "train-group-name").locator("a").first();
  await expect(door).toBeVisible();
  const gap = await door.evaluate((each) => {
    const words = document.createRange();
    words.selectNodeContents(each.firstChild as Node);
    const last = [...words.getClientRects()].at(-1);
    const mark = each.querySelector("svg")?.getBoundingClientRect();
    return (mark?.left ?? 0) - (last?.right ?? 0);
  });
  expect(gap).toBeLessThan(8);
  expect(gap).toBeGreaterThanOrEqual(0);
});

test("a finger down on Practice begins its read, so the screen is there whole", async ({
  page,
}) => {
  await page.goto("/?state=learn-ten&algorithms=1&lang=ru&theme=dark");
  const picture = action(page, "trainers");
  await expect(picture).toBeVisible();
  // The database opens a while after the timer is there and says nothing of it, so the
  // finger comes down a few times; the screen itself is asked for after.
  for (let i = 0; i < 6; i++) {
    await picture.dispatchEvent("pointerover", { pointerType: "touch" });
    await page.waitForTimeout(400);
  }
  const first = await page.evaluate(
    () =>
      new Promise<string | null>((done) => {
        const seen = () => {
          const main = document.querySelector('main[data-part="practice"]');
          if (!main) return;
          watch.disconnect();
          done(main.getAttribute("data-for"));
        };
        const watch = new MutationObserver(seen);
        watch.observe(document.body, { childList: true, subtree: true });
        location.hash = "#/trainers";
      }),
  );
  expect(first).toBe("learner");
});

test.describe("on a phone's fine screen", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  test("the plate over an exercise has its whole name beside a long way back", async ({
    page,
  }) => {
    await page.goto("/?state=learn-fast&algorithms=1&lang=ru#/settings");
    await expect(page.locator("main h1").first()).toBeVisible();
    await page.evaluate(() => {
      location.hash = "#/trainers/pair/practice";
    });
    const name = page.locator(
      '[data-action="tr-exercise"] [data-part="choice-value"]',
    );
    // The settings' plate comes last and takes its room from the line.
    await expect(page.locator('[data-action="tr-setup"]')).toBeVisible();
    // The least part of a pixel too little is three dots in place of the last letters.
    const short = await name.evaluate((el) => {
      const box = el.getBoundingClientRect().width;
      const plate = el.closest<HTMLElement>('[data-action="tr-exercise"]');
      if (plate) plate.style.flexShrink = "0";
      return el.getBoundingClientRect().width - box;
    });
    expect(short).toBeLessThan(1 / 64);
  });
});

test("a scramble on two lines leaves no one or two moves alone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const of of ["oll", "pll"]) {
    await page.goto(
      `/?state=learn-fast&algorithms=1&lang=en#/trainers/${of}/practice/cube`,
    );
    const moves = page.locator('[data-part="train-scramble"] [data-move]');
    await expect(moves.first()).toBeVisible();
    // The same line with every length a scramble has.
    const last = await moves.first().evaluate((first) => {
      const line = first.closest<HTMLElement>('[data-part="train-scramble"]');
      if (!line) return [];
      const all = [...line.children];
      return [9, 10, 11, 12, 13].map((n) => {
        line.replaceChildren(
          ...Array.from({ length: n }, (_, i) =>
            (all[1 + (i % (all.length - 1))] as Element).cloneNode(true),
          ),
        );
        const tops = [...line.children].map((each) =>
          Math.round(
            each.querySelector("[data-move]")?.getBoundingClientRect().top ?? 0,
          ),
        );
        const lines = [...new Set(tops)];
        return lines.length < 2
          ? 3
          : tops.filter((top) => top === lines.at(-1)).length;
      });
    });
    for (const n of last) expect(n).toBeGreaterThan(2);
  }
});

test("Practice does not wait for own algorithms that none of its pictures show", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // A fast solver with an algorithm of their own for the T perm, not the one in use.
  await page.goto("/?state=learn-fast&algorithms=1&lang=en");
  await expect(page.locator('[data-action="trainers"]').first()).toBeVisible();
  const started: string[] = [];
  page.on("worker", (worker) => started.push(worker.url()));
  await page.locator('[data-action="trainers"]').first().click();
  await expect(
    page.locator('[data-part="practice-worst"] li').first(),
  ).toBeVisible();
  expect(started.filter((url) => url.includes("paste"))).toEqual([]);
});

test("a case's page tells a learner less and explains a cuber's word", async ({
  page,
}) => {
  const open = async (state: string) => {
    await page.goto(
      `/?state=${state}&algorithms=1&lang=en#/train/pll/learn/c/pll-03210132`,
    );
    await expect(
      page.locator('[data-part="train-alg-row"]').first(),
    ).toBeVisible();
  };
  await page.setViewportSize({ width: 390, height: 844 });
  const note = page.locator(
    '[data-part="train-case"] [data-part="train-recognise"]',
  );
  const setup = page.locator(
    '[data-part="train-case"] [data-action="train-setup"]',
  );
  await open("empty");
  await expect(note).toContainText("eadlights (two corners of one colour)");
  await expect(setup).toHaveCount(0);
  await open("learn-fast");
  await expect(note).toContainText("eadlights");
  await expect(note).not.toContainText("two corners");
  await expect(setup).toBeVisible();
});

test("the letters of a slot stand in the middle of their button on a case's page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    "/?state=learn-ten&algorithms=1&lang=ru#/train/f2l/learn/c/f2l-4200",
  );
  const slots = page.locator(
    '[data-part="train-pair-foot"] [data-action="train-slot"]',
  );
  await expect(slots.first()).toBeVisible();
  for (const [left, right] of await slots.evaluateAll((all) =>
    all.map((each) => {
      const range = document.createRange();
      range.selectNodeContents(each);
      const [box, text] = [
        each.getBoundingClientRect(),
        range.getBoundingClientRect(),
      ];
      return [text.left - box.left, box.right - text.right] as const;
    }),
  ))
    expect(Math.abs(left - right)).toBeLessThan(3);
});

test("a key pressed as the page comes up still leads back to the timer", async ({
  page,
}) => {
  // The address changes with the first drawing, before the page has run on.
  await page.addInitScript(() => {
    new MutationObserver((_, watch) => {
      if (!document.querySelector('[data-action="trainers"]')) return;
      watch.disconnect();
      location.hash = "#/trainers/worst";
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("/?state=learn-pairs&algorithms=1&lang=en");
  await expect(page.locator('[data-part="run-progress"]')).toBeVisible();
  await page.locator("[data-back]").first().click();
  await expect(page).not.toHaveURL(/#\/tr/);
});

test("a learner is told what a scramble in an exercise is for, a fast solver is not", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const scramble = page.locator('[data-part="train-scramble"] [data-move]');
  const hint = page.locator('[data-part="train-hint"]');
  for (const [state, told] of [
    ["learn-ten", true],
    ["learn-fast", false],
  ] as const) {
    await page.goto(
      `/?state=${state}&algorithms=1&lang=en#/trainers/f2l/practice`,
    );
    await expect(scramble.first()).toBeVisible();
    if (told) await expect(hint).toContainText("Scramble a solved cube");
    else await expect(hint).not.toContainText("Scramble a solved cube");
  }
});

for (const [where, width, height, under] of [
  ["an upright tablet", 820, 1180, 48],
  ["a phone on its side", 844, 390, 12],
  ["a small phone on its side", 667, 375, 12],
] as const)
  test.describe(`on ${where}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });

    test("the next step stands in one place on every screen", async ({
      page,
    }) => {
      for (const [route, button] of [
        ["trainers", "practice-go"],
        ["train/oll/drill", "case-try"],
        ["train/coll/learn", "part-go"],
        ["train/cross/learn", "part-go"],
        ["train/f2l/learn/c/f2l-0230", "case-try"],
      ] as const) {
        // Nothing answered yet: one button everywhere, no second beside it.
        await page.goto(
          `/?state=empty&algorithms=1&lang=ru&theme=dark#/${route}`,
        );
        const go = action(page, button);
        await expect(go).toBeVisible();
        await expect
          .poll(async () => {
            const box = await go.boundingBox();
            return box
              ? [box.x, box.y, box.width, box.height].map(Math.round)
              : [];
          }, route)
          .toEqual([
            Math.round((width - 420) / 2),
            height - under - 54,
            420,
            54,
          ]);
      }
    });
  });

test.describe("on an upright tablet", () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true });

  test("what a lesson begins stands by its words, and a time clear of its moves", async ({
    page,
  }) => {
    const box = async (name: string) => {
      const at = await part(page, name).first().boundingBox();
      return { top: at?.y ?? -1, end: (at?.y ?? -1) + (at?.height ?? 0) };
    };
    for (const [route, under] of [
      ["train/oll/drill", "lesson-cases"],
      ["train/f2l/drill", "ideas"],
    ] as const) {
      await page.goto(
        `/?state=empty&algorithms=1&lang=ru&theme=dark#/${route}`,
      );
      await expect(part(page, under)).toBeVisible();
      const plate = await box("play-plate");
      const cases = await box(under);
      const foot = await action(page, "case-try").boundingBox();
      expect(cases.top - plate.end, route).toBeLessThan(80);
      expect((foot?.y ?? 0) - cases.end, route).toBeGreaterThan(80);
    }
    await page.goto(
      "/?state=learn-fast&algorithms=1&lang=ru&theme=dark#/train/pll/learn",
    );
    await part(page, "train-case-list").getByRole("button").first().click();
    await action(page, "case-try").click();
    await action(page, "case-start").click();
    await action(page, "case-stop").click();
    await expect(action(page, "case-worked")).toBeVisible();
    const moves = await box("try-moves");
    const time = await box("try-time");
    expect(time.top - moves.end).toBeGreaterThanOrEqual(24);
  });
});

test.describe("on an upright tablet's list", () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true });

  test("the ideas begin on the edge of the cases under them", async ({
    page,
  }) => {
    const left = (name: string) =>
      page
        .locator(`[data-part="${name}"] svg`)
        .first()
        .evaluate((el) => el.getBoundingClientRect().left);
    await open(page, "train/f2l/learn");
    await expect(part(page, "ideas").locator("svg").first()).toBeVisible();
    await expect(part(page, "train-case-list").first()).toBeVisible();
    expect(
      Math.abs((await left("ideas")) - (await left("train-case-list"))),
    ).toBeLessThanOrEqual(2);
  });
});

test.describe("on a wide window", () => {
  test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false });

  test("the ways to get faster begin on the edge of the cases over them", async ({
    page,
  }) => {
    const left = async (name: string) =>
      (await part(page, name).first().boundingBox())?.x ?? -1;
    for (const set of ["zbll", "ollcp", "vls", "two-pbl", "pll"]) {
      await open(page, `train/${set}/learn`);
      await expect(part(page, "faster")).toBeAttached();
      const cases = page
        .locator('[data-part="train-learn"] :is(ul, ol):has(svg)')
        .first();
      await expect(cases).toBeVisible();
      expect(
        Math.abs(
          ((await cases.boundingBox())?.x ?? 0) - (await left("faster")),
        ),
        set,
      ).toBeLessThanOrEqual(4);
    }
  });
});
