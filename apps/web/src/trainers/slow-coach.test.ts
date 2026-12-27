import { describe, expect, it } from "vitest";
import { LOG, slowAttempt } from "./log";
import { stepRate } from "./metronome";
import {
  allSolves,
  atRate,
  beatOf,
  isBest,
  paceOffer,
  type Run,
  rowOf,
  runOf,
  STEADY_TICKS,
  suggestedRate,
  ticksIn,
  usualAt,
  verdictOf,
} from "./slow-coach";

const runs = (rate: number, ...ticks: number[]): Run[] =>
  ticks.map((count, index) => ({
    rate,
    ticks: count,
    ms: ((count - 1) / rate) * 1000,
    at: index,
  }));

describe("slow turning: a rate from the person's own times", () => {
  it("is about 60 % of their pace, on the half grid", () => {
    // 20 s: 58 / 20 = 2.9 turns per second, 60 % of it 1.74, so 1.5.
    expect(suggestedRate(Array(12).fill(20_000))).toBe(1.5);
    // 12 s: 4.83, 2.9, so 3.
    expect(suggestedRate(Array(12).fill(12_000))).toBe(3);
    // 8 s: 7.25, 4.35, so 4.5.
    expect(suggestedRate(Array(12).fill(8_000))).toBe(4.5);
  });

  it("reads the median, so one slow or lucky solve does not move it", () => {
    const times = [12_000, 12_100, 11_900, 12_050, 95_000, 3_000, 12_000];
    expect(suggestedRate(times)).toBe(3);
  });

  it("stays between 1 and 6", () => {
    expect(suggestedRate(Array(8).fill(120_000))).toBe(1);
    expect(suggestedRate(Array(8).fill(3_000))).toBe(6);
  });

  it("needs five timed results; a DNF is not one", () => {
    expect(suggestedRate([12_000, 12_000, 12_000, 12_000])).toBeNull();
    expect(
      suggestedRate([12_000, 12_000, 12_000, 12_000, Number.NaN]),
    ).toBeNull();
    expect(suggestedRate([])).toBeNull();
  });

  it("knows what was usual at any moment, from the solves made by then", () => {
    const solves = [12_000, 11_000].flatMap((ms, half) =>
      Array.from({ length: 60 }, (_, i) => ({ at: half * 60 + i, ms })),
    );
    const at = usualAt([...solves, { at: 60, ms: Number.NaN }], 9_000);
    // Before the first of them: as the first of them were.
    expect(at(3)).toBe(12_000);
    expect(usualAt(solves.slice(0, 4), 9_000)(3)).toBe(9_000);
    // Brought from an app that keeps only the day, they share one moment and are all there.
    const day = Array.from({ length: 40 }, (_, i) => ({
      at: 0,
      ms: 15_000 + i,
    }));
    const open = [...day.slice(-3), { at: 7, ms: 14_000 }];
    expect(allSolves(day, open)).toHaveLength(41);
    expect(usualAt(allSolves(day, open), null)(9)).not.toBeNull();
    expect(at(4)).toBe(12_000);
    expect(at(59)).toBe(12_000);
    expect(at(119)).toBe(11_000);
    expect(at(1e9)).toBe(11_000);
  });

  it("reads the newest fifty", () => {
    const old = Array(60).fill(40_000);
    const recent = Array(50).fill(12_000);
    expect(suggestedRate([...old, ...recent])).toBe(3);
  });
});

