import type { AnalysisRecord, SplitReport } from "@cubehaus/coach";
import { expect, it } from "vitest";
import { trainingFrom } from "./training";

const PLL = "pll-01323012";
const better = (lossSeconds: number) => ({
  step: "pll",
  evidence: {
    kind: "comparison",
    comparison: { step: "pll" },
    caseId: PLL,
  },
  lossSeconds,
  confidence: 0.7,
  exercise: "#/trainers/pll/practice",
});
const slower = (name: string, lossSeconds: number) => ({
  step: "f2l",
  evidence: { kind: "split", interval: { name } },
  lossSeconds,
  confidence: 0.5,
  exercise: "#/trainers/f2l/practice",
});
const pair = (caseId: string | null) => ({ kind: "pair", caseId });
const record = (findings: unknown[], steps: unknown[] = []) =>
  ({ findings, steps }) as unknown as AnalysisRecord;
const report = (...findings: unknown[]) =>
  ({ findings }) as unknown as SplitReport;

it("takes the dearest finding, a better way or a slow step, and one only", () => {
  expect(trainingFrom(record([]), null)).toBeNull();
  expect(trainingFrom(record([better(0)]), report())).toBeNull();
  // 0.5 s surely lost weighs more than 0.6 s that may be the hands' own.
  expect(
    trainingFrom(record([better(0.5)]), report(slower("3rd pair", 0.6))),
  ).toMatchObject({ step: "pll", caseId: PLL });
  expect(
    trainingFrom(record([better(0.5)]), report(slower("3rd pair", 1.2))),
  ).toMatchObject({ step: "pair", number: 3 });
});

it("opens the drill on the very case, where the case is known", () => {
  expect(trainingFrom(record([better(0.5)]), null)?.exercise).toEqual({
    route: "#/trainers/pll/practice",
    choices: [],
    first: { set: "pll", caseId: PLL },
  });
  const steps = [
    pair("f2l-1"),
    pair("f2l-2"),
    pair("f2l-back-left-0111"),
    pair("f2l-4"),
  ];
  expect(
    trainingFrom(record([], steps), report(slower("3rd pair", 1))),
  ).toMatchObject({
    set: "f2l-back-left",
    exercise: { first: { caseId: "f2l-back-left-0111" } },
  });
  // Two pairs made at once: which case the third was is not known.
  expect(
    trainingFrom(record([], steps.slice(1)), report(slower("3rd pair", 1)))
      ?.exercise,
  ).toEqual({ route: "#/trainers/f2l/practice", choices: [] });
});

it("without moves the level and the counted cross are weighed alike", () => {
  const cross = {
    step: "cross",
    evidence: { kind: "cross-choice", better: { kind: "cross" } },
    lossSeconds: 1,
    confidence: 0.35,
    exercise: "#/trainers/cross/practice",
  } as unknown as Parameters<typeof trainingFrom>[2];
  expect(trainingFrom(null, null, cross)).toMatchObject({
    step: "cross",
    caseId: null,
    exercise: { route: "#/trainers/cross/practice/cross" },
  });
  expect(
    trainingFrom(null, report(slower("3rd pair", 1)), cross),
  ).toMatchObject({ step: "pair", number: 3, caseId: null });
  expect(trainingFrom(null, null)).toBeNull();
});
