import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  choose,
  createSession,
  inspectionOff,
  keyboardSolve,
  sessionButton,
  still,
} from "./helpers";

// The plain timer flow: inspection is switched off for the session.
// official.spec.ts covers the flow with inspection.
test.beforeEach(async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  await inspectionOff(page);
});

test("a drills link leaves the timer usable in a non-3×3 session", async ({
  page,
}) => {
  await page.goto("/?state=event-222#/drills");
  await expect(sessionButton(page)).toHaveAttribute("data-event", "222");
  await keyboardSolve(page);
  await expect(page.locator("[data-solve-id]")).not.toHaveCount(0);
});

test("the scramble line stays empty until the first scramble, which comes within three seconds", async ({
  page,
}) => {
  // Every text the line shows from the first paint on.
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { seen: string[] }).seen = seen;
    new MutationObserver(() => {
      const line = document.querySelector('main > [data-part="scramble"]');
      const text = line?.textContent?.trim() ?? "";
      if (seen.at(-1) !== text) seen.push(text);
    }).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  await page.reload();
  await expect
    .poll(
      async () => {
        const text = await page.locator('[data-part="scramble"]').textContent();
        return (
          text
            ?.trim()
            .split(/\s+/)
            .filter((move) => /^[URFDLB](?:2|')?$/.test(move)).length ?? 0
        );
      },
      { timeout: 3000 },
    )
    .toBeGreaterThanOrEqual(15);
  const seen = await page.evaluate(
    () => (window as unknown as { seen: string[] }).seen,
  );
  expect(seen.filter((text) => /No scramble|Try again/.test(text))).toEqual([]);
});

test("P4: the scramble line keeps its height from the first paint, so the first scramble moves nothing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const heights: number[] = [];
    (window as unknown as { heights: number[] }).heights = heights;
    new MutationObserver(() => {
      const line = document.querySelector<HTMLElement>(
        'main > [data-part="scramble"]',
      );
      const height = line?.getBoundingClientRect().height;
      if (height !== undefined && heights.at(-1) !== height)
        heights.push(height);
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
  await page.reload();
  await expect(page.locator('main > [data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  const heights = await page.evaluate(
    () => (window as unknown as { heights: number[] }).heights,
  );
  expect(new Set(heights).size).toBe(1);
});

test("Previous is unavailable before a step; Next keeps the scramble until the new one is made", async ({
  page,
}) => {
  const line = page.locator('main > [data-part="scramble"]');
  const previous = line.locator('[data-action="scramble-previous"]');
  await expect(line).toHaveAttribute("data-ready", "true");
  await expect(previous).toHaveAttribute("aria-disabled", "true");
  // Whatever the line shows from here on, the waiting line must never be one of them.
  await page.evaluate(() => {
    const seen = { wait: false };
    (window as unknown as { seen: typeof seen }).seen = seen;
    new MutationObserver(() => {
      if (document.querySelector('main [data-part="scramble-wait"]'))
        seen.wait = true;
    }).observe(document, { subtree: true, childList: true });
  });
  const first = await line
    .locator('[data-part="scramble-moves"]')
    .textContent();
  await page.locator("main").focus();
  // Three steps at once: the scramble made ahead runs out after the first.
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(previous).not.toHaveAttribute("aria-disabled", "true");
  await expect(line.locator('[data-part="scramble-moves"]')).not.toHaveText(
    first ?? "",
  );
  expect(
    await page.evaluate(
      () => (window as unknown as { seen: { wait: boolean } }).seen.wait,
    ),
  ).toBe(false);
});

test("holds, readies, runs and stops using Space", { tag: "@smoke" }, async ({
  page,
}) => {
  const timer = page.locator("main");
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "holding");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(500);
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "stopped");
  const time = page.locator('[data-part="time"]');
  await expect(time).toHaveText(/^0\.\d\d$/);
  const seconds = Number(await time.textContent());
  expect(seconds).toBeGreaterThanOrEqual(0.45);
  expect(seconds).toBeLessThanOrEqual(0.75);
  await page.keyboard.up("Space");
});

// A result made of ones is as wide as any other of its length: the number neither tightens
// nor moves as the timer stops.
test("a result keeps the running time's figure widths", async ({ page }) => {
  await page.goto("/?state=stopped&lang=en");
  const time = page.locator('main > output[data-part="time"]');
  await expect(time).toHaveText("11.28");
  const [ones, zeros] = await time.evaluate((output) => {
    const width = () => {
      const range = document.createRange();
      range.selectNodeContents(output);
      return range.getBoundingClientRect().width;
    };
    const text = output.firstChild as Text;
    const at = width();
    const kept = text.data;
    text.data = "00.00";
    const other = width();
    text.data = kept;
    return [at, other];
  });
  expect(Math.abs((ones ?? 0) - (zeros ?? 0))).toBeLessThan(0.1);
});

test("a short hold, Meta+Space and Control+Space leave the timer idle", async ({
  page,
}) => {
  const time = page.locator('[data-part="time"]');
  await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  const previous = await time.textContent();
  await page.keyboard.down("Space");
  await page.waitForTimeout(100);
  await page.keyboard.up("Space");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  await expect(time).toHaveText(previous ?? "");
  for (const modifier of ["Meta", "Control"]) {
    await page.keyboard.press(`${modifier}+Space`);
    await expect(page.locator("main"), modifier).toHaveAttribute(
      "data-phase",
      "idle",
    );
  }
});

test("the release after a stop does not arm another solve", async ({
  page,
}) => {
  const timer = page.locator("main");
  await expect(timer).toHaveAttribute("data-phase", "idle");
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(500);
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "stopped");
  const result = await page.locator('[data-part="time"]').textContent();
  await page.keyboard.up("Space");
  await page.waitForTimeout(500);
  await expect(timer).toHaveAttribute("data-phase", "idle");
  await expect(page.locator('[data-part="time"]')).toHaveText(result ?? "");
});

