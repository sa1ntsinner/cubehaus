import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, arrived, sessionButton } from "./helpers";

// The competition run (DESIGN.md section 14e): one round or five, inspection always on,
// no re-solve, no deleting, each finished round a result apart from the sessions.

const SCRAMBLE = "R U R' U'";
const screen = (page: Page) => page.locator('main[data-part="competition"]');
const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);

async function open(page: Page) {
  await page.goto(`/?test-scramble=${encodeURIComponent(SCRAMBLE)}#/`);
  await expect(sessionButton(page)).toBeEnabled();
  await page.goto(
    `/?test-scramble=${encodeURIComponent(SCRAMBLE)}#/competition`,
  );
  // The address opens the start, and nothing runs until Start.
  await expect(screen(page)).toHaveAttribute("data-stage", "start");
  // The stage mounts one frame before it appears. Until then the timer owns Enter.
  await arrived(page);
  await expect(action(page, "competition-start")).toBeVisible();
}

/**
 * Space as a judge's table has it: a tap begins inspection, a hold after `inspect` ms is
 * let go and the solve runs, any key stops it after `ms`. The keys carry their own
 * times, so the results do not hang on the browser's scheduling; each attempt's times
 * run on from the last one's, so the guard after a stop never takes a key for a bounce.
 */