describe("slow turning: ticks", () => {
  it("counts the first tick on the release, then one each interval", () => {
    expect(ticksIn(0, 3)).toBe(1);
    expect(ticksIn(332, 3)).toBe(1);
    expect(ticksIn(334, 3)).toBe(2);
    expect(ticksIn(1000, 3)).toBe(4);
    expect(ticksIn(20_000, 3)).toBe(61);
    expect(ticksIn(1000, 2.5)).toBe(3);
  });

  it("is nothing for a run that is not one", () => {
    expect(ticksIn(-5, 3)).toBe(0);
    expect(ticksIn(Number.NaN, 3)).toBe(0);
    expect(ticksIn(1000, 0)).toBe(0);
  });

  it("reads back from what is stored", () => {
    const row = slowAttempt(
      { rate: 3, scramble: "R U", runMs: 20_000, inspectionMs: 7_200 },
      1234,
    );
    expect(row.setId).toBe(LOG.slow);
    expect(row.caseId).toBe("3");
    expect(row.execMs).toBe(20_000);
    expect(row.recogMs).toBe(7_200);
    expect(row.missed).toBe(false);
    expect(runOf(row)).toEqual({ rate: 3, ticks: 61, ms: 20_000, at: 1234 });
    const long = slowAttempt(
      { rate: 2.5, scramble: "R", runMs: 40_000, inspectionMs: null },
      1,
    );
    expect(long.caseId).toBe("2.5");
    expect(long.recogMs).toBeNull();
    // 101 ticks: it did not keep to the beat.
    expect(long.missed).toBe(true);
    expect(long.grade).toBe("again");
  });
});

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const START = Date.UTC(2026, 11, 1, 9);
/** Runs a minute apart, after two that warm up; a pace is `[rate, ...ticks]`. */
const sitting = (at: number, ...paces: readonly number[][]): Run[] =>
  paces
    .flatMap(([rate = 3, ...ticks]) => ticks.map((count) => ({ rate, count })))
    .map(({ rate, count }, index) => ({
      rate,
      ticks: count,
      ms: ((count - 1) / rate) * 1000,
      at: at + index * MINUTE,
    }));
const kept = (n: number) => Array<number>(n).fill(62);
const lost = (n: number) => Array<number>(n).fill(95);
const offered = (all: Run[], rate: number, own: number | null = null) =>
  paceOffer(all, rate, {
    now: (all.at(-1)?.at ?? 0) + MINUTE,
    own: () => own,
  })?.to ?? null;
/** Every offer of a history as it is lived: `run:from>to`; `take` follows each. */
const lived = (
  count: number,
  ticks: (rate: number, n: number) => number,
  { rate = 3, take = true, aDay = 20, own = null as number | null } = {},
) => {
  const all: Run[] = [];
  const said: string[] = [];
  for (let n = 0; n < count; n++) {
    const at = START + Math.floor(n / aDay) * DAY + (n % aDay) * MINUTE;
    all.push(...sitting(at, [rate, ticks(rate, n)]));
    const to = offered(all, rate, own);
    if (to === null) continue;
    said.push(`${n + 1}:${rate}>${to}`);
    if (take) rate = to;
  }
  return { said, rate };
};

