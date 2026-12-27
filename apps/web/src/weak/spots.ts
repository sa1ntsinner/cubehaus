/** Where a step is trained: the address, the trainer's remembered choices to set before it
 * opens (stored settings), and for an F2L case the case to draw first. */
export type Exercise = {
  route: string;
  choices: [string, string][];
  first?: { set: string; caseId: string };
};

export const F2L_SETS = [
  "f2l",
  "f2l-left",
  "f2l-back",
  "f2l-back-left",
] as const;

/** An F2L case the person named for a solve: its slot's set and the case. */
export type NamedCase = { set: string; caseId: string };

/**
 * The exercise a solve's mark leads to from its window (DESIGN.md section 8, *The solve
 * window*): the trainer of that step, F2L in the slot with the most cases in Mine, or on
 * the case the person named (`Which case?`). A lockup has no exercise of its own; nothing
 * is guessed from the scramble.
 */
export function practiceOf(
  mark: "cross" | "f2l" | "oll" | "pll" | "lockup",
  /** How many cases each F2L slot set has in Mine. */
  mine: Readonly<Record<string, number>>,
  named: NamedCase | null = null,
): Exercise | null {
  switch (mark) {
    case "lockup":
      return null;
    case "cross":
      return { route: "#/trainers/cross/practice/cross", choices: [] };
    case "oll":
    case "pll":
      return { route: `#/trainers/${mark}/practice/recognise`, choices: [] };
    case "f2l": {
      const set =
        named?.set ??
        F2L_SETS.reduce<string | null>(
          (best, each) =>
            (mine[each] ?? 0) > (best === null ? 0 : (mine[best] ?? 0))
              ? each
              : best,
          null,
        );
      if (!set) return { route: "#/trainers/f2l/practice", choices: [] };
      return {
        route: `#/trainers/${set}/practice`,
        choices: [[`trainer.pool.${set}`, "mine"]],
        ...(named ? { first: named } : {}),
      };
    }
  }
}
