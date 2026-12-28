import { expect, test } from "vitest";
import {
  achievementName,
  knownAchievement,
  shownAchievements,
} from "./achievements";
import { socialStats } from "./compute";
import {
  cleanName,
  handleProblem,
  monogram,
  nameProblem,
  normalizeHandle,
  objectionable,
} from "./handle";
import { liveStreak } from "./streak";
import { checkedSummary, formatResult, withoutTimes } from "./summary";
import { profileModel } from "./view";

const day = 86_400_000;
/** Noon on a local civil day, `back` days before 2026-06-15. */
const noon = (back: number) => new Date(2026, 5, 15 - back, 12, 0, 0).getTime();
const now = noon(0) + 3_600_000;

function series(event: string, solves: readonly [at: number, ms: number][]) {
  return {
    event,
    kind: "time" as const,
    values: Float64Array.from(solves, ([, ms]) => ms),
    startedAt: Float64Array.from(solves, ([at]) => at),
    session: solves.map(() => 0),
  };
}

test("a handle is 3 to 20 of a-z, 0-9 and _, not a reserved word, not abuse", () => {
  expect(normalizeHandle(" @Feliks_Z ")).toBe("feliks_z");
  expect(handleProblem("feliks_z")).toBeNull();
  expect(handleProblem("ab")).toBe("handle_form");
  expect(handleProblem("a".repeat(21))).toBe("handle_form");
  expect(handleProblem("with-dash")).toBe("handle_form");
  expect(handleProblem("Upper")).toBe("handle_form");
  expect(handleProblem("admin")).toBe("handle_reserved");
  expect(handleProblem("cubehaus_team")).toBe("handle_reserved");
  expect(handleProblem("fuck_you")).toBe("handle_refused");
  expect(handleProblem("sh1t")).toBe("handle_refused");
});

test("the filter catches the obvious and leaves ordinary names alone", () => {
  for (const text of ["f u c k", "Fück", "хуй", "ПИЗДЕЦ", "n1gger", "pussy"])
    expect(objectionable(text), text).toBe(true);
  for (const text of [
    "Dickson",
    "Asuka",
    "Yoshito",
    "Хачатурян",
    "Scunthorpe",
    "Max Park",
    "Ожидание",
    "grape",
    "Cassie",
  ])
    expect(objectionable(text), text).toBe(false);
});

test("a name is one clean line of at most 40 characters", () => {
  expect(cleanName("  Max \n Park‮ ")).toBe("Max Park");
  expect(nameProblem("Max Park")).toBeNull();
  expect(nameProblem("")).toBeNull();
  expect(nameProblem("x".repeat(41))).toBe("name_form");
  expect(nameProblem("see https://example.com")).toBe("name_form");
  expect(nameProblem("fuck")).toBe("name_refused");
  expect(monogram("", "max")).toBe("M");
  expect(monogram("Юрий", null)).toBe("Ю");
});

test("names in both languages, and only for ids that exist", () => {
  expect(achievementName("solves:10000", "en")).toBe("10,000 solves");
  expect(achievementName("solves:10000", "ru")).toBe("10 000 сборок");
  expect(achievementName("streak:30", "ru")).toBe("30 дней подряд");
  expect(achievementName("s:333:10", "en")).toBe("3×3 single sub-10");
  expect(achievementName("a5:444:90", "en")).toBe("4×4 ao5 sub-1:30");
  expect(achievementName("s:333fm:30", "en")).toBe("FMC sub-30");
  expect(achievementName("s:222:1.5", "ru")).toBe("2×2 сингл sub-1.5");
  expect(achievementName("years:5", "ru")).toBe("5 лет с кубиком");
  expect(achievementName("years:2", "ru")).toBe("2 года с кубиком");
  expect(achievementName("back:1", "en")).toBe("Back after a year");
  expect(achievementName("bld:333bf", "en")).toBe("3BLD success");
  expect(knownAchievement("s:333:11")).toBe(true);
  expect(knownAchievement("s:333:19")).toBe(false);
  expect(knownAchievement("solves:7")).toBe(false);
  expect(knownAchievement("<script>")).toBe(false);
  expect(achievementName("nope", "en")).toBeNull();
});

