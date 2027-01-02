import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { inspectionOff, keyboardSolve, openSwitch, unfold } from "./helpers";

// Owner on the iPhone, 2026-12-27: two taps on a cube in Keyhole brought up the magnifier
// iOS has for picking text. Only a real iPhone can show the magnifier itself.
test.use({
  hasTouch: true,
  isMobile: ({ browserName }, use) => use(browserName !== "firefox"),
  viewport: { width: 390, height: 844 },
});

test.beforeEach(async ({ page, hasTouch }) => {
  if (hasTouch) await page.setViewportSize({ width: 390, height: 844 });
});

const TRAIN = "/?state=train-learn&test-seed=29#/trainers";
const SCREENS: readonly [name: string, url: string][] = [
  ["the timer", "/?state=session"],
  ["a solve's window", "/?state=solve-window"],
  ["Practice", TRAIN],
  ["every exercise", `${TRAIN}/exercises`],
  ["every set", `${TRAIN}/sets`],
  ["Learn", `${TRAIN}/learn`],
  ["a set", `${TRAIN}/pll/guide`],
  ["cross", `${TRAIN}/cross/practice/cross`],
  ["cross and pair", `${TRAIN}/cross/practice/pair`],
  ["X-cross", `${TRAIN}/xcross/practice`],
  ["follow a pair", `${TRAIN}/pair/practice`],
  ["first pair", `${TRAIN}/f2l/practice/first`],
  ["free slots", `${TRAIN}/f2l/practice/free`],
  ["keyhole", `${TRAIN}/f2l/practice/keyhole`],
  ["F2L cases", `${TRAIN}/f2l/practice/cases`],
  ["PLL on the cube", `${TRAIN}/pll/practice/cube`],
  ["PLL recognised", `${TRAIN}/pll/practice/recognise`],
  ["PLL predicted", `${TRAIN}/pll/practice/predict`],
  ["PLL attack", `${TRAIN}/pll/practice/attack`],
  ["OLL on the cube", `${TRAIN}/oll/practice/cube`],
  ["slow turning", `${TRAIN}/slow/practice`],
  ["Today", "/?state=session#/today"],
  ["Progress", "/?state=progress#/progress"],
  ["Settings", "/?state=settings-data#/settings"],
  ["Settings, data", "/?state=settings-data#/settings/data"],
];

/** Only Practice algorithm moves allow selection and a system callout outside fields. */
const selectionErrors = (page: Page) =>
  page.evaluate(() => {
    const out = new Set<string>();
    for (const part of document.querySelectorAll<HTMLElement>("html, body *")) {
      if (
        part.closest('textarea, input, [contenteditable="true"], script, style')
      )
        continue;
      const style = getComputedStyle(part);
      // Only WebKit on iOS knows the callout; elsewhere it reads as nothing.
      const callout = style.getPropertyValue("-webkit-touch-callout");
      const moves =
        !part.hasAttribute("data-heard") &&
        part.closest('[data-action="train-alg"] > [data-part="train-alg"]');
      if (
        style.getPropertyValue("-webkit-user-select") !==
          (moves ? "text" : "none") ||
        (callout !== "" && callout !== (moves ? "default" : "none"))
      )
        out.add(part.dataset.part ?? part.dataset.action ?? part.tagName);
    }
    return [...out];
  });

/** Two quick taps on each picture in view: what they picked, and whether the page zoomed. */
async function tapPicturesTwice(page: Page): Promise<number> {
  await page.evaluate(() => {
    const seen = window as unknown as { held: boolean[] };
    seen.held = [];
    document.addEventListener("touchstart", (event) =>
      seen.held.push(event.defaultPrevented),
    );
  });
  const spots = await page.evaluate(() =>
    [...document.querySelectorAll<Element>("canvas, svg, img")].flatMap(
      (picture) => {
        const { x, y, width, height } = picture.getBoundingClientRect();
        const at = { x: x + width / 2, y: y + height / 2 };
        // A picture on a control is that control's: two taps press it twice.
        return width >= 80 &&
          height >= 80 &&
          at.x > 0 &&
          at.x < innerWidth &&
          at.y > 0 &&
          at.y < innerHeight &&
          !picture.closest('button, a, [tabindex="0"]') &&
          (picture.contains(document.elementFromPoint(at.x, at.y)) ||
            picture.parentElement === document.elementFromPoint(at.x, at.y))
          ? [at]
          : [];
      },
    ),
  );
  for (const { x, y } of spots) {
    await page.waitForTimeout(450);
    await page.evaluate(() => {
      (window as unknown as { held: boolean[] }).held = [];
    });
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
    expect(
      await page.evaluate(() => ({
        held: (window as unknown as { held: boolean[] }).held,
        picked: String(getSelection()),
        zoom: visualViewport?.scale,
      })),
    ).toEqual({ held: [false, false], picked: "", zoom: 1 });
  }
  return spots.length;
}

