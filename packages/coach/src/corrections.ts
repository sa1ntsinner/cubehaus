import { handSet, readLastLayer, type Style } from "@cubehaus/algs/base";
import { crossSeconds } from "@cubehaus/algs/cross";
import { layerSeconds, stepSeconds } from "@cubehaus/algs/steps";
import { type CubeState, cubeState, type Face } from "@cubehaus/cube";
import type { AnalysisRecord, AnalysisStep } from "./analysis";
import {
  AUF,
  inOrder,
  join,
  putDown,
  regrip,
  rotateTo,
  SPINS,
  seenTurns,
} from "./grip";
import { checkedMoves } from "./reconstruction";
import type { StepAdvice } from "./solve-advice";

export type StepChoice =
  | { caseId: string; moves?: string }
  | { moves: string; caseId?: string };

/**
 * What a person said a step was, kept with their settings and used for every later solve
 * with the same turns, whatever the angle of the top and however the cube is held.
 */
export type Correction = {
  kind: AnalysisStep["kind"];
  /** The turns it stands for, and those it names, as `sameTurns` writes them. */
  observed: string;
  played: string;
  /** The algorithm as the person writes it; none where only the case was named. */
  moves: string | null;
  caseId: string | null;
};

/** The turns of a step alike for every front and every turn of the top around it. */
function sameTurns(
  kind: AnalysisStep["kind"],
  moves: readonly string[],
  tilt: string,
) {
  const turns = inOrder(regrip(seenTurns(moves), tilt));
  if (!/cross/.test(kind)) {
    while (turns[0]?.startsWith("U")) turns.shift();
    while (turns.at(-1)?.startsWith("U")) turns.pop();
  }
  return (
    SPINS.map((spin) => inOrder(regrip(turns, spin)).join(" ")).sort()[0] ?? ""
  );
}

type Place = { start: CubeState; tilt: string; moves: readonly string[] };
/** For each step: the cube before it, and the turn that puts the cross at the bottom. */
function places({ input, steps, colour }: AnalysisRecord): Place[] {
  let start = cubeState(3, input.scramble);
  return steps.map((step) => {
    const made = step.observedMoves ?? step.moves;
    const place = {
      start,
      tilt: colour ? putDown(start, colour as Face) : "",
      moves: step.turns ?? made,
    };
    start = cubeState(3, made.join(" "), start);
    return place;
  });
}

// Identical OLL turns can leave different permutations on top.
function fitsCase(
  kind: AnalysisStep["kind"],
  { start, tilt, moves }: Place,
  caseId: string | null,
  style: Style = "fast",
) {
  if (!caseId) return true;
  // Only catalogue IDs describe a fixed position. A personal label is free text.
  if (/^(oh-)?(oll|pll)-(right-)?[0-9]+$/.test(caseId)) {
    if (kind !== "oll" && kind !== "pll") return false;
    return readLastLayer(cubeState(3, tilt, start), style)?.[kind] === caseId;
  }
  if (!/^(coll|zbll)-/.test(caseId)) return true;
  if (kind !== "oll") return false;
  const before = cubeState(3, tilt, start);
  const set = caseId.startsWith("coll-") ? "coll" : "zbll";
  if (readLastLayer(before)?.[set] !== caseId) return false;
  const end = cubeState(3, moves.join(" "), start);
  const down = cubeState(3, putDown(end, before.D[4] as Face), end);
  const left = readLastLayer(down);
  if (!left || left.oll) return false;
  if (set === "zbll") return !left.pll;
  return (
    !!left.pll &&
    (["F", "R", "B", "L"] as const).every(
      (face) => down[face][0] === down[face][2],
    )
  );
}

const settled = (cube: CubeState) =>
  JSON.stringify(cubeState(3, rotateTo(cube, "UF"), cube));
/** The algorithm with the turns around it that do what the cube did here; else null. */
function fitted(
  kind: AnalysisStep["kind"],
  { start, tilt, moves }: Place,
  algorithm: string,
) {
  const target = settled(cubeState(3, moves.join(" "), start));
  const around = /cross/.test(kind) ? [""] : AUF;
  const grips = new Set(["", ...SPINS.map((spin) => join(tilt, spin))]);
  for (const grip of grips)
    for (const before of around)
      for (const after of around) {
        const words = join(grip, before, algorithm, after);
        if (settled(cubeState(3, words, start)) === target) return words;
      }
  return null;
}

