import { cubeState } from "@cubehaus/cube";
import {
  aufFrom,
  caseOfBig,
  centreCases,
  closed,
  invert,
  seen,
  sizeOf,
  wca,
} from "./big";
import type { BigSetId } from "./big-picture";
import BIG from "./candidates/big.json";
import { type Metrics, metricsOf } from "./metrics";
import { rankedList } from "./rank";

/**
 * Builds a big-cube set's shipped data from its candidates (candidates/big.json: the
 * algorithms cubers use, the most used first, and for the centres our own search in Rw
 * and U after them). Each algorithm goes to the case its inverse makes (big.ts), so a
 * wrong name in a source cannot put it under another case; it is then played forward from
 * the case as drawn. Test and build time only.
 */
export type BigCase = {
  id: string;
  label: string;
  group: string;
  /** The established angle of the picture (big-picture.ts). */
  state: string;
  algs: { setup?: string; moves: string; auf: number; metrics: Metrics }[];
  recognise: null;
  subsets: string[];
  scrambles: string[];
};
export type BuiltBig = {
  set: BigSetId;
  candidates: number;
  rejected: { label: string; alg: string; reason: string }[];
  cases: BigCase[];
};

/** At most this many algorithms a case, and this many drill scrambles. */
export const BIG_ALGS = 6;
export const BIG_SCRAMBLES = 4;

