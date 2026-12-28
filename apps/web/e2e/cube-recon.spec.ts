import { cubeState } from "@cubehaus/cube";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action } from "./helpers";

// The cube in three dimensions (scramble/Cube3D.tsx; DESIGN.md section 12a): what it shows
// against the engine's own state, the hand turning it, and the picture itself.
const at = (state: string, more = "") =>
  `/?state=${state}&lang=en&theme=dark&now=2026-11-22T12:00${more}`;
const cube = (page: Page) => page.locator('[data-part="cube-3d"]');

// The moves of the made-up solve the `recon` states plant (src/testing/seed.ts).
const MOVES =
  "z2 R' F D2 L' B' D' U R' U' R U' L U L' U2 L' U' L U R U' R' U R U' R' F R U R' U' F' R U' R U R U R U' R' U' R2 U2".split(
    " ",
  );
const FACES = ["U", "L", "F", "R", "B", "D"] as const;

type Quat = [number, number, number, number];
interface Hooks {
  kind(): string;
  attitude(): Quat;
  drawn(): string;
  busy(): boolean;
  setView(yaw: number, pitch: number): void;
  freeze(move: string, part: number): void;
}
const hooks = <T>(page: Page, read: string) =>
  page.evaluate(
    (read) =>
      new Function("cube", `return ${read}`)(
        (window as unknown as { __cube3d: Hooks }).__cube3d,
      ) as T,
    read,
  );
const attitude = (page: Page) => hooks<Quat>(page, "cube.attitude()");
const settled = (page: Page) =>
  expect.poll(() => hooks<boolean>(page, "cube.busy()")).toBe(false);

/** The rotation from one attitude to the next: its angle and its axis as the eye sees it. */
function between(a: Quat, b: Quat) {
  // b · a⁻¹
  const [ax, ay, az, aw] = [-a[0], -a[1], -a[2], a[3]];
  const [bx, by, bz, bw] = b;
  let x = bw * ax + bx * aw + by * az - bz * ay;
  let y = bw * ay - bx * az + by * aw + bz * ax;
  let z = bw * az + bx * ay - by * ax + bz * aw;
  let w = bw * aw - bx * ax - by * ay - bz * az;
  if (w < 0) [x, y, z, w] = [-x, -y, -z, -w];
  const sin = Math.hypot(x, y, z) || 1;
  return {
    angle: 2 * Math.atan2(Math.hypot(x, y, z), w),
    axis: [x / sin, y / sin, z / sin] as const,
  };
}

async function opened(page: Page, state = "recon-edit", more = "") {
  await page.goto(at(state, more));
  await expect(cube(page)).toBeVisible();
  await expect.poll(() => hooks<string>(page, "cube.drawn()")).not.toBe("");
  // A sheet that is still coming up carries the cube with it: the box is read once it rests.
  const place = () =>
    cube(page).evaluate((canvas) => {
      const rect = canvas.getBoundingClientRect();
      return new Promise<number>((done) =>
        setTimeout(() => {
          const later = canvas.getBoundingClientRect();
          done(Math.abs(later.x - rect.x) + Math.abs(later.y - rect.y));
        }, 120),
      );
    });
  await expect.poll(place).toBeLessThan(0.5);
  const box = await cube(page).boundingBox();
  if (!box) throw new Error("The cube has no box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

/** How many different colours the picture holds, read the moment it is drawn. */
const coloursDrawn = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(
      '[data-part="cube-3d"]',
    );
    const copy = document.createElement("canvas");
    const ctx = copy.getContext("2d");
    if (!canvas || !ctx) return 0;
    copy.width = canvas.width;
    copy.height = canvas.height;
    // Drawn again and copied in one task: a WebGL picture is gone once it is shown.
    (
      window as unknown as { __cube3d: { setView(a: number, b: number): void } }
    ).__cube3d.setView(-0.6, 0.52);
    ctx.drawImage(canvas, 0, 0);
    const { data } = ctx.getImageData(0, 0, copy.width, copy.height);
    const seen = new Set<number>();
    for (let i = 0; i < data.length; i += 4 * 97)
      if ((data[i + 3] ?? 0) > 200)
        seen.add(
          ((data[i] ?? 0) >> 5) * 64 +
            ((data[i + 1] ?? 0) >> 5) * 8 +
            ((data[i + 2] ?? 0) >> 5),
        );
    return seen.size;
  });