for (const [name, url] of SCREENS)
  test(`only algorithms and fields allow selection: ${name}`, async ({
    page,
  }) => {
    await page.goto(url);
    await expect(page.locator("main, dialog[open]").first()).toBeVisible();
    if (url.includes("#"))
      await expect(
        page.locator('[data-part="screen-layer"] main').first(),
      ).toBeVisible();
    if (name === "keyhole")
      await expect(page.locator('[data-part="cube-3d"]')).toHaveCount(2);
    // What comes a moment later (a cube, a chart) is there too.
    await page.waitForTimeout(1500);
    expect(await selectionErrors(page)).toEqual([]);
    const pictures = await tapPicturesTwice(page);
    if (name === "keyhole") expect(pictures).toBe(2);
  });

test("only algorithms and fields allow selection: the sessions", async ({
  page,
}) => {
  await page.goto("/?state=session");
  await openSwitch(page);
  await page.waitForTimeout(600);
  expect(await selectionErrors(page)).toEqual([]);
});

test("a field keeps its selection, and two taps in it are the field's", async ({
  page,
}) => {
  await page.goto("/?state=comment");
  const field = page.locator('[data-part="time-comment-input"]');
  await expect(field).toBeFocused();
  await field.fill("Smooth cross");
  await expect(field).toHaveCSS("-webkit-user-select", "text");
  const held = await field.evaluate((area: HTMLTextAreaElement) => {
    area.setSelectionRange(0, 6);
    const held: boolean[] = [];
    for (let tap = 0; tap < 2; tap++) {
      const touch = { clientX: 60, clientY: 800 };
      const start = Object.assign(
        new Event("touchstart", { bubbles: true, cancelable: true }),
        { touches: [touch], changedTouches: [touch] },
      );
      area.dispatchEvent(start);
      held.push(start.defaultPrevented);
      area.dispatchEvent(
        Object.assign(new Event("touchend", { bubbles: true }), {
          touches: [],
          changedTouches: [touch],
        }),
      );
    }
    return held;
  });
  expect(held).toEqual([false, false]);
  expect(
    await field.evaluate((area: HTMLTextAreaElement) =>
      area.value.slice(area.selectionStart, area.selectionEnd),
    ),
  ).toBe("Smooth");
});

test.describe("with a mouse", () => {
  test.use({
    hasTouch: false,
    isMobile: false,
    viewport: { width: 1280, height: 800 },
  });
  test("a page's text is selected as ever", async ({ page }) => {
    await page.goto("/?state=solve-window");
    const scramble = page.locator('[data-part="solve-window-scramble"]');
    await expect(scramble).toHaveCSS("-webkit-user-select", "text");
  });
});

test("a near miss still lets the next tap open an average row", async ({
  page,
}) => {
  await page.goto("/?state=average-full");
  await page.locator('[data-part="stats-now"] [data-slot="ao12"]').tap();
  await expect(
    page.locator('dialog[data-part="average-window"]'),
  ).toBeVisible();
  await page.waitForTimeout(750);
  await page.touchscreen.tap(20, 184);
  await page.waitForTimeout(90);
  await page.touchscreen.tap(20, 214);
  await expect(page.locator('dialog[data-part="solve-window"]')).toBeVisible();
});