// Records every data-phase the page shows, so a brief unwanted start is seen.
async function recordPhases(page: Page) {
  await page.evaluate(() => {
    const main = document.querySelector("main");
    const seen: string[] = [];
    (window as unknown as { phases: string[] }).phases = seen;
    if (!main) return;
    new MutationObserver(() => {
      seen.push(main.getAttribute("data-phase") ?? "");
    }).observe(main, { attributes: true, attributeFilter: ["data-phase"] });
  });
  return () =>
    page.evaluate(() => (window as unknown as { phases: string[] }).phases);
}

test.describe("touch", () => {
  test.use({ hasTouch: true });

  test("holds, runs and stops using a finger", { tag: "@smoke" }, async ({
    page,
    browserName,
  }) => {
    const timer = page.locator("main");
    // The finger goes on the time: the scramble picture (no timer) may sit in
    // the middle of the surface.
    const box = await page.locator('[data-part="time"]').boundingBox();
    if (!box) throw new Error("the time has no box");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    let touch: (type: "down" | "up") => Promise<void>;
    if (browserName === "chromium") {
      // A real touch through the browser's input pipeline.
      const cdp = await page.context().newCDPSession(page);
      touch = async (type) => {
        await cdp.send("Input.dispatchTouchEvent", {
          type: type === "down" ? "touchStart" : "touchEnd",
          touchPoints: type === "down" ? [{ x, y }] : [],
        });
      };
    } else {
      // Playwright has no touch hold for WebKit; dispatch the pointer events
      // a finger produces. This checks the binding and timing, not gestures.
      touch = (type) =>
        page.evaluate(
          ([kind, px, py]) => {
            const target = document.elementFromPoint(px, py) ?? document.body;
            target.dispatchEvent(
              new PointerEvent(kind === "down" ? "pointerdown" : "pointerup", {
                bubbles: true,
                cancelable: true,
                pointerId: 7,
                pointerType: "touch",
                isPrimary: true,
                button: kind === "down" ? 0 : -1,
                clientX: px,
                clientY: py,
              }),
            );
          },
          [type, x, y] as const,
        );
    }
    await touch("down");
    await expect(timer).toHaveAttribute("data-phase", "holding");
    await expect(timer).toHaveAttribute("data-phase", "ready");
    await touch("up");
    await expect(timer).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(500);
    await touch("down");
    await expect(timer).toHaveAttribute("data-phase", "stopped");
    const seconds = Number(
      await page.locator('[data-part="time"]').textContent(),
    );
    expect(seconds).toBeGreaterThanOrEqual(0.45);
    expect(seconds).toBeLessThanOrEqual(0.75);
    await touch("up");
    await expect(timer).toHaveAttribute("data-phase", "idle");
  });

  test("W2: on a phone a hold beside the scramble's moves or on the session row's empty part starts", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "Chromium emulates a coarse pointer");
    await page.setViewportSize({ width: 393, height: 852 });
    const timer = page.locator("main");
    const cdp = await page.context().newCDPSession(page);
    const hold = async (x: number, y: number) => {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });
      await page.waitForTimeout(400);
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    };
    const scramble = page.locator('main > [data-part="scramble"]');
    await expect(scramble).toHaveAttribute("data-ready", "true");
    const row = page.locator('[data-part="sessions"]');
    const name = page.locator('[data-action="session-switch"]');
    const [line, rowBox, nameBox] = await Promise.all([
      scramble.boundingBox(),
      row.boundingBox(),
      name.boundingBox(),
    ]);
    if (!line || !rowBox || !nameBox) throw new Error("no box");
    // On a move a finger looks at the cube after it (gestures.spec.ts); beside the moves,
    // on the scramble's own height, a hold is the timer's as it was.
    // The scramble's › stands beside its middle (2026-12-05): beside its first line,
    // above the ›, the finger is on neither.
    const next = await page
      .locator('[data-action="scramble-next"]')
      .boundingBox();
    if (!next) throw new Error("no box");
    expect(line.y + 8).toBeLessThan(next.y);
    const places = [
      [(line.x + line.width + 393) / 2, line.y + 6],
      [
        (nameBox.x + nameBox.width + rowBox.x + rowBox.width) / 2,
        rowBox.y + rowBox.height / 2,
      ],
    ] as const;
    // The session row's empty part is there to hold on (the name is narrower).
    expect(
      rowBox.x + rowBox.width - (nameBox.x + nameBox.width),
    ).toBeGreaterThan(44);
    for (const [x, y] of places) {
      await hold(x, y);
      await expect(timer).toHaveAttribute("data-phase", "running");
      await hold(x, y);
      await expect(timer).toHaveAttribute("data-phase", /stopped|idle/);
      await page.waitForTimeout(800);
    }
  });

  test("the phone timer runs at the viewport centre in both orientations", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "Chromium emulates a coarse pointer");
    for (const [width, height] of [
      [393, 852],
      [852, 393],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/?state=running");
      await expect(page.locator("main")).toHaveAttribute(
        "data-phase",
        "running",
      );
      const time = page.locator('main > output[data-part="time"]');
      await expect
        .poll(async () => {
          const box = await time.boundingBox();
          if (!box) return Number.POSITIVE_INFINITY;
          return Math.max(
            Math.abs(box.x + box.width / 2 - width / 2),
            Math.abs(box.y + box.height / 2 - height / 2),
          );
        })
        .toBeLessThanOrEqual(2);
    }
  });

  // A phone follows a tap with a click on what lies under the finger, and the controls are
  // only faded while the timer runs: in iOS Safari the release that started a solve opened
  // the stat picker under it (which unbinds the touch, so the solve could not be stopped),
  // and a stop could land on DNF. No click from a timing touch may reach the page.
  test("a timing touch brings no click to the controls under the finger", async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "needs a touch through the browser's input pipeline (CDP), which only Chromium has",
    );
    const timer = page.locator("main");
    const cdp = await page.context().newCDPSession(page);
    const box = await page.locator('[data-part="time"]').boundingBox();
    if (!box) throw new Error("the time has no box");
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const touch = (type: "down" | "up") =>
      cdp.send("Input.dispatchTouchEvent", {
        type: type === "down" ? "touchStart" : "touchEnd",
        touchPoints: type === "down" ? [at] : [],
      });
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { clicks: string[] }).clicks = seen;
      document.addEventListener("click", (event) =>
        seen.push((event.target as Element).tagName),
      );
    });
    const clicks = () =>
      page.evaluate(() => (window as unknown as { clicks: string[] }).clicks);
    await touch("down");
    await expect(timer).toHaveAttribute("data-phase", "ready");
    await touch("up");
    await expect(timer).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(300);
    await touch("down");
    await touch("up");
    await expect(timer).toHaveAttribute("data-phase", "idle");
    // Long enough for the click a tap brings to have landed.
    await page.waitForTimeout(300);
    expect(await clicks()).toEqual([]);
    // The visually hidden action is still operable from the hardware keyboard.
    const dnf = page.locator('[data-action="penalty-dnf"]');
    await dnf.focus();
    await expect(dnf).toBeFocused();
    await dnf.press("Enter");
    await expect(
      page.locator('main > output[data-part="time"]'),
    ).toHaveAttribute("data-penalty", "dnf");
  });
});