describe("slow turning: a faster pace", () => {
  it("is offered after five solves in a row that kept it, never sooner", () => {
    for (let n = 1; n < 5; n++)
      expect(offered(sitting(START, [3, ...kept(n)]), 3), `${n}`).toBeNull();
    expect(offered(sitting(START, [3, ...kept(5)]), 3)).toBe(3.5);
    expect(offered(sitting(START, [2.5, ...kept(5)]), 2.5)).toBe(3);
    // A typed pace goes on to the next half.
    expect(offered(sitting(START, [3.3, ...kept(5)]), 3.3)).toBe(3.5);
  });

  it("waits while one of the five was not kept", () => {
    const one = STEADY_TICKS + 1;
    expect(offered(sitting(START, [3, 62, 62, one, 62, 62]), 3)).toBeNull();
    expect(
      offered(sitting(START, [3, 62, 62, one, 62, 62, 62, 62, 62]), 3),
    ).toBe(3.5);
  });

  it("goes over the days, and starts anew after two weeks away", () => {
    const first = sitting(START, [3, ...kept(3)]);
    expect(
      offered([...first, ...sitting(START + DAY, [3, ...kept(2)])], 3),
    ).toBe(3.5);
    expect(
      offered([...first, ...sitting(START + 20 * DAY, [3, ...kept(2)])], 3),
    ).toBeNull();
    const five = sitting(START, [3, ...kept(5)]);
    expect(
      paceOffer(five, 3, { now: START + 20 * DAY, own: () => null }),
    ).toBeNull();
  });

  it("is not earned by running ahead of the beat: that did not keep it either", () => {
    // Five usual solves of 11.5 s with the metronome merely on.
    expect(offered(sitting(START, [3, 35, 35, 35, 35, 35]), 3)).toBeNull();
    expect(offered(sitting(START, [3, 62, 62, 62, 35, 62]), 3)).toBeNull();
  });

  it("is five in a row in truth: a cold solve that got away breaks the row", () => {
    // Two a day, one kept and one lost.
    const { said } = lived(40, (_, n) => (n % 2 ? 95 : 62), {
      take: false,
      aDay: 2,
    });
    expect(said.filter((each) => each.endsWith("3>3.5"))).toEqual([]);
    const first = sitting(START, [3, ...kept(4)]);
    const next = sitting(START + DAY, [3, 75, ...kept(4)]);
    expect(offered([...first, ...next], 3)).toBeNull();
    expect(
      offered([...first, ...sitting(START + DAY, [3, 75, ...kept(5)])], 3),
    ).toBe(3.5);
  });

  it("is not earned with long stops made up for by quick turns", () => {
    const cube = (missed: number) =>
      sitting(START, [3, ...kept(5)]).map((run) => ({
        ...run,
        turns: 58,
        missed,
      }));
    expect(offered(cube(19), 3)).toBeNull();
    expect(offered(cube(2), 3)).toBe(3.5);
  });

  it("is not earned with many short stops either: every beat that passed counts", () => {
    // Fifty-eight turns in 20 s at 3 a second, ten of the pauses a whole second long.
    const moves = Array.from(
      { length: 58 },
      (_, i) => "RUFLDB"[i % 6] as string,
    );
    let at = 0;
    const offsets = moves.map((_, i) => {
      if (i > 0) at += i % 5 === 0 && i <= 50 ? 1000 : 213;
      return at;
    });
    const beat = beatOf(moves, offsets, 3);
    expect(beat).toMatchObject({ turns: 58, stops: 10, missed: 20 });
    const five = sitting(START, [3, ...kept(5)]).map((run) => ({
      ...run,
      ...beat,
    }));
    expect(offered(five, 3)).toBeNull();
  });

  it("says what was measured: the ticks, or the turns of a smart cube", () => {
    const by = (all: Run[]) =>
      paceOffer(all, 3, { now: START + 10 * MINUTE, own: () => null })?.within;
    const five = sitting(START, [3, ...kept(5)]);
    expect(by(five)).toBe(STEADY_TICKS);
    expect(
      by(five.map((run) => ({ ...run, turns: 58, stops: 0, longestMs: 0 }))),
    ).toBeNull();
    // Four solves of 80 turns judged by the cube, and one stopped by hand: no one figure
    // holds for all five.
    const mixed = sitting(START, [3, 84, 84, 84, 84, 62]).map((run, i) =>
      i < 4 ? { ...run, turns: 80, stops: 0, longestMs: 0 } : run,
    );
    expect(offered(mixed, 3)).toBe(3.5);
    expect(by(mixed)).toBeNull();
  });

  it("goes no higher than the person solves", () => {
    // 58 turns in 11.5 s: 5.04 a second. In 12 s: 4.83, so 4.5 is the last.
    expect(offered(sitting(START, [4.5, ...kept(5)]), 4.5, 11_500)).toBe(5);
    expect(offered(sitting(START, [5, ...kept(5)]), 5, 11_500)).toBeNull();
    expect(offered(sitting(START, [4, ...kept(5)]), 4, 12_000)).toBe(4.5);
    expect(offered(sitting(START, [4.5, ...kept(5)]), 4.5, 12_000)).toBeNull();
    expect(offered(sitting(START, [10, ...kept(5)]), 10)).toBeNull();
  });

  it("was not passed over while the person's own pace kept it from being shown", () => {
    // Sixty at 4.5 with solves of 12 s, where 4.5 is the last; then solves of 11.5 s.
    const all = sitting(START, [4.5, ...kept(61)]);
    const quicker = START + 60 * MINUTE;
    const own = (at: number) => (at < quicker ? 12_000 : 11_500);
    const now = quicker + MINUTE;
    expect(paceOffer(all.slice(0, 60), 4.5, { now, own })).toBeNull();
    expect(paceOffer(all, 4.5, { now, own })?.to).toBe(5);
  });

  it("is for the pace in use", () => {
    expect(offered(sitting(START, [3, ...kept(5)]), 4)).toBeNull();
    expect(
      offered(sitting(START, [2, ...kept(4)], [3, ...kept(1)]), 3),
    ).toBeNull();
  });
});