test("a quick second touch can scroll the list but cannot zoom it", async ({
  page,
  browserName,
}) => {
  await page.goto(`${TRAIN}/learn`);
  await unfold(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(900);
  await page.evaluate(() => {
    document.addEventListener("touchstart", (event) => {
      if (event.defaultPrevented) document.body.dataset.blocked = "yes";
    });
  });
  const tap = () => page.touchscreen.tap(5, 640);
  await tap();
  await page.waitForTimeout(80);
  await tap();
  await expect(page.locator("body")).not.toHaveAttribute("data-blocked", "yes");
  const scroller = await page.evaluateHandle(() => {
    for (
      let el = document.elementFromPoint(5, 640);
      el;
      el = el.parentElement
    ) {
      if (
        el.scrollHeight > el.clientHeight + 120 &&
        (el === document.scrollingElement ||
          /auto|scroll/.test(getComputedStyle(el).overflowY))
      )
        return el;
    }
    throw Error("no scrollable ancestor");
  });
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(0);
  await expectFixedScale(page, 5, 640);
  // Playwright exposes native moving contacts only through Chromium's protocol.
  if (browserName !== "chromium") return;
  const touch = await contacts(page, 5);
  for (const pinch of [false, true]) {
    await tap();
    await page.waitForTimeout(80);
    await touch("touchStart", 640);
    if (pinch) await touch("touchStart", 640, 570);
    for (let i = 1; i <= 9; i++) {
      await touch(
        "touchMove",
        ...(pinch ? [640 + 8 * i, 570 - 8 * i] : [640 - 16 * i]),
      );
      await page.waitForTimeout(15);
    }
    await touch("touchEnd");
    if (pinch)
      await expect
        .poll(() => page.evaluate(() => visualViewport?.scale))
        .toBe(1);
    else
      await expect
        .poll(() => scroller.evaluate((el) => el.scrollTop))
        .toBeGreaterThan(0);
    await page.waitForTimeout(600);
  }
  await expect(page.locator("body")).not.toHaveAttribute("data-blocked", "yes");
});

async function expectFixedScale(page: Page, x: number, y: number) {
  const actions = await page.evaluate(
    ({ x, y }) => {
      const actions = [];
      for (let el = document.elementFromPoint(x, y); el; el = el.parentElement)
        actions.push(getComputedStyle(el).touchAction);
      return actions;
    },
    { x, y },
  );
  // A pinch needs permission all the way to the root.
  expect(
    actions.some((action) => action === "none" || action === "pan-y"),
  ).toBe(true);
  expect(await page.evaluate(() => visualViewport?.scale)).toBe(1);
}

async function mobileTouch(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    mobile: true,
    deviceScaleFactor: 2,
  });
  return cdp;
}

async function contacts(page: Page, x: number) {
  const cdp = await mobileTouch(page);
  return (type: "touchStart" | "touchMove" | "touchEnd", ...ys: number[]) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: ys.map((y, i) => ({ id: i + 1, x, y })),
    });
}

test("Safari gestures cannot zoom the app", async ({ page }) => {
  await page.goto("/?state=session");
  const surface = page.locator("main[data-timer-surface]");
  await expect(surface).toHaveCSS("touch-action", "none");
  await expect(surface.locator('output[data-part="time"]')).toHaveCSS(
    "touch-action",
    "none",
  );
  for (const type of ["gesturestart", "gesturechange"])
    expect(
      await surface.evaluate(
        (el, type) =>
          el.dispatchEvent(
            new Event(type, { bubbles: true, cancelable: true }),
          ),
        type,
      ),
    ).toBe(false);
});

test("two drifting thumbs hold and stop the timer at scale one", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "moving touch contacts need CDP");
  await page.goto("/");
  await inspectionOff(page);
  const timer = page.locator("main");
  const solves = page.locator('[data-part="solves"] > li[data-solve-id]');
  const touch = await contacts(page, 195);
  const box = await timer.locator('output[data-part="time"]').boundingBox();
  if (!box) throw Error("no time");
  const y = box.y + box.height / 2;
  const spread = async (drift: number, ms: number) => {
    await touch("touchStart", y - 30);
    await touch("touchStart", y - 30, y + 30);
    for (let i = 1; i <= 8; i++) {
      await page.waitForTimeout(ms / 8);
      const by = 30 + (drift * i) / 8;
      await touch("touchMove", y - by, y + by);
    }
  };
  await spread(16, 700);
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await touch("touchEnd");
  await expect(timer).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(150);
  await spread(32, 120);
  await touch("touchEnd");
  await expect(solves).toHaveCount(1);
  await expect(timer).toHaveAttribute("data-phase", "idle");
  await page.waitForTimeout(450);
  expect(await page.evaluate(() => visualViewport?.scale)).toBe(1);
  await touch("touchStart", y);
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await touch("touchEnd");
  await expect(timer).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(150);
  await page.touchscreen.tap(195, y);
  await expect(solves).toHaveCount(2);
  expect(await page.evaluate(() => visualViewport?.scale)).toBe(1);
});

for (const [name, url, selector] of [
  [
    "timer",
    "/?state=session",
    '[data-action="picture-enlarge"] [data-part="picture-drawing"]',
  ],
  ["Keyhole", `${TRAIN}/f2l/practice/keyhole`, '[data-part="cube-3d"]'],
] as const)
  test(`a pinch cannot zoom over the ${name} picture`, async ({
    page,
    browserName,
  }) => {
    await page.goto(url);
    const art = page.locator(selector).first();
    await expect(art).toBeVisible();
    await page.waitForTimeout(700);
    const box = await art.boundingBox();
    if (!box) throw Error(selector);
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await expect(art).toHaveCSS("pointer-events", "none");
    await expectFixedScale(page, x, y);
    if (browserName !== "chromium") return;
    const touch = await contacts(page, x);
    await touch("touchStart", y + 15);
    await touch("touchStart", y + 15, y - 15);
    for (let i = 1; i <= 9; i++) {
      await touch("touchMove", y + 15 + 6 * i, y - 15 - 6 * i);
      await page.waitForTimeout(15);
    }
    await touch("touchEnd");
    await expect.poll(() => page.evaluate(() => visualViewport?.scale)).toBe(1);
  });

