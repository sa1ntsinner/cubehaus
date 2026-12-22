import { isSolved } from "@cubehaus/cube";
import { randomTurns } from "@cubehaus/cube/plan";
import { expect, it } from "vitest";
import { fullTrace, seededRandom } from "./fixture";
import { analyseSolve, beginGuided, prepareCoach, proposeNext } from "./index";

it("analyses a full smart solve within 30 ms with loaded tables", async () => {
  const startUp = performance.now();
  await prepareCoach();
  const readyMs = performance.now() - startUp;
  const times: number[] = [];
  for (let i = 0; i < 30; i++) {
    const trace = fullTrace();
    const start = performance.now();
    const result = await analyseSolve(trace);
    times.push(performance.now() - start);
    expect(result.steps).toHaveLength(8);
  }
  const first = times[0];
  times.sort((a, b) => a - b);
  console.log({
    readyMs,
    first,
    median: ((times[14] ?? 0) + (times[15] ?? 0)) / 2,
    p95: times[28],
    max: times[29],
  });
  expect(times[28]).toBeLessThan(30);
});

it("reviews a typed solve within 50 ms of processor time at the median", async () => {
  await prepareCoach();
  const random = seededRandom(77);
  const times: number[] = [];
  for (let i = 0; i < 40; i++) {
    const context = {
      holding: "DF",
      colours: [(["U", "D", "F"] as const)[i % 3] ?? "U"],
      style: i % 4 === 3 ? ("oh-left" as const) : ("fast" as const),
    };
    const scramble = randomTurns(22, random).join(" ");
    let state = beginGuided(scramble);
    while (!isSolved(state.cube)) {
      const items = await proposeNext(state, context);
      const pick = items[Math.floor(random() * items.length)];
      if (!pick) break;
      state = pick.after;
    }
    // Every solve is new, so nothing it asks for has been worked out for the one before.
    const start = process.threadCpuUsage();
    await analyseSolve({
      ...context,
      scramble,
      solution: state.moves.join(" "),
    });
    const { user, system } = process.threadCpuUsage(start);
    times.push((user + system) / 1000);
  }
  const first = times[0];
  times.sort((a, b) => a - b);
  console.log({ first, median: times[20], p95: times[37], max: times[39] });
  expect(times[20]).toBeLessThan(50);
});
