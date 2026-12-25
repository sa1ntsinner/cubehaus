import type { EventId } from "@cubehaus/core";
import { describe, expect, test } from "vitest";
import {
  abandon,
  addScramble,
  begin,
  COMPETITION_EVENTS,
  callMode,
  createRun,
  declare,
  finish,
  nextRound,
  parseRun,
  pauseLeadsOn,
  penaltyOpen,
  placeOf,
  type Run,
  type RunSolve,
  record,
  resultText,
  resume,
  roundAverage,
  roundsFinishedOn,
  roundsOf,
  runText,
  scrambleNow,
  scramblesWanted,
  summaryOf,
} from "./run";

const T0 = Date.UTC(2026, 11, 13, 10);
const solve = (timeMs: number, over: Partial<RunSolve> = {}): RunSolve => ({
  timeMs,
  plus2: 0,
  dnf: false,
  inspectionMs: 6000,
  startedAt: T0,
  ...over,
});

/** A run with every scramble drawn, as far as `count` solves of the given times. */
function solved(
  times: readonly (number | RunSolve)[],
  event: EventId = "333",
): Run {
  let run = createRun("r1", event, T0);
  for (let i = 0; i < 25; i++) run = addScramble(run, `S${i}`);
  for (const time of times) {
    if (run.stage === "pause") run = nextRound(run, T0);
    run = begin(run);
    run = record(run, typeof time === "number" ? solve(time) : time);
  }
  return run;
}

describe("the run's course", () => {
  test("starts at round 1, solve 1, waiting for its scramble", () => {
    const run = createRun("r1", "333", T0);
    expect(run.stage).toBe("solving");
    expect(placeOf(run)).toEqual({ round: 0, solve: 0, index: 0 });
    expect(scrambleNow(run)).toBeNull();
    expect(addScramble(run, "R U").scrambles).toEqual(["R U"]);
  });

  test("keeps 25 scrambles at most, so a resumed run shows the same ones", () => {
    let run = createRun("r1", "333", T0);
    for (let i = 0; i < 30; i++) run = addScramble(run, `S${i}`);
    expect(run.scrambles).toHaveLength(25);
    expect(scrambleNow(run)).toBe("S0");
  });

  test("five solves make a round and then a pause; the next round moves on", () => {
    let run = solved([10000, 11000, 12000, 13000]);
    expect(placeOf(run)).toEqual({ round: 0, solve: 4, index: 4 });
    expect(scrambleNow(run)).toBe("S4");
    run = record(begin(run), solve(14000));
    expect(run.stage).toBe("pause");
    expect(placeOf(run)).toEqual({ round: 0, solve: 5, index: 5 });
    // No solve is timed in the pause.
    expect(record(begin(run), solve(9000))).toBe(run);
    run = nextRound(run, T0 + 1);
    expect(run.stage).toBe("solving");
    expect(placeOf(run)).toEqual({ round: 1, solve: 0, index: 5 });
    expect(scrambleNow(run)).toBe("S5");
  });

  test("the fifth round's pause leads to the end, and the run is done", () => {
    const times = Array.from({ length: 25 }, (_, i) => 10000 + i * 10);
    let run = solved(times);
    expect(run.stage).toBe("pause");
    expect(run.endedAt).toBeNull();
    run = nextRound(run, T0 + 5000);
    expect(run.stage).toBe("done");
    expect(run.endedAt).toBe(T0 + 5000);
    // Done is done: nothing more is timed or declared.
    expect(record(begin(run), solve(1))).toBe(run);
    expect(declare(run, "dnf")).toBe(run);
    expect(nextRound(run, T0)).toBe(run);
  });

  test("a solve with no scramble for it is not taken", () => {
    const run = begin(createRun("r1", "333", T0));
    expect(record(run, solve(10000))).toBe(run);
  });

  test("abandoning ends the run; the round under way is no result, a finished one stays", () => {
    const run = abandon(solved([10000, 11000]), T0 + 9);
    expect(run.stage).toBe("abandoned");
    expect(run.endedAt).toBe(T0 + 9);
    expect(record(begin(run), solve(1))).toBe(run);
    expect(roundsFinishedOn([run], "2026-12-13", "UTC")).toEqual([]);
    const later = abandon(
      solved([10000, 11000, 12000, 13000, 14000, 9000]),
      T0 + 9,
    );
    expect(roundsFinishedOn([later], "2026-12-13", "UTC")).toHaveLength(1);
  });
});

