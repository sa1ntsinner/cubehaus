import { type CubeState, cubeState } from "@cubehaus/cube";
import type { Page } from "@playwright/test";
import { attempt } from "./drill-attempt";
import { expect, test } from "./fixtures";
import { drillBy } from "./helpers";

/**
 * The moves that bring a cube to a case in a try or a drill are an ordinary random
 * scramble: played on a model, they leave the case that the moves of the page solve; they
 * are another scramble each time; and until one is there the page says so. A case's page
 * teaches: its set-up is the fewest moves there are, and always the same.
 */
const at = (hash: string, state = "learn-ten", language = "en") =>
  `/?state=${state}&algorithms=1&lang=${language}&theme=dark${hash}`;
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]:not([inert] *)`);
const action = (page: Page, name: string) =>
  page.locator(`[data-action="${name}"]:not([inert] *)`);
const setup = (page: Page) => action(page, "train-setup");
const scramble = async (page: Page) => {
  await expect(setup(page)).toHaveAttribute("data-value", /\S/, {
    timeout: 15_000,
  });
  return (await setup(page).getAttribute("data-value")) ?? "";
};

const HOLDS = ["", "x", "x2", "x'", "z", "z'"].flatMap((a) =>
  ["", "y", "y2", "y'"].map((b) => `${a} ${b}`.trim()),
);
const whole = (cells: readonly string[]) =>
  cells.every((cell) => cell === cells[0]);
type Made = (cube: CubeState) => boolean;
const solved: Made = (cube) => Object.values(cube).every(whole);
const lower: Made = (cube) =>
  whole(cube.D) &&
  (["F", "R", "B", "L"] as const).every((side) => whole(cube[side].slice(3)));
const top: Made = (cube) => lower(cube) && whole(cube.U);
const cross: Made = (cube) =>
  [1, 3, 5, 7].every((i) => cube.D[i] === cube.D[4]) &&
  (["F", "R", "B", "L"] as const).every(
    (side) => cube[side][7] === cube[side][4],
  );
const faces: Made = (cube) => whole(cube.U) && whole(cube.D);
const centres =
  (n: number): Made =>
  (cube) =>
    Object.values(cube).every((face) =>
      whole(
        face.filter((_, i) => {
          const [r, c] = [Math.floor(i / n), i % n];
          return r > 0 && r < n - 1 && c > 0 && c < n - 1;
        }),
      ),
    );

const TURNS: Record<number, RegExp> = {
  2: /^([RUF][2']? ){9,10}[RUF][2']?$/,
  3: /^([UDLRFB][2']? ){16,21}[UDLRFB][2']?$/,
  4: /^([UDLRFB]w?[2']? ){27,49}[UDLRFB]w?[2']?$/,
  5: /^([UDLRFB]w?[2']? ){27,71}[UDLRFB]w?[2']?$/,
};
for (const [name, hash, n, made] of [
  ["a pair", "f2l/learn/c/f2l-0131", 3, lower],
  ["another slot", "f2l-left/learn", 3, lower],
  ["OLL", "oll/learn/c/oll-00112220", 3, top],
  ["PLL", "pll/learn/c/pll-03210132", 3, solved],
  ["one hand", "oh-pll/learn", 3, solved],
  ["ZBLL", "zbll/learn", 3, solved],
  ["2×2 CLL", "two-cll/learn", 2, solved],
  ["2×2 OLL", "two-oll/learn", 2, faces],
  ["4×4 parity", "four-parity/learn/c/four-parity-BBBBLRRLFFFFRLLR", 4, solved],
  ["5×5 centres", "five-l2c/learn", 5, centres(5)],
] as const)
  test(`${name}: the try's scramble leaves the case its moves solve`, async ({
    page,
  }) => {
    await page.goto(at(`#/train/${hash}`));
    if (!hash.includes("/c/")) {
      // A set of groups opens on them first.
      const group = page.locator(
        '[data-part="train-case-list"] [data-group] button',
      );
      const tile = page.locator("li[data-case-id] button");
      await expect(group.or(tile).first()).toBeVisible();
      if (!(await tile.first().isVisible())) await group.first().click();
      await tile.first().click();
    }
    await action(page, "case-try").click();
    const moves = await scramble(page);
    expect(moves).toMatch(TURNS[n] as RegExp);
    // The answer as it is told after the try, the turn that ends it with it.
    const done = action(page, "case-done");
    if (await done.isVisible()) await done.click();
    else {
      await action(page, "case-start").click();
      await page.waitForTimeout(150);
      await action(page, "case-stop").click();
    }
    const answer = (await part(page, "try-moves").textContent()) ?? "";
    const end = cubeState(n, `${moves} ${answer}`);
    expect(
      HOLDS.some((hold) => made(cubeState(n, hold, end))),
      `${moves} then ${answer}`,
    ).toBe(true);
  });

