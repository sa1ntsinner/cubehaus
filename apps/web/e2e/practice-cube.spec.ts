import { outerTurns } from "@cubehaus/coach/grip";
import { holdingFaces, renameTurns } from "@cubehaus/cube/holding";
import type { Page } from "@playwright/test";
import { cube3x3x3 } from "cubing/puzzles";
import { PLL } from "../../../packages/algs/src/data/pll";
import { type FakeCube, fakeGan } from "./fake-gan";
import { expect, test } from "./fixtures";

// Practice on a smart cube (DESIGN.md section 14c), over the app's real path from the
// browser's Bluetooth up: the scramble followed, the clock started and stopped by the
// cube, nothing pressed on the screen.
test.describe.configure({ timeout: 60_000 });

const back = (moves: string) =>
  moves
    .split(" ")
    .reverse()
    .map((move) =>
      move.endsWith("2") ? move : move.endsWith("'") ? move[0] : `${move}'`,
    )
    .join(" ");
const part = (page: Page, name: string) =>
  page.locator(`main[data-trainers] [data-part="${name}"]`);
const done = (page: Page) => page.locator('[data-turned="done"]');

/** Connected in the cube's own room, then on to an exercise: the cube comes along. */
async function connected(page: Page, route: string): Promise<FakeCube> {
  const cube = await fakeGan(page, { advert: true });
  await page.goto("/#/rooms/practice");
  await page
    .getByRole("button", { name: "Connect GAN i4", exact: true })
    .click();
  await expect(page.locator("[data-turn]")).toBeVisible();
  await page.evaluate((hash) => {
    location.hash = hash;
  }, route);
  await expect(page.locator("main[data-part='train']")).toBeVisible();
  // The first move of the scramble is marked: the cube is here and followed.
  await expect(page.locator('[data-turned="now"]').first()).toBeVisible();
  return cube;
}

test("the metronome from the cube alone: the scramble followed, a wrong turn led back, the beat from the first turn, the stop when solved", async ({
  page,
}) => {
  const cube = await connected(page, "#/trainers/slow/practice");
  const section = page.locator('[data-part="tr-task"][data-trainer="slow"]');
  const heard = section.locator('[data-part="scramble-heard"]');
  const scramble = ((await heard.textContent()) ?? "").trim();
  const moves = scramble.split(" ");
  await cube.turn(moves.slice(0, 3).join(" "));
  await expect(done(page)).toHaveCount(3);
  await expect(page.locator('[data-turned="now"]')).toHaveText(
    moves[3] as string,
  );
  // A turn that is not the next one, by a face neither beside nor against it.
  const wrong = ["U", "R", "F"].find(
    (face) => !`${moves[2]}${moves[3]}`.match(new RegExp(`[${face}]`)),
  ) as string;
  await cube.turn(wrong);
  await expect(part(page, "slow-line")).toHaveText(`To get back: ${wrong}'`);
  await cube.turn(`${wrong}'`);
  await expect(part(page, "slow-line")).not.toContainText("To get back");
  await cube.turn(moves.slice(3).join(" "));
  // The scramble's last turn begins the inspection, as on the timer.
  await expect(section).toHaveAttribute("data-inspecting");
  const solution = back(scramble).split(" ");
  await cube.turn(solution.slice(0, 5).join(" "), 300);
  await expect(section).toHaveAttribute("data-phase", "running");
  // One stop of 2 s on the cube's own clock.
  const slow = solution[5] as string;
  await cube.turn(slow.replace("2", ""), 2000);
  if (slow.endsWith("2")) await cube.turn(slow.replace("2", ""), 150);
  await cube.turn(solution.slice(6).join(" "), 300);
  await expect(section).toHaveAttribute("data-phase", "stopped");
  await expect(part(page, "slow-line")).toContainText(/One stop, 2\.\d\d\ss/);
  // The next scramble is there and the solved cube stands at its start.
  await expect(heard).not.toHaveText(scramble);
  await expect(page.locator('[data-turned="now"]')).toHaveCount(1);
  await expect(done(page)).toHaveCount(0);
});