describe("a judge's penalty", () => {
  test("is declared on the newest solve until the next attempt begins", () => {
    let run = solved([10000, 11000]);
    expect(penaltyOpen(run)).toBe(true);
    run = declare(run, "plus2");
    expect(run.solves[1]).toMatchObject({ plus2: 1, dnf: false });
    // Pressed again it is taken back, as on the timer.
    run = declare(run, "plus2");
    expect(run.solves[1]?.plus2).toBe(0);
    run = declare(run, "dnf");
    expect(run.solves[1]?.dnf).toBe(true);
    run = declare(run, "dnf");
    expect(run.solves[1]?.dnf).toBe(false);
    // +2 on a DNF is a +2, not one hidden under it.
    run = declare(declare(run, "dnf"), "plus2");
    expect(run.solves[1]).toMatchObject({ plus2: 1, dnf: false });
    run = begin(run);
    expect(penaltyOpen(run)).toBe(false);
    expect(declare(run, "dnf")).toBe(run);
  });

  test("never takes away what inspection gave", () => {
    let run = solved([solve(10000, { inspectionMs: 15500, plus2: 1 })]);
    run = declare(run, "plus2");
    expect(run.solves[0]?.plus2).toBe(2);
    run = declare(run, "plus2");
    expect(run.solves[0]?.plus2).toBe(1);
    run = solved([solve(10000, { inspectionMs: 17200, dnf: true })]);
    expect(declare(run, "dnf")).toBe(run);
    expect(declare(run, "plus2")).toBe(run);
  });

  test("stays open in the pause for the round's last solve, closed by the next round", () => {
    let run = solved([10000, 11000, 12000, 13000, 14000]);
    expect(run.stage).toBe("pause");
    expect(penaltyOpen(run)).toBe(true);
    run = declare(run, "dnf");
    expect(run.solves[4]?.dnf).toBe(true);
    run = nextRound(run, T0);
    expect(penaltyOpen(run)).toBe(false);
  });

  test("is not open before the first solve", () => {
    expect(penaltyOpen(createRun("r1", "333", T0))).toBe(false);
  });
});

describe("leaving and coming back", () => {
  test("between solves the run goes on where it stopped, with the same scramble", () => {
    const run = solved([10000, 11000]);
    const back = resume(parseRun(runText(run)) as Run);
    expect(back).toEqual(run);
    expect(scrambleNow(back)).toBe("S2");
  });

  test("an attempt begun and not finished counts as a DNF: no attempt is solved twice", () => {
    const run = begin(solved([10000, 11000]));
    const back = resume(parseRun(runText(run)) as Run);
    expect(back.solves).toHaveLength(3);
    expect(back.solves[2]).toMatchObject({ dnf: true, left: true });
    expect(back.begun).toBe(false);
    expect(scrambleNow(back)).toBe("S3");
    // A DNF for leaving is not taken back by hand.
    expect(penaltyOpen(back)).toBe(false);
  });

  test("an attempt left as a round's fifth brings the pause", () => {
    const back = resume(begin(solved([1, 2, 3, 4].map((n) => n * 10000))));
    expect(back.stage).toBe("pause");
  });
});

describe("WCA average of five", () => {
  test("drops the best and the worst", () => {
    expect(
      roundAverage([
        solve(10000),
        solve(12000),
        solve(11000),
        solve(9000),
        solve(20000),
      ]),
    ).toBe(11000);
  });

  test("a +2 counts in its time", () => {
    expect(
      roundAverage([
        solve(10000, { plus2: 1 }),
        solve(11000),
        solve(13000),
        solve(9000),
        solve(20000),
      ]),
    ).toBe(12000);
  });

  test("one DNF is the worst and is dropped; two make the average DNF", () => {
    expect(
      roundAverage([
        solve(10000, { dnf: true }),
        solve(11000),
        solve(12000),
        solve(13000),
        solve(9000),
      ]),
    ).toBe(12000);
    expect(
      roundAverage([
        solve(10000, { dnf: true }),
        solve(11000, { dnf: true }),
        solve(12000),
        solve(13000),
        solve(9000),
      ]),
    ).toBe(Infinity);
  });

  test("counts singles truncated to hundredths, as everywhere else", () => {
    expect(
      roundAverage([
        solve(10009),
        solve(10009),
        solve(10009),
        solve(1000),
        solve(20000),
      ]),
    ).toBe(10000);
    expect(
      roundAverage(
        [solve(10009), solve(10009), solve(10009), solve(1000), solve(20000)],
        3,
      ),
    ).toBe(10009);
  });

  test("is NaN for fewer than five", () => {
    expect(roundAverage([solve(10000)])).toBeNaN();
  });
});