test("4×4 edges: tried again on the cube as it is, the picture has the colours it has then", async ({
  page,
}) => {
  await page.goto(at("#/train/four-l2e/learn"));
  await page.locator("li[data-case-id] button").first().click();
  await action(page, "case-try").click();
  /** The four edge pieces at the front and the back of the top, in the picture's letters. */
  const shown = () =>
    page
      .locator('[data-part="case-stage"]:not([inert] *) rect[data-letter]')
      .evaluateAll((all) => {
        const at = all.map((each) => each.getAttribute("data-letter") ?? "");
        // Drawn row by row, then a sticker of each side at a time: F, R, B, L.
        return [1, 2, 13, 14, 16 + 4, 16 + 8, 16 + 6, 16 + 10]
          .map((i) => at[i])
          .join("");
      });
  // Everything turned since the cube was solved, a try after another.
  let turned = "";
  for (let i = 0; i < 3; i += 1) {
    await expect(page.locator('[data-part="try-moves"]')).toHaveCount(0);
    const moves = await scramble(page);
    if (i > 0)
      await expect(page.getByText("Now make these moves")).toBeVisible();
    turned = `${turned} ${moves}`;
    const { U, F, B } = cubeState(4, turned);
    const real = [U[1], U[2], U[13], U[14], F[1], F[2], B[1], B[2]];
    expect(await shown(), `try ${i + 1}: ${turned}`).toBe(real.join(""));
    const done = action(page, "case-done");
    if (await done.isVisible()) await done.click();
    else {
      await action(page, "case-start").click();
      await action(page, "case-stop").click();
    }
    const answer = (await part(page, "try-moves").textContent()) ?? "";
    turned = `${turned} ${answer}`;
    // A hand coming down right after the stop is no answer (learn/Attempt.tsx).
    const shownAt = await page.evaluate(() => performance.now());
    await page.waitForFunction((at) => performance.now() - at > 400, shownAt);
    await action(page, "case-worked").click();
  }
});

test("a step of the cross is a whole scramble, and the moves shown make the cross after it", async ({
  page,
}) => {
  await page.goto(at("#/train/cross/drill/cross-3", "empty"));
  await action(page, "case-try").click();
  const moves = await scramble(page);
  expect(moves).toMatch(TURNS[3] as RegExp);
  expect(cross(cubeState(3, moves))).toBe(false);
  await action(page, "case-done").click();
  const answer = (await part(page, "try-moves").textContent()) ?? "";
  expect(answer.split(" ")).toHaveLength(3);
  expect(cross(cubeState(3, `${moves} ${answer}`))).toBe(true);
});

test("each try has a scramble of its own; the page loaded again keeps the one in the hands", async ({
  page,
}) => {
  await page.goto(at("#/train/oll/learn/c/oll-00112220"));
  await action(page, "case-try").click();
  const first = await scramble(page);
  // Shown and asked for again without an answer: the cube is still set up with it.
  await action(page, "case-show").click();
  await action(page, "case-try").click();
  expect(await scramble(page)).toBe(first);
  await page.reload();
  await action(page, "case-try").click();
  expect(await scramble(page)).toBe(first);
  // Answered, it is used up.
  const done = action(page, "case-done");
  await expect(done.or(action(page, "case-start"))).toBeEnabled();
  if (await done.isVisible()) await done.click();
  else {
    await action(page, "case-start").click();
    await page.waitForTimeout(150);
    await action(page, "case-stop").click();
  }
  await page.waitForTimeout(400);
  await action(page, "case-not-yet").click();
  await action(page, "case-try").click();
  expect(await scramble(page)).not.toBe(first);
});

