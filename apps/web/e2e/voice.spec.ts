import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { choose, enableAlgorithms } from "./helpers";

// The spoken calls (DESIGN.md section 16): with Voice chosen, the clip of the interface's
// language is handed to the audio output to be heard at exactly 8 and 12 s of inspection,
// and nothing is said after the solve starts or inspection is cancelled. The audio
// output is a stub: its clock is the page's (mocked) performance clock, and a started
// clip is only written down, so nothing is ever heard. The clock runs (runFor) rather
// than jumps (fastForward): a jump fires a timer late, and a call late by more than
// 150 ms is skipped on purpose.

type Entry = { type: "decoded" | "start" | "stop"; clip: string; at?: number };

async function stubAudio(page: Page) {
  await page.addInitScript(() => {
    const log: { type: string; clip: string; at?: number; now: number }[] = [];
    (window as unknown as { voiceLog: typeof log }).voiceLog = log;
    // Which clip a decoded buffer came from, known by its bytes.
    const key = (bytes: ArrayBuffer) => {
      const view = new Uint8Array(bytes);
      let sum = 0;
      for (const byte of view) sum = (sum * 31 + byte) >>> 0;
      return `${view.length}:${sum}`;
    };
    const names = new Map<string, string>();
    const tags = new WeakMap<AudioBuffer, string>();
    const realFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const response = await realFetch(input, init);
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const clip = url.match(/(?:^|\/)(en|ru)-(8|12)[-.][^/]*\.mp3$/);
      if (clip)
        names.set(
          key(await response.clone().arrayBuffer()),
          `${clip[1]}-${clip[2]}`,
        );
      return response;
    };
    const decode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (bytes) {
      const name = names.get(key(bytes));
      return decode.call(this, bytes).then((buffer) => {
        if (name) {
          tags.set(buffer, name);
          log.push({ type: "decoded", clip: name, now: performance.now() });
        }
        return buffer;
      });
    };
    // The output's clock is the page's: a context second is a performance second.
    Object.defineProperty(BaseAudioContext.prototype, "state", {
      get: () => "running",
    });
    Object.defineProperty(BaseAudioContext.prototype, "currentTime", {
      get: () => performance.now() / 1000,
    });
    AudioContext.prototype.resume = () => Promise.resolve();
    AudioContext.prototype.getOutputTimestamp = () => ({
      contextTime: performance.now() / 1000,
      performanceTime: performance.now(),
    });
    // Written down, never played.
    AudioBufferSourceNode.prototype.start = function (when = 0) {
      log.push({
        type: "start",
        clip: (this.buffer && tags.get(this.buffer)) ?? "noise",
        at: when * 1000,
        now: performance.now(),
      });
    };
    AudioScheduledSourceNode.prototype.stop = function () {
      const buffer = (this as AudioBufferSourceNode).buffer;
      log.push({
        type: "stop",
        clip: (buffer && tags.get(buffer)) ?? "noise",
        now: performance.now(),
      });
    };
  });
}

const voiceLog = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { voiceLog: Entry[] }).voiceLog.map(
      // A context second is a thousand of these: rounded to a microsecond.
      ({ type, clip, at }) => ({
        type,
        clip,
        ...(at === undefined ? {} : { at: Math.round(at * 1000) / 1000 }),
      }),
    ),
  );
const spoken = async (page: Page) =>
  (await voiceLog(page)).filter((entry) => entry.type !== "decoded");

async function key(page: Page, type: "keydown" | "keyup", code = "Space") {
  // The timer reads the event's timestamp; a native key's is not on the mocked clock.
  return page.evaluate(
    ([type, code]) => {
      const at = performance.now();
      const event = new KeyboardEvent(type, {
        key: code === "Space" ? " " : code,
        code,
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(event, "timeStamp", { value: at });
      (document.activeElement ?? document.body).dispatchEvent(event);
      return at;
    },
    [type, code] as const,
  );
}

async function withVoice(page: Page, language: "en" | "ru" = "en") {
  // A fresh document, so the stub is in place whatever page the test was on.
  await page.goto("about:blank");
  await stubAudio(page);
  const time = new Date("2026-11-18T12:00:00Z");
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 60_000));
  await page.goto("/#/settings/timer");
  // A direct visit keeps the timer in view until Settings has painted.
  // Give its arrival check a frame on the paused clock before the first click.
  await expect(page.locator("#setting-calls")).toBeVisible();
  const layer = page.locator('[data-part="screen-layer"]');
  await expect
    .poll(async () => {
      await page.clock.runFor(16);
      return layer.evaluate((el) => getComputedStyle(el).pointerEvents);
    })
    .toBe("auto");
  await expect(layer).toHaveCSS("opacity", "1");
  await choose(page.locator("#setting-calls"), "voice");
  if (language === "ru") {
    await page.evaluate(() => {
      location.hash = "#/settings/look";
    });
    await choose(page.locator("#setting-language"), "ru");
  }
  // Both of the language's clips are fetched and decoded before any inspection.
  await expect
    .poll(async () =>
      (await voiceLog(page))
        .filter(
          (entry) =>
            entry.type === "decoded" && entry.clip.startsWith(language),
        )
        .map((entry) => entry.clip)
        .sort(),
    )
    .toEqual([`${language}-12`, `${language}-8`]);
}

