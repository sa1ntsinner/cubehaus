import { expect, test } from "vitest";
import { seeded } from "./plan-work";
import {
  type AttackRun,
  attackAttempt,
  attackRunOf,
  bestOf,
  deckOf,
  isRecord,
  keptName,
  lastRuns,
  pacesFor,
  perCase,
  slowest,
} from "./time-attack";

const PLL = "Aa Ab E F Ga Gb Gc Gd H Ja Jb Na Nb Ra Rb T Ua Ub V Y Z".split(
  " ",
);

test("in order a run takes the set as it stands; shuffled, every case once, the set untouched", () => {
  expect(deckOf(PLL, "order", Math.random)).toEqual(PLL);
  const before = [...PLL];
  const shuffled = deckOf(PLL, "shuffle", seeded(7));
  expect(PLL).toEqual(before);
  expect(shuffled).not.toEqual(PLL);
  expect([...shuffled].sort()).toEqual([...PLL].sort());
  // The same seed gives the same run; another seed another.
  expect(deckOf(PLL, "shuffle", seeded(7))).toEqual(shuffled);
  expect(deckOf(PLL, "shuffle", seeded(8))).not.toEqual(shuffled);
});

test("the time a case is the whole run over its cases; the slowest splits come slowest first", () => {
  expect(perCase(42_000, 21)).toBe(2000);
  expect(perCase(0, 0)).toBe(0);
  expect(slowest([1000, 3000, 2000, 3000, 500])).toEqual([1, 3, 2]);
  expect(slowest([1000], 3)).toEqual([0]);
});

test("a run is kept in the trainer table and read back whole, splits and all", () => {
  const cases = PLL.slice(0, 3);
  const one = attackAttempt(
    "pll",
    {
      pace: "one",
      order: "shuffle",
      ms: 5432.4,
      cases,
      splits: [1200.4, 2100, 2132],
    },
    "a",
    100,
  );
  expect(one).toMatchObject({
    setId: "tr-pll-attack",
    caseId: "one/shuffle",
    scramble: "Aa Ab E // 1200 2100 2132",
    execMs: 5432,
    recogMs: null,
    missed: false,
  });
  expect(attackRunOf(one)).toEqual({
    id: "a",
    at: 100,
    pace: "one",
    order: "shuffle",
    ms: 5432,
    cases,
    splits: [1200, 2100, 2132],
  });
  const all = attackAttempt(
    "pll",
    { pace: "all", order: "order", ms: 40_000, cases: PLL, splits: null },
    "b",
    200,
  );
  expect(all.scramble).toBe(PLL.join(" "));
  expect(attackRunOf(all)).toMatchObject({ pace: "all", splits: null });
  expect(attackRunOf({ ...all, caseId: "3" })).toBeNull();
  expect(attackRunOf({ ...all, execMs: 0 })).toBeNull();
});

test("two runs that read the same are equal, whatever the last digit was", () => {
  const run = (id: string, at: number, ms: number): AttackRun => ({
    id,
    at,
    ms,
    pace: "all",
    order: "order",
    cases: [],
    splits: null,
  });
  const runs = [run("a", 1, 45_678), run("b", 2, 45_671)];
  expect(isRecord(runs, runs[1] as AttackRun)).toBe(false);
  expect(bestOf(runs)?.id).toBe("a");
});

test("a record beats every earlier run of its pace and order; the first of a kind is none", () => {
  const run = (
    id: string,
    at: number,
    ms: number,
    pace: AttackRun["pace"] = "all",
    order: AttackRun["order"] = "order",
  ): AttackRun => ({ id, at, ms, pace, order, cases: [], splits: null });
  const runs = [
    run("a", 1, 50_000),
    run("b", 2, 45_000),
    run("c", 3, 20_000, "one"),
    run("d", 4, 47_000),
    run("e", 5, 44_000),
    run("f", 6, 30_000, "all", "shuffle"),
  ];
  expect(isRecord(runs, runs[0] as AttackRun)).toBe(false);
  expect(isRecord(runs, runs[1] as AttackRun)).toBe(true);
  // A faster run of another pace or order is not in the way.
  expect(isRecord(runs, runs[2] as AttackRun)).toBe(false);
  expect(isRecord(runs, runs[3] as AttackRun)).toBe(false);
  expect(isRecord(runs, runs[4] as AttackRun)).toBe(true);
  expect(isRecord(runs, runs[5] as AttackRun)).toBe(false);
  expect(bestOf(runs)?.id).toBe("c");
  expect(
    lastRuns(runs, "all", "order", 3).map(({ run, best }) => [run.id, best]),
  ).toEqual([
    ["e", true],
    ["d", false],
    ["b", false],
  ]);
});

test("OLL is one by one alone, and its names are kept without their spaces and read back", () => {
  expect(pacesFor("pll")).toEqual(["all", "one"]);
  expect(pacesFor("oll")).toEqual(["one"]);
  expect(keptName("Aa")).toBe("Aa");
  expect(keptName("OLL 21")).toBe("OLL21");
  const cases = ["OLL 1", "OLL 2", "OLL 57"].map(keptName);
  const row = attackAttempt(
    "oll",
    { pace: "one", order: "order", ms: 3000, cases, splits: [900, 1000, 1100] },
    "r",
    1,
  );
  expect(row.setId).toBe("tr-oll-attack");
  expect(row.scramble).toBe("OLL1 OLL2 OLL57 // 900 1000 1100");
  expect(attackRunOf(row)?.cases).toEqual(["OLL1", "OLL2", "OLL57"]);
  expect(attackRunOf(row)?.splits).toEqual([900, 1000, 1100]);
});