test("the cube is drawn on WebGL, and on a 2D canvas where there is none", async ({
  page,
}) => {
  await opened(page);
  await expect(cube(page)).toHaveAttribute("data-renderer", "webgl");
  expect(await coloursDrawn(page)).toBeGreaterThan(3);
  await expect(cube(page)).toHaveAttribute("role", "img");
  await expect(cube(page)).toHaveAttribute("aria-label", /.+/);
  await opened(page, "recon-edit", "&cube=2d");
  await expect(cube(page)).toHaveAttribute("data-renderer", "2d");
  expect(await coloursDrawn(page)).toBeGreaterThan(3);
});

for (const way of ["webgl", "2d"] as const)
  test(`steps taken faster than they can turn end on the engine's own state (${way})`, async ({
    page,
  }) => {
    await opened(page, "recon-edit", way === "2d" ? "&cube=2d" : "");
    const scramble = (
      (await page.locator('[data-part="recon-scramble"]').textContent()) ?? ""
    ).replace(/\s+/g, " ");
    const expected = (made: number) => {
      const state = cubeState(
        3,
        `${scramble} ${MOVES.slice(0, made).join(" ")}`,
      );
      return FACES.flatMap((face) => state[face]).join("");
    };
    await settled(page);
    expect(await hooks<string>(page, "cube.drawn()")).toBe(
      expected(MOVES.length),
    );
    // Seventeen back and six on, each well inside the turn before it, then one undone
    // mid-turn.
    for (let i = 0; i < 17; i++) await action(page, "recon-earlier").click();
    for (let i = 0; i < 6; i++) await action(page, "recon-later").click();
    await action(page, "recon-earlier").click();
    await action(page, "recon-later").click();
    await action(page, "recon-earlier").click();
    await settled(page);
    expect(await hooks<string>(page, "cube.drawn()")).toBe(
      expected(MOVES.length - 17 + 6 - 1),
    );
    // And one at a time, each left to finish: the same road, the same places.
    for (let made = MOVES.length - 11; made <= MOVES.length; made++) {
      await action(page, "recon-later").click();
      await settled(page);
      expect(await hooks<string>(page, "cube.drawn()")).toBe(expected(made));
    }
  });

test("a drag rolls the cube under the pointer, through the pole and upside down", async ({
  page,
}) => {
  const centre = await opened(page);
  await page.locator('[data-part="recon-field"]').focus();
  await page.mouse.move(centre.x, centre.y - 90);
  await page.mouse.down();
  let last = await attitude(page);
  let whole = 0;
  for (let step = 1; step <= 60; step++) {
    await page.mouse.move(centre.x, centre.y - 90 + step * 8);
    const now = await attitude(page);
    const { angle, axis } = between(last, now);
    // Every step turns it the same little way about the same axis: no stop at a pole,
    // no jump past one.
    expect(angle).toBeGreaterThan(0.02);
    expect(angle).toBeLessThan(0.2);
    expect(axis[0]).toBeGreaterThan(0.999);
    whole += angle;
    last = now;
  }
  // More than half a turn: it has been over the top and is upside down.
  expect(whole).toBeGreaterThan(Math.PI);
  // Upside down or not, a pull to the right turns the near side to the right.
  for (let step = 1; step <= 10; step++) {
    await page.mouse.move(centre.x + step * 8, centre.y + 390);
    const now = await attitude(page);
    expect(between(last, now).axis[1]).toBeGreaterThan(0.999);
    last = now;
  }
  // Held still, then let go: it stays where it was put.
  await page.waitForTimeout(150);
  await page.mouse.up();
  expect(await hooks<boolean>(page, "cube.busy()")).toBe(false);
  expect(between(last, await attitude(page)).angle).toBeLessThan(1e-6);
  // The text kept its caret, and nothing on the page was picked.
  await expect(page.locator('[data-part="recon-field"]')).toBeFocused();
  expect(await page.evaluate(() => String(getSelection()))).toBe("");
});

