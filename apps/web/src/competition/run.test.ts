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
  finishedOn,
  nextRound,
  parseRun,
  penaltyOpen,
  placeOf,
  type Run,
  type RunSolve,
  record,
  resultText,
  resume,
  roundAverage,
  runText,
  scrambleNow,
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

  test("abandoning ends the run with nothing to show", () => {
    const run = abandon(solved([10000, 11000]), T0 + 9);
    expect(run.stage).toBe("abandoned");
    expect(run.endedAt).toBe(T0 + 9);
    expect(record(begin(run), solve(1))).toBe(run);
    expect(finishedOn([run], "2026-12-13", "UTC")).toEqual([]);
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
    expect(parseRun(JSON.stringify({ v: 2 }))).toBeNull();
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

describe("runs finished on a local day", () => {
  const done = (id: string, endedAt: number): Run => ({
    ...nextRound(solved(Array.from({ length: 25 }, () => 10000)), endedAt),
    id,
  });

  test("counts runs done on that day in the person's time zone, never one in progress", () => {
    const late = Date.UTC(2026, 11, 13, 23, 30);
    const runs = [done("a", T0), done("b", late), solved([10000])];
    expect(finishedOn(runs, "2026-12-13", "UTC").map((run) => run.id)).toEqual([
      "a",
      "b",
    ]);
    // 23:30 UTC is already the 14th in Berlin.
    expect(
      finishedOn(runs, "2026-12-13", "Europe/Berlin").map((run) => run.id),
    ).toEqual(["a"]);
    expect(
      finishedOn(runs, "2026-12-14", "Europe/Berlin").map((run) => run.id),
    ).toEqual(["b"]);
  });
});

test("the events offered are those decided by an average of five", () => {
  expect(COMPETITION_EVENTS[0]).toBe("333");
  expect(COMPETITION_EVENTS).not.toContain("666");
  expect(COMPETITION_EVENTS).not.toContain("333bf");
  expect(COMPETITION_EVENTS).not.toContain("333fm");
  expect(COMPETITION_EVENTS).toContain("222");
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