test("rapid taps reach the timer, arrows, penalties, answer plates, tabs and rows", async ({
  page,
}) => {
  test.setTimeout(60000);
  const visit = async (url: string) => {
    await page.goto(url);
    await page.waitForTimeout(950);
  };
  // Where it comes to rest: on a busy machine a sheet is still sliding in after that wait,
  // and the three taps would all fall beside the button.
  const atRest = async (selector: string) => {
    const target = page.locator(selector).first();
    let last = "";
    await expect
      .poll(async () => {
        const now = JSON.stringify(await target.boundingBox());
        const still = now !== "null" && now === last;
        last = now;
        return still;
      })
      .toBe(true);
    return target.boundingBox();
  };
  const ready = () =>
    expect(
      page.locator('[data-part="scramble"][data-ready="true"]'),
    ).toBeVisible({ timeout: 15_000 });
  const triple = async (
    selector: string,
    check: (i: number) => Promise<void>,
  ) => {
    const box = await atRest(selector);
    if (!box) throw Error(selector);
    await page.evaluate(() => {
      document.body.dataset.starts = "";
      document.body.dataset.presses = "";
      document.body.dataset.clicks = "";
      if (document.body.dataset.watched) return;
      document.body.dataset.watched = "true";
      document.addEventListener("touchstart", (e) => {
        document.body.dataset.starts += e.defaultPrevented ? "x" : "o";
      });
      for (const type of ["pointerdown", "pointerup"])
        window.addEventListener(
          type,
          () => {
            document.body.dataset.presses += type === "pointerdown" ? "d" : "u";
          },
          true,
        );
      window.addEventListener(
        "click",
        (e) => {
          if (e.detail) document.body.dataset.clicks += "o";
        },
        true,
      );
    });
    for (let i = 0; i < 3; i++) {
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(90);
      await check(i);
    }
    await expect(page.locator("body"), selector).toHaveAttribute(
      "data-starts",
      "ooo",
    );
    await expect(page.locator("body"), selector).toHaveAttribute(
      "data-presses",
      "dududu",
    );
    // The timing surface acts on pointerdown and pointerup, with no compatibility click.
    if (selector.startsWith("main > output")) return;
    await expect(page.locator("body"), selector).toHaveAttribute(
      "data-clicks",
      "ooo",
    );
  };
  await visit("/?state=stopped");
  const moves = page.locator('[data-part="scramble-heard"]');
  await ready();
  let previous = await moves.textContent();
  for (const direction of ["next", "previous"]) {
    await triple(`[data-action="scramble-${direction}"]`, async () => {
      // A busy page draws it later than the 90 ms; a tap that was lost never does.
      await expect.poll(() => moves.textContent()).not.toBe(previous);
      const now = await moves.textContent();
      expect(now).not.toBe(previous);
      previous = now;
    });
    await page.reload();
    await page.waitForTimeout(900);
    await ready();
    if (direction === "next") {
      // Each step is there before the next: read one early, the way back leads to it.
      for (let i = 0; i < 4; i++) {
        previous = await moves.textContent();
        await page.locator('[data-action="scramble-next"]').tap();
        await expect.poll(() => moves.textContent()).not.toBe(previous);
      }
      previous = await moves.textContent();
    }
  }
  for (const penalty of ["plus2", "dnf"]) {
    await visit("/?state=solve-window");
    const button = `dialog[open] [data-action="penalty-${penalty}"][aria-pressed]`;
    let before = await page.locator(button).getAttribute("aria-pressed");
    await triple(button, async () => {
      await expect(page.locator(button)).not.toHaveAttribute(
        "aria-pressed",
        before ?? "",
      );
      const now = await page.locator(button).getAttribute("aria-pressed");
      expect(now).not.toBe(before);
      before = now;
    });
  }
  await visit(`${TRAIN}/pll/practice/recognise`);
  await triple('[data-action="rec-pick"]', async (i) => {
    expect(
      await page.locator('[data-action="rec-pick"][data-right]').count(),
    ).toBe(i === 1 ? 0 : 1);
  });
  for (const url of [TRAIN, "/?state=settings-data#/settings"]) {
    await visit(url);
    await triple('[role="tab"]:visible >> nth=1', async () => {
      await expect(page.locator('[role="tab"]:visible').nth(1)).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
  }
  await visit("/?state=stopped");
  await triple('[data-action="solve-show"]:visible', async () => {
    await expect(page.locator("dialog[open]").first()).toBeVisible();
  });
  await visit("/?state=stopped");
  await triple('main > output[data-part="time"]', async () => {
    await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  });
  await page.addInitScript(() =>
    localStorage.setItem("cubehaus.timer-button", "1"),
  );
  await visit("/");
  const phases = ["inspecting", "running", "stopped"] as const;
  await triple('[data-action="timer-activate"][data-visible]', async (i) => {
    await expect(page.locator("main")).toHaveAttribute(
      "data-phase",
      phases[i] ?? "",
    );
  });
});

test("two taps on the timer picture leave the selection and scale alone", async ({
  page,
}) => {
  await page.goto("/?state=session");
  const picture = page
    .locator('[data-action="picture-enlarge"] svg[data-part="picture-drawing"]')
    .first();
  await expect(picture).toBeVisible();
  await expect(picture).toHaveCSS("pointer-events", "none");
  const box = await picture.boundingBox();
  if (!box) throw Error();
  for (let i = 0; i < 2; i++)
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(400);
  expect(
    await page.evaluate(() => [String(getSelection()), visualViewport?.scale]),
  ).toEqual(["", 1]);
});

/**
 * Whether this browser answers a long press by itself, with a menu and a selection. The
 * builds for a phone and a Mac do; headless Chromium on Linux does neither, on any page.
 */
async function answersLongPress(page: Page) {
  const plain = await page.context().newPage();
  await plain.setContent('<p style="font-size: 40px">Copy</p>');
  await plain.evaluate(() =>
    window.addEventListener("contextmenu", () => {
      document.body.dataset.menu = "";
    }),
  );
  const cdp = await mobileTouch(plain);
  await cdp.send("Input.synthesizeTapGesture", {
    gestureSourceType: "touch",
    duration: 900,
    x: 40,
    y: 60,
  });
  const answers = await plain
    .locator("body[data-menu]")
    .waitFor({ state: "attached", timeout: 1000 })
    .then(
      () => true,
      () => false,
    );
  await plain.close();
  return answers;
}

test("a long press leaves the algorithm to system Copy", async ({
  page,
  browserName,
}) => {
  await page.goto(
    "/?state=learn-fast&algorithms=1#/train/pll/learn/c/pll-03210132",
  );
  const plate = page.locator('[data-action="train-alg"]').nth(1);
  await expect(plate).toHaveAttribute("aria-checked", "false");
  const move = plate.locator('[data-part="train-moves"] > span').first();
  await expect(move).toBeVisible();
  await expect(page.locator('[data-action="train-setup"] svg')).toBeVisible();
  expect(await selectionErrors(page)).toEqual([]);
  await expect(move).toHaveCSS("-webkit-user-select", "text");
  if (browserName !== "chromium") return;
  const cdp = await mobileTouch(page);
  await move.scrollIntoViewIfNeeded();
  const box = await move.boundingBox();
  if (!box) throw Error("no move");
  await page.evaluate(() => {
    window.addEventListener("contextmenu", (event) => {
      document.body.dataset.callout = event.defaultPrevented
        ? "blocked"
        : "allowed";
    });
  });
  const x = box.x + box.width / 4;
  const y = box.y + box.height / 2;
  if (await answersLongPress(page)) {
    // Let Chromium recognise the long press and issue the system menu itself.
    await page.bringToFront();
    await cdp.send("Input.synthesizeTapGesture", {
      gestureSourceType: "touch",
      duration: 900,
      x,
      y,
    });
  } else {
    // A real finger, and what the system does under it half a second in: it asks for the
    // word, then for its menu, each of which the page can refuse, and takes the touch.
    await page.bringToFront();
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    await page.waitForTimeout(600);
    await page.evaluate(
      ([x, y]) => {
        const under = document.elementFromPoint(x, y);
        const word = under?.firstChild ?? under;
        if (!under || !word) return;
        const ask = { bubbles: true, cancelable: true };
        if (
          getComputedStyle(under).userSelect !== "none" &&
          word.dispatchEvent(new Event("selectstart", ask))
        ) {
          const range = document.createRange();
          range.selectNodeContents(under);
          getSelection()?.removeAllRanges();
          getSelection()?.addRange(range);
        }
        under.dispatchEvent(
          new PointerEvent("contextmenu", {
            ...ask,
            pointerType: "touch",
            clientX: x,
            clientY: y,
          }),
        );
      },
      [x, y] as const,
    );
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchCancel",
      touchPoints: [],
    });
  }
  await expect(page.locator("body")).toHaveAttribute("data-callout", "allowed");
  await expect
    .poll(() =>
      move.evaluate((element) => {
        const selection = getSelection();
        return (
          !!selection?.toString().trim() &&
          selection.containsNode(element, true)
        );
      }),
    )
    .toBe(true);
  await expect(plate).toHaveAttribute("aria-checked", "false");
});

