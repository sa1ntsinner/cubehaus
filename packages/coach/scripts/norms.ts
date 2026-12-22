// From packages/coach, run node --import ../algs/scripts/resolve.mjs scripts/norms.ts
// > src/data/norms.json, then format it.
import { crossSeconds } from "@cubehaus/algs/cross";
import { stepSeconds } from "@cubehaus/algs/steps";
import { isSolved } from "@cubehaus/cube";
import { randomTurns } from "@cubehaus/cube/plan";
import { seededRandom } from "../src/fixture.ts";
import { beginGuided, proposeNext } from "../src/guided.ts";

const context = { holding: "UF", colours: ["D"] } as const;
const random = seededRandom(20261222);
const stages = ["cross", "pair1", "pair2", "pair3", "pair4", "oll", "pll"];
const samples = 256;
const costs = stages.map(() => 0);
const seen: number[][] = [];
while (seen.length < samples) {
  let state = beginGuided(randomTurns(22, random).join(" "));
  const times: number[] = [];
  for (const name of stages) {
    const step = name.startsWith("pair") ? "pair" : name;
    const items = (await proposeNext(state, context)).filter(
      (c) => c.step === step,
    );
    const candidates =
      step === "pair" ? items.filter((c) => c.starred) : items.slice(0, 1);
    const c = candidates[Math.floor(random() * candidates.length)];
    if (!c) break;
    times.push(
      c.step === "cross"
        ? crossSeconds(c.moves.split(" ").filter((t) => t && !/^[xyz]/.test(t)))
        : stepSeconds(
            c.moves,
            c.step === "pair" ? "f2l" : c.step === "oll" ? "oll" : "pll",
          ).seconds,
    );
    state = c.after;
  }
  if (times.length !== 7 || !isSolved(state.cube)) continue;
  times.forEach((value, i) => {
    costs[i] = (costs[i] as number) + value / samples;
  });
  seen.push(times);
}
const mean = (values: readonly number[]) =>
  values.reduce((a, b) => a + b, 0) / values.length;
const sum = (stages: readonly number[]) =>
  stages.reduce((n, i) => n + (costs[i] as number), 0);

// Turns per stage of published solves by fast solvers, two-handed (1,085 solves of 45
// people) and one-handed from 2022 on (527 of 37): cross, F2L and last layer, slices and
// wide turns as one, rotations as none. Counted in our own study of reconstructions. At
// one speed throughout, a share of the turns is that share of the time. A 2021 study
// that timed solves gives 16, 45 and 39 per cent, against 17, 44 and 39 here.
const TURNS = {
  two: { cross: 8.5, f2l: 21.7, last: 19.1 },
  one: { cross: 7.0, f2l: 24.5, last: 19.1 },
};
const round = (n: number) => Math.round(n * 10000) / 10000;
// Our time model divides F2L into its pairs, and the last layer into OLL and PLL.
const shares = Object.fromEntries(
  Object.entries(TURNS).map(([hands, { cross, f2l, last }]) => {
    const all = cross + f2l + last;
    const part = (of: number, stage: number, group: readonly number[]) =>
      ((of / all) * (costs[stage] as number)) / sum(group);
    const values = [
      cross / all,
      ...[1, 2, 3, 4].map((i) => part(f2l, i, [1, 2, 3, 4])),
      ...[5, 6].map((i) => part(last, i, [5, 6])),
    ].map(round);
    values[6] = round(1 - values.slice(0, 6).reduce((a, b) => a + b, 0));
    return [hands, Object.fromEntries(stages.map((s, i) => [s, values[i]]))];
  }),
);
// How far one solve's stage strays from its own mean by the luck of the case alone, as a
// part of that mean: the standard deviation over the model's solves.
const spread = Object.fromEntries(
  stages.map((stage, i) => {
    const middle = costs[i] as number;
    const off = seen.map((times) => ((times[i] as number) - middle) ** 2);
    return [stage, round(Math.sqrt(mean(off)) / middle)];
  }),
);
console.log(
  JSON.stringify(
    { version: 2, source: "reconstructions", shares, spread },
    null,
    2,
  ),
);