test("dragging the mouse across the scramble does not start a solve", async ({
  page,
}) => {
  const scramble = page.locator('[data-part="scramble"]');
  await expect(scramble).toHaveAttribute("data-ready", "true");
  const box = await scramble.boundingBox();
  if (!box) throw new Error("scramble has no box");
  const phases = await recordPhases(page);
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  for (let step = 1; step <= 10; step += 1) {
    await page.waitForTimeout(50);
    await page.mouse.move(
      box.x + 2 + ((box.width - 4) * step) / 10,
      box.y + box.height / 2,
    );
  }
  await page.mouse.up();
  await page.waitForTimeout(200);
  await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  expect(await phases()).toEqual([]);
});

// The mouse and the trackpad on the empty ground (DESIGN.md section 18): a press held
// there works as Space, and everything that stands on the ground keeps its own press.
test.describe("a mouse press on the timer's empty ground", () => {
  /** A press held at a point, as long as a start takes. */
  async function hold(page: Page, x: number, y: number) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(450);
    await page.mouse.up();
  }
  const timer = (page: Page) => page.locator("main[data-timer-surface]");
  /** The lowest point above the figures with 40 px of nothing but ground around it. */
  async function ground(page: Page) {
    const point = await page.evaluate(() => {
      const main = document.querySelector("main[data-timer-surface]");
      const empty = (x: number, y: number) =>
        [-40, -20, 0, 20, 40].every((dx) =>
          [-40, -20, 0, 20, 40].every(
            (dy) => document.elementFromPoint(x + dx, y + dy) === main,
          ),
        );
      const time = document
        .querySelector('main > output[data-part="time"]')
        ?.getBoundingClientRect();
      if (!time) return null;
      for (let y = time.top; y > 40; y -= 8)
        for (let x = 48; x < innerWidth - 48; x += 8)
          if (empty(x, y)) return { x, y };
      return null;
    });
    if (!point) throw new Error("the timer has no empty ground");
    return point;
  }

  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1024, height: 700 },
    { width: 500, height: 800 },
  ])
    test(`held, it starts and a press anywhere stops at ${viewport.width} px`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const { x, y } = await ground(page);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await expect(timer(page)).toHaveAttribute("data-phase", "holding");
      await expect(timer(page)).toHaveAttribute("data-phase", "ready");
      await page.mouse.up();
      await expect(timer(page)).toHaveAttribute("data-phase", "running");
      await page.waitForTimeout(300);
      await page.mouse.move(x + 40, y);
      await page.mouse.down();
      await expect(timer(page)).toHaveAttribute("data-phase", "stopped");
      await page.mouse.up();
      await expect(page.locator("li[data-solve-id]")).toHaveCount(1);
    });

  test("the scramble, a control, the ground just beside one and the last times keep their press", async ({
    page,
  }) => {
    await page.goto("/?state=history");
    await expect(page.locator('[data-part="stats-totals"]')).toBeVisible();
    const phases = await recordPhases(page);
    const centre = async (selector: string) => {
      const box = await page.locator(selector).first().boundingBox();
      if (!box) throw new Error(`${selector} has no box`);
      return { ...box, cx: box.x + box.width / 2, cy: box.y + box.height / 2 };
    };
    const scramble = await centre('[data-part="scramble-moves"]');
    await hold(page, scramble.cx, scramble.cy);
    const stats = await centre('[data-part="stats-totals"]');
    await hold(page, stats.cx, stats.cy);
    const dnf = await centre('[data-action="penalty-dnf"]');
    await hold(page, dnf.x - 4, dnf.cy);
    await hold(page, dnf.cx, dnf.y - 10);
    await hold(page, dnf.cx, dnf.cy);
    expect(await phases()).toEqual([]);
    await expect(
      page.locator('main > output[data-part="time"]'),
    ).toHaveAttribute("data-penalty", "dnf");
    const solves = await centre('[data-part="solves"]');
    await hold(page, solves.cx, solves.cy);
    expect(await phases()).toEqual([]);
  });

  test("a right press, a drag and a press outside an open menu or sheet start nothing", async ({
    page,
  }) => {
    await keyboardSolve(page);
    const phases = await recordPhases(page);
    await page.mouse.move(300, 250);
    await page.mouse.down({ button: "right" });
    await page.waitForTimeout(450);
    await page.mouse.up({ button: "right" });
    // A slow drag, still under way when a hold would have armed.
    await page.mouse.move(300, 250);
    await page.mouse.down();
    await page.waitForTimeout(100);
    await page.mouse.move(330, 260);
    await page.waitForTimeout(450);
    await page.mouse.up();
    await expect(timer(page)).not.toHaveAttribute("data-phase", "running");
    expect((await phases()).filter((phase) => phase !== "holding")).toEqual([
      "idle",
    ]);

    const opened: [string, () => Promise<void>][] = [
      [
        '[data-part="stat-picker"]',
        () =>
          page
            .locator('[data-part="stats-now"] [data-slot]')
            .first()
            .click({ button: "right" }),
      ],
      ["dialog[open]", () => sessionButton(page).click()],
    ];
    for (const [over, show] of opened) {
      const after = await recordPhases(page);
      await show();
      await expect(page.locator(over).first()).toBeVisible();
      await still(page);
      await hold(page, 60, 450);
      await expect(page.locator(over)).toHaveCount(0);
      // The sheet has left and the page answers again.
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              document.elementFromPoint(60, 450)?.getAttribute("data-part") ??
              "",
          ),
        )
        .toBe("rail");
      expect(await after(), over).toEqual([]);
    }
    // With nothing open the same place, the rail's empty ground, holds.
    await hold(page, 60, 450);
    await expect(timer(page)).toHaveAttribute("data-phase", "running");
  });

  test("the press that leaves a comment, lets go of selected text or brings the window forward does only that", async ({
    page,
  }) => {
    const phases = await recordPhases(page);
    await page.locator('[data-part="scramble-moves"]').dblclick();
    expect(await page.evaluate(() => document.getSelection()?.type)).toBe(
      "Range",
    );
    await hold(page, 300, 250);
    expect(await page.evaluate(() => document.getSelection()?.type)).not.toBe(
      "Range",
    );
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      addEventListener("pointerdown", () => dispatchEvent(new Event("focus")), {
        capture: true,
        once: true,
      });
    });
    await hold(page, 300, 250);
    expect(await phases()).toEqual([]);
    await page.waitForTimeout(300);
    await hold(page, 300, 250);
    await expect(timer(page)).toHaveAttribute("data-phase", "running");
  });
});