async function openTimer(page: Page) {
  await page.evaluate(() => {
    location.hash = "#/";
  });
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
}

/** One press and release starts inspection; returns the release's instant. */
async function startInspection(page: Page) {
  await key(page, "keydown");
  const at = await key(page, "keyup");
  await expect(
    page.locator('[data-part="time"][data-phase="inspecting"]'),
  ).toBeVisible();
  return at;
}

async function startSolve(page: Page) {
  await key(page, "keydown");
  await page.clock.fastForward(400);
  await expect(page.locator("main")).toHaveAttribute("data-phase", "ready");
  await key(page, "keyup");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "running");
}

test("A3b3, A3b4: the voice's clips start at exactly 8.000 and 12.000 s, and the solve's start silences it", async ({
  page,
}) => {
  await withVoice(page);
  await openTimer(page);
  const start = await startInspection(page);

  await page.clock.runFor(7500);
  expect(await spoken(page)).toEqual([]);
  // Handed over ahead of time, to be heard on the dot.
  await page.clock.runFor(200);
  expect(await spoken(page)).toEqual([
    { type: "start", clip: "en-8", at: start + 8000 },
  ]);
  await page.clock.runFor(4500);
  expect(await spoken(page)).toEqual([
    { type: "start", clip: "en-8", at: start + 8000 },
    { type: "start", clip: "en-12", at: start + 12_000 },
  ]);
  await startSolve(page);
  // Both are stopped: a word still sounding ends at once.
  const after = (await spoken(page)).slice(2);
  expect(after.map((entry) => `${entry.type} ${entry.clip}`).sort()).toEqual([
    "stop en-12",
    "stop en-8",
  ]);
});

test("a solve started before 12 s stops the 8 s call and says no more", async ({
  page,
}) => {
  await withVoice(page);
  await openTimer(page);
  await startInspection(page);
  await page.clock.runFor(8300);
  await startSolve(page);
  await page.clock.runFor(10_000);
  expect(
    (await spoken(page)).map((entry) => `${entry.type} ${entry.clip}`),
  ).toEqual(["start en-8", "stop en-8"]);
});

test("a cancelled inspection says nothing", async ({ page }) => {
  await withVoice(page);
  await openTimer(page);
  await startInspection(page);
  await page.clock.runFor(5000);
  await page.keyboard.press("Escape");
  await expect(page.locator("main")).toHaveAttribute("data-phase", "idle");
  await page.clock.runFor(10_000);
  expect(await spoken(page)).toEqual([]);
});

test("in Russian the Russian clips are said", async ({ page }) => {
  await withVoice(page, "ru");
  await openTimer(page);
  const start = await startInspection(page);
  await page.clock.runFor(12_500);
  expect(await spoken(page)).toEqual([
    { type: "start", clip: "ru-8", at: start + 8000 },
    { type: "start", clip: "ru-12", at: start + 12_000 },
  ]);
});

test("the cross trainer's inspection says the same calls, and leaving it silences them", async ({
  page,
}) => {
  await enableAlgorithms(page);
  await withVoice(page);
  await page.evaluate(() => {
    location.hash = "#/trainers/cross/practice";
  });
  const section = page.locator('[data-part="tr-task"][data-trainer="cross"]');
  await expect(section).toHaveAttribute("data-phase", "ready");
  // The task is ready in the DOM. Let the next frame hand it the screen
  // before Space can still cancel the trip from Settings.
  await page.clock.runFor(16);
  await expect(page.locator('[data-part="screen-layer"]')).toHaveCSS(
    "opacity",
    "1",
  );
  // The screen itself has the keys, as on the timer: nothing is pressed first.
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  const start = await key(page, "keydown");
  await expect(section).toHaveAttribute("data-phase", "inspect");
  await page.clock.runFor(8200);
  expect(await spoken(page)).toEqual([
    { type: "start", clip: "en-8", at: start + 8000 },
  ]);
  // The next press ends inspection: the word stops and 12 s says nothing.
  await key(page, "keyup");
  await key(page, "keydown");
  await expect(section).toHaveAttribute("data-phase", "execute");
  await page.clock.runFor(8000);
  expect(
    (await spoken(page)).map((entry) => `${entry.type} ${entry.clip}`),
  ).toEqual(["start en-8", "stop en-8"]);
});