type Named = { name: string; group: string; algs: string[] };
const U_TURN = /^U[2']?$/;
const Y_TURN = /^y[2']?$/;

/**
 * The algorithm as shown, without what the picture's U turn already says: no U or y turn
 * in front (and so no y turn after it that only undid the first), no U turn at the end of
 * one that needs none. `whole` is the same with the whole-cube turn after it that leaves
 * the cube as it was held, where the algorithm is written without one (big.ts, `closed`):
 * what is played to read its case.
 */
function plain(
  set: BigSetId,
  alg: string,
): { shown: string; whole: string } | null {
  const turns = alg.split(" ");
  const led = Y_TURN.test(turns[0] ?? "");
  while (
    turns.length &&
    (U_TURN.test(turns[0] as string) || Y_TURN.test(turns[0] as string))
  )
    turns.shift();
  if (led)
    while (turns.length && Y_TURN.test(turns[turns.length - 1] as string))
      turns.pop();
  if (!turns.some((turn) => /^[xyz]/.test(turn)))
    while (turns.length && U_TURN.test(turns[turns.length - 1] as string))
      turns.pop();
  const shown = turns.join(" ");
  const whole = closed(set, shown);
  return whole ? { shown, whole } : null;
}

/** Two U turns in a row at a scramble's end as one. */
function joinEnd(scramble: string, last: string): string {
  if (!last) return scramble;
  const turns = scramble.split(" ");
  const quarters = (turn: string) =>
    turn === "U" ? 1 : turn === "U2" ? 2 : turn === "U'" ? 3 : -1;
  const end = quarters(turns[turns.length - 1] ?? "");
  if (end < 0) return `${scramble} ${last}`;
  const sum = (end + quarters(last)) % 4;
  turns.pop();
  if (sum > 0) turns.push(["", "U", "U2", "U'"][sum] as string);
  return turns.join(" ");
}

/** Where each face goes to in one whole-cube turn: x follows R, y follows U, z follows F. */
const ROUND: Record<string, string> = { x: "FUBD", y: "RFLB", z: "URDL" };

/**
 * The same turns with the cube held still: each whole-cube turn is left out and the turns
 * after it are named by the faces as they were held at the start. A scramble is read off
 * the screen turn by turn, and a whole-cube turn in the middle of it is easy to miss.
 */
export function held(turns: string): string {
  // The face, as first held, that each face as held now is.
  const now: Record<string, string> = {};
  for (const face of "URFDLB") now[face] = face;
  const out: string[] = [];
  for (const turn of turns.split(" ").filter(Boolean)) {
    const whole = /^([xyz])(2?)('?)$/.exec(turn);
    if (!whole) {
      const [, layer = "", face = "", rest = ""] =
        /^(\d*)([URFDLB])(.*)$/.exec(turn) ?? [];
      if (!face) throw new Error(`Cannot hold ${turn} still`);
      out.push(`${layer}${now[face]}${rest}`);
      continue;
    }
    const ring = ROUND[whole[1] as string] as string;
    for (let k = whole[2] ? 2 : whole[3] ? 3 : 1; k > 0; k--) {
      // The face at ring[i] comes to ring[i + 1].
      const was = { ...now };
      for (let i = 0; i < 4; i++)
        now[ring[(i + 1) % 4] as string] = was[ring[i] as string] as string;
    }
  }
  return out.join(" ");
}

/**
 * Drill scrambles for a case: its algorithms played backward on a solved cube with the
 * cube held still, then the same with a U turn after where the case reads the same from
 * there. Each one is read back and must show the case.
 */
function scramblesOf(set: BigSetId, key: string, algs: readonly string[]) {
  const n = sizeOf(set);
  const out: string[] = [];
  const lasts = set.endsWith("l2e") ? ["", "U2"] : ["", "U", "U2", "U'"];
  for (const last of lasts)
    for (const alg of algs) {
      const scramble = joinEnd(held(invert(alg)), last);
      if (out.includes(scramble) || out.length >= BIG_SCRAMBLES) continue;
      if (seen(set, cubeState(n, scramble))?.key === key) out.push(scramble);
    }
  return out;
}

export function buildBig(set: BigSetId): BuiltBig {
  const listed = (BIG as unknown as Record<string, Named[] | string[]>)[set];
  if (!listed) throw new Error(`No candidates for ${set}`);
  const named: Named[] =
    typeof listed[0] === "string"
      ? [{ name: "", group: "", algs: listed as string[] }]
      : (listed as Named[]);
  const rejected: BuiltBig["rejected"] = [];
  let candidates = 0;
  // Each algorithm under the case its inverse makes, in the order written.
  const found = new Map<
    string,
    { name: string; group: string; algs: { shown: string; whole: string }[] }
  >();
  for (const { name, group, algs } of named)
    for (const written of algs) {
      candidates++;
      const moves = wca(written);
      const alg = moves ? plain(set, moves) : null;
      const verdict = alg
        ? caseOfBig(set, alg.whole)
        : ({ ok: false, reason: "shows no case of the set" } as const);
      if (!alg || !verdict.ok) {
        rejected.push({
          label: name || set,
          alg: written,
          reason: verdict.ok ? "" : verdict.reason,
        });
        continue;
      }
      const at = found.get(verdict.key);
      if (at && name && at.name !== name) {
        rejected.push({
          label: name,
          alg: written,
          reason: `solves ${at.name}`,
        });
        continue;
      }
      if (at) {
        if (!at.algs.some((a) => a.shown === alg.shown)) at.algs.push(alg);
      } else found.set(verdict.key, { name, group, algs: [alg] });
    }
  // The cases in order: as named, or the centres' in the order they are counted.
  const n = sizeOf(set);
  const family = set.endsWith("l2c") ? centreCases(n) : null;
  const keys = family ? family.map((c) => c.key) : [...found.keys()];
  if (family)
    for (const [key, { algs }] of found)
      if (!keys.includes(key))
        for (const alg of algs)
          rejected.push({
            label: set,
            alg: alg.shown,
            reason: "a wrong front piece outside the right-hand column",
          });
  const short = set.endsWith("l2c") ? "L2C" : "L2E";
  const cases: BigCase[] = [];
  keys.forEach((key, index) => {
    const entry = found.get(key);
    if (!entry) return;
    // The 4×4's centres take the 5×5's lists, whose order says nothing here: shortest
    // first.
    const listed =
      set === "four-l2c"
        ? [...entry.algs].sort(
            (x, y) => x.shown.split(" ").length - y.shown.split(" ").length,
          )
        : entry.algs;
    const main = listed[0] as { shown: string; whole: string };
    const made = caseOfBig(set, main.whole);
    if (!made.ok) throw new Error(`${set}: ${main.shown} lost its case`);
    const setup = invert(main.whole);
    const algs: BigCase["algs"] = [];
    for (const { shown, whole } of listed) {
      const auf = aufFrom(set, key, setup, whole);
      if (auf < 0)
        rejected.push({
          label: entry.name || `${short} ${index + 1}`,
          alg: shown,
          reason: "does not reach the goal from the case as drawn",
        });
      else {
        const aligned = joinEnd(setup, ["", "U", "U2", "U'"][auf] as string);
        algs.push({
          moves: shown,
          auf,
          metrics: metricsOf(shown),
          ...(aligned === invert(shown) ? {} : { setup: aligned }),
        });
      }
    }
    cases.push({
      id: `${set}-${key}`,
      label: entry.name || `${short} ${index + 1}`,
      group: entry.group || (family ? String(family[index]?.wrong) : ""),
      state: made.picture,
      ...rankedList(
        set,
        `${set}-${key}`,
        algs,
        algs.slice(0, BIG_ALGS),
        BIG_ALGS,
        {
          established: algs[0]?.moves,
          // The centres' list ends with our own search in Rw and U, unmarked: an
          // algorithm there counts as public when it leads the list or has another turn.
          isPublic: (m) =>
            !set.endsWith("l2c") ||
            m === algs[0]?.moves ||
            m.split(" ").some((t) => !/^(Rw|U)[2']?$/.test(t)),
          listLeads: true,
        },
      ),
      recognise: null,
      subsets: [],
      scrambles: scramblesOf(
        set,
        key,
        listed.map((alg) => alg.whole),
      ),
    });
  });
  return { set, candidates, rejected, cases };
}

/** The data file's text: a header with the counts, then the cases. */
export function renderBig(built: BuiltBig): string {
  return [
    "// Generated by pnpm -C packages/algs score. Do not edit.",
    `// ${built.candidates} candidates, ${built.rejected.length} rejected:`,
    ...built.rejected.map((r) => `//   ${r.label}: ${r.alg} (${r.reason})`),
    'import type { TrainerCaseData } from "../types";',
    "",
    `export const ${built.set.replaceAll("-", "_").toUpperCase()}: readonly TrainerCaseData[] = ${JSON.stringify(
      built.cases,
      null,
      2,
    )};`,
    "",
  ].join("\n");
}