async function attempt(page: Page, ms: number, inspect = 5000) {
  await expect(part(page, "comp-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.evaluate(
    ({ ms, inspect }) => {
      const host = window as unknown as { compClock?: number };
      let at = Math.max(performance.now(), host.compClock ?? 0) + 1000;
      const send = (type: "keydown" | "keyup", when: number) => {
        const key = new KeyboardEvent(type, {
          code: "Space",
          key: " ",
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperty(key, "timeStamp", { value: when });
        window.dispatchEvent(key);
      };
      const steps: ["keydown" | "keyup", number][] = [
        ["keydown", 0],
        ["keyup", 50],
        ["keydown", inspect - 400],
        ["keyup", 400],
        ["keydown", ms],
        ["keyup", 50],
      ];
      for (const [type, after] of steps) {
        at += after;
        send(type, at);
      }
      host.compClock = at + 1000;
    },
    { ms, inspect },
  );
}

/**
 * Space in the pause between rounds: the next round, or the results after the last. Not
 * heard while the hands are still coming down from the stop.
 */
async function goOn(page: Page) {
  await expect(screen(page)).toHaveAttribute("data-stage", "pause");
  await expect(async () => {
    await page.keyboard.press("Space");
    await expect(screen(page)).not.toHaveAttribute("data-stage", "pause", {
      timeout: 200,
    });
  }).toPass();
}

/** Next round and Finish rest half a second after a stop, as Space does. */
const rested = (page: Page) => page.waitForTimeout(600);

const roundTimes = (round: number) =>
  [10_000, 11_000, 12_000, 13_000, 14_000].map((ms) => ms + 100 * round);

test("the mouse on the stage's empty ground runs an attempt as Space does; the page's edges do nothing", async ({
  page,
}) => {
  await open(page);
  const rail = page.locator('[data-part="rail"]');
  await expect(rail).toBeVisible();
  await action(page, "competition-start").click();
  await expect(screen(page)).toHaveAttribute("data-stage", "solving");
  // The other hand lands there after a stop: a round has the screen to itself.
  await expect(rail).toBeHidden();
  await expect(part(page, "comp-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  const figure = await part(page, "comp-figure").boundingBox();
  if (!figure) throw new Error("the figure has no box");
  const y = figure.y + figure.height / 2;
  await page.mouse.click(12, y);
  const scramble = await part(page, "comp-scramble").boundingBox();
  if (!scramble) throw new Error("the scramble has no box");
  await page.mouse.click(
    scramble.x + scramble.width / 2,
    scramble.y + scramble.height / 2,
  );
  await expect(screen(page)).not.toHaveAttribute("data-inspecting", "true");
  await page.mouse.click(figure.x - 120, y);
  await expect(screen(page)).toHaveAttribute("data-inspecting", "true");
  await page.mouse.down();
  await expect(screen(page)).toHaveAttribute("data-phase", "ready");
  await page.mouse.up();
  await expect(screen(page)).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(400);
  await page.mouse.click(figure.x - 120, y);
  await expect(part(page, "comp-times").locator("li").first()).toHaveAttribute(
    "data-penalty",
    "ok",
  );
});

test("a whole five-round run from the keyboard: rounds, a pause between them, a DNF declared, the results, and Progress shows each round apart", async ({
  page,
}) => {
  await open(page);
  // The address opens the start, and nothing runs until Start.
  await expect(screen(page)).toHaveAttribute("data-stage", "start");
  await action(page, "competition-length")
    .and(page.locator('[data-length="5"]'))
    .click();
  await action(page, "competition-start").focus();
  await page.keyboard.press("Space");
  await expect(screen(page)).toHaveAttribute("data-stage", "solving");
  await expect(part(page, "comp-place")).toHaveAttribute("data-round", "1");
  await expect(screen(page)).toHaveAttribute("data-phase", "idle");

  for (let round = 1; round <= 5; round++) {
    const times = roundTimes(round);
    for (const [index, ms] of times.entries()) {
      await attempt(page, ms);
      await expect(
        part(page, "comp-times").locator("li").nth(index),
      ).toHaveAttribute("data-penalty", /^(ok|plus2|dnf)$/);
      // Round 2's first solve is the judge's DNF, declared before the next attempt.
      if (round === 2 && index === 0) {
        await page.keyboard.press("KeyD");
        await expect(part(page, "comp-times").locator("li").first()).toHaveText(
          "DNF",
        );
      }
      // Nothing deletes a solve: Backspace and Delete leave the row as it is.
      if (round === 1 && index === 0) {
        await page.keyboard.press("Backspace");
        await page.keyboard.press("Delete");
        await expect(part(page, "comp-times").locator("li").first()).toHaveText(
          "10.10",
        );
      }
    }
    await expect(screen(page)).toHaveAttribute("data-stage", "pause");
    await expect(part(page, "comp-figure")).toHaveText(
      round === 2 ? "13.20" : `12.${round}0`,
    );
    // Once the next round has begun, the last round's solves are past penalties.
    await goOn(page);
  }

  await expect(screen(page)).toHaveAttribute("data-stage", "done");
  await expect(part(page, "comp-mean-value")).toHaveText("12.50");
  await expect(
    part(page, "comp-averages").locator("li[data-round]"),
  ).toHaveText([/12\.10$/, /13\.20$/, /12\.30$/, /12\.40$/, /12\.50$/]);
  await expect(part(page, "comp-worst")).toHaveText(/DNF$/);
  await expect(screen(page)).toHaveAttribute("data-kept", "true");

  // The solves are not in a session: the session's list is as empty as before.
  await action(page, "competition-done").click();
  await expect(page).not.toHaveURL(/competition/);
  await expect(
    page.locator('[data-part="solves"] [data-solve-id]'),
  ).toHaveCount(0);

  // Results: one row a round, newest first.
  await page.goto("/#/competition/results");
  const rows = part(page, "progress-comp-runs").locator("> li");
  await expect(rows.locator('[data-part="progress-comp-mean"]')).toHaveText([
    "12.50",
    "12.40",
    "12.30",
    "13.20",
    "12.10",
  ]);
  // Round 2 opened on the judge's DNF: it is the worst, in brackets.
  await expect(
    rows.nth(3).locator('[data-part="comp-round-times"] li'),
  ).toHaveText(["(DNF)", "(11.20)", "12.20", "13.20", "14.20"]);
});

test("one round, chosen by default and kept: finished, it is a result; asked for, a second round follows", async ({
  page,
}) => {
  await open(page);
  await expect(
    action(page, "competition-length").and(page.locator('[data-length="1"]')),
  ).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Enter");
  await expect(part(page, "comp-place")).toHaveText("Round 1");
  for (const ms of roundTimes(0)) await attempt(page, ms);
  await expect(screen(page)).toHaveAttribute("data-stage", "pause");
  // A round of one leads to the end; another round is there for the asking.
  await expect(action(page, "competition-finish")).toHaveAttribute(
    "data-weight",
    "primary",
  );
  await expect(action(page, "competition-next")).not.toHaveAttribute(
    "data-weight",
    "primary",
  );
  await expect(action(page, "competition-abandon")).toHaveCount(0);
  await rested(page);
  await action(page, "competition-next").click();
  await expect(part(page, "comp-place")).toHaveText("Round 2");
  // Left after one solve of the second: the first stands as a result, the second does not.
  await attempt(page, 9000);
  await action(page, "competition-abandon").click();
  await expect(part(page, "comp-ask")).toContainText(
    "End this round? It won’t count towards your results.",
  );
  await action(page, "competition-abandon-yes").click();
  await expect(screen(page)).toHaveAttribute("data-stage", "start");
  await page.goto("/#/competition/results");
  const rows = part(page, "progress-comp-runs").locator("> li");
  await expect(rows).toHaveCount(1);
  await expect(rows.locator('[data-part="progress-comp-mean"]')).toHaveText(
    "12.00",
  );
  await expect(rows.locator('[data-part="comp-round-times"] li')).toHaveText([
    "(10.00)",
    "11.00",
    "12.00",
    "13.00",
    "(14.00)",
  ]);

  // One round straight through, finished from the keyboard: its result alone.
  await page.goto(
    `/?test-scramble=${encodeURIComponent(SCRAMBLE)}#/competition`,
  );
  await expect(screen(page)).toHaveAttribute("data-stage", "start");
  await page.keyboard.press("Space");
  for (const ms of roundTimes(1)) await attempt(page, ms);
  await goOn(page);
  await expect(screen(page)).toHaveAttribute("data-stage", "done");
  await expect(part(page, "comp-mean-value")).toHaveText("12.10");
  await expect(part(page, "comp-mean-name")).toHaveText("ao5");
  await expect(part(page, "comp-averages")).toHaveCount(0);
});

test("with four solves of the round in, its line says the best and the worst it can still be, and steps back for the attempt", async ({
  page,
}) => {
  await open(page);
  await page.keyboard.press("Enter");
  for (const ms of [12_030, 10_910, 13_520]) await attempt(page, ms);
  await expect(part(page, "comp-possible")).toHaveCount(0);
  await attempt(page, 9_870);
  const facts = part(page, "comp-possible");
  // The fifth the fastest: 9.87 10.91 12.03; a DNF: 10.91 12.03 13.52.
  // The round's own: a span, with no name.
  await expect(facts.locator('[data-fact="range"]')).toHaveText(
    "10.94\u2009–\u200912.15",
  );
  // No target set: no time asked of the fifth.
  await expect(facts.locator('[data-fact="need"]')).toHaveCount(0);
  // Inspection: the facts go out of sight but keep their room, so nothing moves.
  const scramble = part(page, "comp-scramble");
  const before = (await scramble.boundingBox())?.y;
  await page.keyboard.press("Space");
  await expect(screen(page)).toHaveAttribute("data-inspecting", "true");
  await expect(facts).toBeHidden();
  expect((await scramble.boundingBox())?.y).toBe(before);
});

test("results kept before one round was a choice still read, a round a row; a mean of three has no brackets", async ({
  page,
}) => {
  await page.goto("/?state=competition-rounds#/competition/results");
  const rows = part(page, "progress-comp-runs").locator("> li");
  // 6×6 and 3×3 today, then the old run's five rounds.
  await expect(rows).toHaveCount(7);
  await expect(rows.first()).toContainText("6×6");
  await expect(
    rows.first().locator('[data-part="comp-round-times"] li'),
  ).toHaveText(["2:08.40", "2:01.90", "2:13.70"]);
  await expect(rows.nth(2)).toContainText("Round 5");
  await expect(
    rows.nth(2).locator('[data-part="comp-round-times"] [data-dropped]'),
  ).toHaveCount(2);
});

test("a run left in the middle comes back where it stopped; an attempt left under way is a DNF; abandoned, it is gone", async ({
  page,
}) => {
  await open(page);
  await page.keyboard.press("Enter");
  await expect(screen(page)).toHaveAttribute("data-stage", "solving");
  for (const ms of [9_000, 9_500]) await attempt(page, ms);
  await expect(
    part(page, "comp-times").locator("li[data-penalty]"),
  ).toHaveCount(2);
  const scramble = await part(page, "comp-scramble").textContent();
  // The run is kept as it goes: a reload comes back to the third solve of round 1.
  await expect(screen(page)).toHaveAttribute("data-kept", "true");
  await page.reload();
  await expect(screen(page)).toHaveAttribute("data-stage", "solving");
  await expect(part(page, "comp-times").locator("li[data-penalty]")).toHaveText(
    ["9.00", "9.50"],
  );
  await expect(part(page, "comp-scramble")).toHaveText(scramble ?? "");

  // Inspection begun, then the page goes: back, that attempt stands as a DNF.
  await expect(part(page, "comp-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.keyboard.press("Space");
  await expect(screen(page)).toHaveAttribute("data-inspecting", "true");
  // Escape does not leave a run under way.
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/competition$/);
  await expect(screen(page)).toHaveAttribute("data-kept", "true");
  await page.reload();
  await expect(part(page, "comp-times").locator("li[data-penalty]")).toHaveText(
    ["9.00", "9.50", "DNF"],
  );

  // Abandoned, after the question: the start again, and nothing in the results.
  await action(page, "competition-abandon").click();
  await action(page, "competition-abandon-yes").click();
  await expect(screen(page)).toHaveAttribute("data-stage", "start");
  await page.goto("/#/competition/results");
  await expect(part(page, "results-empty")).toBeVisible();
  await expect(part(page, "progress-comp-runs")).toHaveCount(0);
});

test("the way in is its place, and the palette's word", async ({ page }) => {
  await page.goto("/");
  await expect(sessionButton(page)).toBeEnabled();
  await page.locator('[data-place="compete"]').click();
  await expect(page).toHaveURL(/#\/competition$/);
  await expect(screen(page)).toHaveAttribute("data-stage", "start");
  // Escape at rest goes back to the timer.
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/competition/);
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("a finger's real-length hold starts the solve after inspection, a touch stops it", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "Chromium sends real touches");
    await open(page);
    await action(page, "competition-start").tap();
    await expect(screen(page)).toHaveAttribute("data-stage", "solving");
    await expect(part(page, "comp-scramble")).toHaveAttribute(
      "data-ready",
      "true",
    );
    const cdp = await page.context().newCDPSession(page);
    const box = await part(page, "comp-figure").boundingBox();
    if (!box) throw new Error("No figure");
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const touch = (type: "touchStart" | "touchEnd") =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchStart" ? [at] : [],
      });
    // A touch begins inspection.
    await touch("touchStart");
    await page.waitForTimeout(80);
    await touch("touchEnd");
    await expect(screen(page)).toHaveAttribute("data-inspecting", "true");
    // A hold past the hold time, let go: the solve runs.
    await touch("touchStart");
    await page.waitForTimeout(450);
    await touch("touchEnd");
    await expect(screen(page)).toHaveAttribute("data-phase", "running");
    // The running figure is seen: the timer's fade leaves the stage alone.
    await expect(part(page, "comp-stage")).toHaveCSS("opacity", "1");
    await page.waitForTimeout(300);
    await touch("touchStart");
    await expect(screen(page)).toHaveAttribute("data-phase", "stopped");
    await touch("touchEnd");
    await expect(
      part(page, "comp-times").locator("li[data-penalty]"),
    ).toHaveCount(1);
  });
});

test.describe("a long round scramble", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("a 7×7 round offers its scramble part by part, and while it is open the keys are not the attempt's", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "firefox", "no mobile emulation");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/");
    await expect(sessionButton(page)).toBeEnabled();
    await page.goto("/#/competition");
    await expect(screen(page)).toHaveAttribute("data-stage", "start");
    await page.locator('[data-action="competition-event"]').click();
    await page.getByRole("option", { name: "7×7" }).click();
    await page.locator('[data-action="competition-start"]').click();
    const scramble = part(page, "comp-scramble");
    const read = scramble.locator('[data-action="scramble-read"]');
    await expect(read).toBeVisible();
    // Its touch area keeps inside the scramble's block: the stage under it is the attempt's.
    const block = await scramble.boundingBox();
    const glyph = await read.boundingBox();
    if (!block || !glyph) throw new Error("no boxes");
    expect(glyph.y + glyph.height).toBeLessThanOrEqual(block.y + block.height);

    await read.tap();
    const view = page.locator('dialog[data-part="scramble-reading"]');
    const place = view.locator('[data-part="solve-window-meta"]');
    await expect(place).toHaveText("Part 1 of 10");
    await page.keyboard.press("Space");
    await expect(place).toHaveText("Part 2 of 10");
    await expect(screen(page)).toHaveAttribute("data-phase", "idle");
    await expect(screen(page)).not.toHaveAttribute("data-inspecting", "true");
    // Esc closes the parts, not the competition.
    await page.keyboard.press("Escape");
    await expect(view).toHaveCount(0);
    await expect(screen(page)).toHaveAttribute("data-stage", "solving");
    await expect(page).toHaveURL(/#\/competition$/);
  });

  // 480 and 520: the widths where the letters outgrow the block they stand in.
  for (const width of [320, 390, 480, 520, 768])
    test(`at ${width} px in Russian a megaminx round keeps each of its seven lines on one row`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName === "firefox", "no mobile emulation");
      await page.setViewportSize({ width, height: 700 });
      await page.goto("/?state=event-333&lang=ru#/");
      await expect(sessionButton(page)).toBeEnabled();
      await page.evaluate(() => {
        location.hash = "#/competition";
      });
      await expect(screen(page)).toHaveAttribute("data-stage", "start");
      await page.locator('[data-action="competition-event"]').click();
      await page.getByRole("option", { name: /Megaminx|Мегаминкс/ }).click();
      await page.locator('[data-action="competition-start"]').click();
      const scramble = part(page, "comp-scramble");
      await expect(
        scramble.locator('[data-action="scramble-read"]'),
      ).toBeVisible();
      // Seven rows, and each is a whole line: ten turns and its U.
      await expect
        .poll(() =>
          scramble.evaluate((block) => {
            const rows = new Map<number, string[]>();
            for (const move of block.querySelectorAll(
              '[data-part="scramble-moves"] [data-n]',
            )) {
              const top = Math.round(move.getBoundingClientRect().top);
              rows.set(top, [...(rows.get(top) ?? []), move.textContent ?? ""]);
            }
            return [...rows.values()].map(
              (row) => `${row.length} ${row.at(-1)?.trim().slice(0, 1)}`,
            );
          }),
        )
        .toEqual(Array(7).fill("11 U"));
    });
});

