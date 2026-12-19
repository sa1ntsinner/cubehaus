import { createExternalGuard } from "@cubehaus/timer";
import { describe, expect, it } from "vitest";
import { decodeWav, encodeWav } from "./recording";
import { StackmatDecoder } from "./stackmat-decoder";
import {
  encodeStackmatPacket,
  parseStackmatPacket,
  type StackmatGen,
} from "./stackmat-packet";
import {
  type ScheduledPacket,
  type SignalProfile,
  solveScript,
  synthesize,
} from "./stackmat-signal";
import { StackmatTracker } from "./stackmat-tracker";

/** Decodes a signal in 128-sample blocks, as an AudioWorklet delivers it. */
function decode(samples: Float32Array, sampleRate: number) {
  const decoder = new StackmatDecoder(sampleRate);
  const tracker = new StackmatTracker();
  const guard = createExternalGuard();
  const packets = [];
  const results: number[] = [];
  for (let i = 0; i < samples.length; i += 128) {
    const block = samples.subarray(i, i + 128);
    const at = ((i + block.length) / sampleRate) * 1000;
    for (const packet of decoder.push(block)) {
      packets.push(packet);
      for (const event of tracker.packet(
        packet,
        (packet.sample / sampleRate) * 1000,
      )) {
        const kept = guard.accept(event);
        if (kept?.type === "stopped") results.push(kept.timeMs);
      }
    }
    for (const event of tracker.tick(at)) guard.accept(event);
  }
  return { packets, results, health: decoder.health };
}

function solve(
  gen: StackmatGen,
  solveMs: number,
  profile: SignalProfile,
  options: Partial<Parameters<typeof solveScript>[0]> = {},
) {
  const script = solveScript({ gen, solveMs, ...options });
  return decode(
    synthesize(script.packets, script.seconds, profile),
    profile.sampleRate,
  );
}

describe("Stackmat packets", () => {
  it("encodes 1:08.169 with the checksum 'Y' and reads it back", () => {
    const bytes = encodeStackmatPacket({ status: " ", gen: 4, timeMs: 68_169 });
    expect(String.fromCharCode(...bytes)).toBe(" 108169Y\n\r");
    expect(parseStackmatPacket(bytes)).toEqual({
      status: " ",
      gen: 4,
      timeMs: 68_169,
    });
    const gen3 = encodeStackmatPacket({ status: "S", gen: 3, timeMs: 9_870 });
    expect(gen3).toHaveLength(9);
    expect(parseStackmatPacket(gen3)?.timeMs).toBe(9_870);
  });

  it("refuses a wrong checksum, a bad status, a non-digit and seconds past 59", () => {
    const good = encodeStackmatPacket({ status: "I", gen: 4, timeMs: 1234 });
    const change = (i: number, v: number) =>
      good.map((b, j) => (j === i ? v : b));
    expect(parseStackmatPacket(change(7, (good[7] ?? 0) + 1))).toBeNull();
    expect(parseStackmatPacket(change(0, "X".charCodeAt(0)))).toBeNull();
    expect(parseStackmatPacket(change(3, ":".charCodeAt(0)))).toBeNull();
    const sixty = encodeStackmatPacket({ status: "I", gen: 3, timeMs: 0 });
    sixty[2] = 48 + 6;
    sixty[6] = 64 + 6;
    expect(parseStackmatPacket(sixty)).toBeNull();
  });
});