function replace(
  record: AnalysisRecord,
  index: number,
  { caseId }: Correction,
  words: string | null,
): AnalysisRecord {
  const row = record.steps[index];
  if (!row) throw new RangeError("Unknown step");
  const { kind } = row;
  const style = record.input.style ?? "fast";
  const revised: AnalysisStep = { ...row, caseId, lossSeconds: null };
  if (words !== null) {
    revised.moves = words.split(" ");
    revised.observedMoves = row.observedMoves ?? row.moves;
    const turns = revised.moves.filter((move) => !/^[xyz]/.test(move));
    revised.moveCount = turns.length;
    revised.modelSeconds =
      kind === "cross" || kind === "xcross"
        ? crossSeconds(turns, style)
        : kind === "oll" || kind === "pll"
          ? layerSeconds(handSet(kind, style), words)
          : stepSeconds(
              words,
              kind === "pair" ? "f2l" : handSet("pll", style),
              style,
            ).seconds;
  }
  if (row.pairs && caseId)
    revised.pairs = row.pairs.map((pair, i) =>
      i === 0 ? { ...pair, caseId } : pair,
    );
  const steps = record.steps.slice();
  steps[index] = revised;
  // The comparison for the automatic reading no longer applies. Keep the
  // recorded rhythm and raw inputs intact, including their original indices.
  const number = steps
    .slice(0, index + 1)
    .reduce((n, s) => n + s.slots.length, 0);
  const matches = (a: StepAdvice) =>
    a.step === kind && (kind !== "pair" || a.number === number);
  const pseudo =
    kind === "pair" &&
    record.advice.kind === "review" &&
    record.advice.pseudo?.number === number;
  const findings = record.findings.filter(
    ({ evidence: e }) =>
      !(e.kind === "comparison" && matches(e.comparison)) &&
      !(pseudo && e.kind === "pseudo"),
  );
  const advice =
    record.advice.kind === "review"
      ? {
          ...record.advice,
          ...(pseudo || record.advice.steps.some(matches)
            ? { withheld: true as const }
            : {}),
          steps: record.advice.steps.filter((a) => !matches(a)),
          pseudo: pseudo ? null : record.advice.pseudo,
        }
      : record.advice;
  return { ...record, steps, findings, advice };
}

/** Refuses an algorithm that does something else than the cube did in the step. */
export function correctStep(
  record: AnalysisRecord,
  index: number,
  choice: StepChoice,
) {
  const row = record.steps[index];
  const place = places(record)[index];
  if (!row || !place) throw new RangeError("Unknown step");
  const { kind } = row;
  const caseId = choice.caseId?.trim() ?? row.caseId;
  const moves =
    choice.moves === undefined ? null : checkedMoves(choice.moves).join(" ");
  if (moves === "" || caseId === "" || (moves === null && !caseId))
    throw new RangeError("Empty correction");
  if (!fitsCase(kind, place, caseId, record.input.style))
    throw new RangeError("The step did not solve this case");
  const words = moves === null ? null : fitted(kind, place, moves);
  if (moves !== null && words === null)
    throw new RangeError("Not what the cube did");
  const observed = sameTurns(kind, place.moves, place.tilt);
  const correction: Correction = {
    kind,
    observed,
    played:
      words === null ? observed : sameTurns(kind, words.split(" "), place.tilt),
    moves,
    caseId,
  };
  return { record: replace(record, index, correction, words), correction };
}

export function applyCorrections(
  record: AnalysisRecord,
  corrections: readonly Correction[],
) {
  let result = record;
  for (const [index, place] of places(record).entries()) {
    const { kind } = record.steps[index] as AnalysisStep;
    const turns = sameTurns(kind, place.moves, place.tilt);
    const match = corrections.findLast(
      (c) => c.kind === kind && (c.observed === turns || c.played === turns),
    );
    if (
      !match ||
      !turns ||
      !fitsCase(kind, place, match.caseId, record.input.style)
    )
      continue;
    const words =
      match.moves === null ? null : fitted(kind, place, match.moves);
    if (match.moves === null || words !== null)
      result = replace(result, index, match, words);
  }
  return result;
}
