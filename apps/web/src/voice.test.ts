import { describe, expect, test } from "vitest";
import { createVoiceCalls, type VoiceClip } from "./voice";

/** A clock that moves only when told, and an output that only writes down what it was asked. */
function setup() {
  let now = 0;
  let hidden = false;
  let timers: { at: number; run: () => void }[] = [];
  const log: string[] = [];
  const voice = createVoiceCalls(
    {
      play(clip: VoiceClip, at: number) {
        log.push(`play ${clip} at ${at} (now ${now})`);
        return () => log.push(`stop ${clip}`);
      },
    },
    {
      now: () => now,
      hidden: () => hidden,
      later(run, ms) {
        const timer = { at: now + ms, run };
        timers.push(timer);
        return () => {
          timers = timers.filter((other) => other !== timer);
        };
      },
    },
  );
  const advance = (to: number) => {
    for (;;) {
      const next = timers
        .filter((timer) => timer.at <= to)
        .sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      timers = timers.filter((timer) => timer !== next);
      now = next.at;
      next.run();
    }
    now = to;
  };
  return {
    voice,
    log,
    advance,
    hide: () => {
      hidden = true;
    },
    pending: () => timers.length,
  };
}

describe("spoken inspection calls", () => {
  test("A3b3, A3b4: each clip is handed over ahead, to start at exactly 8 and 12 s on the inspection's clock", () => {
    const { voice, log, advance } = setup();
    voice.start(1000, "en");
    advance(8000);
    expect(log).toEqual([]);
    advance(8600);
    expect(log).toEqual(["play en-8 at 9000 (now 8600)"]);
    advance(20000);
    expect(log).toEqual([
      "play en-8 at 9000 (now 8600)",
      "play en-12 at 13000 (now 12600)",
    ]);
  });

  test("the clips follow the language", () => {
    const { voice, log, advance } = setup();
    voice.start(0, "ru");
    advance(15000);
    expect(log.map((line) => line.split(" ")[1])).toEqual(["ru-8", "ru-12"]);
  });

  test("starting the solve stops a clip that is playing and drops the next one", () => {
    const { voice, log, advance, pending } = setup();
    voice.start(0, "en");
    advance(8100);
    voice.stop();
    expect(log).toEqual(["play en-8 at 8000 (now 7600)", "stop en-8"]);
    expect(pending()).toBe(0);
    advance(20000);
    expect(log).toHaveLength(2);
  });

  test("a cancelled inspection says nothing", () => {
    const { voice, log, advance } = setup();
    voice.start(0, "en");
    advance(3000);
    voice.stop();
    advance(20000);
    expect(log).toEqual([]);
  });

  test("a clip handed over but not yet heard is stopped too", () => {
    const { voice, log, advance } = setup();
    voice.start(0, "en");
    advance(7700);
    voice.stop();
    expect(log).toEqual(["play en-8 at 8000 (now 7600)", "stop en-8"]);
  });

  test("a hidden page says nothing", () => {
    const { voice, log, advance, hide } = setup();
    voice.start(0, "en");
    hide();
    advance(20000);
    expect(log).toEqual([]);
  });

  test("a call that would land more than 150 ms late is skipped, not said late", () => {
    const { voice, log, advance } = setup();
    // Inspection began 8.3 s ago (a page that woke late): 8 s is past, 12 s is not.
    voice.start(-8300, "en");
    advance(5000);
    expect(log).toEqual(["play en-12 at 3700 (now 3300)"]);
  });

  test("a call a little late still plays, from its first word", () => {
    const { voice, log, advance } = setup();
    voice.start(-8100, "en");
    advance(0);
    expect(log).toEqual(["play en-8 at -100 (now 0)"]);
  });

  test("a new inspection replaces the old one's calls", () => {
    const { voice, log, advance } = setup();
    voice.start(0, "en");
    advance(5000);
    voice.start(5000, "en");
    advance(13500);
    expect(log).toEqual(["play en-8 at 13000 (now 12600)"]);
  });

  test("an output that throws is ignored", () => {
    let now = 0;
    const timers: (() => void)[] = [];
    const voice = createVoiceCalls(
      {
        play() {
          throw new Error("no audio");
        },
      },
      {
        now: () => now,
        hidden: () => false,
        later(run) {
          timers.push(run);
          return () => {};
        },
      },
    );
    voice.start(0, "en");
    now = 7600;
    expect(() => {
      for (const run of timers) run();
    }).not.toThrow();
  });
});
