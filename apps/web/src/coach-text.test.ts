import type { CoachInsight } from "@cubehaus/coach/history";
import { expect, test } from "vitest";
import { coachLine, coachWords } from "./coach-text";

const format = {
  time: (ms: number) => (ms / 1000).toFixed(2),
  count: (n: number) => String(n),
};
const line = (language: "en" | "ru", found: CoachInsight) =>
  coachLine(coachWords[language].insight(found, format));

test("a finding is one sentence with its numbers in it, in both languages", () => {
  const hours: CoachInsight = {
    kind: "hours",
    score: 1,
    chart: "hours",
    block: 2,
    from: 17,
    to: 22,
    deltaMs: -410,
    inMs: 13_620,
    restMs: 14_030,
    sittings: 48,
    rest: 131,
  };
  expect(line("en", hours)).toBe(
    "Evenings (17:00–22:00) are your fastest hours: 0.41 faster than the rest of the day, 13.62 against 14.03, over 48 and 131 sittings.",
  );
  expect(line("ru", hours)).toBe(
    "Вечером (17:00–22:00) вы быстрее всего: на 0.41 быстрее, чем в остальное время, 13.62 против 14.03; 48 и 131 подход.",
  );
  expect(line("ru", { ...hours, deltaMs: 410, block: 0, rest: 22 })).toContain(
    "Утром (17:00–22:00) вы медленнее всего: на 0.41 медленнее, чем в остальное время, 13.62 против 14.03; 48 и 22 подхода.",
  );
});

test("Russian counts take their forms", () => {
  const warm = (solves: number, sittings: number): CoachInsight => ({
    kind: "warm",
    score: 1,
    chart: "warm",
    solves,
    firstMs: 920,
    meanMs: 550,
    sittings,
  });
  expect(line("ru", warm(8, 64))).toBe(
    "На свой темп вы выходите примерно через 8 сборок: первая на 0.92 медленнее медианы подхода, первые 8 в среднем на 0.55 медленнее; по 64 подходам.",
  );
  expect(line("ru", warm(3, 21))).toContain("через 3 сборки");
  expect(line("ru", warm(3, 21))).toContain("по 21 подходу");
  expect(line("ru", warm(21, 12))).toContain("через 21 сборку");
  expect(line("ru", warm(1, 12))).toBe(
    "Первая сборка подхода на 0.92 медленнее медианы подхода, вторая уже в темпе; по 12 подходам.",
  );
  expect(line("en", warm(1, 12))).toContain("Your first solve of a sitting");
  const fatigue: CoachInsight = {
    kind: "fatigue",
    score: 1,
    chart: null,
    after: 60,
    minutes: 41,
    deltaMs: 380,
    sittings: 23,
  };
  expect(line("ru", fatigue)).toBe(
    "Примерно после 60 сборок за один подход (около 41 минуты) вы замедляетесь на 0.38; по 23 длинным подходам.",
  );
  expect(line("en", fatigue)).toBe(
    "After about 60 solves in one sitting (around 41 minutes) you slow down by 0.38, over 23 long sittings.",
  );
  const pace: CoachInsight = {
    kind: "pace",
    score: 1,
    chart: "trend",
    perWeekMs: -110,
    weeks: 9,
    nowMs: 13_540,
    barrierMs: 13_000,
    inWeeks: 2,
  };
  expect(line("ru", pace)).toBe(
    "Дневная медиана снижается на 0.11 в неделю последние 9 недель. В таком темпе она уйдёт ниже 13 примерно через 2 недели.",
  );
  expect(line("en", { ...pace, inWeeks: 1, barrierMs: 9500 })).toBe(
    "Your daily median falls by 0.11 a week over the last 9 weeks. At this pace it goes under 9.5 in about a week.",
  );
});