test("of a ladder only the furthest step is shown, habits before barriers", () => {
  const shown = shownAchievements(
    [
      "s:333:20",
      "solves:100",
      "s:333:15",
      "solves:1000",
      "a5:333:20",
      "streak:7",
      "s:222:5",
      "pll",
    ].map((id) => ({ id })),
  ).map(({ id }) => id);
  expect(shown).toEqual([
    "streak:7",
    "solves:1000",
    "pll",
    "s:333:15",
    "a5:333:20",
    "s:222:5",
  ]);
});

test("the streak holds through today until the day ends, then is gone", () => {
  const solved = (backs: number[]) =>
    socialStats({
      series: [
        series(
          "333",
          backs.map((b) => [noon(b), 12_000]),
        ),
      ],
      trainer: { pll: 0, oll: 0 },
      now,
    });
  expect(solved([3, 2, 1, 0]).streak).toEqual({ days: 4, today: true });
  expect(solved([3, 2, 1]).streak).toEqual({ days: 3, today: false });
  expect(solved([4, 3, 2]).streak).toEqual({ days: 0, today: false });
  expect(solved([9, 8, 7, 6, 5, 1]).longest).toBe(5);
});

test("a viewer sees a published streak by the owner's clock", () => {
  const published = { streak: 12, last: "2026-06-15", off: 120 };
  const at = (iso: string) => Date.parse(iso);
  expect(liveStreak(published, at("2026-06-15T20:00:00Z"))).toEqual({
    days: 12,
    today: true,
  });
  // 22:30 UTC is already the 16th at UTC+2: yesterday's run, not yet grown today.
  expect(liveStreak(published, at("2026-06-15T22:30:00Z"))).toEqual({
    days: 12,
    today: false,
  });
  expect(liveStreak(published, at("2026-06-16T22:30:00Z"))).toEqual({
    days: 0,
    today: false,
  });
  expect(liveStreak({ streak: 0, last: null, off: 0 }, 0).days).toBe(0);
});

test("long averages count in whole seconds before awarding a barrier", () => {
  const { summary, earned } = socialStats({
    series: [
      series(
        "777",
        [710000, 719000, 720000, 720000, 725000].map((ms, i) => [
          noon(4 - i),
          ms,
        ]),
      ),
    ],
    trainer: { pll: 0, oll: 0 },
    now,
  });
  // The counted three average 11:59.667, which rounds to 12:00.
  expect(summary.bests[0]?.a5).toBe(720000);
  expect(earned.map(({ id }) => id)).not.toContain("a5:777:720");
  expect(summary.pb).toMatchObject({ k: "a5", v: 720000 });
});

test("a solve dated years ahead earns nothing, and the profile is still taken", () => {
  const { summary, earned } = socialStats({
    series: [
      series("333", [
        [noon(2), 12_000],
        [noon(1), 11_000],
        [Date.UTC(2101, 0, 2), 9_000],
      ]),
    ],
    trainer: { pll: 0, oll: 0 },
    now,
  });
  expect(earned.filter(({ at }) => (at ?? 0) > now)).toEqual([]);
  expect(checkedSummary(JSON.parse(JSON.stringify(summary)))).not.toBeNull();
});

