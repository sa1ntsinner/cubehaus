// Writes src/base-stamp.ts, the mark of the algorithm base and the engine that the stored
// records were made with. From packages/coach: pnpm stamp
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import {
  handSet,
  type LibrarySet,
  loadBase,
  pairSets,
  type Style,
} from "@cubehaus/algs/base";
import { stepSeconds } from "@cubehaus/algs/steps";
import { isSolved } from "@cubehaus/cube";
import { randomTurns } from "@cubehaus/cube/plan";
import { analyseSolve } from "../src/analysis.ts";
import { fullTrace, seededRandom } from "../src/fixture.ts";
import { beginGuided, proposeNext } from "../src/guided.ts";

const STYLES = ["fast", "oh-left", "oh-right"] as const;
const SETS: LibrarySet[] = [
  ...Object.values(pairSets),
  ...STYLES.flatMap((style) => [handSet("oll", style), handSet("pll", style)]),
];

/** Solves played with the base's own suggestions, in different grips and hands. */
async function solves() {
  const random = seededRandom(20261222);
  const requests = [];
  for (let i = 0; i < 9; i++) {
    const scramble = randomTurns(22, random).join(" ");
    const style: Style = STYLES[i % 3] ?? "fast";
    const colours = [(["D", "U", "F"] as const)[i % 3] ?? "D"];
    const context = { holding: "DF", colours, style };
    let state = beginGuided(scramble);
    while (!isSolved(state.cube)) {
      const items = await proposeNext(state, context);
      const pick = items[Math.floor(random() * items.length)];
      if (!pick) break;
      state = pick.after;
    }
    requests.push({ ...context, scramble, solution: null });
    requests.push({ ...context, scramble, solution: state.moves.join(" ") });
  }
  return requests;
}

export async function stampOf() {
  const hash = createHash("sha256");
  for (const set of SETS) {
    hash.update(
      readFileSync(
        new URL(`../../algs/src/data/base/${set}.json`, import.meta.url),
      ),
    );
    // The time model, over every writing the base prefers.
    for (const { preferred } of (await loadBase(set)).cases)
      for (const style of STYLES)
        hash.update(`${stepSeconds(preferred, set, style).seconds} `);
  }
  for (const source of [fullTrace(), ...(await solves())]) {
    const { version: _, base: __, ...record } = await analyseSolve(source);
    hash.update(JSON.stringify(record));
  }
  return hash.digest("hex").slice(0, 16);
}

if (process.argv[1]?.endsWith("/scripts/stamp.ts"))
  writeFileSync(
    new URL("../src/base-stamp.ts", import.meta.url),
    `// Written by scripts/stamp.ts. Do not edit.\nexport const BASE_STAMP = "${await stampOf()}";\n`,
  );