test("a held plate ignores the release click and takes the next tap", async ({
  page,
}) => {
  await page.goto(
    "/?state=learn-fast&algorithms=1#/train/pll/learn/c/pll-03210132",
  );
  const plate = page.locator('[data-action="train-alg"]').nth(1);
  await expect(plate).toHaveAttribute("aria-checked", "false");
  await plate.evaluate((button) => {
    const moves = button.querySelector('[data-part="train-moves"]');
    if (!moves) throw Error("Missing moves");
    const range = document.createRange();
    range.selectNodeContents(moves);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    if (!selection?.toString()) throw Error("No moves selected");
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    selection.removeAllRanges();
  });
  await expect(plate).toHaveAttribute("aria-checked", "false");
  await plate.click({ delay: 600 });
  await expect(plate).toHaveAttribute("aria-checked", "false");
  await plate.tap();
  await expect(plate).toHaveAttribute("aria-checked", "true");
});

test("a vertical drag on a plate scrolls without choosing it", async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 390, height: 560 });
  await page.goto(
    "/?state=learn-fast&algorithms=1#/train/pll/learn/c/pll-03210132",
  );
  const plate = page.locator('[data-action="train-alg"]').nth(1);
  await expect(plate).toBeVisible();
  await plate.scrollIntoViewIfNeeded();
  const box = await plate.boundingBox();
  if (!box) throw Error("Missing plate");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await expectFixedScale(page, x, y);
  const room = page.locator('[data-part="train-case-room"]');
  await expect(room).toHaveCSS("touch-action", "pan-y");
  if (browserName !== "chromium") return;
  const scroll = () => room.evaluate((el) => el.scrollTop);
  const start = await scroll();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y }],
  });
  for (let i = 1; i <= 9; i++)
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y: y - 15 * i }],
    });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect.poll(scroll).toBeGreaterThan(start + 40);
  await expect(plate).toHaveAttribute("aria-checked", "false");
});