test("a flick runs on a little, a press stops it at once, a double press goes home", async ({
  page,
}) => {
  const centre = await opened(page);
  const home = await attitude(page);
  // A finger that leaves while it is still moving, a frame apart. Played in the page: one
  // `page.mouse` call takes 40 to 120 ms in a busy run, so the last move came more than
  // the cube's 70 ms before the release in about one run in eight, and that is a stop.
  const flick = async () => {
    await page.mouse.move(centre.x, centre.y);
    await cube(page).evaluate(
      async (canvas, from) => {
        const fire = (type: string, x: number) =>
          canvas.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              pointerId: 2,
              pointerType: "touch",
              isPrimary: true,
              clientX: x,
              clientY: from.y,
            }),
          );
        fire("pointerdown", from.x);
        for (let step = 1; step <= 6; step++) {
          await new Promise((done) => setTimeout(done, 16));
          fire("pointermove", from.x + step * 20);
        }
        fire("pointerup", from.x + 120);
      },
      { x: centre.x - 60, y: centre.y },
    );
  };
  await flick();
  expect(await hooks<boolean>(page, "cube.busy()")).toBe(true);
  await page.mouse.down();
  const held = await attitude(page);
  expect(await hooks<boolean>(page, "cube.busy()")).toBe(false);
  await page.waitForTimeout(120);
  expect(between(held, await attitude(page)).angle).toBeLessThan(1e-6);
  await page.mouse.up();
  // Left alone it comes to rest by itself, soon.
  await flick();
  // In the cube's own time: it takes no frame for longer than 64 ms, however late a busy
  // machine draws it (scramble/Cube3D.tsx).
  const coasted = await page.evaluate(
    () =>
      new Promise<number>((done) => {
        const { __cube3d: cube } = window as unknown as { __cube3d: Hooks };
        let own = 0;
        let last = performance.now();
        const look = (now: number) => {
          own += Math.min(64, Math.max(0, now - last));
          last = now;
          if (cube.busy() && own < 5000) requestAnimationFrame(look);
          else done(own);
        };
        requestAnimationFrame(look);
      }),
  );
  expect(coasted).toBeLessThan(1500);
  expect(between(home, await attitude(page)).angle).toBeGreaterThan(0.3);
  await page.mouse.click(centre.x, centre.y);
  await page.mouse.click(centre.x, centre.y);
  await settled(page);
  expect(between(home, await attitude(page)).angle).toBeLessThan(1e-6);
  // Asked for less motion: no running on, and the way home is not travelled.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await flick();
  expect(await hooks<boolean>(page, "cube.busy()")).toBe(false);
  await page.mouse.click(centre.x, centre.y);
  await page.mouse.click(centre.x, centre.y);
  expect(between(home, await attitude(page)).angle).toBeLessThan(1e-6);
  await action(page, "recon-earlier").click();
  expect(await hooks<boolean>(page, "cube.busy()")).toBe(false);
});

