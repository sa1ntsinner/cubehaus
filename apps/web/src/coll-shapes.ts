import type { TrainerCaseData } from "@cubehaus/algs/trainer";
import type { TrainerAttempt } from "@cubehaus/storage";
import type { TrainSet } from "./train-state";

/**
 * COLL for the Sune and Anti-Sune shapes: the plain algorithm is so short that placing the
 * corners with it gains next to nothing, so Learn says to keep it and go on to PLL. One
 * case of each shape has an algorithm as short as Sune: the one to take first.
 */
const WORTH: Readonly<Record<string, string>> = {
  S: "coll-01322220",
  AS: "coll-01321101",
};

/** Which of Learn's lines a case's page carries (`collNotes` in text.ts). */
export function collNote(
  set: TrainSet,
  c: Pick<TrainerCaseData, "id" | "group">,
): "S" | "AS" | "worth" | null {
  if (set !== "coll" || (c.group !== "S" && c.group !== "AS")) return null;
  return WORTH[c.group] === c.id ? "worth" : c.group;
}

/**
 * The cases COLL's drill on the cube starts with while nothing was chosen: all but the
 * ones Learn advises against. Null (the whole set) for every other set, and for somebody
 * who has cases of their own or has drilled one of these already.
 */
export function firstCollPick(
  set: TrainSet,
  cases: readonly Pick<TrainerCaseData, "id" | "group">[],
  own: number,
  attempts: readonly Pick<TrainerAttempt, "caseId">[],
): ReadonlySet<string> | null {
  if (set !== "coll" || own > 0) return null;
  const off = new Set(
    cases
      .filter((c) => ["S", "AS"].includes(collNote(set, c) ?? ""))
      .map((c) => c.id),
  );
  if (attempts.some((a) => off.has(a.caseId))) return null;
  return new Set(cases.filter((c) => !off.has(c.id)).map((c) => c.id));
}