for (const puzzle of ["333", "333 after stop", "333 hidden", "sq1"])
  test(`a hold on a scramble move: ${puzzle}`, async ({
    page,
    browserName,
  }) => {
    await page.addInitScript(() => {
      if (!navigator.maxTouchPoints)
        Object.defineProperty(Navigator.prototype, "maxTouchPoints", {
          get: () => 5,
        });
    });
    await page.goto(`/?state=event-${puzzle.split(" ")[0]}`);
    await inspectionOff(page);
    const timer = page.locator("main");
    const picture = timer.locator('[data-part="scramble-picture"]');
    await expect(picture).toBeVisible();
    if (puzzle === "333 hidden") {
      await page.locator('[data-action="session-switch"]').press("Shift+F10");
      await page.locator('[data-action="session-picture"]').tap();
      await expect(picture).toBeHidden();
    }
    const move = timer.locator('[data-part="scramble"] [data-n="0"]');
    await expect(move).toBeVisible();
    if (puzzle === "333 after stop") {
      await keyboardSolve(page);
      await page.waitForTimeout(420);
    } else await page.waitForTimeout(800);
    const box = await move.boundingBox();
    if (!box) throw Error("missing move");
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    const cdp = browserName === "chromium" ? await mobileTouch(page) : null;
    const touch = (down: boolean) =>
      cdp
        ? cdp.send("Input.dispatchTouchEvent", {
            type: down ? "touchStart" : "touchEnd",
            touchPoints: down ? [{ x, y }] : [],
          })
        : move.dispatchEvent(down ? "pointerdown" : "pointerup", {
            pointerType: "touch",
            isPrimary: true,
            pointerId: 1,
            button: 0,
            buttons: down ? 1 : 0,
            clientX: x,
            clientY: y,
          });
    const empty = async () =>
      expect(await page.evaluate(() => String(getSelection()))).toBe("");
    await touch(true);
    await page.waitForTimeout(700);
    await empty();
    if (puzzle === "333") {
      await expect(timer.locator('[data-part="scramble"]')).toHaveAttribute(
        "data-upto",
        "0",
      );
      await expect(timer).toHaveAttribute("data-phase", "idle");
      await touch(false);
      await empty();
      await expect(timer).toHaveAttribute("data-phase", "idle");
      return;
    }
    await expect(timer).toHaveAttribute("data-phase", "ready", {
      timeout: 500,
    });
    await touch(false);
    await expect(timer).toHaveAttribute("data-phase", "running");
    await empty();
    await page.waitForTimeout(200);
    await page.touchscreen.tap(x, y);
    await expect(timer).toHaveAttribute("data-phase", "idle");
    await empty();
  });