describe("slow turning: a slower pace", () => {
  it("is offered when four of the last five got away, the newest with them", () => {
    const warm = kept(2);
    expect(offered(sitting(START, [4, ...warm, ...lost(3)]), 4)).toBeNull();
    expect(offered(sitting(START, [4, ...warm, ...lost(4)]), 4)).toBe(3.5);
    expect(offered(sitting(START, [4, ...warm, 95, 95, 74, 95, 95]), 4)).toBe(
      3.5,
    );
    expect(
      offered(sitting(START, [4, ...warm, 95, 95, 95, 95, 62]), 4),
    ).not.toBe(4.5);
  });

  it("is not offered for a few pauses: that is what is being practised", () => {
    expect(offered(sitting(START, [3, 76, 78, 80, 74, 79, 77]), 3)).toBeNull();
  });

  it("does not count the first two of a day against anybody", () => {
    expect(offered(sitting(START, [3, 95, 95, 62, 95, 95]), 3)).toBeNull();
    expect(offered(sitting(START, [3, ...lost(5)]), 3)).toBeNull();
    expect(offered(sitting(START, [3, ...lost(7)]), 3)).toBe(2.5);
  });

  it("goes no lower than one a second", () => {
    expect(offered(sitting(START, [1, ...lost(8)]), 1)).toBeNull();
  });

  it("is offered to somebody who makes only two solves a day", () => {
    const { said } = lived(12, () => 95, { rate: 4, take: false, aDay: 2 });
    expect(said).toEqual(["7:4>3.5"]);
  });

  it("is never the answer to the fewest ticks so far", () => {
    expect(offered(sitting(START, [4, 99, 98, 97, 96, 95, 94, 93]), 4)).toBe(
      null,
    );
  });
});

describe("slow turning: an offer does not nag", () => {
  it("is gone after the next solve at the same pace, and waits ten more", () => {
    for (let more = 1; more < 10; more++)
      expect(
        offered(sitting(START, [3, ...kept(5 + more)]), 3),
        `${more}`,
      ).toBeNull();
    expect(offered(sitting(START, [3, ...kept(15)]), 3)).toBe(3.5);
    // Passed over twice, it waits twice as long.
    expect(offered(sitting(START, [3, ...kept(25)]), 3)).toBeNull();
    expect(offered(sitting(START, [3, ...kept(35)]), 3)).toBe(3.5);
  });

  it("taken, says nothing until the new pace has been judged by itself", () => {
    expect(
      offered(sitting(START, [3, ...kept(5)], [3.5, ...lost(3)]), 3.5),
    ).toBeNull();
    expect(
      offered(sitting(START, [3, ...kept(5)], [3.5, ...kept(4)]), 3.5),
    ).toBeNull();
  });

  it("is not passed over by a run let go of, nor by a cold one that went badly", () => {
    const five = sitting(START, [3, ...kept(5)]);
    const raised = five.at(-1)?.at;
    for (const after of [
      sitting(START + 10 * MINUTE, [3, 1]),
      sitting(START + 10 * MINUTE, [4, 1]),
      sitting(START + DAY, [3, 95]),
      sitting(START + DAY, [3, 75]),
    ])
      expect(
        paceOffer([...five, ...after], 3, {
          now: START + DAY + MINUTE,
          own: () => null,
        }),
      ).toMatchObject({ to: 3.5, at: raised });
  });

  it("a run let go of at another pace takes nothing away", () => {
    expect(offered(sitting(START, [3, ...kept(4)], [4, 1], [3, 62]), 3)).toBe(
      3.5,
    );
  });

  it("remembers what was passed over when the pace is changed by hand", () => {
    const all: Run[] = [];
    let said = 0;
    for (let block = 0; block < 20; block++)
      for (let n = 0; n < 5; n++) {
        const rate = block % 2 ? 4 : 3;
        all.push(...sitting(START + all.length * MINUTE, [rate, 62]));
        if (offered(all, rate) !== null) said++;
      }
    expect(said).toBeLessThanOrEqual(6);
  });

  it("a faster pace passed over does not silence the slower one", () => {
    const all = sitting(START, [3, ...kept(6), ...lost(4)]);
    expect(offered(all, 3)).toBe(2.5);
  });

  it("does not depend on the order of the list, nor on a clock once wrong", () => {
    const all = sitting(START, [3, ...kept(5)]);
    expect(offered([...all].reverse(), 3)).toBe(3.5);
    const future = sitting(START + 400 * DAY, [3, 95]);
    const now = { now: START + 10 * MINUTE, own: () => null };
    expect(paceOffer([...future, ...all], 3, now)?.to).toBe(3.5);
    expect(paceOffer([...all, ...future], 3, now)?.to).toBe(3.5);
  });

  it("asks for twice as many each time a pace was tried and did not hold", () => {
    // The beat holds at 3 and never at 3.5, and every offer is taken.
    const { said } = lived(300, (rate) => (rate <= 3 ? 62 : 95));
    const ups = said
      .filter((each) => each.endsWith("3>3.5"))
      .map((each) => Number.parseInt(each, 10));
    const waits = ups.slice(1).map((n, i) => n - (ups[i] as number));
    expect(ups.length).toBeLessThanOrEqual(6);
    expect(waits[0]).toBeGreaterThanOrEqual(10);
    for (const [i, wait] of waits.entries())
      if (i > 0 && i < 4) expect(wait).toBeGreaterThan(waits[i - 1] as number);
  });

  it("follows somebody who gets steadily better", () => {
    const { rate, said } = lived(200, (at, n) =>
      Math.round(58 + Math.max(0, (at - 2.5 - n / 50) * 14)),
    );
    expect(rate).toBeGreaterThanOrEqual(5.5);
    // Up all the way.
    expect(
      said.every((each) => {
        const [from = 0, to = 0] = (each.split(":")[1] ?? "")
          .split(">")
          .map(Number);
        return to > from;
      }),
    ).toBe(true);
  });

  it("asks for ten in a row before a pace just come down from", () => {
    const down = (n: number) =>
      sitting(START, [3.5, 62, 62, ...lost(4)], [3, ...kept(n)]);
    expect(offered(down(5), 3)).toBeNull();
    expect(offered(down(9), 3)).toBeNull();
    expect(offered(down(10), 3)).toBe(3.5);
  });

  it("never turns round within five solves, whatever the results", () => {
    // A person who takes every offer, with results drawn from every kind.
    let seed = 7;
    const chance = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    for (let person = 0; person < 40; person++) {
      const runs: Run[] = [];
      let rate = 3;
      let since = 0;
      for (let n = 0; n < 150; n++) {
        const count = [35, 62, 74, 95][Math.floor(chance() * 4)] as number;
        runs.push(...sitting(START + n * 5 * MINUTE, [rate, count]));
        since++;
        const next = offered(runs, rate);
        if (next === null) continue;
        expect(since).toBeGreaterThanOrEqual(5);
        expect(Math.abs(next - rate)).toBe(0.5);
        rate = next;
        since = 0;
      }
    }
  });
});