test("a case's page has the fewest moves to it on one line, the same every time, and copies them; its tries are random", async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const lead = setup(page);
  for (const [hash, most, made] of [
    ["f2l/learn/c/f2l-0081", 6, lower],
    ["oll/learn/c/oll-00112220", 11, top],
    ["pll/learn/c/pll-03210132", 14, solved],
    ["coll/learn/c/coll-01320012", 13, top],
  ] as const) {
    await page.goto("about:blank");
    await page.goto(at(`#/train/${hash}`, "learn-fast"));
    const algs = part(page, "train-case").locator('[data-action="train-alg"]');
    await expect(algs.first()).toBeVisible();
    // There at once: nothing is prepared for it.
    const moves = (await lead.getAttribute("data-value")) ?? "";
    const turns = moves.split(" ");
    expect(turns.length, `${hash}: ${moves}`).toBeLessThanOrEqual(most);
    expect(turns.every((turn) => /^[UDLRFB][2']?$/.test(turn))).toBe(true);
    const answer = (await algs.first().getAttribute("data-value")) ?? "";
    expect(
      ["", "U", "U2", "U'"].some((turn) =>
        ["", "U", "U2", "U'"].some((end) =>
          made(cubeState(3, `${moves} ${turn} ${answer} ${end}`)),
        ),
      ),
      `${moves} then ${answer}`,
    ).toBe(true);
    const line = lead.locator('[data-part="train-moves"]');
    await expect(line).toHaveText(moves);
    await expect(lead.locator("svg")).toBeVisible();
    await expect
      .poll(() =>
        line.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return new Set(
            [...range.getClientRects()].map((rect) => Math.round(rect.top)),
          ).size;
        }),
      )
      .toBe(1);
    await page.reload();
    await expect(lead).toHaveAttribute("data-value", moves);
  }
  await page.goto(at("#/train/f2l/learn/c/f2l-0081", "learn-fast"));
  const moves = (await lead.getAttribute("data-value")) ?? "";
  if (browserName === "chromium") {
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"]);
    await lead.click();
    await expect(lead.locator('[role="status"]')).not.toBeEmpty();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      moves,
    );
  }
  // Another of its algorithms: the picture stands as it did, and so do the moves to it.
  const other = part(page, "train-case")
    .locator('[data-action="train-alg"]')
    .nth(2);
  await other.click();
  await expect(other).toHaveAttribute("aria-checked", "true");
  await expect(lead).toHaveAttribute("data-value", moves);
  const tries: string[] = [];
  for (let n = 0; n < 2; n++) {
    if (await action(page, "case-try").isVisible())
      await action(page, "case-try").click();
    tries.push(await scramble(page));
    await action(page, "case-start").click();
    await page.waitForTimeout(150);
    await action(page, "case-stop").click();
    await page.waitForTimeout(400);
    await action(page, "case-worked").click();
  }
  expect(tries[0]).toMatch(TURNS[3] as RegExp);
  expect(tries[1]).toMatch(TURNS[3] as RegExp);
  expect(tries[0]).not.toBe(tries[1]);
});