test("a PLL case set up and solved on the cube: the look and the turning are apart, and nothing is pressed", async ({
  page,
}) => {
  const cube = await connected(page, "#/trainers/pll/practice/cube");
  const drill = part(page, "train-drill");
  const text = async () =>
    ((await part(page, "train-scramble").textContent()) ?? "")
      .trim()
      .split(/\s+/)
      .join(" ");
  const scramble = await text();
  // The scramble is written for the cube as it is held; the cube tells its own colours.
  const own = (moves: string) => renameTurns(moves, holdingFaces("DF"));
  // On a phone on its side a way back leaves the buttons on the screen.
  await page.setViewportSize({ width: 844, height: 390 });
  await cube.turn("L F");
  await expect(part(page, "tr-cube-says")).toContainText("To get back");
  await expect(page.locator('[data-action="tr-setup"]').first()).toBeInViewport(
    { ratio: 1 },
  );
  await cube.turn("F' L'");
  await cube.turn(own(scramble));
  await expect(done(page)).toHaveCount(scramble.split(" ").length);
  // The cube starts the clock: nothing is said of keys, nor of the scramble just made.
  await expect(part(page, "train-hint")).toContainText(
    "The first turn starts the clock",
  );
  await expect(part(page, "train-hint")).not.toContainText(
    /Hold Space|Scramble a solved cube/,
  );
  // A look at the case before the first turn.
  await page.waitForTimeout(450);
  await cube.turn(own(back(scramble)), 100);
  await expect(drill).toHaveAttribute("data-phase", "stopped");
  await expect(part(page, "train-numbers")).toHaveText(
    /recognition 0\.[4-9]\d/,
  );
  // Not the case's algorithm at all: nothing is said of a slip in it.
  await expect(part(page, "tr-slip")).toHaveCount(0);
  await page.keyboard.press("Space");
  await expect(drill).toHaveAttribute("data-phase", "shown");
});

test("Cross on the cube: inspection from the last turn of the scramble, the cross made is kept with its moves", async ({
  page,
}) => {
  const cube = await connected(page, "#/trainers/cross/practice");
  const section = page.locator('[data-part="tr-task"][data-trainer="cross"]');
  const scramble = (
    (await section.locator('[data-part="tr-scramble"]').textContent()) ?? ""
  )
    .trim()
    .split(/\s+/)
    .join(" ");
  await cube.turn(scramble);
  await expect(section).toHaveAttribute("data-phase", "inspect");
  const cross = (await section.getAttribute("data-test-cross")) as string;
  await cube.turn(renameTurns(cross, holdingFaces("DF")), 250);
  await expect(section).toHaveAttribute("data-phase", "revealed");
  await expect(section).toHaveAttribute(
    "data-own",
    String(cross.split(" ").length),
  );
  await expect(section.locator('[data-part="tr-verdict"]')).toContainText(
    "Solved",
  );
  // The cube cannot tell whether the eyes were closed: a press says it was missed.
  await page.keyboard.press("n");
  await expect(section.locator('[data-part="tr-verdict"]')).toContainText(
    "Not solved",
  );
  await expect(section.locator('[data-part="tr-progress"]')).toHaveAttribute(
    "data-right",
    "0",
  );
  await page.keyboard.press("n");
  await expect(section.locator('[data-part="tr-progress"]')).toHaveAttribute(
    "data-right",
    "100",
  );
  // On its side too it is on the screen, clear of the plate.
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(section.locator('[data-part="tr-verdict"]')).toBeInViewport({
    ratio: 1,
  });
});

test("an F2L case solved on the cube shows its ways and how long it took", async ({
  page,
}) => {
  const cube = await connected(page, "#/trainers/f2l/practice/cases");
  const setup = ((await part(page, "f2l-scramble").textContent()) ?? "")
    .trim()
    .split(/\s+/)
    .join(" ");
  const own = (moves: string) => renameTurns(moves, holdingFaces("DF"));
  await cube.turn(own(setup));
  await cube.turn(own(back(setup)), 120);
  await expect(part(page, "f2l-answer")).toBeVisible();
  await expect(part(page, "tr-made")).toContainText("turning");
});

