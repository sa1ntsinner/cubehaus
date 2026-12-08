import type { Store, TrainerAttempt } from "@cubehaus/storage";
import { type DaySnapshot, dayKey, dayText } from "../goals/days";
import {
  addDays,
  dayOfMs,
  dayRange,
  GOALS_KEY,
  type Goal,
  planText,
} from "../goals/model";

/**
 * Test hooks only: Today's states (`goals-…`), on the owner's six goals. `goals-mid` is a
 * day half done, `goals-done` all of it, `goals-rest` a rest day, `goals-history` six
 * weeks of kept, partly kept and rest days behind a day half done; `goals-empty` has no
 * plan. Today is the pinned clock's day (`?now=`).
 */
const plan = (createdAt: number): Goal[] =>
  (
    [
      ["solves", 100],
      ["cross-pair", 20],
      ["slow", 50],
      ["drill", 100, "oll"],
      ["drill", 100, "pll"],
      ["drill", 100, "coll"],
    ] as const
  ).map(([kind, target, set], index) => ({
    id: `goal-${index}`,
    kind,
    target,
    ...(set ? { set } : {}),
    days: 127,
    createdAt,
  }));

export async function seedGoals(
  store: Store,
  state: string,
  sessionId: string,
): Promise<void> {
  if (state === "goals-empty") return;
  const today = dayOfMs(Date.now());
  const [start] = dayRange(today);
  const weeks = state === "goals-history" ? 6 : 0;
  const goals = plan(
    weeks
      ? dayRange(addDays(today, -7 * weeks - 1))[0] + 9 * 3600_000
      : start + 7 * 3600_000,
  );
  await store.settings.set(GOALS_KEY, planText(goals));

  const all = state === "goals-done";
  const counts = all
    ? { solves: 104, pair: 20, slow: 50, oll: 100, pll: 100, coll: 100 }
    : { solves: 64, pair: 20, slow: 31, oll: 100, pll: 37, coll: 0 };
  let at = start + 8 * 3600_000;
  const tick = () => {
    at += 41_000;
    return at;
  };
  for (let index = 0; index < counts.solves; index++)
    await store.solves.add({
      id: `goal-solve-${index}`,
      sessionId,
      event: "333",
      timeMs: 12_000 + ((index * 937) % 5000),
      plus2: 0,
      dnf: false,
      scramble: "R U R' U'",
      startedAt: tick(),
      inspectionMs: null,
      comment: null,
      input: "keyboard",
    });
  const attempt = (
    setId: string,
    caseId: string,
    index: number,
    over: Partial<TrainerAttempt> = {},
  ): TrainerAttempt => ({
    id: `goal-${setId}-${index}`,
    setId,
    caseId,
    mode: "scramble",
    auf: 0,
    scramble: null,
    recogMs: 1200,
    execMs: 1500,
    missed: false,
    grade: "good",
    at: tick(),
    ...over,
  });
  const rows: TrainerAttempt[] = [];
  // Cross + pair: four rounds with the pair missed, so the count is of the right ones.
  for (let index = 0; index < counts.pair + 4; index++)
    rows.push(
      attempt("tr-cross", "pair-seven", index, {
        grade: index % 6 === 5 ? "hard" : "good",
      }),
    );
  for (let index = 0; index < counts.slow; index++)
    rows.push(attempt("tr-slow", "2.5", index, { execMs: 24_000 }));
  for (const [set, n] of [
    ["oll", counts.oll],
    ["pll", counts.pll],
    ["coll", counts.coll],
  ] as const)
    for (let index = 0; index < n; index++)
      rows.push(attempt(set, `${set}-${index % 21}`, index));
  for (const row of rows) await store.trainer.addAttempt(row);

  const records: Record<string, string> = {};
  if (state === "goals-rest")
    records[dayKey(today)] = dayText({ goals: [], rest: true });
  // Six weeks: most days kept, some partly, Sundays now and then a rest day.
  for (let back = 1; back <= 7 * weeks; back++) {
    const day = addDays(today, -back);
    const seed = (back * 7919) % 23;
    const snapshot: DaySnapshot =
      seed === 3 || seed === 11
        ? { goals: [], rest: true }
        : {
            goals: goals.map((goal, index) => ({
              id: goal.id,
              kind: goal.kind,
              ...(goal.set ? { set: goal.set } : {}),
              target: goal.target,
              done:
                seed % 5 === 0 && back > 3
                  ? Math.round(goal.target * (((seed + index) % 4) / 5))
                  : seed === 7 && back > 3
                    ? 0
                    : goal.target + ((seed + index) % 3) * 4,
            })),
          };
    records[dayKey(day)] = dayText(snapshot);
  }
  if (Object.keys(records).length > 0) await store.settings.setAll(records);
}