test("the picture follows the theme, the window's size and a closed window", async ({
  page,
}) => {
  await opened(page);
  const sizes = () =>
    cube(page).evaluate((canvas: HTMLCanvasElement) => ({
      width: canvas.width,
      box: canvas.clientWidth,
      ratio: Math.min(3, devicePixelRatio),
    }));
  let now = await sizes();
  expect(now.width).toBe(Math.round(now.box * now.ratio));
  await page.setViewportSize({ width: 820, height: 620 });
  await expect
    .poll(async () => {
      now = await sizes();
      return now.width - Math.round(now.box * now.ratio);
    })
    .toBe(0);
  expect(await coloursDrawn(page)).toBeGreaterThan(3);
  // The white of the light theme is not the white of the dark one.
  const white = () =>
    cube(page).evaluate((canvas) =>
      getComputedStyle(canvas).getPropertyValue("--pz-U").trim(),
    );
  const dark = await white();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
  expect(await white()).not.toBe(dark);
  expect(await coloursDrawn(page)).toBeGreaterThan(3);
  // Closed: the canvas is gone, and its hooks with it, in the same step.
  await page.evaluate(() => {
    const seen = window as unknown as { hooksAtTheEnd?: boolean };
    new MutationObserver((_, watch) => {
      if (document.querySelector('[data-part="cube-3d"]')) return;
      watch.disconnect();
      seen.hooksAtTheEnd = "__cube3d" in window;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await action(page, "dialog-close").click();
  await expect(cube(page)).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { hooksAtTheEnd?: boolean }).hooksAtTheEnd,
      ),
    )
    .toBe(false);
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true });
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 852 });
  });

  test("a finger on the cube turns the cube and nothing else", async ({
    page,
    browserName,
  }) => {
    const centre = await opened(page);
    const style = await cube(page).evaluate((canvas) => {
      const computed = getComputedStyle(canvas);
      return [
        computed.touchAction,
        computed.userSelect || computed.webkitUserSelect,
      ];
    });
    expect(style).toEqual(["none", "none"]);
    // The box the cube stands in is there before the cube: nothing moves when it comes.
    expect(centre.box.width).toBeGreaterThan(100);
    expect(Math.abs(centre.box.width - centre.box.height)).toBeLessThan(1);
    test.skip(browserName !== "chromium", "Real touches are Chromium's (CDP)");
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, x: number, y: number) =>
      cdp.send("Input.dispatchTouchEvent", {
        type: type as "touchStart",
        touchPoints: type === "touchEnd" ? [] : [{ x, y }],
      });
    const scrolled = () =>
      page.evaluate(() => [
        scrollY,
        document.scrollingElement?.scrollTop ?? 0,
        ...Array.from(
          document.querySelectorAll<HTMLElement>(
            '[data-part="recon"], [data-part="recon-side"], [data-part="recon-sheet"]',
          ),
          (each) => each.scrollTop,
        ),
      ]);
    const before = await scrolled();
    const from = await attitude(page);
    await touch("touchStart", centre.x, centre.y - 60);
    for (let step = 1; step <= 20; step++)
      await touch("touchMove", centre.x + step * 2, centre.y - 60 + step * 9);
    await page.waitForTimeout(150);
    await touch("touchEnd", 0, 0);
    expect(between(from, await attitude(page)).angle).toBeGreaterThan(1);
    expect(await scrolled()).toEqual(before);
    expect(await page.evaluate(() => String(getSelection()))).toBe("");
  });
});