for (const penalty of ["dnf", "plus2"])
  test(`Enter leaves a mouse penalty alone and acts once after Escape: ${penalty}`, async ({
    page,
  }) => {
    await open(page);
    await action(page, "competition-start").click();
    await expect(screen(page)).toHaveAttribute("data-stage", "solving");
    await attempt(page, 9_000);
    const button = action(page, `competition-${penalty}`);
    const result = part(page, "comp-times").locator("li[data-penalty]");
    await expect(result).toHaveAttribute("data-penalty", "ok");
    await button.click();
    await expect(result).toHaveAttribute("data-penalty", penalty);
    await page.keyboard.press("Enter");
    await expect(result).toHaveAttribute("data-penalty", penalty);
    await expect(button).not.toBeFocused();

    await button.focus();
    await page.keyboard.press("Shift+Slash");
    const help = part(page, "keys-help");
    await expect(help).toContainText("DNF on the last solve");
    await page.keyboard.press("Escape");
    await expect(help).toHaveCount(0);
    await expect(button).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(result).toHaveAttribute("data-penalty", "ok");

    // A click on an already focused button need not cause another focusin.
    await button.click();
    await expect(result).toHaveAttribute("data-penalty", penalty);
    await page.keyboard.press("Enter");
    await expect(result).toHaveAttribute("data-penalty", penalty);
  });