test("a short Space tap delayed by a blocked main thread does not start a solve", async ({
  page,
}) => {
  const phases = await recordPhases(page);
  // Playwright cannot queue a real keyup with an early hardware timestamp:
  // its injected events are stamped when the page dispatches them. So the
  // page builds the keyup itself, 100 ms after the keydown, while its main
  // thread is blocked until 400 ms. The keyup is dispatched in the first
  // animation frame after the block, after the timer's own frame callback has
  // seen a frame time past the 300 ms hold.
  await page.evaluate(() => {
    window.addEventListener(
      "keydown",
      (down) => {
        const start = down.timeStamp;
        setTimeout(() => {
          while (performance.now() < start + 100) {}
          const up = new KeyboardEvent("keyup", {
            code: "Space",
            key: " ",
            bubbles: true,
            cancelable: true,
          });
          while (performance.now() < start + 400) {}
          requestAnimationFrame(() => window.dispatchEvent(up));
        }, 0);
      },
      { once: true },
    );
  });
  await page.keyboard.down("Space");
  await page.waitForTimeout(800);
  await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  const seen = await phases();
  expect(seen).toContain("holding");
  expect(seen).not.toContain("running");
  await page.keyboard.up("Space");
});

test("both physical hand keys start on the last release and an unrelated key stops", async ({
  page,
}) => {
  await page.goto("/#/settings/timer");
  const choice = page.locator("#setting-startMode");
  await choose(choice, "two-hand");
  await expect(choice).toHaveAttribute("data-value", "two-hand");
  await page.reload();
  await expect(choice).toHaveAttribute("data-value", "two-hand");
  await page.locator('[data-place="timer"]').click();

  const timer = page.locator("main");
  const keys = page.locator('[data-part="hand-keys"]');
  const [left, right] = ["ControlLeft", "ControlRight"] as const;
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.keyboard.press("Space");
  await expect(timer).toHaveAttribute("data-phase", "idle");
  await page.keyboard.down(left);
  await expect(keys.locator("kbd").first()).toHaveAttribute(
    "data-held",
    "true",
  );
  await expect(timer).toHaveAttribute("data-phase", "idle");
  await page.keyboard.down(right);
  await expect(keys).toHaveAttribute("data-armed", "true");
  await page.keyboard.up(left);
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up(right);
  await expect(timer).toHaveAttribute("data-phase", "running");

  await page.waitForTimeout(170);
  await page.keyboard.press("KeyA");
  await page.keyboard.press("KeyD");
  const rows = page.locator("[data-solve-id]");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).not.toHaveAttribute("data-penalty", "dnf");
});