describe("the summary", () => {
  const round = (base: number) => [
    base,
    base + 1000,
    base + 2000,
    base + 3000,
    base + 9000,
  ];

  test("the five averages, their mean and the worst solve", () => {
    const run = nextRound(
      solved([
        ...round(10000),
        ...round(11000),
        ...round(12000),
        ...round(13000),
        ...round(14000),
      ]),
      T0,
    );
    const summary = summaryOf(run);
    expect(summary.averages).toEqual([12000, 13000, 14000, 15000, 16000]);
    expect(summary.mean).toBe(14000);
    expect(summary.worst).toMatchObject({ index: 24, round: 4, value: 23000 });
  });

  test("averages are rounded as shown before their mean is taken", () => {
    // 10.003 ×3 at 3 places: each average 10.003; at 2 places the singles are 10.00.
    const run = solved([10003, 10003, 10003, 1000, 20000]);
    expect(summaryOf(run).averages[0]).toBe(10000);
    expect(summaryOf(run, 3).averages[0]).toBe(10003);
    // 10.0033 is shown as 10.00 and 10.0067 as 10.01: the mean is taken of those.
    const thirds = (a: number, b: number) => [a, a, b, 1000, 20000];
    const run2 = nextRound(
      solved([
        ...thirds(10000, 10010),
        ...thirds(10010, 10000),
        ...thirds(10000, 10010),
        ...thirds(10010, 10000),
        ...thirds(10010, 10000),
      ]),
      T0,
    );
    expect(summaryOf(run2).averages).toEqual([
      10000, 10010, 10000, 10010, 10010,
    ]);
    expect(summaryOf(run2).mean).toBe(10006);
  });

  test("a DNF average makes the mean a DNF; a DNF solve is the worst", () => {
    const dnf = (ms: number) => solve(ms, { dnf: true });
    const run = solved([
      ...round(10000),
      10000,
      11000,
      dnf(12000),
      dnf(13000),
      14000,
      ...round(12000),
      ...round(13000),
      ...round(14000),
    ]);
    const summary = summaryOf(run);
    expect(summary.averages[1]).toBe(Infinity);
    expect(summary.mean).toBe(Infinity);
    expect(summary.worst).toMatchObject({
      index: 7,
      round: 1,
      value: Infinity,
    });
  });

  test("an unfinished run has only the rounds it finished", () => {
    const summary = summaryOf(solved([...round(10000), 9000]));
    expect(summary.averages).toEqual([12000]);
    expect(summary.mean).toBeNaN();
  });
});

describe("stored text", () => {
  test("reads back what it wrote", () => {
    const run = declare(
      solved([10000, solve(11000, { inspectionMs: null })]),
      "plus2",
    );
    expect(parseRun(runText(run))).toEqual(run);
  });

  test("refuses what it cannot trust", () => {
    expect(parseRun(null)).toBeNull();
    expect(parseRun("")).toBeNull();
    expect(parseRun("{")).toBeNull();
    expect(parseRun("[]")).toBeNull();
    expect(parseRun(JSON.stringify({ v: 3 }))).toBeNull();
    const good = JSON.parse(runText(solved([10000])));
    expect(parseRun(JSON.stringify({ ...good, event: "nope" }))).toBeNull();
    expect(parseRun(JSON.stringify({ ...good, stage: "x" }))).toBeNull();
    expect(
      parseRun(JSON.stringify({ ...good, solves: [{ timeMs: "1" }] })),
    ).toBeNull();
    expect(
      parseRun(JSON.stringify({ ...good, scrambles: Array(26).fill("R") })),
    ).toBeNull();
    // More solves than scrambles cannot have been timed.
    expect(parseRun(JSON.stringify({ ...good, scrambles: [] }))).toBeNull();
  });

  test("a later version's extra fields are kept out, the run still reads", () => {
    const good = JSON.parse(runText(solved([10000])));
    expect(parseRun(JSON.stringify({ ...good, judge: "x" }))).toEqual(
      solved([10000]),
    );
  });
});

describe("rounds finished on a local day", () => {
  test("counts each complete round on its own day in the person's time zone, never one under way", () => {
    const late = Date.UTC(2026, 11, 13, 23, 30);
    const at = (startedAt: number) => solve(10000, { startedAt });
    const runs = [
      // A round at noon and one late that night; a third under way.
      solved([...Array(5).fill(at(T0)), ...Array(5).fill(at(late)), at(late)]),
    ];
    expect(roundsFinishedOn(runs, "2026-12-13", "UTC")).toHaveLength(2);
    // 23:30 UTC is already the 14th in Berlin.
    expect(roundsFinishedOn(runs, "2026-12-13", "Europe/Berlin")).toHaveLength(
      1,
    );
    expect(roundsFinishedOn(runs, "2026-12-14", "Europe/Berlin")).toHaveLength(
      1,
    );
  });
});