describe("slow turning: solves longer than most", () => {
  it("are found out when a slower beat does not shorten them", () => {
    // Ninety turns, each on its tick: walked down once or twice, then up again.
    const { said, rate } = lived(80, () => 90);
    expect(said.slice(0, 2)).toEqual(["7:3>2.5", "12:2.5>2"]);
    expect(rate).toBeGreaterThan(3);
  });

  it("are not believed of somebody quick, nor past any method's length", () => {
    expect(lived(80, () => 90, { own: 12_000 }).rate).toBe(1);
    expect(lived(80, () => 130).rate).toBe(1);
  });

  it("are known at once from a smart cube, and stay known without it", () => {
    const cube = sitting(START, [3, ...Array<number>(5).fill(90)]).map(
      (run) => ({ ...run, turns: 88, stops: 0, longestMs: 0 }),
    );
    expect(offered(cube, 3)).toBe(3.5);
    const after = sitting(START + 20 * MINUTE, [
      3.5,
      ...Array<number>(5).fill(90),
    ]);
    expect(offered([...cube, ...after], 3.5)).toBe(4);
  });
});

describe("slow turning: a solve read from the cube's own turns", () => {
  const beat = (moves: string, gaps: readonly number[] = []) => {
    const list = moves.split(" ");
    let at = 0;
    return beatOf(
      list,
      list.map((_, i) => {
        if (i > 0) at += gaps[i] ?? 333;
        return at;
      }),
      3,
    );
  };

  it("counts what a hand does as one turn: a half turn, a slice", () => {
    expect(beat("R U R' U'").turns).toBe(4);
    expect(beat("R U U R'", [0, 333, 120, 333]).turns).toBe(3);
    expect(beat("R L' U", [0, 30, 333]).turns).toBe(2);
    // The same face twice, a beat apart, is two turns.
    expect(beat("R U U R'").turns).toBe(4);
  });

  it("counts the stops, and the longest of them", () => {
    expect(beat("R U R' U'")).toMatchObject({ stops: 0 });
    expect(beat("R U R' U'", [0, 333, 1333, 333])).toMatchObject({
      stops: 1,
      longestMs: 1333,
    });
    // A turn a little late is no stop.
    expect(beat("R U R' U'", [0, 420, 300, 450]).stops).toBe(0);
  });

  it("judges by its turns, not by a usual solve's length", () => {
    // 80 ticks for 76 turns kept the beat; 66 for 46 turns did not.
    expect(verdictOf({ turns: 76, ticks: 80 })).toBe("kept");
    expect(verdictOf({ turns: 46, ticks: 66 })).toBe("lost");
    expect(verdictOf({ turns: 60, ticks: 75 })).toBe("between");
    // Every turn half a beat late: half as many ticks again as turns.
    expect(verdictOf({ turns: 58, ticks: 86 })).toBe("lost");
    // As many ticks as turns, and yet twenty beats in a row stood still.
    const run = { turns: 58, ticks: 62 };
    expect(verdictOf({ ...run, missed: 19 })).toBe("between");
    expect(verdictOf({ ...run, missed: 31 })).toBe("lost");
    expect(verdictOf({ ...run, missed: 4 })).toBe("kept");
    // Sixty turns in thirty ticks ran ahead of it.
    expect(verdictOf({ turns: 60, ticks: 30 })).toBe("ahead");
  });

  it("is kept with the attempt and read back", () => {
    const row = slowAttempt(
      {
        rate: 3,
        scramble: "R U",
        runMs: 21_000,
        inspectionMs: null,
        beat: { turns: 58, stops: 2, longestMs: 1400, missed: 5 },
      },
      5,
    );
    expect(runOf(row)).toMatchObject({
      turns: 58,
      stops: 2,
      longestMs: 1400,
      missed: 5,
    });
    expect(row.missed).toBe(false);
    // Rows from before the beats were added up.
    expect(runOf({ ...row, scramble: "R U // 58 2 1400" })).toMatchObject({
      turns: 58,
      longestMs: 1400,
      missed: 4,
    });
  });
});