test.describe("split timing", () => {
  test.use({ hasTouch: true, viewport: { width: 393, height: 852 } });

  test("times three parts by keyboard and touch, then shows them in the solve", async ({
    page,
  }) => {
    await page.goto("/#/settings/timer");
    await choose(page.locator("#setting-splits"), "three");
    await expect(page.locator("#setting-splits")).toHaveAttribute(
      "data-value",
      "three",
    );
    await page.locator('[data-place="timer"]').click();
    const timer = page.locator("main[data-timer-surface]");
    const parts = page.locator('[data-part="split-line"]');
    await expect(parts).toBeAttached();
    const phase = (value: string) =>
      expect(timer).toHaveAttribute("data-phase", value);
    const time = page.locator('[data-part="time"]');
    const box = await time.boundingBox();
    if (!box) throw new Error("The time has no box");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const hold = (type: "pointerdown" | "pointerup") =>
      time.dispatchEvent(type, {
        pointerId: 7,
        pointerType: "touch",
        isPrimary: true,
        bubbles: true,
        cancelable: true,
        button: type === "pointerdown" ? 0 : -1,
        clientX: x,
        clientY: y,
      });

    for (const input of ["keyboard", "touch"] as const) {
      await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
        "data-ready",
        "true",
      );
      if (input === "keyboard") await page.keyboard.down("Space");
      else await hold("pointerdown");
      await phase("ready");
      if (input === "keyboard") await page.keyboard.up("Space");
      else await hold("pointerup");
      await phase("running");

      for (let part = 0; part < 3; part++) {
        await page.waitForTimeout(300);
        if (input === "keyboard") await page.keyboard.press("Space");
        else await page.touchscreen.tap(x, y);
        await expect(parts.locator("[data-split-duration]")).toHaveCount(
          part + 1,
        );
        if (part < 2) await phase("running");
      }
      await phase("idle");
      await expect(parts).toBeVisible();
      await page.waitForTimeout(720);
    }
    await page.keyboard.press("ArrowUp");
    await expect(timer).toHaveAttribute("data-shown-solve", /.+/);
    await expect(parts.locator("[data-split-duration]")).toHaveCount(3);
  });
});

