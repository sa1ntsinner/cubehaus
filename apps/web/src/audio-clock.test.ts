import { describe, expect, it } from "vitest";
import { type ClockedAudio, heardAt } from "./audio-clock";

const audio = (
  currentTime: number,
  stamp?: AudioTimestamp,
  latency: Partial<ClockedAudio> = {},
): ClockedAudio => ({
  currentTime,
  ...latency,
  ...(stamp && { getOutputTimestamp: () => stamp }),
});

describe("the audio clock against the page's", () => {
  it("goes by the browser's stamp: the frame heard then, and the time since", () => {
    const heard = audio(3.5, { contextTime: 3.4, performanceTime: 8000 });
    expect(heardAt(heard, 8100, 8100)).toBeCloseTo(3.5, 9);
    expect(heardAt(heard, 16_000, 8100)).toBeCloseTo(11.4, 9);
  });

  it("believes a stamp that says when the last buffer will play", () => {
    // 4,096 frames at 48 kHz ahead of the page.
    const heard = audio(
      3.5,
      { contextTime: 3.5, performanceTime: 8085 },
      { baseLatency: 0.003 },
    );
    expect(heardAt(heard, 8000, 8000)).toBeCloseTo(3.415, 9);
  });

  it("does not believe a stamp from the future", () => {
    // Read from WebKit on Linux: the page is at 3526 ms and the stamp says 7000.
    const heard = audio(
      3.48,
      { contextTime: 3.477, performanceTime: 7000 },
      { outputLatency: 0, baseLatency: 0.003 },
    );
    expect(heardAt(heard, 3526, 3526)).toBeCloseTo(3.477, 9);
    // The call at 8 seconds, placed four seconds ahead.
    expect(heardAt(heard, 7526, 3526)).toBeCloseTo(7.477, 9);
  });

  it("does not believe it in the context's first moments either", () => {
    // Ahead by the context's age, 0.14 s, which is less than a buffer may be.
    const young = audio(
      0.14,
      { contextTime: 0.137, performanceTime: 1137 },
      { baseLatency: 0.003 },
    );
    expect(heardAt(young, 1000, 1000)).toBeCloseTo(0.137, 9);
  });

  it("without a stamp, takes what plays now less the way to the speaker", () => {
    expect(heardAt(audio(2), 1500, 1000)).toBeCloseTo(2.5, 9);
    const slow = audio(2, undefined, { outputLatency: 0.2, baseLatency: 0.01 });
    expect(heardAt(slow, 1000, 1000)).toBeCloseTo(1.8, 9);
    // Before the first sound is out, the stamp is all zeros.
    const fresh = audio(0.1, { contextTime: 0, performanceTime: 0 });
    expect(heardAt(fresh, 1000, 1000)).toBeCloseTo(0.1, 9);
  });
});