test("every kind of finding has words, and none of them shouts or advises", () => {
  const base = { score: 1, chart: null } as const;
  const all: CoachInsight[] = [
    {
      ...base,
      kind: "weekday",
      day: 5,
      deltaMs: -320,
      inMs: 13_700,
      restMs: 14_020,
      days: 14,
      rest: 96,
    },
    {
      ...base,
      kind: "weekday",
      day: 7,
      deltaMs: 300,
      inMs: 14_300,
      restMs: 14_000,
      days: 30,
      rest: 80,
    },
    { ...base, kind: "gap", gap: "long", deltaMs: 620, days: 9, rest: 140 },
    { ...base, kind: "gap", gap: "short", deltaMs: -200, days: 22, rest: 140 },
    { ...base, kind: "streak", deltaMs: 300, days: 31, rest: 60 },
    {
      ...base,
      kind: "after",
      what: "dnf",
      deltaMs: 710,
      times: 84,
      overMs: null,
    },
    {
      ...base,
      kind: "after",
      what: "plus2",
      deltaMs: 500,
      times: 61,
      overMs: null,
    },
    {
      ...base,
      kind: "after",
      what: "bad",
      deltaMs: 400,
      times: 122,
      overMs: 17_800,
    },
    {
      ...base,
      kind: "after",
      what: "pb",
      deltaMs: 900,
      times: 22,
      overMs: null,
    },
    {
      ...base,
      kind: "steady",
      fromShare: 0.114,
      toShare: 0.096,
      sdMs: 1380,
      solves: 500,
    },
    {
      ...base,
      kind: "slower",
      perWeekMs: 150,
      weeks: 6,
      fromMs: 13_400,
      nowMs: 14_300,
    },
    { ...base, kind: "plateau", weeks: 12, atMs: 13_920, solves: 1420 },
    {
      ...base,
      kind: "outliers",
      count: 36,
      of: 1240,
      overMs: 19_800,
      costMs: 340,
      meanMs: 14_250,
    },
    {
      ...base,
      kind: "rate",
      what: "dnf",
      from: 0.012,
      to: 0.036,
      latest: 18,
      before: 6,
      window: 500,
    },
    {
      ...base,
      kind: "rate",
      what: "plus2",
      from: 0.05,
      to: 0.02,
      latest: 10,
      before: 25,
      window: 500,
    },
    { ...base, kind: "inspection", deltaMs: -310, splitMs: 9400, sittings: 41 },
    {
      ...base,
      kind: "splits",
      part: "LL",
      thenMs: 4200,
      nowMs: 4210,
      restChange: -0.09,
      solves: 600,
    },
    {
      ...base,
      kind: "cross",
      perMoveMs: 340,
      plannedMs: 120,
      solves: 1700,
      inspectionMs: 2400,
      easyMs: 2300,
      hardMs: 2700,
    },
    {
      ...base,
      kind: "cross",
      perMoveMs: 280,
      plannedMs: 140,
      solves: 900,
      inspectionMs: 6100,
      easyMs: 4800,
      hardMs: 8200,
    },
    {
      ...base,
      kind: "cross",
      perMoveMs: 260,
      plannedMs: 130,
      solves: 400,
      inspectionMs: null,
      easyMs: null,
      hardMs: null,
    },
  ];
  for (const language of ["en", "ru"] as const)
    for (const found of all) {
      const said = line(language, found);
      expect(said).toMatch(/\d/);
      expect(said).not.toMatch(
        /!|undefined|NaN|\bshould\b|\btry\b|стоит|попробуйте/i,
      );
      expect(said.endsWith(".")).toBe(true);
      // As a line of the table: a figure and a clause, never a sentence.
      const short = coachWords[language].short(found, format);
      expect(short.figure).toMatch(/^[+−]?\d+(\.\d+)?%?$/);
      expect(short.clause.length).toBeLessThan(45);
      expect(short.clause).not.toMatch(/undefined|NaN|\.$/);
    }
  expect(line("en", all[5] as CoachInsight)).toBe(
    "The solve after a DNF is 0.71 slower than the one before it, 84 times.",
  );
  expect(line("ru", all[8] as CoachInsight)).toBe(
    "Сборка после лучшего сингла на 0.90 медленнее, чем сборка перед ним; 22 случая.",
  );
  expect(line("en", all[12] as CoachInsight)).toBe(
    "36 of your 1240 solves ran over 19.80. Without them your mean would be 0.34 lower, 13.91 instead of 14.25.",
  );
  const crosses = all.filter((found) => found.kind === "cross");
  expect(line("en", crosses[0] as CoachInsight)).toBe(
    "Each extra move in your shortest cross costs 0.34 s, over 1700 solves. Planned whole in inspection, a move would cost about 0.12 s. You inspect 2.4 s on average, about as long for a hard cross as for an easy one.",
  );
  expect(line("ru", crosses[1] as CoachInsight)).toContain(
    "4.8 с на крест до 5 ходов, 8.2 с на крест от 7 ходов.",
  );
  expect(line("en", crosses[2] as CoachInsight)).not.toContain("You inspect");
  expect(line("ru", all[13] as CoachInsight)).toBe(
    "Доля DNF выросла с 1.2% до 3.6%: 18 за последние 500 сборок против 6 за 500 до них.",
  );
});

test("the rate uses the size of the actual window", () => {
  const rate: CoachInsight = {
    kind: "rate",
    score: 1,
    chart: "spread",
    what: "dnf",
    latest: 40,
    before: 3,
    window: 321,
    from: 0.01,
    to: 0.12,
  };
  expect(line("ru", rate)).toContain("за последнюю 321 сборку");
  expect(line("ru", { ...rate, window: 322 })).toContain(
    "за последние 322 сборки",
  );
});
