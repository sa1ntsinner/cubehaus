import type { ActivitySection, ActivityStretch } from "@cubehaus/core";
import type { Store, TrainerAttempt } from "@cubehaus/storage";
import { type DaySnapshot, dayKey, dayText } from "../goals/days";
import {
  addDays,
  dayOfMs,
  dayRange,
  GOALS_KEY,
  type Goal,
  planText,
  UNITS_KEY,
  unitsText,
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
  if (state.startsWith("goals-plan")) return seedDayPlan(store, sessionId);
  if (state === "goals-minutes") return seedMinutes(store);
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

/**
 * Test hooks only: `goals-minutes` is a plan with goals in their work's minutes (model.ts
 * `UNITS_KEY`): 3×3 solving time, slow turning time and PLL recognition time beside a
 * Cross count, with today's activity on those screens: 41 min on the timer at 3×3,
 * 9 at 2×2, 18 of slow turning, 15 of PLL recognition (the last one reached).
 */
async function seedMinutes(store: Store): Promise<void> {
  const today = dayOfMs(Date.now());
  const [start] = dayRange(today);
  const createdAt = dayRange(addDays(today, -3))[0] + 9 * 3600_000;
  const goals: Goal[] = [
    {
      id: "min-solves",
      kind: "solves",
      event: "333",
      unit: "minutes",
      target: 60,
      days: 127,
      createdAt,
    },
    { id: "min-cross", kind: "cross", target: 40, days: 127, createdAt },
    {
      id: "min-slow",
      kind: "slow",
      unit: "minutes",
      target: 30,
      days: 127,
      createdAt,
    },
    {
      id: "min-pll",
      kind: "look-pll",
      unit: "minutes",
      target: 15,
      days: 31,
      createdAt,
    },
  ];
  await store.settings.setAll({
    [GOALS_KEY]: planText(goals),
    [UNITS_KEY]: unitsText(goals),
  });
  const stretch = (
    id: string,
    section: ActivitySection,
    event: string | null,
    fromHour: number,
    minutes: number,
  ): ActivityStretch => {
    const startedAt = start + fromHour * 3600_000;
    return {
      id,
      section,
      event,
      day: today,
      startedAt,
      endedAt: startedAt + minutes * 60_000 + 120_000,
      activeMs: minutes * 60_000,
      counts: {},
    };
  };
  await store.activity.write(
    "seed",
    0,
    null,
    [
      stretch("min-a", "timer", "333", 8, 41),
      stretch("min-b", "timer", "222", 9, 9),
      stretch("min-c", "slow", "333", 10, 18),
      stretch("min-d", "pll", "333", 11, 15.5),
    ],
    null,
  );
}

/**
 * Test hooks only: `goals-plan` is a full day of the owner's plan (DESIGN.md section 14d):
 * timed solves at most 100 with both rules, inspection no shorter than 8 s, cross and
 * cross + pair, slow turning, PLL recognition on Mon, Wed, Fri and Sun and OLL on the
 * other days; 112 timed solves today, most with an inspection length, some without.
 */
async function seedDayPlan(store: Store, sessionId: string): Promise<void> {
  const today = dayOfMs(Date.now());
  const [start] = dayRange(today);
  const createdAt = dayRange(addDays(today, -3))[0] + 9 * 3600_000;
  const goals: Goal[] = [
    {
      id: "plan-cross",
      kind: "cross",
      target: 40,
      days: 127,
      createdAt,
    },
    { id: "plan-pair", kind: "cross-pair", target: 20, days: 127, createdAt },
    { id: "plan-slow", kind: "slow", target: 50, days: 127, createdAt },
    // Monday is the lowest bit: Mon, Wed, Fri, Sun and Tue, Thu, Sat.
    { id: "plan-pll", kind: "look-pll", target: 50, days: 85, createdAt },
    { id: "plan-oll", kind: "look-oll", target: 50, days: 42, createdAt },
    {
      id: "plan-most",
      kind: "solves",
      bound: "max",
      night: true,
      ao12Ms: 12_000,
      target: 100,
      days: 127,
      createdAt,
    },
    { id: "plan-inspect", kind: "inspection", target: 8, days: 127, createdAt },
  ];
  await store.settings.set(GOALS_KEY, planText(goals));
  // Inspection lengths of a person learning to look longer: four in ten 8 s or more, the
  // median under it; every fifteenth solve has none (inspection was off).
  const looks = [
    3100, 6400, 8200, 9050, 7480, 4800, 10_400, 5200, 7900, 12_100,
  ];
  let at = start + 17 * 3600_000;
  for (let index = 0; index < 112; index++) {
    at += 47_000;
    await store.solves.add({
      id: `plan-solve-${index}`,
      sessionId,
      event: "333",
      timeMs: 10_200 + ((index * 619) % 3100),
      plus2: 0,
      dnf: false,
      scramble: "R U R' U'",
      startedAt: at,
      inspectionMs: index % 15 === 14 ? null : (looks[index % 10] as number),
      comment: null,
      input: "keyboard",
    });
  }
  const rows: TrainerAttempt[] = [];
  const attempt = (setId: string, caseId: string, index: number) => {
    at += 9_000;
    rows.push({
      id: `plan-${setId}-${index}`,
      setId,
      caseId,
      mode: "scramble",
      auf: 0,
      scramble: null,
      recogMs: 1200,
      execMs: 1500,
      missed: false,
      grade: "good",
      at,
    });
  };
  for (let index = 0; index < 26; index++) attempt("tr-cross", "seven", index);
  for (let index = 0; index < 12; index++)
    attempt("tr-cross", "pair-seven", 100 + index);
  for (let index = 0; index < 50; index++) attempt("tr-slow", "2.5", index);
  for (let index = 0; index < 31; index++)
    attempt("tr-oll", `oll-${index % 21}`, index);
  for (const row of rows) await store.trainer.addAttempt(row);
}

/**
 * Test hooks only: the timer one solve before each of Today's advice (DESIGN.md section
 * 14d). `advice-ceiling`: 99 solves today under a ceiling of 100. `advice-ao12`: 23
 * solves today of about 13 s under a ceiling whose ao12 rule is 12.0 s; any next solve
 * makes two ao12 in a row over it. `advice-night`: a ceiling with its night rule and a few
 * solves; the page is opened at night (`?now=…T01:30`).
 */
export async function seedAdvice(
  store: Store,
  state: string,
  sessionId: string,
): Promise<void> {
  const today = dayOfMs(Date.now());
  const [start] = dayRange(today);
  const createdAt = dayRange(addDays(today, -1))[0];
  const most: Goal = {
    id: "advice-most",
    kind: "solves",
    bound: "max",
    target: state === "advice-ceiling" ? 100 : 300,
    ...(state === "advice-night" ? { night: true as const } : {}),
    ...(state === "advice-ao12" ? { ao12Ms: 12_000 } : {}),
    days: 127,
    createdAt,
  };
  await store.settings.set(
    GOALS_KEY,
    planText([
      {
        id: "advice-pair",
        kind: "cross-pair",
        target: 20,
        days: 127,
        createdAt,
      },
      most,
    ]),
  );
  const count =
    state === "advice-ceiling" ? 99 : state === "advice-ao12" ? 23 : 4;
  // The solves end a minute before now, so the next one is the newest.
  const step = 20_000;
  let at = Math.max(start, Date.now() - 60_000 - count * step);
  for (let index = 0; index < count; index++) {
    at += step;
    await store.solves.add({
      id: `advice-solve-${index}`,
      sessionId,
      event: "333",
      timeMs:
        state === "advice-ao12"
          ? 12_600 + ((index * 389) % 900)
          : 10_400 + ((index * 619) % 2600),
      plus2: 0,
      dnf: false,
      scramble: "R U R' U'",
      startedAt: Math.min(at, Date.now() - 1000),
      inspectionMs: 6000 + ((index * 977) % 4000),
      comment: null,
      input: "keyboard",
    });
  }
}
