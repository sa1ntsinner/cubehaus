import { solveScript, synthesize } from "@cubehaus/hardware";
import { afterEach, expect, test } from "vitest";
import { linkState, listenLink, startLink, stopLink } from "./link";
import { stackmatSink } from "./stackmat";

const RATE = 48_000;
const BLOCK = 480;
afterEach(stopLink);

/** An 8.00 solve heard in 10 ms blocks; `arrive` says when each one reaches the page. */
async function hear(
  arrive: (at: number) => number,
  cut: (at: number) => boolean = () => false,
) {
  const events: string[] = [];
  const stop = listenLink((event) =>
    events.push(
      event.type === "stopped" ? `stopped ${event.timeMs}` : event.type,
    ),
  );
  let sink: ReturnType<typeof stackmatSink> | undefined;
  await startLink("stackmat", async (signal) => {
    sink = stackmatSink(RATE, signal);
    return { stop() {} };
  });
  const script = solveScript({ solveMs: 8000, gen: 4 });
  const signal = synthesize(script.packets, script.seconds, {
    sampleRate: RATE,
    amplitude: 0.3,
    noise: 0.003,
  });
  for (let i = 0; i < signal.length; i += BLOCK) {
    const at = ((i + BLOCK) / RATE) * 1000;
    const block = signal.subarray(i, i + BLOCK);
    sink?.push(cut(at) ? new Float32Array(block.length) : block, arrive(at));
  }
  stop();
  return { events, sink };
}

test("a page that stalls for two seconds loses no Stackmat solve", async () => {
  const { events } = await hear((at) => (at > 5000 && at < 7000 ? 7000 : at));
  expect(events).toContain("stopped 8000");
  expect(events).not.toContain("disconnected");
});

test("a cable that is quiet for more than a second is a lost signal", async () => {
  const { events } = await hear(
    (at) => at,
    (at) => at > 4000 && at < 5500,
  );
  expect(events).toContain("disconnected");
});

test("sound that stops coming altogether is a lost signal too", async () => {
  const { events, sink } = await hear((at) => at);
  expect(events.at(-1)).not.toBe("disconnected");
  sink?.lost(20_000);
  expect(linkState().status).toBe("lost");
});

test("sound that stood still for a minute is a lost signal: two solves are never one", async () => {
  const events: string[] = [];
  const stop = listenLink((event) => events.push(event.type));
  let sink: ReturnType<typeof stackmatSink> | undefined;
  await startLink("stackmat", async (signal) => {
    sink = stackmatSink(RATE, signal);
    return { stop() {} };
  });
  const wave = (solveMs: number) => {
    const script = solveScript({ solveMs, gen: 4 });
    return synthesize(script.packets, script.seconds, {
      sampleRate: RATE,
      amplitude: 0.3,
      noise: 0.003,
    });
  };
  let at = 0;
  const feed = (signal: Float32Array, from: number, to: number) => {
    const end = Math.min(signal.length, to * RATE);
    for (let i = from * RATE; i + BLOCK <= end; i += BLOCK) {
      at += 10;
      sink?.push(signal.subarray(i, i + BLOCK), at);
    }
  };
  feed(wave(8000), 0, 5);
  expect(events.at(-1)).toBe("running");
  at += 60_000;
  // The next solve is under way, past the last digits heard of the first.
  feed(wave(15_000), 12, 99);
  stop();
  expect(events).toContain("disconnected");
  expect(events).not.toContain("stopped");
});