describe("slow turning: the row of paces", () => {
  const quick = [2, 3, 4, 5];
  it("holds the one in use and the next either way, in order", () => {
    expect(rowOf(quick, 3)).toEqual([2, 2.5, 3, 3.5, 4]);
    expect(rowOf(quick, 4.5)).toEqual([2, 3, 4, 4.5, 5]);
    expect(rowOf(quick, 3.3)).toEqual([2, 3, 3.3, 3.5, 4]);
    expect(rowOf(quick, 7)).toEqual([4, 5, 6.5, 7, 7.5]);
  });
  it("is never longer than five, and always has the pace an offer would light", () => {
    for (let rate = 0.5; rate <= 10; rate = Math.round(rate * 10 + 1) / 10) {
      const row = rowOf(quick, rate);
      expect(row.length).toBeLessThanOrEqual(5);
      expect(row).toContain(rate);
      expect(row).toContain(stepRate(rate, 1));
      expect(row).toContain(stepRate(rate, -1));
    }
  });
  it("stands still when a pace beside the one in use is taken", () => {
    const row = rowOf(quick, 3);
    expect(rowOf(quick, 3.5, row)).toEqual(row);
    expect(rowOf(quick, 2.5, row)).toEqual(row);
    expect(rowOf(quick, 4, row)).toEqual([3, 3.5, 4, 4.5, 5]);
  });
});

describe("slow turning: how it is going at one rate", () => {
  it("names the median of the last twenty and the fewest ever, from three runs", () => {
    expect(atRate(runs(3, 70, 64), 3)).toBeNull();
    expect(atRate(runs(3, 70, 64, 66), 3)).toEqual({
      median: 66,
      best: 64,
      count: 3,
    });
    expect(atRate([...runs(2, 50, 50, 50), ...runs(3, 70)], 3)).toBeNull();
  });

  it("marks a newest run that is the fewest ticks at its rate, an equal too", () => {
    expect(isBest(runs(3, 70, 64))).toBe(true);
    expect(isBest(runs(3, 64, 64))).toBe(true);
    expect(isBest(runs(3, 60, 64))).toBe(false);
    // The first run at a rate is no record.
    expect(isBest([...runs(2, 90), ...runs(3, 64)])).toBe(false);
    expect(isBest([])).toBe(false);
  });

  it("leaves out runs too short to be a solve", () => {
    expect(isBest(runs(3, 64, 2))).toBe(false);
    expect(isBest(runs(3, 2, 64, 62))).toBe(true);
    expect(atRate(runs(3, 70, 64, 66, 2), 3)?.best).toBe(64);
  });
});