test("until the scramble is there the page says so, nothing starts, and no other moves stand in for it", async ({
  page,
}) => {
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route(/training-wor/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(at("#/train/pll/learn/c/pll-03210132", "learn-ten"));
  await action(page, "case-try").click();
  await expect(part(page, "train-setup")).toHaveText("Preparing a scramble…");
  const start = action(page, "case-start").or(action(page, "case-done"));
  await expect(start).toBeDisabled();
  await page.keyboard.press("Enter");
  await expect(part(page, "try-moves")).toHaveCount(0);
  // One line, not a word to each.
  const waits = await part(page, "train-setup").locator("span").boundingBox();
  expect(waits?.height ?? 99).toBeLessThan(32);
  const room = await part(page, "try-result").boundingBox();
  release();
  expect(await scramble(page)).toMatch(TURNS[3] as RegExp);
  await expect(start).toBeEnabled();
  // What stands under it has kept its place, a line of the scramble more or less.
  const after = await part(page, "try-result").boundingBox();
  expect(Math.abs((after?.y ?? 0) - (room?.y ?? 0))).toBeLessThan(36);
});

test("a scramble comes even when the code that makes it did not load the first time", async ({
  page,
}) => {
  let refused = 0;
  await page.route(/training-work-/, (route) =>
    refused++ < 1 ? route.abort() : route.continue(),
  );
  await page.goto(at("#/train/pll/learn/c/pll-03210132"));
  await action(page, "case-try").click();
  expect(await scramble(page)).toMatch(TURNS[3] as RegExp);
  expect(refused).toBeGreaterThan(1);
});

test("when no scramble can be made the page says so, and a press brings one", async ({
  page,
}) => {
  await page.route(/training-work-/, (route) => route.abort());
  await page.goto(at("#/train/pll/learn/c/pll-03210132"));
  await action(page, "case-try").click();
  const again = action(page, "scramble-again");
  await expect(again).toHaveText("Could not make a scramble. Try again", {
    timeout: 20_000,
  });
  await page.unroute(/training-work-/);
  await again.click();
  expect(await scramble(page)).toMatch(TURNS[3] as RegExp);
});

test("a scramble that is slow to come is still being prepared, not failed", async ({
  page,
}) => {
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route(/training-work-/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(at("#/train/pll/learn/c/pll-03210132"));
  await action(page, "case-try").click();
  const slow = page.getByText("Preparing a scramble…");
  await expect(slow).toBeVisible();
  await page.waitForTimeout(8000);
  await expect(slow).toBeVisible();
  await expect(action(page, "scramble-again")).toHaveCount(0);
  release();
  expect(await scramble(page)).toMatch(TURNS[3] as RegExp);
});

test("the drill makes one scramble ahead for each answer, not two", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const count = window as unknown as { asked: number };
    count.asked = 0;
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: unknown) {
      if ((message as { type?: string }).type === "setup") count.asked++;
      return Reflect.apply(post, this, [message]);
    };
  });
  const asked = () =>
    page.evaluate(() => (window as unknown as { asked: number }).asked);
  await page.goto(at("#/trainers/pll/practice/cube"));
  await drillBy(page, "picture");
  const picture = part(page, "train-picture");
  await expect(picture).toHaveAttribute("aria-label", TURNS[3] as RegExp, {
    timeout: 15_000,
  });
  // A second one would be asked for as the stored answer comes back: it is there to be
  // counted by the time the next case has been answered.
  const first = await asked();
  for (let answer = 1; answer <= 4; answer++) {
    await attempt(page);
    await expect.poll(asked).toBe(first + answer);
    await action(page, "train-next").click();
    await expect(part(page, "train-result")).toHaveCount(0);
    await expect(picture).toHaveAttribute("aria-label", TURNS[3] as RegExp, {
      timeout: 15_000,
    });
  }
});

test("a case come back to after its scramble failed is being asked for again, not failed still", async ({
  page,
}) => {
  await page.route(/training-work-/, (route) => route.abort());
  await page.goto(at("#/train/pll/learn/c/pll-03210132"));
  await action(page, "case-try").click();
  await expect(action(page, "scramble-again")).toBeVisible({ timeout: 20_000 });
  // From here on nothing is made and nothing fails: only the first failure can be told.
  await page.unroute(/training-work-/);
  await page.route(/training-work-/, () => {});
  // Another case of the same set: the set's page stays, and with it what it remembers.
  await page.evaluate(() => {
    location.hash = "#/train/pll/learn/c/pll-01231032";
  });
  const open = part(page, "train-case");
  await expect(open).toHaveAttribute("data-case-id", "pll-01231032");
  await action(page, "case-try").click();
  await expect(part(page, "train-setup")).toHaveText("Preparing a scramble…");
  await page.evaluate(() => {
    location.hash = "#/train/pll/learn/c/pll-03210132";
  });
  await expect(open).toHaveAttribute("data-case-id", "pll-03210132");
  await action(page, "case-try").click();
  await expect(part(page, "train-setup")).toHaveText("Preparing a scramble…");
});