test("with reduced motion the scramble's waiting words still wait their 0.7 s", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  // The wait is timed by its animation alone; reduced motion's 1 ms must not reach it.
  const duration = await page.evaluate(() => {
    const wait = document.createElement("span");
    wait.dataset.part = "scramble-wait";
    // As the build writes it (src/part-class).
    wait.className = "part-scramble-wait";
    document.querySelector('main > [data-part="scramble"]')?.append(wait);
    const value = getComputedStyle(wait).animationDuration;
    wait.remove();
    return value;
  });
  expect(duration).toBe("0.7s");
});

test("a stop too short to count is said once to a screen reader", async ({
  page,
}) => {
  await page.goto("/?state=too-short&lang=en");
  const said = page
    .getByRole("status")
    .filter({ hasText: /^Under 0\.06 s\. Attempt not saved\.$/ });
  await expect(said.first()).toBeVisible();
  await expect(said).toHaveCount(1);
});

test("a press on the page while a command's window loads stops that window", async ({
  page,
}) => {
  // The window's code is held back, so the press comes while it is on its way.
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route("**/assets/OwnRecon-*.js", async (route) => {
    await held;
    await route.continue();
  });
  await page.reload();
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  const picture = page.locator('[data-action="picture-enlarge"]');
  await expect(picture).toBeVisible();
  await page.keyboard.press("ControlOrMeta+KeyK");
  const palette = page.locator('[data-part="palette"]');
  await expect(palette).toBeVisible();
  await page.keyboard.type("Reconstruct own scramble");
  await page.keyboard.press("Enter");
  const box = await picture.boundingBox();
  if (!box) throw new Error("no picture");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  release();
  // Time for the code to arrive and the window to come up, were it still coming.
  await page.waitForTimeout(400);
  await page.mouse.up();
  await page.waitForTimeout(300);
  await expect(page.locator('dialog[data-part="solve-window"]')).toHaveCount(0);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await keyboardSolve(page);
});

