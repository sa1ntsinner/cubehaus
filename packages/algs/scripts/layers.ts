import { writeFileSync } from "node:fs";
import { f2lOf, groupOf } from "@cubehaus/scramble/f2l";
import { lastLayerOf } from "@cubehaus/scramble/last-layer";
import {
  allLastLayers,
  fullKey,
  solvedLastLayer,
} from "@cubehaus/scramble/last-layer-state";
import { LAST_SLOT_KEYS } from "@cubehaus/scramble/last-slot";
import type { KPattern } from "cubing/kpuzzle";
import type { Entry } from "../src/catalog";
import { exactSearch } from "../src/exact-search";
import { storedFamilyId } from "../src/family";
import { fullOf } from "../src/last-slot";
import { counts, inserts, type LayerSet, projection } from "../src/layer-key";
import { loadTrainerSet } from "../src/load-set";
import { inverse } from "../src/pair-state";
import {
  fillCorners,
  goalCornerStates,
  searchFrom,
  tables,
} from "../src/search";
import { measure } from "../src/variant";
import { kpuzzle, patternOf } from "../src/verify";

const puzzle = await kpuzzle();
const solved = puzzle.defaultPattern();
const identity = fullKey(solvedLastLayer());
const flips = ["0000", "0011", "0101", "0110", "1001", "1010", "1100", "1111"];
const twists = ["0000", ...LAST_SLOT_KEYS];
async function enumerate(set: LayerSet) {
  const rows = new Map<string, KPattern>();
  function add(p: KPattern) {
    const key = projection(set, p);
    if (!key) throw Error(set);
    if (!rows.has(key)) rows.set(key, p);
  }
  if (set === "zbll") {
    for (const top of allLastLayers())
      if (!top.eo.some(Boolean) && fullKey(top) !== identity)
        add(patternOf(puzzle, top));
  } else {
    const words =
      set === "zbls"
        ? (await loadTrainerSet("f2l")).map((c) => c.algs[0]?.moves as string)
        : set === "vhls"
          ? inserts
          : [inserts[0]];
    for (const word of words)
      for (const eo of set === "wv" ? ["0000"] : flips)
        for (const co of set === "wv" || set === "vls" ? twists : ["0000"]) {
          const top = {
            ...solvedLastLayer(),
            eo: [...eo].map(Number),
            co: [...co].map(Number),
          };
          add(patternOf(puzzle, top).applyAlg(inverse(word)));
        }
  }
  if (rows.size !== counts[set]) throw Error(`${set} ${rows.size}`);
  return rows;
}

const start = performance.now();
const oriented = tables(puzzle, "oriented");
console.log("oriented tables ms", performance.now() - start);
function relaxed() {
  const goals = goalCornerStates("oriented").flatMap((g) =>
    twists.map((co) => ({
      ...g,
      corners: {
        ...g.corners,
        orientation: [...co].map(Number).concat(0, 0, 0, 0),
      },
    })),
  );
  return { ...oriented, corner: fillCorners(goals, oriented.moves) };
}
let loose: ReturnType<typeof relaxed> | undefined;
for (const set of Object.keys(counts) as LayerSet[]) {
  const rows = await enumerate(set);
  const init = performance.now();
  const edgesOnly = set === "vhls" || set === "zbls";
  if (edgesOnly) loose ??= relaxed();
  const t = edgesOnly && loose ? loose : oriented;
  const exact = set === "zbll" ? exactSearch(puzzle) : undefined;
  console.log(set, "tables ms", performance.now() - init);
  const cases: Entry[] = [];
  const pending = new Map(rows);
  function record(key: string, p: KPattern, words: string[]) {
    const families: Entry["families"] = [];
    const profile = set === "zbll" ? "pll" : "ls-right";
    for (const moves of words) {
      const end = lastLayerOf(p.applyAlg(moves));
      if (
        end.eo.some(Boolean) ||
        ((set === "wv" || set === "vls") && end.co.some(Boolean)) ||
        (set === "zbll" && fullKey(end) !== identity) ||
        projection(set, solved.applyAlg(inverse(moves))) !== key
      )
        throw Error(`${set} ${key} ${moves}`);
      const id = storedFamilyId(moves);
      let family = families.find((f) => f.id === id);
      if (!family) {
        family = { id, variants: [] };
        families.push(family);
      }
      family.variants.push(measure(profile, moves, 0, "search"));
    }
    for (const f of families) f.variants.sort((a, b) => a.seconds - b.seconds);
    families.sort(
      (a, b) =>
        (a.variants[0]?.seconds ?? Infinity) -
        (b.variants[0]?.seconds ?? Infinity),
    );
    cases.push({
      id: `${set}-${key}`,
      key,
      state: key,
      label: key,
      recognise: null,
      tags: [set],
      families,
      preferred: families[0]?.variants[0]?.moves ?? "",
    });
    pending.delete(key);
  }
  const began = performance.now();
  for (
    let cap = set === "vhls" ? 10 : 12;
    pending.size && cap <= 18;
    cap += 2
  ) {
    const list = [...pending];
    // Include each piece-placement group and each orientation weight.
    // Spread the remaining samples along the enumeration within each group.
    const groups = new Map<string, typeof list>();
    for (const entry of list) {
      const [key, p] = entry;
      const { corners, edges } = fullOf(p);
      const flips = edges.orientation.filter(Boolean).length;
      const twisted = corners.orientation.slice(0, 4).filter(Boolean).length;
      const group =
        set === "vhls"
          ? [key[0], flips]
          : set === "zbls"
            ? [groupOf(f2lOf(p)), flips]
            : [twisted, flips];
      const stratum = group.join("-");
      const bucket = groups.get(stratum) ?? [];
      bucket.push(entry);
      groups.set(stratum, bucket);
    }
    const pilot = [...groups.values()].flatMap((bucket) =>
      bucket.filter(
        (_, i) =>
          i % Math.ceil(bucket.length / Math.ceil(12 / groups.size)) === 0,
      ),
    );
    const run = (batch: typeof list) => {
      const a = performance.now();
      let hits = 0;
      for (const [key, p] of batch) {
        const words = exact
          ? exact.search(fullOf(p), cap)
          : searchFrom(t, fullOf(p), {
              maxDepth: cap,
              extra: 0,
              limit: 3,
              startU: true,
            });
        if (words.length) {
          record(key, p, words);
          hits++;
        }
      }
      const ms = performance.now() - a;
      console.log(
        set,
        cap,
        batch === pilot ? "pilot" : "rest",
        batch.length,
        hits,
        Math.round(ms),
        "ms",
        process.resourceUsage().maxRSS,
        "KiB",
      );
      return ms;
    };
    const sampleTime = run(pilot);
    const estimate = (sampleTime * (list.length - pilot.length)) / pilot.length;
    if (estimate + performance.now() - began > 7200000) break;
    run(list.filter((x) => !pilot.includes(x)));
  }
  for (const [key, p] of pending) record(key, p, []);
  cases.sort((a, b) => a.key.localeCompare(b.key));
  writeFileSync(
    new URL(`../src/data/base/${set}.json`, import.meta.url),
    `${JSON.stringify({
      set,
      expected: counts[set],
      puzzle: 3,
      stage: set === "zbll" ? "last-layer" : "last-slot",
      name: set.toUpperCase(),
      goal:
        set === "zbll"
          ? "solved up to U"
          : set === "vhls" || set === "zbls"
            ? "F2L and edges oriented"
            : "F2L and top oriented",
      enumeration: "layer-key",
      verified: new Date().toISOString().slice(0, 10),
      cases,
    })}\n`,
  );
}