test("a run let go of with Esc leaves the cube able to make the same scramble again", async ({
  page,
}) => {
  const cube = await connected(page, "#/trainers/slow/practice");
  const section = page.locator('[data-part="tr-task"][data-trainer="slow"]');
  const heard = section.locator('[data-part="scramble-heard"]');
  const scramble = ((await heard.textContent()) ?? "").trim();
  await cube.turn(scramble);
  const solution = back(scramble).split(" ");
  await cube.turn(solution.slice(0, 5).join(" "), 200);
  await expect(section).toHaveAttribute("data-phase", "running");
  await page.keyboard.press("Escape");
  await expect(section).toHaveAttribute("data-phase", "idle");
  await cube.turn(solution.slice(5).join(" "), 200);
  await expect(heard).toHaveText(scramble);
  await expect(page.locator('[data-turned="now"]')).toHaveText(
    scramble.split(" ")[0] as string,
  );
  await cube.turn(scramble);
  await expect(section).toHaveAttribute("data-inspecting");
});

test("the time stays where it ran when the cube stops it, and a cube lost on the way is said under it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  const cube = await connected(page, "#/trainers/pll/practice/cube");
  const drill = part(page, "train-drill");
  const time = part(page, "train-time");
  const own = (moves: string) => renameTurns(moves, holdingFaces("DF"));
  const text = async () =>
    ((await part(page, "train-scramble").textContent()) ?? "")
      .trim()
      .split(/\s+/)
      .join(" ");
  const top = async () => (await time.boundingBox())?.y ?? Number.NaN;
  const scramble = await text();
  // Nor does it move while the scramble is made, a wrong turn and its way back included.
  const waiting = await top();
  await cube.turn("L F");
  await expect(part(page, "tr-cube-says")).toContainText("To get back");
  expect(Math.abs((await top()) - waiting)).toBeLessThan(2);
  await cube.turn("F' L'");
  await cube.turn(own(scramble));
  expect(Math.abs((await top()) - waiting)).toBeLessThan(2);
  await cube.turn(own(back(scramble)), 60);
  await expect(drill).toHaveAttribute("data-phase", "stopped");
  await expect(part(page, "train-answer")).toBeVisible();
  // The next scramble over it moves it no more than the answer under it does.
  await expect(part(page, "train-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  expect(Math.abs((await top()) - waiting)).toBeLessThan(2);
  // A browser's bar that comes or goes changes the height alone.
  await page.setViewportSize({ width: 1440, height: 1040 });
  expect(Math.abs((await top()) - waiting)).toBeLessThan(2);
  await page.setViewportSize({ width: 1440, height: 1100 });
  // The next case, its scramble made, and the cube gone in the middle of the answer.
  await page.keyboard.press("Space");
  await expect(drill).toHaveAttribute("data-phase", "shown");
  await expect(page.locator('[data-turned="now"]').first()).toBeVisible();
  const next = await text();
  await cube.turn(own(next));
  await cube.turn(own(back(next).split(" ").slice(0, 3).join(" ")));
  await expect(drill).toHaveAttribute("data-phase", "running");
  const running = await top();
  await cube.drop(true);
  await expect(part(page, "tr-cube-lost")).toHaveText(
    "Cube disconnected. Stop the clock by hand",
  );
  expect(Math.abs((await top()) - running)).toBeLessThan(1);
  await page.keyboard.press("Space");
  await expect(drill).toHaveAttribute("data-phase", "stopped");
});

test("a solve that ended while the cube was out of reach is stopped by a hand, not by when its turns arrived", async ({
  page,
}) => {
  const cube = await connected(page, "#/trainers/slow/practice");
  const section = page.locator('[data-part="tr-task"][data-trainer="slow"]');
  const heard = section.locator('[data-part="scramble-heard"]');
  const scramble = ((await heard.textContent()) ?? "").trim();
  await cube.turn(scramble);
  const solution = back(scramble).split(" ");
  const last = solution.slice(-4).join(" ");
  await cube.turn(solution.slice(0, -4).join(" "), 200);
  await expect(section).toHaveAttribute("data-phase", "running");
  await cube.drop(true);
  await expect(part(page, "slow-line")).toHaveText(
    "Cube disconnected. Stop the clock by hand",
  );
  // The words have the place of the light on the beat.
  await expect(part(page, "slow-lamp")).toHaveCount(0);
  await cube.turn(last, 200);
  await cube.back();
  // Back, and its last turns told: the cube is solved, the clock waits for the hand.
  await expect.poll(() => cube.links()).toBe(1);
  await page.waitForTimeout(1500);
  await expect(section).toHaveAttribute("data-phase", "running");
  await expect(part(page, "slow-line")).toHaveText(
    "Cube disconnected. Stop the clock by hand",
  );
  await page.keyboard.press("Space");
  // The key let go, the clock is at rest with the run's own ticks in it.
  await expect(part(page, "slow-figure")).toHaveAttribute(
    "data-look",
    "result",
  );
  await expect(heard).not.toHaveText(scramble);
  // The next scramble is followed from the solved cube.
  await expect(page.locator('[data-turned="now"]').first()).toBeVisible();
  await expect(part(page, "slow-line")).not.toContainText("Cube disconnected");
});

test("a scramble put right under an inspection begins no run", async ({
  page,
}) => {
  const cube = await connected(page, "#/trainers/slow/practice");
  const section = page.locator('[data-part="tr-task"][data-trainer="slow"]');
  const scramble = (
    (await section.locator('[data-part="scramble-heard"]').textContent()) ?? ""
  ).trim();
  const moves = scramble.split(" ");
  await cube.turn(moves.slice(0, -1).join(" "));
  await page.keyboard.press("Space");
  await expect(section).toHaveAttribute("data-inspecting");
  await cube.turn(moves.at(-1) as string);
  await expect(done(page)).toHaveCount(moves.length);
  await page.waitForTimeout(300);
  await expect(section).toHaveAttribute("data-inspecting");
  await expect(section).toHaveAttribute("data-phase", "inspecting");
  // The first turn of the solve does.
  await cube.turn(back(scramble).split(" ")[0] as string);
  await expect(section).toHaveAttribute("data-phase", "running");
});

test("a turn too many in the case's algorithm is named by the move it came at", async ({
  page,
}) => {
  const cube = await connected(page, "#/trainers/pll/practice/cube");
  const drill = part(page, "train-drill");
  const scramble = ((await part(page, "train-scramble").textContent()) ?? "")
    .trim()
    .split(/\s+/)
    .join(" ");
  const solved = (await cube3x3x3.kpuzzle()).defaultPattern();
  const found = PLL.flatMap(({ algs }) => algs.map(({ moves }) => moves))
    .flatMap((alg) => {
      const plain = outerTurns(alg.split(" ")).join(" ");
      return ["", "U ", "U2 ", "U' "].flatMap((before) =>
        ["", " U", " U2", " U'"].map((after) => `${before}${plain}${after}`),
      );
    })
    .find((moves) =>
      solved.applyAlg(`${scramble} ${moves}`).isIdentical(solved),
    ) as string;
  const own = (moves: string) => renameTurns(moves, holdingFaces("DF"));
  await cube.turn(own(scramble));
  const moves = found.split(" ");
  // The fifth turn, made, taken back and made again.
  const wrong = moves[4]?.startsWith("L") ? "R" : "L";
  await cube.turn(own(moves.slice(0, 5).join(" ")));
  await cube.turn(own(`${wrong} ${wrong}'`));
  await cube.turn(own(moves.slice(5).join(" ")));
  await expect(drill).toHaveAttribute("data-phase", "stopped");
  await expect(part(page, "tr-slip")).toHaveText(
    /^Extra turn before move \d+, \S+$/,
  );
});

/** The moves of a scramble on the screen, one space between them. */
const written = async (page: Page, name: string) =>
  ((await part(page, name).textContent()) ?? "").trim().split(/\s+/).join(" ");

test("after a PLL case the next scramble comes by itself beside the result, and the result goes only when the cube is scrambled", async ({
  page,
}) => {
  const cube = await connected(page, "#/trainers/pll/practice/cube");
  const drill = part(page, "train-drill");
  const own = (moves: string) => renameTurns(moves, holdingFaces("DF"));
  let scramble = await written(page, "train-scramble");
  await cube.turn(own(scramble));
  for (let round = 0; round < 2; round++) {
    await cube.turn(own(back(scramble)), 100);
    await expect(drill).toHaveAttribute("data-phase", "stopped");
    const time = await part(page, "train-time").textContent();
    // Nothing is pressed: the next one stands there, its first move marked.
    await expect(part(page, "train-scramble")).toHaveAttribute(
      "data-ready",
      "true",
    );
    await expect(page.locator('[data-turned="now"]')).toHaveCount(1);
    await expect(done(page)).toHaveCount(0);
    const next = await written(page, "train-scramble");
    expect(next).not.toBe(scramble);
    const moves = next.split(" ");
    await cube.turn(own(moves.slice(0, 4).join(" ")));
    await expect(done(page)).toHaveCount(4);
    // Half way through it the result is all there, and can still be marked.
    await expect(part(page, "train-result")).toBeVisible();
    await expect(part(page, "train-time")).toHaveText(time as string);
    await page.keyboard.press("m");
    await expect(page.locator('[data-action="train-missed"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(done(page)).toHaveCount(4);
    expect(await written(page, "train-scramble")).toBe(next);
    await cube.turn(own(moves.slice(4).join(" ")));
    await expect(drill).toHaveAttribute("data-phase", "shown");
    expect(await written(page, "train-scramble")).toBe(next);
    await expect(done(page)).toHaveCount(moves.length);
    scramble = next;
  }
});

for (const [name, route, ends] of [
  ["Cross", "#/trainers/cross/practice", "inspect"],
  ["X-cross", "#/trainers/xcross/practice", "plan"],
] as const)
  test(`${name} on the cube: solved again, the cube is led to the next scramble, and its inspection begins`, async ({
    page,
  }) => {
    const cube = await connected(page, route);
    const section = page.locator('[data-part="tr-task"]');
    const scramble = await written(page, "tr-scramble");
    await cube.turn(scramble);
    await expect(section).toHaveAttribute("data-phase", ends);
    // The whole solve: the cross on its way ends the attempt.
    await cube.turn(back(scramble), 120);
    await expect(section).toHaveAttribute("data-phase", "revealed");
    await expect(part(page, "tr-scramble")).not.toHaveText(scramble);
    await expect(page.locator('[data-turned="now"]')).toHaveCount(1);
    await expect(part(page, "tr-verdict")).toBeVisible();
    const next = await written(page, "tr-scramble");
    const moves = next.split(" ");
    await cube.turn(moves.slice(0, -1).join(" "));
    await expect(part(page, "tr-verdict")).toBeVisible();
    await cube.turn(moves.at(-1) as string);
    await expect(section).toHaveAttribute("data-phase", ends);
    expect(await written(page, "tr-scramble")).toBe(next);
  });

test("after an F2L case on the cube the next one's scramble stands beside its ways, and made it is the next case", async ({
  page,
}) => {
  const cube = await connected(page, "#/trainers/f2l/practice/cases");
  const own = (moves: string) => renameTurns(moves, holdingFaces("DF"));
  const setup = await written(page, "f2l-scramble");
  await cube.turn(own(setup));
  await cube.turn(own(back(setup)), 120);
  await expect(part(page, "f2l-answer")).toBeVisible();
  await expect(part(page, "f2l-scramble")).not.toHaveText(setup);
  await expect(page.locator('[data-turned="now"]')).toHaveCount(1);
  const next = await written(page, "f2l-scramble");
  await cube.turn(own(next));
  await expect(part(page, "f2l-answer")).toHaveCount(0);
  expect(await written(page, "f2l-scramble")).toBe(next);
  await expect(done(page)).toHaveCount(next.split(" ").length);
});

test("a scramble made while the results lie over the drill begins its round when they close, and one put off half way comes back", async ({
  page,
}) => {
  const cube = await connected(page, "#/trainers/pll/practice/cube");
  const drill = part(page, "train-drill");
  const own = (moves: string) => renameTurns(moves, holdingFaces("DF"));
  const first = await written(page, "train-scramble");
  await cube.turn(own(first));
  await cube.turn(own(back(first)), 100);
  await expect(drill).toHaveAttribute("data-phase", "stopped");
  await expect(page.locator('[data-turned="now"]')).toHaveCount(1);
  const next = await written(page, "train-scramble");
  const moves = next.split(" ");
  await cube.turn(own(moves.slice(0, 3).join(" ")));
  await expect(done(page)).toHaveCount(3);
  // Put off with the scramble begun: it stays the same, and the case is not forgotten.
  const later = page.locator('[data-action="train-later"]');
  await later.click();
  await expect(later).toHaveAttribute("aria-pressed", "true");
  expect(await written(page, "train-scramble")).toBe(next);
  await page.keyboard.press("r");
  await cube.turn(own(moves.slice(3).join(" ")));
  await page.keyboard.press("Escape");
  await expect(drill).toHaveAttribute("data-phase", "shown");
  expect(await written(page, "train-scramble")).toBe(next);
  await cube.turn(own(back(next)), 100);
  await expect(drill).toHaveAttribute("data-phase", "stopped");
  const kept = await page.evaluate(() =>
    Object.values(sessionStorage).find((value) => value.includes('"pending"')),
  );
  expect(JSON.parse(kept as string).pending).toHaveLength(1);
});

const slowTask = (page: Page) =>
  page.locator('[data-part="tr-task"][data-trainer="slow"]');

test("a solve begun out of reach starts no clock when its turns arrive, and its inspection is over", async ({
  page,
}) => {
  const cube = await connected(page, "#/trainers/slow/practice");
  const section = slowTask(page);
  const scramble = await written(page, "scramble-heard");
  await cube.turn(scramble);
  await expect(section).toHaveAttribute("data-inspecting");
  const solution = back(scramble).split(" ");
  await cube.drop(true);
  await cube.turn(solution.slice(0, 4).join(" "), 200);
  await cube.back();
  await expect.poll(() => cube.links()).toBe(1);
  await cube.turn(solution.slice(4, 6).join(" "), 200);
  await expect(section).not.toHaveAttribute("data-inspecting");
  await expect(section).toHaveAttribute("data-phase", "idle");
});

for (const [name, route, going, over] of [
  ["a PLL case", "#/trainers/pll/practice/cube", "running", "stopped"],
  ["a cross", "#/trainers/cross/practice", "execute", "revealed"],
] as const)
  test(`${name} that ended out of reach is stopped by a hand`, async ({
    page,
  }) => {
    const cube = await connected(page, route);
    const drill = name === "a PLL case";
    const section = drill
      ? part(page, "train-drill")
      : page.locator('[data-part="tr-task"]');
    const own = (moves: string) =>
      drill ? renameTurns(moves, holdingFaces("DF")) : moves;
    const scramble = await written(
      page,
      drill ? "train-scramble" : "tr-scramble",
    );
    await cube.turn(own(scramble));
    const solution = drill
      ? own(back(scramble))
      : renameTurns(
          (await section.getAttribute("data-test-cross")) as string,
          holdingFaces("DF"),
        );
    const moves = solution.split(" ");
    // Its last turns only: the app waits longer each time it calls in vain.
    await cube.turn(moves.slice(0, -3).join(" ") || (moves[0] as string), 200);
    await expect(section).toHaveAttribute("data-phase", going);
    await cube.drop(true);
    await cube.turn(moves.slice(Math.max(1, moves.length - 3)).join(" "), 200);
    await cube.back();
    await expect.poll(() => cube.links()).toBe(1);
    await page.waitForTimeout(1500);
    await expect(section).toHaveAttribute("data-phase", going);
    await page.keyboard.press("Space");
    await expect(section).not.toHaveAttribute("data-phase", going);
    if (drill) await expect(section).toHaveAttribute("data-phase", over);
  });

test("a cross whose turns arrive all at once is heard turn by turn", async ({
  page,
}) => {
  const cube = await connected(page, "#/trainers/cross/practice");
  const section = page.locator('[data-part="tr-task"]');
  const scramble = await written(page, "tr-scramble");
  await cube.burst(scramble);
  await expect(section).toHaveAttribute("data-phase", "inspect");
  await cube.burst(back(scramble), 120);
  await expect(section).toHaveAttribute("data-phase", "revealed");
  await expect(part(page, "tr-verdict")).toContainText("Solved");
});

test("a cube turned off its scramble leaves the last run's result on the screen", async ({
  page,
}) => {
  const cube = await connected(page, "#/trainers/slow/practice");
  const scramble = await written(page, "scramble-heard");
  await cube.turn(scramble);
  await cube.turn(back(scramble), 200);
  const line = part(page, "slow-line");
  await expect(line).toContainText(/ticks? in \d+\.\d\d/);
  await expect(page.locator('[data-turned="now"]')).toHaveCount(1);
  const next = (await written(page, "scramble-heard"))[0] as string;
  const wrong = ["R", "F", "U"].find((face) => face !== next) as string;
  await cube.turn(`${wrong} ${wrong === "R" ? "F" : "R"}`);
  await expect(line).toContainText("To get back");
  await expect(line).toContainText(/ticks? in \d+\.\d\d/);
});

test("how the cube is held is remembered by the next exercise held the same way", async ({
  page,
}) => {
  const cube = await connected(page, "#/trainers/pll/practice/cube");
  const drill = part(page, "train-drill");
  // Held with its own white up: the turns are the ones written.
  const first = await written(page, "train-scramble");
  await cube.turn(first);
  await expect(done(page)).toHaveCount(first.split(" ").length);
  await cube.turn(back(first), 100);
  await expect(drill).toHaveAttribute("data-phase", "stopped");
  await page.evaluate(() => {
    location.hash = "#/trainers/oll/practice/cube";
  });
  await expect(page.locator('main[data-trainers="oll"]')).toBeVisible();
  await expect(page.locator('[data-turned="now"]')).toHaveCount(1);
  const next = await written(page, "train-scramble");
  for (const [n, move] of next.split(" ").slice(0, 4).entries()) {
    await cube.turn(move);
    await expect(done(page)).toHaveCount(n + 1);
  }
});

type Sound = { made: AudioContext[]; pressing: boolean };
test("the beat of a run the cube starts is heard after any press before it, and the sound sleeps otherwise", async ({
  page,
}) => {
  // As WebKit does: sound wakes inside a press alone, the first time.
  await page.addInitScript(() => {
    const sound: Sound = { made: [], pressing: false };
    Object.assign(window, { sound });
    for (const kind of ["pointerup", "touchend", "keydown"])
      window.addEventListener(
        kind,
        () => {
          sound.pressing = true;
          setTimeout(() => {
            sound.pressing = false;
          });
        },
        true,
      );
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      woken = false;
      constructor(options?: AudioContextOptions) {
        super(options);
        sound.made.push(this);
        void super.suspend();
      }
      override get state() {
        return this.woken ? super.state : "suspended";
      }
      override resume() {
        if (!this.woken && !sound.pressing) return new Promise<void>(() => {});
        this.woken = true;
        return super.resume();
      }
    };
  });
  const awake = () =>
    page.evaluate(() =>
      (window as unknown as { sound: Sound }).sound.made.some(
        (each) => each.state === "running",
      ),
    );
  const cube = await fakeGan(page, { advert: true });
  await page.goto("/#/rooms/practice");
  await page
    .getByRole("button", { name: "Connect GAN i4", exact: true })
    .click();
  await expect(page.locator("[data-turn]")).toBeVisible();
  // The only press after the cube is there, and it is on another screen.
  await page.keyboard.press("Shift");
  await expect.poll(awake).toBe(false);
  await page.evaluate(() => {
    location.hash = "#/trainers/slow/practice";
  });
  await expect(page.locator('[data-turned="now"]').first()).toBeVisible();
  const scramble = await written(page, "scramble-heard");
  await cube.turn(scramble);
  const solution = back(scramble).split(" ");
  await cube.turn(solution.slice(0, 5).join(" "), 200);
  await expect(slowTask(page)).toHaveAttribute("data-phase", "running");
  await expect
    .poll(() =>
      page.evaluate(() =>
        (
          window as unknown as { __slowTurning: { clock(): string | null } }
        ).__slowTurning.clock(),
      ),
    )
    .toBe("audio");
  await cube.turn(solution.slice(5).join(" "), 200);
  await expect(slowTask(page)).toHaveAttribute("data-phase", "stopped");
  await expect.poll(awake).toBe(false);
  // An inspection let go of, and a stop key held down, leave it asleep too.
  await page.keyboard.press("Space");
  await expect(slowTask(page)).toHaveAttribute("data-phase", "idle");
  await page.keyboard.press("Space");
  await expect(slowTask(page)).toHaveAttribute("data-inspecting");
  await page.keyboard.press("Escape");
  await expect(slowTask(page)).not.toHaveAttribute("data-inspecting");
  await page.waitForTimeout(400);
  await expect.poll(awake).toBe(false);
  await page.keyboard.press("Space");
  await page.keyboard.down("Space");
  await expect(slowTask(page)).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(slowTask(page)).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(400);
  await page.keyboard.press("KeyK", { delay: 600 });
  await page.waitForTimeout(400);
  await expect.poll(awake).toBe(false);
});

for (const [name, route, plan] of [
  ["Cross", "#/trainers/cross/practice", "inspect"],
  ["X-cross", "#/trainers/xcross/practice", "plan"],
] as const)
  test(`${name} begun out of reach ends its inspection and is led to the scramble again`, async ({
    page,
  }) => {
    const cube = await connected(page, route);
    const section = page.locator('[data-part="tr-task"]');
    const scramble = await written(page, "tr-scramble");
    await cube.turn(scramble);
    await expect(section).toHaveAttribute("data-phase", plan);
    const solution = back(scramble).split(" ");
    await cube.drop(true);
    await cube.turn(solution.slice(0, 3).join(" "), 200);
    await cube.back();
    await expect.poll(() => cube.links()).toBe(1);
    await expect(section).toHaveAttribute("data-phase", "ready");
    await cube.turn(solution.slice(3).join(" "), 200);
    await expect(section).toHaveAttribute("data-phase", "ready");
    await cube.turn(scramble);
    await expect(section).toHaveAttribute("data-phase", plan);
  });

for (const [width, height] of [
  [320, 568],
  [667, 375],
  [390, 844],
] as const)
  test(`the way back to the next scramble is read clear of it, ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const cube = await connected(page, "#/trainers/pll/practice/cube");
    const own = (moves: string) => renameTurns(moves, holdingFaces("DF"));
    const scramble = await written(page, "train-scramble");
    await cube.turn(own(scramble));
    await cube.turn(own(back(scramble)), 100);
    await expect(part(page, "train-answer")).toBeVisible();
    await expect(page.locator('[data-turned="now"]')).toHaveCount(1);
    // L F can start the next scramble, including the first half of F2.
    // Turn a different face first so both moves need to be undone.
    const start = own(await written(page, "train-scramble"));
    await cube.turn(start.startsWith("L") ? "U F" : "L F");
    const says = part(page, "tr-cube-says");
    await expect(says).toContainText("To get back");
    await expect(done(page)).toHaveCount(0);
    const over = await part(page, "train-scramble").boundingBox();
    const line = await says.boundingBox();
    const time = await part(page, "train-time").boundingBox();
    expect((over?.y ?? 999) + (over?.height ?? 0)).toBeLessThanOrEqual(
      (line?.y ?? 0) + 1,
    );
    expect((line?.y ?? 999) + (line?.height ?? 0)).toBeLessThanOrEqual(
      (time?.y ?? 0) + 2,
    );
    const answer = await part(page, "train-answer").boundingBox();
    const next = await page.locator('[data-action="train-next"]').boundingBox();
    expect((answer?.y ?? 999) + (answer?.height ?? 0)).toBeLessThanOrEqual(
      (next?.y ?? 0) - 4,
    );
  });

test("the panel speaks of a smart cube only where the browser can reach one", async ({
  page,
}) => {
  await page.addInitScript(() => {
    delete (Navigator.prototype as { bluetooth?: unknown }).bluetooth;
  });
  await page.goto("/#/trainers/slow/practice");
  await page.locator('[data-action="tr-setup"]').click();
  await expect(page.locator('[data-action="slow-inspection"]')).toBeVisible();
  await expect(page.locator('[data-action="tr-cube"]')).toHaveCount(0);
});