test("the drill by picture says that its scramble could not be made, and a press brings one", async ({
  page,
}) => {
  await page.route(/training-work-/, (route) => route.abort());
  await page.goto(at("#/trainers/pll/practice/cube"));
  await drillBy(page, "picture");
  const picture = part(page, "train-picture");
  const said = part(page, "train-failed");
  await expect(said).toHaveAttribute("role", "status");
  await expect(said).toHaveText("Could not make a scramble. Try again", {
    timeout: 20_000,
  });
  await page.unroute(/training-work-/);
  await action(page, "scramble-again").click();
  await expect(picture).toHaveAttribute("aria-label", TURNS[3] as RegExp, {
    timeout: 15_000,
  });
  await expect(said).toBeEmpty();
});

test("when the F2L cases do not load the exercise says so, and a press loads them", async ({
  page,
}) => {
  const cases = "**/assets/wv-*.js";
  await page.route(cases, (route) => route.abort());
  await page.goto(at("#/trainers/f2l/practice/cases"));
  await expect(part(page, "tr-note")).toHaveText(
    "The cases did not load. Try again",
    { timeout: 15_000 },
  );
  await page.unroute(cases);
  await action(page, "scramble-again").click();
  await expect(part(page, "f2l-scramble")).toHaveText(TURNS[3] as RegExp, {
    timeout: 15_000,
  });
});

