import { type TrainerCaseData, trainerSet } from "@cubehaus/algs";
import {
  canonical,
  loadBase,
  pairFaces,
  pairSets,
  readLastLayer,
} from "@cubehaus/algs/base";
import { cubeState, inverseMove, type Part, type Split } from "@cubehaus/cube";
import { HOLDINGS, holdingFaces } from "@cubehaus/cube/holding";
import { type Slot, slotsSolved } from "@cubehaus/cube/pieces";
import { cutTrace } from "./face-turns";
import { outerTurns, rotateTo } from "./grip";
import { chooseWriting, type KnownStep } from "./reading";
import {
  asHeld,
  doubled,
  type SensorTurns,
  type sliceCandidates,
} from "./slices";

const writings = (row: TrainerCaseData) =>
  row.algs.flatMap((a) => [a.moves, ...(a.aliases ?? [])]);
const pairs = new Map<Slot, Map<string, TrainerCaseData>>();
function pairCase(part: Part, slot: Slot) {
  let index = pairs.get(slot);
  if (!index) {
    index = new Map();
    for (const row of trainerSet(pairSets[slot])) {
      const word = row.algs[0]?.moves;
      if (!word) continue;
      const setup = outerTurns(word.split(" "))
        .reverse()
        .map(inverseMove)
        .join(" ");
      index.set(canonical(pairFaces(cubeState(3, setup), slot)).key, row);
    }
    pairs.set(slot, index);
  }
  return index.get(canonical(pairFaces(part.start, slot)).key);
}

function algorithms(part: Part) {
  const { step, start } = part;
  if (step === "pair") {
    return part.slots.flatMap((slot) => {
      const row = pairCase(part, slot);
      return row ? writings(row) : [];
    });
  }
  if (step !== "oll" && step !== "pll") return [];
  const layer = readLastLayer(start);
  if (!layer) return [];
  const row = trainerSet(step).find((c) => c.id === layer[step]);
  const coll =
    step === "oll" && trainerSet("coll").find((c) => c.id === layer.coll);
  return [...(row ? writings(row) : []), ...(coll ? writings(coll) : [])];
}

// A provisional pass on the unmodified stickers supplies case boundaries.
// The analysis can reuse it if the reading has not changed.
export type CaseContext = {
  split: Split | null;
  pairs?: Map<number, string[]>;
};
export function preview(raw: SensorTurns): CaseContext {
  if (!raw.scramble || raw.moves.length > 240) return { split: null };
  const { split, ends } = cutTrace(raw.scramble, raw);
  const parts = split?.parts.map((part, i) => ({
    ...part,
    from: ends[i - 1] ?? 0,
    to: ends[i] as number,
  }));
  return { split: split && parts ? { ...split, parts } : null };
}

// The worker also knows free-slot insertions absent from the trainer lists.
// Only variants that preserve every previously solved slot are eligible.
export async function fullContext(raw: SensorTurns): Promise<CaseContext> {
  const { split } = preview(raw);
  const pairs = new Map<number, string[]>();
  for (const part of split?.parts ?? []) {
    if (part.step !== "pair") continue;
    const done = slotsSolved(part.start);
    const words: string[] = [];
    for (const slot of part.slots) {
      const db = await loadBase(pairSets[slot]);
      const row = db.byKey(canonical(pairFaces(part.start, slot)).key);
      if (!row) continue;
      for (const family of row.families)
        for (const variant of family.variants) {
          if (variant.retired || variant.requires.some((s) => done.includes(s)))
            continue;
          words.push(variant.moves);
          for (const alias of variant.aliases ?? []) words.push(alias.moves);
        }
    }
    if (words.length) pairs.set(part.from, words);
  }
  return { split, pairs };
}

/** `U U y' ...` as the `U2` it is, so that both ways of writing it read alike. */
const joined = (algorithm: string) =>
  algorithm.replace(/(^| )([URFDLB])('?) \2\3(?= |$)/g, "$1$22");

/** A turn of the top before an algorithm: `U` before `U R ...` makes one `U2`. */
const adjusted = (turn: string, algorithm: string) =>
  turn !== "U2" && algorithm.startsWith(`${turn} `)
    ? `U2${algorithm.slice(turn.length)}`
    : `${turn} ${algorithm}`;

export function caseReadings(
  raw: SensorTurns,
  candidates: ReturnType<typeof sliceCandidates>,
  steps: readonly KnownStep[] = [],
  { split, pairs }: CaseContext = preview(raw),
) {
  const supplied = new Map(steps.map((s) => [s.from, s]));
  const selected: KnownStep[] = [];
  const parts = new Map(split?.parts.map((p) => [p.from, p]));
  function choose(at: number, frame: string) {
    const known = supplied.get(at);
    if (known && known.to > at)
      return chooseWriting(raw, candidates, frame, known);
    const part = parts.get(at);
    if (!split || !part || part.to <= at) return;
    const words = (pairs?.get(at) ?? algorithms(part)).map(joined);
    if (!words.length) return;
    const attempt = (prefix: string) => {
      const step = {
        from: at,
        to: part.to,
        algorithms: prefix ? words.map((w) => adjusted(prefix, w)) : words,
      };
      const choice = chooseWriting(raw, candidates, frame, step);
      if (choice && pairs?.has(at)) {
        // Keep only the matching case writing for synchronous replay.
        selected.push({
          from: at,
          to: part.to,
          algorithms: [choice.map((t) => t.move).join(" ")],
        });
      }
      return choice;
    };
    const exact = attempt("");
    if (exact) return exact;
    // The top adjustment may be absent from a listed writing.
    const first = asHeld(frame, raw.moves[at] as string);
    if (first.startsWith("U")) {
      const turned =
        (doubled(raw, at) && attempt("U2")) || attempt(first) || undefined;
      if (turned) return turned;
    }
    // A regrip is invisible to the sensors. Infer one only at a boundary
    // with an otherwise unexplained last layer and the cross underneath.
    if (!at || part.step === "pair") return;
    const solved = cubeState(3, "");
    const held = cubeState(3, rotateTo(solved, frame));
    const rotations = HOLDINGS.filter(
      (h) => h !== frame && holdingFaces(h).D === split.colour,
    )
      .map((h) => rotateTo(held, h))
      .sort((a, b) => a.length - b.length);
    for (const rotation of rotations) {
      const changed = attempt(rotation);
      if (changed) return changed;
    }
  }
  return {
    choose,
    selected,
    boundary: (at: number) => parts.has(at) || supplied.has(at),
  };
}
