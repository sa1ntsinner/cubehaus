import { performance } from "node:perf_hooks";
import { cubeState } from "@cubehaus/cube";
import { SLOTS } from "@cubehaus/cube/pieces";
import { allLastLayers, fullKey } from "@cubehaus/scramble/last-layer-state";
import { loadBase, loadPairs, pairFaces, pairSets } from "../src/base";
import { inverse, turns } from "../src/pair-state";

const t = performance.now();
const pairs = await loadPairs();
console.log("loadPairs ms", performance.now() - t);
const data = await loadBase("f2l");
const states = data.cases.map((c) => cubeState(3, inverse(c.preferred)));
function measure(name: string, n: number, run: (i: number) => number) {
  let sum = 0;
  for (let i = 0; i < states.length; i++) sum += run(i);
  const t = performance.now();
  for (let i = 0; i < n; i++) sum += run(i % states.length);
  console.log(name, n, ((performance.now() - t) * 1000) / n, "us mean", sum);
}
const ids = data.cases.map((c) => c.id);
measure(
  "id",
  1000000,
  (i) => data.byId(ids[i] as string)?.families.length ?? 0,
);
measure(
  "options",
  10000,
  (i) => pairs.options("FR", states[i] as ReturnType<typeof cubeState>).length,
);
measure(
  "rankPairs",
  10000,
  (i) => pairs.rankPairs(states[i] as ReturnType<typeof cubeState>).length,
);
for (const slot of SLOTS) {
  const data = await loadBase(pairSets[slot]);
  let faster = 0,
    shorter = 0,
    total = 0;
  for (const c of data.byTag("basic")) {
    for (const u of turns) {
      const state = cubeState(3, `${inverse(c.preferred)} ${u}`);
      const faces = pairFaces(state, slot);
      const strict = pairs.forPair(slot, faces);
      for (let mask = 0; mask < 16; mask++) {
        const open = SLOTS.filter((_s, i) => mask & (1 << i));
        if (open.includes(slot)) continue;
        const all = pairs.forPair(slot, faces, open);
        if ((all[0]?.cost ?? 0) < (strict[0]?.cost ?? 0)) faster++;
        const min = (list: typeof all) =>
          Math.min(...list.map((o) => o.reasons.stm));
        if (min(all) < min(strict)) shorter++;
        total++;
      }
    }
  }
  console.log(slot, { total, faster, shorter });
}
const eo = allLastLayers().filter((s) => s.eo.every((x) => !x));
console.log(
  "EO states and classes incl solved",
  eo.length,
  new Set(eo.map(fullKey)).size,
);
