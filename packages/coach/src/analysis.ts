import type { Style } from "@cubehaus/algs/base";
import type { SplitPart } from "@cubehaus/core";
import {
  type Part,
  parseReconstruction,
  splitSolve,
  stepOf,
} from "@cubehaus/cube";
import type { Slot } from "@cubehaus/cube/pieces";
import { applyCorrections } from "./corrections";
import { cutTrace } from "./face-turns";
import { type Finding, rankFindings } from "./findings";
import type { Interpretation } from "./interpret";
import { type Trace, traceFacts } from "./rhythm";
import { inColours, type SensorTurns } from "./slices";
import {
  type Advice,
  type AdviceRequest,
  planSolve,
  reviewSolve,
} from "./solve-advice";
import { playback } from "./trace";
import { ANALYSER_VERSION, BASE_STAMP } from "./version";

export type AnalysisStep = {
  kind: Part["step"];
  slot: Slot | null;
  pseudo?: { corner: string; edge: string };
  slots: Slot[];
  /** A simultaneous insertion has one duration and a case for each slot. */
  pairs?: { slot: Slot; caseId: string; free: Slot[] }[];
  caseId: string | null;
  /** What was read before the person corrected it. */
  observedMoves?: string[];
  /** As they were made: a turn that also begins the next step is counted here. */
  moves: string[];
  /** The step's own turns, where it shares one with the step before or after. */
  turns?: string[];
  moveCount: number;
  measuredMs: number | null;
  modelSeconds: number;
  /** No comparison for a skip, multi-pair insertion or missing safe star. */
  lossSeconds: number | null;
};
export type AnalysisRecord = {
  version: number;
  /** The algorithm base and engine it was made with (`version.ts`). */
  base: string;
  interpretation?: Interpretation;
  input: Pick<
    SensorTurns,
    "clock" | "recovered" | "rotations" | "observations"
  > & {
    source: "smart-cube" | "reconstruction" | "scramble";
    scramble: string;
    moves: readonly string[];
    turnStream?: string;
    timestamps?: readonly number[];
    timingQuality?: "cube-clock";
    style?: Style;
    splits?: readonly SplitPart[];
  };
  colour: string | null;
  steps: AnalysisStep[];
  findings: Finding[];
  advice: Advice;
};

// A split may cover several steps. Never give one pair the time of all F2L,
// or give PLL the time of PLL + AUF.
function measureSplits(steps: AnalysisStep[], splits: readonly SplitPart[]) {
  const names = splits.map((s) => stepOf(s.name) ?? s.name);
  let pair = 0;
  const owners = steps.map((s) => {
    if (s.kind === "xcross") pair += s.slots.length;
    if (s.kind === "pair") pair += s.slots.length;
    const name =
      s.kind === "pair"
        ? ["1st pair", "2nd pair", "3rd pair", "4th pair"][pair - 1]
        : s.kind === "xcross" || s.kind === "cross"
          ? "cross"
          : s.kind.toUpperCase();
    const family =
      s.kind === "pair"
        ? "F2L"
        : s.kind === "auf" && names.includes("PLL")
          ? "PLL"
          : "LL";
    return name && names.includes(name)
      ? names.indexOf(name)
      : name === "cross"
        ? -1
        : names.indexOf(family);
  });
  if (
    owners.some((owner, i) => owner < 0 || owner < (owners[i - 1] ?? 0)) ||
    new Set(owners).size !== names.length
  )
    return;
  for (const [i, s] of steps.entries()) {
    const owner = owners[i];
    if (
      owner !== undefined &&
      owner !== owners[i - 1] &&
      owner !== owners[i + 1]
    )
      s.measuredMs = splits[owner]?.durationMs ?? null;
  }
}

export async function analyseSolve(
  source: AdviceRequest | Trace,
): Promise<AnalysisRecord> {
  const trace = "offsets" in source ? source : null;
  const facts = trace ? await traceFacts(trace) : null;
  // One way for every trace: a slice is a slice here, however it was reported.
  const made = facts && playback(facts.reading);
  const cut = trace && made ? cutTrace(trace.scramble, made) : null;
  const request: AdviceRequest =
    "offsets" in source
      ? {
          scramble: source.scramble,
          solution: cut?.solution ?? null,
          holding: "UF",
          colours: ["D"],
          ...source.asked,
        }
      : source;
  const { scramble, splits } = request;
  const solution = request.solution?.trim();
  const split =
    cut?.split ?? (solution ? splitSolve(scramble, solution) : null);
  const record: AnalysisRecord = {
    version: ANALYSER_VERSION,
    base: BASE_STAMP,
    ...(facts ? { interpretation: facts.reading } : {}),
    input: {
      source: trace ? "smart-cube" : solution ? "reconstruction" : "scramble",
      scramble,
      moves:
        trace?.moves.slice() ??
        split?.moves ??
        (solution
          ? parseReconstruction(solution, 3).steps.map((s) => s.move)
          : []),
      ...(trace?.clock ? { clock: trace.clock } : {}),
      ...(trace?.rotations
        ? { rotations: structuredClone(trace.rotations) }
        : {}),
      ...(trace?.observations
        ? { observations: structuredClone(trace.observations) }
        : {}),
      ...(trace?.recovered !== undefined ? { recovered: trace.recovered } : {}),
      ...(trace?.turnStream ? { turnStream: trace.turnStream } : {}),
      ...(trace ? { timestamps: trace.offsets.slice() } : {}),
      ...(trace?.timingQuality ? { timingQuality: trace.timingQuality } : {}),
      ...(request.style ? { style: request.style } : {}),
      ...(splits ? { splits } : {}),
    },
    colour: split?.colour ?? null,
    steps: [],
    findings: facts?.findings ?? [],
    advice: { kind: "none" },
  };
  if (!solution) record.advice = await planSolve(request, record.findings);
  if (split && facts && made && cut) {
    const read = cut.ends.map((end, i) =>
      facts.reading.moves.slice(cut.ends[i - 1] ?? 0, end),
    );
    record.advice = await reviewSolve(
      request,
      split,
      record,
      read.map((moves) =>
        moves.some(({ move }) => /^[MESurfdlb]/.test(move))
          ? moves.flatMap(({ move, before }) =>
              /^[xyz]/.test(move) ? [] : inColours(move, before),
            )
          : undefined,
      ),
      cut.uncertain,
    );
    let previous = 0;
    for (const [i, step] of record.steps.entries()) {
      step.moves = (read[i] ?? []).map(({ move }) => move);
      step.moveCount = step.moves.filter((m) => !/^[xyz]/.test(m)).length;
      // Each step has its own half of a shared turn already, unless it is one move.
      if (!cut.shares.has(i)) delete step.turns;
      const last = (read[i] ?? []).findLastIndex((m) => !/^[xyz]/.test(m.move));
      const end = made.offsets[(cut.ends[i - 1] ?? 0) + last] ?? previous;
      if (!facts.batched) step.measuredMs = end - previous;
      previous = end;
    }
  } else if (split) {
    record.advice = await reviewSolve(request, split, record);
    if (splits) measureSplits(record.steps, splits);
  }
  record.findings = rankFindings(record.findings);
  return request.learned?.length
    ? applyCorrections(record, request.learned)
    : record;
}
