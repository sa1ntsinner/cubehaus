import type { AnalysisRecord, CrossReport, SplitReport } from "@cubehaus/coach";
import { type Exercise, F2L_SETS } from "../weak/spots";

/**
 * The one thing to train next after a solve (DESIGN.md section 8d): the finding that costs
 * the most, by the engine's own weights, whether it is a better way than the one made or a
 * step slower than the person's level. One, never a list.
 */
export type Training = {
  /** What is trained, for the words: a step, and the pair's number. */
  step: "cross" | "xcross" | "pair" | "f2l" | "oll" | "pll";
  number?: number | undefined;
  /** The case it opens on. */
  set: string | null;
  caseId: string | null;
  exercise: Exercise;
};

/** The longest name first: `f2l-back-left-…` is not one of `f2l-back`. */
const SETS: string[] = [
  ...F2L_SETS,
  "oh-oll-right",
  "oh-pll-right",
  "oh-oll",
  "oh-pll",
  "oll",
  "pll",
].sort((a, b) => b.length - a.length);
const setOf = (caseId: string) =>
  SETS.find((set) => caseId.startsWith(`${set}-`)) ?? null;

export function trainingFrom(
  /** Null for a solve without its moves. */
  record: AnalysisRecord | null,
  report: SplitReport | null,
  /** What a cross known by its count cost. */
  cross?: CrossReport["finding"],
): Training | null {
  const all = [
    ...(record?.findings ?? []),
    ...(report?.findings ?? []),
    ...(cross ? [cross] : []),
  ].filter(({ lossSeconds }) => lossSeconds > 0);
  const cost = (each: (typeof all)[number]) =>
    each.lossSeconds * each.confidence;
  const worst = all.reduce<(typeof all)[number] | null>(
    (most, each) => (most && cost(most) >= cost(each) ? most : each),
    null,
  );
  if (!worst) return null;
  const { evidence } = worst;
  let step: Training["step"];
  let number: number | undefined;
  let caseId: string | null = null;
  if (evidence.kind === "comparison") {
    step =
      evidence.comparison.uses === "xcross"
        ? "xcross"
        : evidence.comparison.step;
    number = evidence.comparison.number;
    caseId = evidence.caseId;
  } else if (evidence.kind === "split") {
    const { name } = evidence.interval;
    const ordinal = /^([1-4])\w\w pair$/.exec(name)?.[1];
    const steps = record?.steps ?? [];
    const pair = steps.filter((each) => each.kind === "pair");
    number = ordinal ? Number(ordinal) : undefined;
    step = ordinal
      ? "pair"
      : name === "OLL" || name === "PLL"
        ? name === "OLL"
          ? "oll"
          : "pll"
        : /^x+cross$/.test(name)
          ? "xcross"
          : name === "cross"
            ? "cross"
            : name === "F2L"
              ? "f2l"
              : "oll";
    const made =
      step === "oll" || step === "pll"
        ? steps.find((each) => each.kind === step)
        : step === "pair" && pair.length === 4 && number
          ? pair[number - 1]
          : undefined;
    caseId = made?.caseId ?? null;
  } else if (evidence.kind === "cross-choice") step = evidence.better.kind;
  else return null;
  const set = caseId && setOf(caseId);
  const exercise: Exercise =
    caseId && set
      ? {
          route: `#/trainers/${set}/practice`,
          choices: [],
          first: { set, caseId },
        }
      : step === "cross"
        ? { route: "#/trainers/cross/practice/cross", choices: [] }
        : { route: worst.exercise, choices: [] };
  return {
    step,
    number,
    set: set || null,
    caseId: set ? caseId : null,
    exercise,
  };
}