// The replay (DESIGN.md section 8a): the solve again on its own clock. The made-up solve
// took 12.34 s over 44 moves after one rotation in inspection, shown for 320 ms first.
test.describe("the replay", () => {
  const SOLVE_MS = 12_340;
  const LEAD_MS = 320;
  const play = (page: Page) => action(page, "recon-play");
  const clockFace = (page: Page) => page.locator('[data-part="recon-clock"]');
  const drawn = (page: Page) => hooks<string>(page, "cube.drawn()");
  let scramble = "";
  const expected = (made: number) => {
    const state = cubeState(3, `${scramble} ${MOVES.slice(0, made).join(" ")}`);
    return FACES.flatMap((face) => state[face]).join("");
  };

  // The page's clock is the test's: time passes only when the test says so.
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await opened(page);
    scramble = (
      (await page.locator('[data-part="recon-scramble"]').textContent()) ?? ""
    ).replace(/\s+/g, " ");
    await page.clock.pauseAt(new Date(Date.now() + 10_000));
  });

  const choose = async (page: Page, speed: string) => {
    await action(page, "recon-speed").click();
    await page.clock.runFor(100);
    await page
      .locator('[data-part="choice-list"] [role="option"]')
      .filter({ hasText: speed })
      .click();
    await page.clock.runFor(100);
  };

  for (const [speed, label, factor] of [
    ["1", "Real time", 1],
    ["2", "2×", 0.5],
    ["0.5", "0.5×", 2],
  ] as const)
    test(`at ${label} it lasts the solve's time${factor === 1 ? "" : `, ${factor} times over`}`, async ({
      page,
    }) => {
      if (factor !== 1) await choose(page, label);
      await expect(action(page, "recon-speed")).toHaveAttribute(
        "data-value",
        speed,
      );
      await expect(play(page)).toHaveAttribute("aria-label", "Replay");
      await expect(clockFace(page)).toHaveText("12.34");
      await play(page).click();
      // From the scramble, with the clock at nothing.
      await expect(play(page)).toHaveAttribute("aria-label", "Pause");
      await expect(clockFace(page)).toHaveText("0.00");
      expect(await drawn(page)).toBe(expected(0));
      const whole = (LEAD_MS + SOLVE_MS) * factor;
      // In one go, as a page looked away from: to draw some two thousand frames for it took
      // a busy machine longer than the check has. That each frame follows the clock is the
      // next check's.
      await page.clock.fastForward(whole - 150);
      await expect(play(page)).toHaveAttribute("aria-label", "Pause");
      await page.clock.runFor(300);
      await expect(play(page)).toHaveAttribute("aria-label", "Replay");
      await expect(clockFace(page)).toHaveText("12.34");
      await page.clock.runFor(500);
      expect(await drawn(page)).toBe(expected(MOVES.length));
    });

  test("a pause, a step, a change of speed and a late frame keep the cube on the clock", async ({
    page,
  }) => {
    const made = page.locator('[data-part="recon-sheet"] [data-at]');
    const slot = SOLVE_MS / 44;
    await play(page).click();
    await page.clock.runFor(LEAD_MS + 4000);
    // Four seconds in: the rotation and the moves begun by then.
    const begun = 1 + Math.floor(4000 / slot) + 1;
    await expect(made).toHaveAttribute("data-t", String(begun - 1));
    await expect(clockFace(page)).toHaveText(/^(3\.9\d|4\.0\d)$/);
    await play(page).click();
    await expect(play(page)).toHaveAttribute("aria-label", "Play");
    await page.clock.runFor(3000);
    await expect(made).toHaveAttribute("data-t", String(begun - 1));
    expect(await drawn(page)).toBe(expected(begun));
    // A step back stops nothing that was not stopped, and the clock goes with it.
    await action(page, "recon-earlier").click();
    await page.clock.runFor(400);
    await expect(made).toHaveAttribute("data-t", String(begun - 2));
    expect(await drawn(page)).toBe(expected(begun - 1));
    // On again at four times the speed, from there.
    await choose(page, "4×");
    await expect(made).toHaveAttribute("data-t", String(begun - 2));
    await play(page).click();
    await page.clock.runFor(slot / 4 + 40);
    await expect(made).toHaveAttribute("data-t", String(begun));
    // A step while it runs pauses it.
    await action(page, "recon-later").click();
    await expect(play(page)).toHaveAttribute("aria-label", "Play");
    await play(page).click();
    // The tab was away for a long while: one frame, and the cube is at the end.
    await page.clock.fastForward(60_000);
    await expect(play(page)).toHaveAttribute("aria-label", "Replay");
    await page.clock.runFor(500);
    expect(await drawn(page)).toBe(expected(MOVES.length));
    // The speed is kept on the device for the next time.
    expect(
      await page.evaluate(
        () => JSON.parse(localStorage.getItem("cubehaus.recon") ?? "{}").speed,
      ),
    ).toBe(4);
  });

  test("the keys: Space on the button and ⌘/Ctrl+Enter in the text, and no attempt begins", async ({
    page,
  }) => {
    const phase = () =>
      page.evaluate(() =>
        document.querySelector("main")?.getAttribute("data-phase"),
      );
    const before = await phase();
    const mod = process.platform === "darwin" ? "Meta" : "Control";
    await page.locator('[data-part="recon-field"]').focus();
    await page.keyboard.press(`${mod}+Enter`);
    await expect(play(page)).toHaveAttribute("aria-label", "Pause");
    await expect(page.locator('[data-part="recon-field"]')).toHaveValue(/AUF$/);
    await page.clock.runFor(LEAD_MS + 1000);
    await page.keyboard.press(`${mod}+Enter`);
    await expect(play(page)).toHaveAttribute("aria-label", "Play");
    // With Shift: from the scramble again.
    await page.keyboard.press(`${mod}+Shift+Enter`);
    await expect(play(page)).toHaveAttribute("aria-label", "Pause");
    await expect(clockFace(page)).toHaveText("0.00");
    await play(page).focus();
    await page.keyboard.press("Space");
    await expect(play(page)).toHaveAttribute("aria-label", "Play");
    await page.keyboard.press("Space");
    await expect(play(page)).toHaveAttribute("aria-label", "Pause");
    await page.clock.runFor(2000);
    expect(await phase()).toBe(before);
    await expect(
      page.locator('dialog[data-part="solve-window"]'),
    ).toBeVisible();
    // The clock and the speed say what they are to a screen reader; the moves do not talk.
    await expect(clockFace(page)).toHaveAttribute("role", "timer");
    await expect(action(page, "recon-speed")).toHaveAttribute(
      "aria-label",
      "Replay speed",
    );
    await expect(
      page.locator('[data-part="recon"] [aria-live]:not([role="status"])'),
    ).toHaveCount(0);
  });
});