/** Tells when each scramble came on the screen. */
const tellScrambles = (page: Page) =>
  page.evaluate(() => {
    const shown: { text: string; at: number }[] = [];
    Object.assign(window, { shown });
    const look = () => {
      const text = document.querySelector(
        '[data-part="scramble-heard"]',
      )?.textContent;
      if (text && text !== shown.at(-1)?.text)
        shown.push({ text, at: performance.now() });
    };
    look();
    const main = document.querySelector("main");
    if (main)
      new MutationObserver(look).observe(main, {
        subtree: true,
        childList: true,
        characterData: true,
      });
  });

/** Back to the first scramble told of: every one on the way, each another one. */
async function allTheWayBack(page: Page) {
  const heard = page.locator('[data-part="scramble-heard"]');
  const first = await page.evaluate(
    () => (window as unknown as { shown: { text: string }[] }).shown[0]?.text,
  );
  const met = [(await heard.textContent()) ?? ""];
  while (met.at(-1) !== first && met.length < 40) {
    await page.locator('[data-action="scramble-previous"]').tap();
    // One that was passed over is made only now.
    await expect(heard).not.toHaveText(met.at(-1) ?? "", { timeout: 15_000 });
    met.push((await heard.textContent()) ?? "");
  }
  expect(new Set(met).size).toBe(met.length);
  return met;
}

// Presses that came while a scramble was still being made were one step together: of three
// quick taps on 4×4 one or two were lost.
test("every one of three quick taps on the next scramble's arrow is a step", async ({
  page,
}) => {
  // On a busy machine a scramble of 4×4 takes a second or two.
  test.setTimeout(120_000);
  await page.goto("/?state=event-444&rows=5");
  await expect(
    page.locator('[data-part="scramble"][data-ready="true"]'),
  ).toBeVisible({ timeout: 15_000 });
  const heard = page.locator('[data-part="scramble-heard"]');
  const box = await page.locator('[data-action="scramble-next"]').boundingBox();
  if (!box) throw new Error("No arrow");
  await tellScrambles(page);
  // Those made ahead are used up first.
  const stops = [];
  for (let burst = 1; burst <= 4; burst++) {
    for (let i = 0; i < 3; i++) {
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(2500);
    stops.push(await heard.textContent());
  }
  const met = (await allTheWayBack(page)).reverse();
  expect(met).toHaveLength(13);
  // Each burst stopped three steps on from the one before.
  expect(stops).toEqual([met[3], met[6], met[9], met[12]]);
  // And the way on leads through the same ones.
  for (const each of met.slice(1)) {
    await page.locator('[data-action="scramble-next"]').tap();
    await expect(heard).toHaveText(each);
  }
});

// Each press of a long burst was drawn in its turn, and the scramble went on changing for
// more than a second after the last: a hand that began to turn at once had the wrong one.
test("when a long burst on the next scramble's arrow ends its last scramble is there, and every press counts", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/?state=event-444&rows=5");
  await expect(
    page.locator('[data-part="scramble"][data-ready="true"]'),
  ).toBeVisible({ timeout: 15_000 });
  await tellScrambles(page);
  const last = await page
    .locator('[data-action="scramble-next"]')
    .evaluate(async (arrow) => {
      for (let i = 0; i < 20; i++) {
        (arrow as HTMLElement).click();
        await new Promise((done) => setTimeout(done, 60));
      }
      return performance.now() - 60;
    });
  await page.waitForTimeout(3000);
  // However slow the machine, no more than the one scramble that was being made.
  const late = await page.evaluate(
    (last) =>
      (window as unknown as { shown: { at: number }[] }).shown.filter(
        ({ at }) => at > last,
      ).length,
    last,
  );
  expect(late).toBeLessThanOrEqual(1);
  expect(await allTheWayBack(page)).toHaveLength(21);
});

/** A burst of presses in the page itself, `gap` ms apart, and its last scramble on show. */
const burst = (page: Page, steps: readonly (-1 | 1)[], gap = 60) =>
  page.evaluate(
    async ({ steps, gap }) => {
      const shown = (window as unknown as { shown: { at: number }[] }).shown;
      for (const step of steps) {
        document
          .querySelector<HTMLElement>(
            `[data-action="scramble-${step > 0 ? "next" : "previous"}"]`,
          )
          ?.click();
        await new Promise((done) => setTimeout(done, gap));
      }
      // The next press comes before the places passed over are made.
      const end = performance.now();
      while (
        performance.now() - end < 5000 &&
        (shown.at(-1)?.at ?? 0) < end - gap
      )
        await new Promise((done) => setTimeout(done, 10));
    },
    { steps, gap },
  );