describe("the Stackmat decoder on synthetic sound", () => {
  const cases: [StackmatGen, number, boolean, number][] = [];
  for (const gen of [3, 4] as const)
    for (const rate of [44_100, 48_000])
      for (const inverted of [false, true])
        for (const level of [0.02, 0.3, 0.95])
          cases.push([gen, rate, inverted, level]);

  it.each(cases)(
    "Gen %i at %i Hz, inverted %s, level %f: one result, the timer's time",
    (gen, sampleRate, inverted, amplitude) => {
      const solveMs = 12_345;
      const { results, health } = solve(gen, solveMs, {
        sampleRate,
        inverted,
        amplitude,
        highpassHz: 25,
        noise: amplitude * 0.05,
        hum: { amplitude: amplitude * 0.05, hz: 50 },
        seed: sampleRate + amplitude * 100,
      });
      expect(results).toEqual([gen === 3 ? 12_340 : solveMs]);
      expect(health.polarity).toBe(inverted ? "inverted" : "normal");
      expect(health.failures).toBeLessThanOrEqual(1);
    },
  );

  it.each([8_000, 16_000, 22_050, 96_000])(
    "reads both generations at %i Hz, either polarity",
    (sampleRate) => {
      for (const gen of [3, 4] as const)
        for (const inverted of [false, true]) {
          const { results } = solve(gen, 9_876, {
            sampleRate,
            inverted,
            amplitude: 0.4,
            highpassHz: 25,
            noise: 0.01,
            seed: sampleRate + gen,
          });
          expect(results).toEqual([gen === 3 ? 9_870 : 9_876]);
        }
    },
  );

  it("records nothing when the memory button recalls an old time, nor on a spurious ready", () => {
    const first = solveScript({ gen: 4, solveMs: 4_000, hold: 0.8, tail: 0 });
    // Hold the stop, go quiet for 2 s (memory button), then send an older time as
    // stopped, a lone spurious `A` at zero, and zeros again: no second result.
    const end = first.seconds;
    const recall: ScheduledPacket[] = [];
    for (let t = end + 2; t < end + 3; t += 0.112)
      recall.push({ at: t, status: "S", timeMs: 3_210, gen: 4 });
    recall.push({ at: end + 3.1, status: "I", timeMs: 0, gen: 4 });
    recall.push({ at: end + 3.212, status: "A", timeMs: 0, gen: 4 });
    for (let t = end + 3.324; t < end + 4; t += 0.112)
      recall.push({ at: t, status: "I", timeMs: 0, gen: 4 });
    const { results } = decode(
      synthesize([...first.packets, ...recall], end + 4.1, {
        sampleRate: 44_100,
        highpassHz: 20,
        noise: 0.005,
      }),
      44_100,
    );
    expect(results).toEqual([4_000]);
  });

  it("survives a clock 3 % off either way and a strong AC coupling", () => {
    for (const baudError of [-0.03, 0.03]) {
      const { results } = solve(4, 8_000, {
        sampleRate: 48_000,
        baudError,
        highpassHz: 120,
        noise: 0.01,
      });
      expect(results).toEqual([8_000]);
    }
  });

  it("follows a polarity flip and a level drop mid-solve", () => {
    const { results, health } = solve(4, 6_000, {
      sampleRate: 44_100,
      flipAt: 2.0,
      gainStep: { at: 3.0, gain: 0.15 },
      amplitude: 0.6,
      highpassHz: 30,
      noise: 0.004,
    });
    expect(results).toEqual([6_000]);
    expect(health.polarity).toBe("inverted");
  });

  it("keeps the result through lost packets while running", () => {
    const { results } = solve(
      4,
      5_000,
      { sampleRate: 48_000, highpassHz: 20, noise: 0.01 },
      { drop: [20, 21, 22, 30] },
    );
    expect(results).toEqual([5_000]);
  });

  it("records nothing when the cable is pulled mid-solve and plugged back after the stop", () => {
    const script = solveScript({ gen: 4, solveMs: 7_000 });
    const pulled = script.packets.filter(
      (p) => p.at < script.startAt + 2 || p.at > script.startAt + 7.2,
    );
    const { results } = decode(
      synthesize(pulled, script.seconds, {
        sampleRate: 48_000,
        highpassHz: 20,
      }),
      48_000,
    );
    expect(results).toEqual([]);
  });

  it("drops a packet whose bit error the checksum catches, and never shows a wrong time", () => {
    const script = solveScript({ gen: 4, solveMs: 4_000 });
    const packets: ScheduledPacket[] = script.packets.map((p, i) =>
      i % 5 === 0 ? { ...p, corrupt: [3, 0] } : p,
    );
    const {
      results,
      packets: decoded,
      health,
    } = decode(
      synthesize(packets, script.seconds, {
        sampleRate: 48_000,
        highpassHz: 20,
      }),
      48_000,
    );
    expect(results).toEqual([4_000]);
    expect(health.failures).toBeGreaterThan(5);
    expect(decoded.every((p) => p.timeMs <= 4_000)).toBe(true);
  });

  it("reads timers that never say running (constant I) and that only say I and space", () => {
    for (const headers of ["constant", "plain"] as const)
      expect(
        solve(4, 3_210, { sampleRate: 48_000, highpassHz: 20 }, { headers })
          .results,
      ).toEqual([3_210]);
  });

  it("takes nothing from noise alone or from silence", () => {
    const noise = synthesize([], 2, {
      sampleRate: 48_000,
      noise: 0.2,
      seed: 9,
    });
    expect(decode(noise, 48_000).packets).toEqual([]);
    expect(decode(new Float32Array(48_000), 48_000).packets).toEqual([]);
  });

  it("decodes the same signal after a round trip through a WAV recording", () => {
    const script = solveScript({ gen: 4, solveMs: 2_500 });
    const samples = synthesize(script.packets, script.seconds, {
      sampleRate: 44_100,
      amplitude: 0.4,
      highpassHz: 20,
    });
    const wav = decodeWav(encodeWav(samples, 44_100));
    expect(wav.sampleRate).toBe(44_100);
    expect(decode(wav.samples, wav.sampleRate).results).toEqual([2_500]);
  });
});