test("a press on the picture as it shrinks back from a move's preview still enlarges it", async ({
  page,
}) => {
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  // The picture grows while the pointer is on a move, and shrinks back when it leaves;
  // slowed down here so the press surely lands while it shrinks.
  const figure = page.locator('[data-part="scramble-picture"]');
  const button = page.locator('[data-action="picture-enlarge"]');
  const art = page.locator('[data-part="picture-art"]');
  await art.evaluate((element: HTMLElement) => {
    element.style.transitionDuration = "1.5s";
  });
  await page
    .locator('[data-part="scramble-moves"] > [data-move]')
    .first()
    .hover();
  await expect(figure).toHaveAttribute("data-preview", "");
  await page.waitForTimeout(1700);
  const grown = await art.boundingBox();
  const home = await button.boundingBox();
  if (!grown || !home) throw new Error("no picture");
  // On the grown picture, beside the button's own place.
  const right = home.x + home.width < grown.x + grown.width;
  const x = right
    ? (home.x + home.width + grown.x + grown.width) / 2
    : (grown.x + home.x) / 2;
  const y = home.y + home.height / 2;
  await page.mouse.move(x, y);
  await expect(figure).not.toHaveAttribute("data-preview", "");
  await page.mouse.down();
  await page.waitForTimeout(1700);
  await page.mouse.up();
  await expect(page.locator('[data-part="picture-zoom"]')).toBeVisible();
});

