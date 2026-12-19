import { describe, expect, test } from "vitest";
import { type CallMode, createCaller, wordOffset } from "./calls";
import type { VoiceClock } from "./voice";

function setup(mode: CallMode, language: "en" | "ru" = "en") {
  const log: string[] = [];
  let now = 0;
  let timers: { at: number; run: () => void }[] = [];
  const clock: VoiceClock = {
    now: () => now,
    hidden: () => false,
    later(run, ms) {
      const timer = { at: now + ms, run };
      timers.push(timer);
      return () => {
        timers = timers.filter((other) => other !== timer);
      };
    },
  };
  const caller = createCaller(
    () => ({ mode, language }),
    {
      noise: (count) => log.push(`noise ${count}`),
      voice: {
        play(clip, at) {
          log.push(`play ${clip} at ${at}`);
          return () => log.push(`stop ${clip}`);
        },
      },
      load: (lang) => log.push(`load ${lang}`),
      vibrate: (pattern) => log.push(`vibrate ${pattern.length}`),
    },
    () => clock,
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
  return { caller, log, advance };
}

describe("inspection calls", () => {
  test("A3b3: tick is one burst at 8 s and two at 12 s, with a vibration", () => {
    const { caller, log } = setup("tick");
    caller.inspect(0);
    caller.call(8);
    caller.call(12);
    expect(log).toEqual(["noise 1", "vibrate 1", "noise 2", "vibrate 3"]);
  });

  test("A3b3, A3b4: voice places the interface language's clips at 8 and 12 s of inspection", () => {
    const en = setup("voice");
    en.caller.inspect(500);
    en.advance(13_000);
    expect(en.log).toEqual(["play en-8 at 8500", "play en-12 at 12500"]);
    const ru = setup("voice", "ru");
    ru.caller.inspect(0);
    ru.advance(13_000);
    expect(ru.log).toEqual(["play ru-8 at 8000", "play ru-12 at 12000"]);
  });

  test("with the voice the machine's call only vibrates: the word is already placed", () => {
    const { caller, log } = setup("voice");
    caller.call(8);
    expect(log).toEqual(["vibrate 1"]);
  });

  test("quiet stops the clip that plays and the call still to come", () => {
    const { caller, log, advance } = setup("voice");
    caller.inspect(0);
    advance(8200);
    caller.quiet();
    advance(20_000);
    expect(log).toEqual(["play en-8 at 8000", "stop en-8"]);
  });

  test("the clips load ahead only with the voice chosen", () => {
    const voice = setup("voice", "ru");
    voice.caller.prepare();
    expect(voice.log).toEqual(["load ru"]);
    const tick = setup("tick");
    tick.caller.prepare();
    expect(tick.log).toEqual([]);
  });

  test("off makes no sound and no vibration", () => {
    const { caller, log, advance } = setup("off");
    caller.prepare();
    caller.inspect(0);
    caller.call(8);
    caller.call(12);
    advance(20_000);
    expect(log).toEqual([]);
  });

  test("an output that throws is ignored", () => {
    const caller = createCaller(() => ({ mode: "tick", language: "en" }), {
      noise: () => {
        throw new Error("no audio");
      },
    });
    expect(() => caller.call(8)).not.toThrow();
  });

  test("the word's offset skips a decoder's leading silence, keeping 1 ms before the word", () => {
    const rate = 48_000;
    const samples = new Float32Array(rate / 10);
    samples.fill(0.5, 1200);
    expect(wordOffset(samples, rate)).toBeCloseTo(1152 / rate, 6);
    expect(wordOffset(new Float32Array(100), rate)).toBe(0);
    const atOnce = new Float32Array(100).fill(0.5);
    expect(wordOffset(atOnce, rate)).toBe(0);
  });
});

test("the vibration switch mutes both inspection signals independently of audio", () => {
  const log: string[] = [];
  const caller = createCaller(
    () => ({ mode: "tick", language: "en", vibration: false }),
    {
      noise: () => log.push("tick"),
      vibrate: () => log.push("buzz"),
    },
  );
  caller.call(8);
  caller.call(12);
  expect(log).toEqual(["tick", "tick"]);
});