test("bests, barriers with the moment they fell, and the newest best", () => {
  const solves: [number, number][] = [];
  for (let i = 0; i < 120; i++)
    solves.push([noon(130 - i), i === 60 ? 9_870 : 14_000 - i * 10]);
  const stats = socialStats({
    series: [series("333", solves), series("222", [[noon(2), 4_500]])],
    trainer: { pll: 21, oll: 56 },
    now,
  });
  const ids = stats.earned.map(({ id }) => id);
  expect(ids).toContain("solves:100");
  expect(ids).toContain("s:333:10");
  expect(ids).not.toContain("s:333:9");
  expect(ids).toContain("a5:333:15");
  expect(ids).toContain("ao100");
  expect(ids).toContain("streak:100");
  expect(ids).toContain("days:100");
  expect(ids).toContain("s:222:5");
  expect(ids).toContain("pll");
  expect(ids).not.toContain("oll");
  expect(stats.earned.find(({ id }) => id === "s:333:10")?.at).toBe(noon(70));
  const cube = stats.summary.bests.find(({ e }) => e === "333");
  expect(cube?.s).toBe(9_870);
  expect(cube?.a100).not.toBeNull();
  expect(stats.summary.bests.find(({ e }) => e === "222")).toEqual({
    e: "222",
    s: 4_500,
    a5: null,
    a12: null,
    a100: null,
  });
  expect(stats.summary.solves).toBe(121);
  expect(stats.summary.cal).toHaveLength(371);
  expect(stats.summary.cal.at(-1)).toBe("0");
  expect(stats.summary.cal.at(-3)).not.toBe("0");
  expect(stats.summary.pb).toEqual({ e: "222", k: "s", v: 4_500, at: noon(2) });
  // The same solves give the same answer.
  expect(
    socialStats({
      series: [series("333", solves), series("222", [[noon(2), 4_500]])],
      trainer: { pll: 21, oll: 56 },
      now,
    }),
  ).toEqual(stats);
});

test("a barrier and the first ao100 take an average of one session, never of two", () => {
  // Three quick solves end one session and two begin the next; a hundred solves in all.
  const solves: [number, number][] = Array.from({ length: 100 }, (_, i) => [
    noon(1) + i * 1000,
    i >= 47 && i < 52 ? 9_000 : 20_500,
  ]);
  const all = series("333", solves);
  const ids = (session: number[]) =>
    socialStats({
      series: [{ ...all, session }],
      trainer: { pll: 0, oll: 0 },
      now,
    }).earned.map(({ id }) => id);
  const one = ids(solves.map(() => 0));
  expect(one).toContain("a5:333:10");
  expect(one).toContain("ao100");
  const two = ids(solves.map((_, i) => (i < 50 ? 0 : 1)));
  expect(two).toContain("s:333:10");
  expect(two).not.toContain("a5:333:10");
  expect(two).toContain("a5:333:20");
  expect(two).not.toContain("ao100");
  // Every habit is counted over both.
  expect(two).toContain("solves:100");
});

test("the calendar ranks a day among the person's own days: one huge day does not pale the rest", () => {
  // Eight days of 1 to 8 solves, then a day of 400.
  const solves: [number, number][] = [];
  for (let back = 8; back >= 1; back--)
    for (let n = 0; n < 9 - back; n++)
      solves.push([noon(back) + n * 1000, 12_000]);
  for (let n = 0; n < 400; n++) solves.push([noon(0) + n * 1000, 12_000]);
  const stats = socialStats({
    series: [series("333", solves)],
    trainer: { pll: 0, oll: 0 },
    now,
  });
  expect(stats.summary.cal.slice(-9)).toBe("111223344");
});

test("a DNF never sets a best; a comeback and a busy day are noticed", () => {
  const busy: [number, number][] = Array.from({ length: 100 }, (_, i) => [
    noon(0) + i * 1000,
    Infinity,
  ]);
  const stats = socialStats({
    series: [
      series("333", [[noon(500), 20_000], ...busy]),
      series("333bf", [
        [noon(3), Infinity],
        [noon(2), 95_000],
      ]),
    ],
    trainer: { pll: 0, oll: 0 },
    now,
  });
  const ids = stats.earned.map(({ id }) => id);
  expect(ids).toContain("back:1");
  expect(ids).toContain("day:100");
  expect(ids).toContain("bld:333bf");
  expect(ids).toContain("years:1");
  expect(stats.summary.bests.find(({ e }) => e === "333")?.s).toBe(20_000);
  expect(stats.summary.bests.find(({ e }) => e === "333")?.a5).toBeNull();
});