test("a round has its keys under ?, says a penalty given by a key, and asks before it is left with the hand on Cancel", async ({
  page,
  browserName,
}) => {
  await open(page);
  const list = page.locator('[data-part="keys-help"]');
  await page.keyboard.press("Shift+Slash");
  await expect(list).toContainText("Start");
  // The list's keys are its own: Space starts nothing under it.
  await page.keyboard.press("Space");
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(screen(page)).toHaveAttribute("data-stage", "start");
  await page.keyboard.press("Enter");
  await expect(screen(page)).toHaveAttribute("data-stage", "solving");
  await attempt(page, 9_000);
  await expect(
    part(page, "comp-times").locator("li[data-penalty]"),
  ).toHaveCount(1);
  await page.keyboard.press("Shift+Slash");
  await expect(list).toContainText("DNF on the last solve");
  await page.keyboard.press("Space");
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(screen(page)).not.toHaveAttribute("data-inspecting", "true");
  await page.keyboard.press("Digit2");
  await expect(screen(page).locator('[data-part="time-said"]')).toHaveText(
    "Solve: 11.00+",
  );
  await page.keyboard.press("KeyD");
  await expect(screen(page).locator('[data-part="time-said"]')).toHaveText(
    /^Solve: DNF/,
  );

  // Abandon by the keyboard: the question has the focus, and Cancel loses nothing.
  const askAndCancel = async () => {
    await expect(action(page, "competition-abandon")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(action(page, "competition-abandon-no")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(part(page, "comp-ask")).toHaveCount(0);
    await expect(screen(page)).toHaveAttribute("data-stage", "solving");
  };
  await action(page, "competition-abandon").focus();
  await askAndCancel();

  // Escape gives the focus back to the same button.
  await action(page, "competition-abandon").focus();
  await page.keyboard.press("Shift+Slash");
  await expect(list).toContainText("DNF on the last solve");
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await askAndCancel();

  await action(page, "competition-dnf").focus();
  await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await askAndCancel();
});

test("another tab looked at in inspection does not stop it, as nothing does at a table", async ({
  page,
}) => {
  await open(page);
  await page.keyboard.press("Enter");
  await expect(part(page, "comp-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.keyboard.press("Space");
  await expect(screen(page)).toHaveAttribute("data-inspecting", "true");
  await page.evaluate(async () => {
    const look = (hidden: boolean) => {
      Object.defineProperty(document, "hidden", {
        value: hidden,
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    look(true);
    await new Promise((done) => setTimeout(done, 300));
    look(false);
  });
  await expect(screen(page)).toHaveAttribute("data-inspecting", "true");
  // It goes on from where it was: a hold and a release start the solve.
  await page.waitForTimeout(600);
  await page.keyboard.down("Space");
  await expect(screen(page)).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(screen(page)).toHaveAttribute("data-phase", "running");
});

test("five rounds finished after two show no mean of nothing, and Space leaves", async ({
  page,
}) => {
  await open(page);
  await page.locator('[data-length="5"]').click();
  await action(page, "competition-start").click();
  for (let round = 1; round <= 2; round++) {
    for (let i = 0; i < 5; i++) await attempt(page, 9000 + i * 1000);
    await expect(screen(page)).toHaveAttribute("data-stage", "pause");
    await rested(page);
    if (round === 1) await action(page, "competition-next").click();
  }
  await action(page, "competition-finish").click();
  await expect(screen(page)).toHaveAttribute("data-stage", "done");
  await expect(part(page, "comp-averages").locator("li")).toHaveCount(3);
  await expect(part(page, "comp-mean")).toHaveCount(0);
  await page.waitForTimeout(600);
  await page.keyboard.press("Space");
  await expect(screen(page)).toHaveCount(0);
});

test("the judge still calls 8 and 12 seconds after a look at another tab", async ({
  page,
}) => {
  await open(page);
  await page.keyboard.press("Enter");
  await expect(part(page, "comp-scramble")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.keyboard.press("Space");
  await expect(screen(page)).toHaveAttribute("data-inspecting", "true");
  await page.evaluate(async () => {
    const look = (hidden: boolean) => {
      Object.defineProperty(document, "hidden", {
        value: hidden,
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    look(true);
    await new Promise((done) => setTimeout(done, 300));
    look(false);
  });
  // A test build writes the calls down instead of saying them.
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (window as unknown as { cubehausCalls: string[] }).cubehausCalls,
        ),
      { timeout: 14_000 },
    )
    .toEqual(["en-8", "en-12"]);
});

test("two quick presses at the end do not run past the results", async ({
  page,
}) => {
  await open(page);
  await page.locator('[data-length="5"]').click();
  await action(page, "competition-start").click();
  for (let i = 0; i < 5; i++) await attempt(page, 9000 + i * 1000);
  await expect(screen(page)).toHaveAttribute("data-stage", "pause");
  await rested(page);
  await action(page, "competition-finish").click();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press("Space");
  await page.waitForTimeout(700);
  await expect(screen(page)).toHaveAttribute("data-stage", "done");
});

test("the other hand coming down with the round's last stop does not end the pause", async ({
  page,
}) => {
  await open(page);
  await page.locator('[data-length="5"]').click();
  await action(page, "competition-start").click();
  for (let i = 0; i < 4; i++) await attempt(page, 9000 + i * 1000);
  // Both hands in one turn of the page, so no slow machine comes between them.
  await page.evaluate(() => {
    const seen = new MutationObserver(() => {
      if (!document.querySelector('main[data-stage="pause"]')) return;
      seen.disconnect();
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          code: "Space",
          key: " ",
          bubbles: true,
        }),
      );
    });
    seen.observe(document.body, { subtree: true, attributes: true });
  });
  await attempt(page, 13_000);
  await expect(screen(page)).toHaveAttribute("data-stage", "pause");
  // The chance to declare is still there.
  await page.keyboard.press("Digit2");
  await expect(part(page, "comp-times").locator("li").last()).toHaveText(
    /15\.00/,
  );
  await goOn(page);
  await expect(part(page, "comp-place")).toHaveText(/^Round 2/);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  test("the other thumb landing on Next round just after the last stop does not end the pause", async ({
    page,
  }) => {
    await open(page);
    await page.locator('[data-length="5"]').click();
    await action(page, "competition-start").click();
    for (let i = 0; i < 4; i++) await attempt(page, 9000 + i * 1000);
    await expect(part(page, "comp-scramble")).toHaveAttribute(
      "data-ready",
      "true",
    );
    // The attempt's keys carry their own times, as in `attempt`; one thumb stops the clock,
    // the other taps the plate past the 150 ms in which the timer itself drops it. All in
    // one turn of the page, so no slow machine comes between them.
    const between = await page.evaluate(async () => {
      const host = window as unknown as { compClock?: number };
      let at = Math.max(performance.now(), host.compClock ?? 0) + 1000;
      const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
      const send = (on: EventTarget, event: Event) => {
        Object.defineProperty(event, "timeStamp", { value: at });
        on.dispatchEvent(event);
      };
      const init = { bubbles: true, cancelable: true, composed: true };
      const touch = (on: Element, type: string, pointerId: number) =>
        send(
          on,
          new PointerEvent(type, {
            ...init,
            pointerId,
            pointerType: "touch",
            isPrimary: pointerId === 1,
          }),
        );
      for (const [type, after] of [
        ["keydown", 0],
        ["keyup", 50],
        ["keydown", 4600],
        ["keyup", 400],
      ] as const) {
        at += after;
        send(
          window,
          new KeyboardEvent(type, { ...init, code: "Space", key: " " }),
        );
      }
      at += 13_000;
      const from = performance.now();
      touch(document.body, "pointerdown", 1);
      const plate = () =>
        document.querySelector('[data-action="competition-next"]');
      while (!plate() && performance.now() - from < 5000) await wait(4);
      await wait(Math.max(0, 170 - (performance.now() - from)));
      const next = plate();
      if (!next) throw new Error("no Next round");
      at += 170;
      touch(next, "pointerdown", 2);
      touch(next, "pointerup", 2);
      send(next, new MouseEvent("click", { ...init, detail: 1 }));
      const pressed = performance.now() - from;
      touch(document.body, "pointerup", 1);
      host.compClock = at + 1000;
      return pressed;
    });
    expect(between).toBeLessThan(500);
    await expect(screen(page)).toHaveAttribute("data-stage", "pause");
    // The chance to declare is still there, and the plate answers after the rest.
    await page.keyboard.press("Digit2");
    await expect(part(page, "comp-times").locator("li").last()).toHaveAttribute(
      "data-penalty",
      "plus2",
    );
    await rested(page);
    await action(page, "competition-next").click();
    await expect(part(page, "comp-place")).toHaveText(/^Round 2/);
  });
});

test("larger text keeps the previous year's round clear of its result at 320 px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.clock.setFixedTime(new Date(2027, 0, 1, 12));
  await page.goto("/?state=competition-rounds&lang=ru#/competition/results");
  const row = page.locator('[data-run="seed-old"][data-round="5"]');
  await expect(row).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // Enlarge only the type, including in engines without text-size-adjust.
  const gap = await row.evaluate((element) => {
    const label = element.querySelector("span");
    const mean = element.querySelector("data");
    if (!label || !mean) throw new Error("Missing round or result");
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(
      [label, mean]
        .map(
          (part) =>
            `[data-part="${part.dataset.part}"] {font-size:${Number.parseFloat(getComputedStyle(part).fontSize) * 1.3}px !important}`,
        )
        .join("\n"),
    );
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    const text = document.createRange();
    text.selectNodeContents(label);
    return (
      mean.getBoundingClientRect().left - text.getBoundingClientRect().right
    );
  });
  expect(gap).toBeGreaterThan(0);
});