describe("Stackmat continuity", () => {
  it.each([3, 4] as const)(
    "Gen %i discards a backwards run until a real reset",
    (gen) => {
      const times = [
        0, 0, 0, 110, 220, 330, 110, 220, 330, 440, 440, 440, 0, 0, 110, 220,
        310, 310, 310, 310,
      ];
      const packets = times.map((timeMs, i) => ({
        at: 0.05 + i * 0.112,
        status: "I" as const,
        timeMs,
        gen,
      }));
      const { results } = decode(
        synthesize(packets, 3, { sampleRate: 48000 }),
        48000,
      );
      expect(results).toEqual([310]);
    },
  );

  it("cancels the live clock immediately if non-zero digits go backwards", () => {
    const tracker = new StackmatTracker();
    const guard = createExternalGuard();
    const feed = (timeMs: number, at: number) =>
      tracker
        .packet({ gen: 4, status: "I", timeMs }, at)
        .map((event) => guard.accept(event));
    feed(0, 0);
    feed(112, 112);
    expect(guard.phase).toBe("running");
    expect(feed(90, 224)).toEqual([{ type: "disconnected", at: 224 }]);
    expect(guard.phase).toBe("unarmed");
    expect(feed(202, 336)).toEqual([]);
    expect(feed(0, 448)).toEqual([{ type: "reset", at: 448 }]);
    expect(guard.phase).toBe("armed");
  });

  it("does not deliver stops from before a sleep, even without ticks in the gap", () => {
    const tracker = new StackmatTracker();
    const guard = createExternalGuard();
    let at = 0;
    const feed = (timeMs: number) => {
      at += 112;
      return tracker
        .packet({ gen: 4, status: "I", timeMs }, at)
        .map((event) => guard.accept(event))
        .filter(Boolean);
    };
    for (let cycle = 0; cycle < 20; cycle++) {
      feed(0);
      feed(112);
      at += 60000;
      expect(feed(2370)).toEqual([{ type: "disconnected", at }]);
      for (const value of [2370, 2370, 2370, 2482, 2482, 2482])
        expect(feed(value)).toEqual([]);
      feed(0);
      feed(112);
      feed(224);
      feed(224);
      expect(feed(224)).toEqual([{ type: "stopped", timeMs: 224, at }]);
      expect(feed(224)).toEqual([]);
    }
  });
});
