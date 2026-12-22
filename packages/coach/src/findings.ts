import { handSet, pairSets, type Style } from "@cubehaus/algs/base";
import type { CrossEvidence } from "./cross-coach";
import type { SplitEvidence } from "./norms";
import type { CrossPlan, Plan, Review, StepAdvice } from "./solve-advice";

type Evidence =
  | SplitEvidence
  | CrossEvidence
  | { kind: "comparison"; comparison: StepAdvice; caseId: string | null }
  | { kind: "plan"; option: CrossPlan | NonNullable<Plan["xcross"]> }
  | { kind: "pseudo"; option: NonNullable<Review["pseudo"]> }
  | { kind: "pause"; index: number; ms: number; medianMs: number }
  | { kind: "reversal"; index: number; ms: number }
  | { kind: "burst"; index: number; ms: number; count: number };

export type Finding<E extends Evidence = Evidence> = {
  step: StepAdvice["step"] | "rhythm" | "f2l" | "ll";
  evidence: E;
  lossSeconds: number;
  confidence: number;
  exercise: string;
};

export function rankFindings<F extends Finding>(findings: readonly F[]): F[] {
  return [...findings].sort(
    (a, b) => b.lossSeconds * b.confidence - a.lossSeconds * a.confidence,
  );
}

export function comparisonFinding(
  comparison: StepAdvice,
  caseId: string | null,
  style: Style,
): Finding {
  const { step, slot, uses } = comparison;
  // The drill of the slot or the hand the step was made with.
  const target =
    uses === "xcross"
      ? "xcross"
      : step === "pair"
        ? pairSets[slot ?? "FR"]
        : step === "oll" || step === "pll"
          ? handSet(step, style)
          : step;
  return {
    step,
    evidence: { kind: "comparison", comparison, caseId },
    lossSeconds: Math.max(
      0,
      comparison.mine.seconds - comparison.better.seconds,
    ),
    // Both times come from the execution model, not an observed saving.
    confidence: 0.7,
    exercise: `#/trainers/${target}/practice`,
  };
}

export function planFinding(
  step: "cross" | "xcross",
  option: CrossPlan | NonNullable<Plan["xcross"]>,
): Finding {
  return {
    step,
    evidence: { kind: "plan", option },
    lossSeconds: 0,
    confidence: 1,
    exercise: `#/trainers/${step}/practice`,
  };
}