// The steps past the last scramble were kept for the next press, which then took them all.
test("quick steps on count at once, also over scrambles passed before", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/?state=event-444&rows=5");
  await expect(
    page.locator('[data-part="scramble"][data-ready="true"]'),
  ).toBeVisible({ timeout: 15_000 });
  const heard = page.locator('[data-part="scramble-heard"]');
  await tellScrambles(page);
  await burst(page, [1, 1, 1, 1, 1, 1, 1, 1]);
  const before = await page.evaluate(() =>
    (window as unknown as { shown: { text: string }[] }).shown.map(
      ({ text }) => text,
    ),
  );
  // Quicker than any scramble is made.
  await burst(page, [-1, -1, 1, 1, 1, 1], 5);
  await page.waitForTimeout(2500);
  const stop = (await heard.textContent()) ?? "";
  expect(before).not.toContain(stop);
  await page.locator('[data-action="scramble-next"]').tap();
  await expect(heard).not.toHaveText(stop, { timeout: 15_000 });
  await page.waitForTimeout(1000);
  const met = await allTheWayBack(page);
  // Eight on, two back, four on, and the last one.
  expect(met).toHaveLength(12);
  expect(met[1]).toBe(stop);
});

const scramblesMade = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { cubehausScrambles?: string[] }).cubehausScrambles
        ?.length ?? 0,
  );

// Each was made only as it was come back to, half a second a step.
test("the way back over scrambles passed by a burst is at once after a moment's rest", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/?state=event-444&rows=5");
  await expect(
    page.locator('[data-part="scramble"][data-ready="true"]'),
  ).toBeVisible({ timeout: 15_000 });
  await tellScrambles(page);
  await burst(page, Array(12).fill(1));
  // Made while the hand rests, however slow the machine: then no more of them.
  let made = -1;
  await expect
    .poll(
      async () => {
        const last = made;
        made = await scramblesMade(page);
        return made === last;
      },
      { intervals: [2500], timeout: 60_000 },
    )
    .toBe(true);
  const waits = await page.evaluate(async () => {
    const heard = () =>
      document.querySelector('[data-part="scramble-heard"]')?.textContent;
    const late: number[] = [];
    for (let step = 1; step <= 12; step++) {
      const was = heard();
      document
        .querySelector<HTMLElement>('[data-action="scramble-previous"]')
        ?.click();
      // No scramble can be made in this time.
      await new Promise((done) => setTimeout(done));
      if (heard() === was) late.push(step);
      await new Promise((done) => setTimeout(done, 30));
    }
    return late;
  });
  expect(waits).toEqual([]);
});

test("no scramble passed by a burst is made while an inspection or a solve runs", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/?state=event-444&rows=5");
  await expect(
    page.locator('[data-part="scramble"][data-ready="true"]'),
  ).toBeVisible({ timeout: 15_000 });
  await tellScrambles(page);
  await burst(page, Array(12).fill(1));
  await page.keyboard.press("Space");
  await expect(page.locator("main")).toHaveAttribute("data-inspecting");
  // What was on its way as it began, and the two kept ahead.
  await page.waitForTimeout(1500);
  const begun = await scramblesMade(page);
  await page.waitForTimeout(3000);
  expect(await scramblesMade(page)).toBe(begun);
  await page.keyboard.press("Escape");
  // At rest again they are made.
  await expect
    .poll(() => scramblesMade(page), { timeout: 30_000 })
    .toBeGreaterThan(begun + 3);
});

// At the end of a wide window's line the arrow moves with every scramble: a pointer that
// stayed where it was missed it about every other time.
test("the arrow of the next scramble answers a pointer that stays where it pressed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?state=event-333&rows=5&test-seed=7");
  await expect(
    page.locator('[data-part="scramble"][data-ready="true"]'),
  ).toBeVisible();
  const arrow = page.locator('[data-action="scramble-next"]');
  const heard = page.locator('[data-part="scramble-heard"]');
  await page.waitForTimeout(600);
  const box = await arrow.boundingBox();
  if (!box) throw new Error("No arrow");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const places = new Set<number>();
  for (let i = 0; i < 20; i++) {
    const before = (await heard.textContent()) ?? "";
    await page.mouse.down();
    await page.mouse.up();
    await expect(heard, `press ${i + 1}`).not.toHaveText(before);
    places.add(await arrow.evaluate((el) => el.getBoundingClientRect().left));
  }
  // It did move, and is drawn at the end of its line.
  expect(places.size).toBeGreaterThan(3);
  // Once the pointer has left, that place is the line's again.
  await page.mouse.move(box.x + box.width / 2, box.y + 300);
  await expect(arrow.locator('[data-part="step-hold"]')).toBeHidden();
});
