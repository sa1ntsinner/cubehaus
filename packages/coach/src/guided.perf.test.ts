import { isSolved, solveCross } from "@cubehaus/cube";
import { randomTurns } from "@cubehaus/cube/plan";
import { expect, it } from "vitest";
import { seededRandom } from "./fixture";
import {
  applyTyped,
  beginGuided,
  type GuidedState,
  prepareCoach,
  proposeNext,
} from "./index";

it("keeps every prepared next-step call below 50 ms", async () => {
  const ready = performance.now();
  await prepareCoach();
  const readyMs = performance.now() - ready;
  const times: number[] = [];
  const peakCpu: Record<string, number> = {};
  let slowest = "";
  const context = {
    colours: ["D", "U", "F", "B", "R", "L"],
    holding: "UF",
    oneLook: ["zbll", "coll"],
  } as const;
  const measure = async (state: GuidedState) => {
    const cpu = process.threadCpuUsage();
    const start = performance.now();
    const items = await proposeNext(state, context);
    const elapsed = performance.now() - start;
    const { user, system } = process.threadCpuUsage(cpu);
    const step = items[0]?.step ?? "none";
    peakCpu[step] = Math.max(peakCpu[step] ?? 0, (user + system) / 1000);
    if (elapsed > Math.max(...times)) slowest = step;
    times.push(elapsed);
    return items;
  };
  const last = applyTyped(beginGuided("R U2 R' U' R U' R'"), "y");
  await measure(last);
  const rng = seededRandom(211);
  let hard = "";
  for (let i = 0; i < 10000; i++) {
    const word = randomTurns(22, rng).join(" ");
    if (solveCross(word, "D").length === 8) {
      hard = word;
      break;
    }
  }
  expect(hard).toBeTruthy();
  for (let i = 0; i < 50; i++) {
    let state = beginGuided(i === 0 ? hard : randomTurns(22, rng).join(" "));
    for (let n = 0; n < 8 && !isSolved(state.cube); n++) {
      const items = await measure(state);
      const next = items[Math.floor(rng() * items.length)];
      if (!next) throw Error(state.scramble);
      state = next.after;
    }
    expect(isSolved(state.cube)).toBe(true);
  }
  const first = times[0];
  times.sort((a, b) => a - b);
  console.log({
    readyMs,
    first,
    calls: times.length,
    median: times[Math.floor(times.length / 2)],
    p95: times[Math.ceil(times.length * 0.95) - 1],
    max: times.at(-1),
    slowest,
    peakCpu,
  });
  expect(times.at(-1)).toBeLessThan(50);
});