test("the events offered are those whose rounds are an average of five or a mean of three", () => {
  expect(COMPETITION_EVENTS[0]).toBe("333");
  expect(COMPETITION_EVENTS).toContain("222");
  expect(COMPETITION_EVENTS).toContain("666");
  expect(COMPETITION_EVENTS).toContain("777");
  // No inspection, or not timed: no run.
  expect(COMPETITION_EVENTS).not.toContain("333bf");
  expect(COMPETITION_EVENTS).not.toContain("333fm");
});

describe("one round, or five; the event's own format", () => {
  test("a round of one pauses after its round, leads to the end, and may go on", () => {
    let run = createRun("r1", "333", T0, 1);
    for (let i = 0; i < 25; i++) run = addScramble(run, `S${i}`);
    for (const ms of [10000, 11000, 12000, 13000, 14000])
      run = record(begin(run), solve(ms));
    expect(run.stage).toBe("pause");
    expect(pauseLeadsOn(run)).toBe(false);
    expect(finish(run, T0 + 1).stage).toBe("done");
    const more = nextRound(run, T0 + 1);
    expect(more.stage).toBe("solving");
    expect(placeOf(more).round).toBe(1);
  });

  test("a five-round run leads on to its next round until the fifth", () => {
    const run = solved([10000, 11000, 12000, 13000, 14000]);
    expect(pauseLeadsOn(run)).toBe(true);
    expect(finish(run, T0).stage).toBe("done");
  });

  test("6×6 rounds are a mean of three: three solves, none dropped", () => {
    const run = solved([60000, 62000, 64000], "666");
    expect(run.stage).toBe("pause");
    expect(placeOf(run)).toEqual({ round: 0, solve: 3, index: 3 });
    const [round] = roundsOf(run);
    expect(round?.format).toBe("mo3");
    expect(round?.average).toBe(62000);
    expect(round?.dropped.size).toBe(0);
    expect(roundAverage(run.solves, 2, "mo3")).toBe(62000);
  });

  test("an average of five keeps its best and worst places to bracket", () => {
    const [round] = roundsOf(solved([12000, 10000, 13000, 11000, 14000]));
    expect([...(round?.dropped ?? [])].sort()).toEqual([1, 4]);
    expect(round?.average).toBe(12000);
  });

  test("a run kept before the choice reads as a run of five; abandoned, none of it is a result", () => {
    const {
      rounds: _,
      v: __,
      ...old
    } = solved([10000, 11000, 12000, 13000, 14000, 9000]);
    const back = parseRun(JSON.stringify({ v: 1, ...old }));
    expect(back?.v).toBe(1);
    expect(back?.rounds).toBe(5);
    expect(roundsOf(back as Run)).toHaveLength(1);
    // It was abandoned on the word that nothing of it would be kept.
    expect(roundsOf(abandon(back as Run, T0))).toEqual([]);
    // A shape-1 run with a length, or a shape-2 run without, is not one this reads.
    expect(parseRun(JSON.stringify({ v: 1, rounds: 1, ...old }))).toBeNull();
    expect(parseRun(JSON.stringify({ v: 2, ...old }))).toBeNull();
    expect(parseRun(runText(createRun("r2", "333", T0, 1)))?.rounds).toBe(1);
  });

  test("a run of one draws its round's scrambles, and the next round's once taken on", () => {
    const run = createRun("r1", "666", T0, 1);
    expect(scramblesWanted(run)).toBe(3);
    expect(scramblesWanted(createRun("r1", "333", T0))).toBe(25);
  });
});

test("a competition always has the judge's calls: the person's sound, or the voice", () => {
  expect(callMode("off")).toBe("voice");
  expect(callMode("tick")).toBe("tick");
  expect(callMode("voice")).toBe("voice");
});

test("a solve is written as the file writes it", () => {
  expect(resultText(solve(12345))).toBe("12.34");
  expect(resultText(solve(12345), 3)).toBe("12.345");
  expect(resultText(solve(12345, { plus2: 1 }))).toBe("14.34+");
  expect(resultText(solve(12345, { plus2: 1, dnf: true }))).toBe("DNF");
});