for (const [width, height] of [
  [390, 844],
  [844, 390],
] as const)
  test.describe(`on a phone at ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });

    test("with no scramble to start on, the drill's plate asks for one again", async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.route(/training-work-/, (route) => route.abort());
      await page.goto(at("#/trainers/pll/practice/cube"));
      const start = action(page, "tr-start");
      await expect(start).toHaveText("Try again", { timeout: 20_000 });
      await expect(part(page, "train-scramble")).toHaveAttribute(
        "role",
        "status",
      );
      await page.unroute(/training-work-/);
      await start.tap();
      await expect(part(page, "train-scramble")).toHaveAttribute(
        "data-ready",
        "true",
        { timeout: 15_000 },
      );
      await expect(start).toHaveText("Start");
    });
  });

test("in the F2L exercise the next scramble is there with its case; when it is late the page says so", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const now = window as unknown as { came: number; held: boolean };
    now.came = 0;
    now.held = false;
    const Real = window.Worker;
    window.Worker = class extends Real {
      asked = new Set<number>();
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener("message", ({ data }) => {
          if (this.asked.has(data?.id) && typeof data.value === "string")
            now.came++;
        });
      }
      override postMessage(message: unknown) {
        const { type, id } = message as { type?: string; id: number };
        if (type === "setup") {
          if (now.held) return;
          this.asked.add(id);
        }
        super.postMessage(message);
      }
    };
  });
  await page.goto(at("#/trainers/f2l/practice/cases"));
  const moves = part(page, "f2l-scramble");
  await expect(moves).toHaveText(TURNS[3] as RegExp, { timeout: 15_000 });
  const first = (await moves.textContent()) ?? "";
  // This case's scramble and the next one's: nothing warms the worker on this page.
  await page.waitForFunction(
    () => (window as unknown as { came: number }).came >= 2,
  );
  await page.evaluate(() => {
    (window as unknown as { held: boolean }).held = true;
  });
  await action(page, "f2l-show").click();
  await action(page, "f2l-good").click();
  await expect(moves).not.toHaveText(first);
  await expect(moves).toHaveText(TURNS[3] as RegExp);
  await action(page, "f2l-show").click();
  await action(page, "f2l-good").click();
  await expect(part(page, "tr-note")).toHaveText("Preparing a scramble…");
  await expect(action(page, "f2l-good")).toHaveCount(0);
});

test("after an OLL the next one is made on the cube as it is, a PLL on a solved one", async ({
  page,
}) => {
  const says = part(page, "try-setup").locator("h2");
  /** A right try; true when it happened to leave the whole cube solved. */
  const right = async () => {
    const made = await scramble(page);
    const done = action(page, "case-done");
    if (await done.isVisible()) await done.click();
    else {
      await action(page, "case-start").click();
      await page.waitForTimeout(150);
      await action(page, "case-stop").click();
    }
    const answer = (await part(page, "try-moves").textContent()) ?? "";
    await page.waitForTimeout(400);
    await action(page, "case-worked").click();
    return ["", "U", "U2", "U'"].some((turn) =>
      solved(cubeState(3, `${made} ${answer} ${turn}`)),
    );
  };
  await page.goto(at("#/train/oll/learn/c/oll-00112220"));
  await action(page, "case-try").click();
  await expect(says).toHaveText("Make these moves on a solved cube");
  // One OLL in seventy solves the last layer too.
  const lucky = await right();
  await expect(says).toHaveText(
    lucky ? "Make these moves on a solved cube" : "Now make these moves",
  );
  await page.evaluate(() => {
    location.hash = "#/train/pll/learn/c/pll-03210132";
  });
  await action(page, "case-try").click();
  await expect(says).toHaveText(
    lucky
      ? "Make these moves on a solved cube"
      : "Solve the cube, then make these moves",
  );
  await right();
  await expect(says).toHaveText("Make these moves on a solved cube");
});

test("a scramble that may be on the cube, or another page between, asks for a solved cube", async ({
  page,
}) => {
  const says = part(page, "try-setup").locator("h2");
  await page.goto(at("#/train/oll/learn/c/oll-00112220"));
  await action(page, "case-try").click();
  /** True when the last layer came out solved too: one OLL in seventy. */
  const right = async () => {
    const made = await scramble(page);
    await action(page, "case-start").or(action(page, "case-done")).click();
    await page.waitForTimeout(150);
    const stop = action(page, "case-stop");
    if (await stop.isVisible()) await stop.click();
    const answer = (await part(page, "try-moves").textContent()) ?? "";
    await page.waitForTimeout(400);
    await action(page, "case-worked").click();
    return ["", "U", "U2", "U'"].some((turn) =>
      solved(cubeState(3, `${made} ${answer} ${turn}`)),
    );
  };
  if (!(await right())) await expect(says).toHaveText("Now make these moves");
  await scramble(page);
  await page.waitForTimeout(4200);
  await action(page, "case-show").click();
  await action(page, "case-try").click();
  await expect(says).toHaveText("Solve the cube, then make these moves");
  await right();
  await page.evaluate(() => {
    location.hash = "#/trainers/f2l/practice/cases";
  });
  await expect(part(page, "f2l-scramble")).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => {
    location.hash = "#/train/oll/learn/c/oll-00112220";
  });
  await action(page, "case-try").click();
  await expect(says).toHaveText("Solve the cube, then make these moves");
});

test("the drill and the F2L exercise give scrambles too", async ({ page }) => {
  await page.goto(at("#/trainers/f2l/practice/cases"));
  await expect(part(page, "f2l-scramble")).toHaveText(TURNS[3] as RegExp, {
    timeout: 15_000,
  });
  const first = await part(page, "f2l-scramble").textContent();
  await action(page, "f2l-show").click();
  const way = await part(page, "f2l-moves").first().textContent();
  expect(lower(cubeState(3, `${first} ${way}`))).toBe(true);
});

for (const [width, height] of [
  [320, 568],
  [360, 640],
  [375, 667],
] as const)
  test(`at ${width}×${height} what to do after the scramble is whole over the buttons, in the longest words too`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    for (const [set, nth] of [
      ["f2l-back-left", 4],
      ["five-l2c", 0],
    ] as const) {
      await page.goto(at(`#/train/${set}/learn`, "empty", "ru"));
      await part(page, "train-case-list").getByRole("button").nth(nth).click();
      await action(page, "case-try").click();
      /** From the last thing in sight of the try to the buttons. */
      const spare = () =>
        page.evaluate(() => {
          const last = [
            ...document.querySelectorAll(
              '[data-part="try"] p, [data-part="try-time"]',
            ),
          ].map((each) => each.getBoundingClientRect().bottom);
          const foot = document.querySelector(
            '[data-part="train-case-actions"]',
          );
          return (foot?.getBoundingClientRect().top ?? 0) - Math.max(...last);
        });
      const says = `${set} at ${width}`;
      await scramble(page);
      expect(await spare(), says).toBeGreaterThanOrEqual(0);
      await action(page, "case-done").click();
      await page.waitForTimeout(400);
      await action(page, "case-worked").click();
      await scramble(page);
      await expect(part(page, "try-time")).toBeVisible();
      expect(await spare(), `${says}, with the clock`).toBeGreaterThanOrEqual(
        0,
      );
    }
  });