test("the server can read every displayed achievement in a large multi-event history", () => {
  const { earned, summary } = socialStats({
    series: [
      "333",
      "222",
      "444",
      "555",
      "333oh",
      "clock",
      "minx",
      "pyram",
      "skewb",
      "sq1",
    ].map((event) =>
      series(
        event,
        Array.from({ length: 100 }, (_, i) => [noon(99 - i), 8_000]),
      ),
    ),
    trainer: { pll: 21, oll: 57 },
    now,
  });
  expect(earned.length).toBeGreaterThan(200);
  const published = checkedSummary(summary);
  expect(published).not.toBeNull();
  expect(
    shownAchievements((published?.ach ?? []).map(([id, at]) => ({ id, at }))),
  ).toEqual(
    shownAchievements(earned).map(({ id, at }) => ({ id, at: at ?? 0 })),
  );
});

test("the server keeps real leap days and rejects dates that roll into another month", () => {
  const { summary } = socialStats({
    series: [],
    trainer: { pll: 0, oll: 0 },
    now,
  });
  expect(checkedSummary({ ...summary, end: "2024-02-29" })).not.toBeNull();
  expect(checkedSummary({ ...summary, end: "2025-02-29" })).toBeNull();
  expect(checkedSummary({ ...summary, last: "2026-04-31" })).toBeNull();
});

test("profile bests and newest records must name an actual puzzle", () => {
  const { summary } = socialStats({
    series: [series("333", [[now, 9_500]])],
    trainer: { pll: 0, oll: 0 },
    now,
  });
  expect(
    checkedSummary({
      ...summary,
      bests: [{ ...summary.bests[0], e: "constructor" }],
    }),
  ).toBeNull();
  expect(
    checkedSummary({ ...summary, pb: { ...summary.pb, e: "toString" } }),
  ).toBeNull();
});

test("the server keeps a summary only as it must be, and can strip its times", () => {
  const { summary } = socialStats({
    series: [series("333", [[now - day, 9_500]])],
    trainer: { pll: 21, oll: 0 },
    now,
  });
  const round = JSON.parse(JSON.stringify(summary));
  expect(checkedSummary(round)).toEqual(summary);
  expect(checkedSummary({ ...round, v: 2 })).toBeNull();
  expect(checkedSummary({ ...round, cal: "5" })).toBeNull();
  expect(checkedSummary({ ...round, streak: -1 })).toBeNull();
  expect(checkedSummary({ ...round, bests: [{ e: "x" }] })).toBeNull();
  expect(checkedSummary({ ...round, last: "<b>" })).toBeNull();
  // An id of a newer version is dropped, the rest kept.
  expect(
    checkedSummary({ ...round, ach: [...round.ach, ["future:1", 0]] })?.ach,
  ).toEqual(summary.ach);
  const quiet = withoutTimes(summary);
  expect(quiet.bests).toEqual([]);
  expect(quiet.pb).toBeNull();
  expect(quiet.ach.map(([id]) => id)).toEqual(["pll"]);
  expect(formatResult("333", 9_870)).toBe("9.87");
  expect(formatResult("444", 62_340)).toBe("1:02.34");
  expect(formatResult("333fm", 27_000)).toBe("27");
  // From ten minutes whole seconds, as the timer has it.
  expect(formatResult("555bf", 638_000)).toBe("10:38");
  expect(formatResult("555bf", 3_723_000, true)).toBe("1:02:03");
});

test("an achievement's Russian day is written as every other date is", () => {
  const summary = checkedSummary({
    ...socialStats({
      series: [series("333", [[noon(0), 9_000]])],
      trainer: { pll: 0, oll: 0 },
      now,
    }).summary,
    ach: [["pll", Date.UTC(2026, 10, 3)]],
  });
  const profile = {
    handle: "anna_cubes",
    name: "Anna",
    photo: null,
    wcaId: null,
    times: true,
    summary,
  };
  const day = (language: "en" | "ru") =>
    profileModel(profile, language, now).earned[0]?.date;
  expect(day("ru")).toBe("3 нояб. 2026");
  expect(day("en")).toBe("3 Nov 2026");
});