// A long event's solve reads as a stopwatch (DESIGN.md section 7, the running display):
// minutes, then hours, whole in view at every size.
for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
])
  test.describe(`a long solve running at ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport });
    for (const [state, text] of [
      ["running-minutes", "4:02.87"],
      ["running-hours", "1:02:03"],
    ] as const)
      test(`${state} shows ${text}, whole on the screen`, async ({ page }) => {
        await page.goto(`/?state=${state}&lang=en&theme=dark`);
        await expect(page.locator("main")).toHaveAttribute(
          "data-phase",
          "running",
        );
        const time = page.locator('main > output[data-part="time"]');
        await expect(time).toHaveText(text);
        const fits = await time.evaluate((output) => {
          const box = output.getBoundingClientRect();
          return (
            box.left >= 0 &&
            box.right <= innerWidth &&
            box.top >= 0 &&
            box.bottom <= innerHeight &&
            output.scrollWidth <= output.clientWidth + 1 &&
            document.documentElement.scrollWidth <= innerWidth
          );
        });
        expect(fits).toBe(true);
      });
  });

test("Multi-Blind's running time is whole seconds whatever the running display", async ({
  page,
}) => {
  await page.goto("/#/settings/timer");
  await choose(page.locator("#setting-running"), "hundredths");
  await page.evaluate(() => {
    location.hash = "#/";
  });
  await expect(sessionButton(page)).toBeEnabled();
  await createSession(page, "333mbf", "333mbf");
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.locator('[data-part="cubes-attempted"]').fill("2");
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  const main = page.locator("main");
  // No inspection for Multi-Blind: a hold and a release start it.
  await page.keyboard.down("Space");
  await expect(main).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(main).toHaveAttribute("data-phase", "running");
  const time = page.locator('main > output[data-part="time"]');
  await expect(time).toHaveText(/^[1-9]$/, { timeout: 3000 });
  await expect(time).not.toContainText(".");
  await page.keyboard.press("Space");
  await expect(main).not.toHaveAttribute("data-phase", "running");
});

test("a result is never drawn hollow while its solve is being written", async ({
  page,
}) => {
  // Between the key's release and the solve reaching the list the figure has no solve
  // behind it yet; it was drawn as the empty zero is, hollow, and filled a moment later.
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { hollowSeen: seen });
    const look = () => {
      const main = document.querySelector("main");
      const time = main?.querySelector<HTMLElement>(
        ':scope > output[data-part="time"]',
      );
      // Held, the figure is hollow on purpose: the ink rises in it.
      if (!main || !time || main.dataset.phase === "holding") return;
      if (!/[1-9]/.test(time.textContent ?? "")) return;
      const style = getComputedStyle(time);
      if (style.color === "rgba(0, 0, 0, 0)" || style.color === "transparent")
        seen.push(`${main.dataset.phase} ${time.textContent}`);
    };
    new MutationObserver(look).observe(document.body, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  for (let solve = 0; solve < 3; solve++) {
    await page.keyboard.down("Space");
    await expect(page.locator("main")).toHaveAttribute("data-phase", "ready");
    await page.keyboard.up("Space");
    await expect(page.locator("main")).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(1100);
    // Down and up in one go: the release comes before the solve is written.
    await page.evaluate(() => {
      for (const type of ["keydown", "keyup"])
        window.dispatchEvent(
          new KeyboardEvent(type, { code: "Space", key: " ", bubbles: true }),
        );
    });
    await expect(page.locator("[data-solve-id]")).toHaveCount(solve + 1);
  }
  expect(
    await page.evaluate(
      () => (window as unknown as { hollowSeen: string[] }).hollowSeen,
    ),
  ).toEqual([]);
});
