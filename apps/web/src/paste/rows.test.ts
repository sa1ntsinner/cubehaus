import { describe, expect, it } from "vitest";
import type { ReadMatch, ReadRow } from "./paste-work";
import {
  alsoOf,
  chooseMain,
  firstPicks,
  groupRows,
  keepPlan,
  moveRow,
  OTHER,
  rowKey,
  shownMatch,
  togglePick,
} from "./rows";

const ORDER = ["pll", "oll", "f2l", "cmll", "zbll", "two-cll"];
const match = (over: Partial<ReadMatch>): ReadMatch => ({
  set: "pll",
  caseId: "pll-a",
  moves: "R U R'",
  auf: 0,
  requires: [],
  rank: 2,
  seconds: 1,
  bestSeconds: 0.9,
  moveCount: 3,
  of: 4,
  fresh: false,
  known: false,
  mine: false,
  current: 0.9,
  main: false,
  ...over,
});
const seen = (line: number, matches: ReadMatch[]): ReadRow => ({
  line,
  text: matches[0]?.moves ?? "",
  status: "recognised",
  matches,
});
const pll = (line: number, over: Partial<ReadMatch> = {}) =>
  seen(line, [
    match({ set: "two-cll", caseId: "two", ...over }),
    match({ set: "zbll", caseId: "z", ...over }),
    match(over),
  ]);

describe("paste rows", () => {
  it("offers the set inside the shown one, moves the row there and back", () => {
    const order = ["oll", "coll", "ollcp", "two-cll"];
    const row = seen(1, [
      match({ set: "two-cll", caseId: "t" }),
      match({ set: "ollcp", caseId: "cp-2", rank: 3 }),
      match({ set: "ollcp", caseId: "cp-1", rank: 1, fresh: true }),
      match({ set: "oll", caseId: "o", known: true }),
    ]);
    let groups = groupRows([row], order);
    const [s] = groups[0]?.shown ?? [];
    if (!s) throw Error("row");
    expect(s.match?.set).toBe("oll");
    const also = alsoOf(s.row, s.match);
    expect(also.map((m) => m.caseId)).toEqual(["cp-1"]);
    const next = moveRow(
      new Map(),
      new Map([["oll/o", "1"]]),
      new Set(),
      s,
      also[0] as ReadMatch,
    );
    expect(next.mains.size).toBe(0);
    expect([...next.picks]).toEqual(["1"]);
    groups = groupRows([row], order, null, next.moved);
    expect(groups.map((g) => g.set)).toEqual(["ollcp"]);
    const moved = groups[0]?.shown[0];
    expect(alsoOf(row, moved?.match ?? null).map((m) => m.set)).toEqual([
      "oll",
    ]);
  });

  it("shows a line as the trainer's set first, the case it was opened for before that", () => {
    expect(shownMatch(pll(1), ORDER)?.set).toBe("pll");
    expect(shownMatch(pll(1), ORDER, { set: "zbll", caseId: "z" })?.set).toBe(
      "zbll",
    );
  });

  it("groups by set in the trainer's order, other lines last, repeats pointing up", () => {
    const rows: ReadRow[] = [
      { line: 4, text: "hello", status: "unreadable", matches: [] },
      pll(3, { moves: "R U R' U'" }),
      seen(2, [match({ set: "oll", caseId: "oll-27", fresh: true })]),
      pll(1, { moves: "R U R' U'" }),
      {
        line: 5,
        text: "R U R' U' R",
        status: "unknown",
        moves: "R U R' U' R",
        crossSolved: true,
        affectedSlots: ["FR"],
        reductions: [],
        matches: [],
      },
    ];
    const groups = groupRows(rows, ORDER);
    expect(groups.map((g) => g.set)).toEqual(["pll", "oll", OTHER]);
    expect(groups[0]?.shown.map((s) => [s.row.line, s.repeatOf])).toEqual([
      [1, null],
      [3, 1],
    ]);
    expect(groups[2]?.shown.map((s) => s.row.line)).toEqual([4, 5]);
  });

  it("ticks only what adds something, and never a repeat, the base's own or the person's", () => {
    const groups = groupRows(
      [
        seen(1, [match({ caseId: "a", fresh: true })]),
        seen(2, [match({ caseId: "b", seconds: 0.8, current: 0.9 })]),
        seen(3, [match({ caseId: "c", seconds: 1, current: 0.9 })]),
        seen(4, [match({ caseId: "d", fresh: true, known: true })]),
        seen(5, [match({ caseId: "e", fresh: true, mine: true })]),
        seen(6, [match({ caseId: "a", fresh: true })]),
      ],
      ORDER,
    );
    expect([...firstPicks(groups)].sort()).toEqual(["1", "2"]);
    // Opened from a case: its own lines, quicker or not, and no other case's.
    const at = { set: "pll", caseId: "pll-b" };
    const two = groupRows([pll(1), pll(2, { caseId: "pll-b" })], ORDER);
    expect([...firstPicks(two, at)]).toEqual(["2"]);
  });

  it("keeps a main line, one per case, and drops the main with the tick", () => {
    const groups = groupRows(
      [
        seen(1, [match({ moves: "A" })]),
        seen(2, [match({ moves: "B" })]),
        seen(3, [match({ caseId: "k", moves: "C", known: true })]),
      ],
      ORDER,
    );
    const [one, two, three] = groups[0]?.shown ?? [];
    if (!one || !two || !three) throw Error("rows");
    let state = chooseMain(new Map(), new Set(), one);
    expect(state.picks.has(rowKey(one))).toBe(true);
    state = chooseMain(state.mains, state.picks, two);
    expect([...state.mains.values()]).toEqual([rowKey(two)]);
    state = chooseMain(state.mains, state.picks, three);
    expect(keepPlan(groups, state.picks, state.mains)).toEqual({
      keep: [
        { set: "pll", caseId: "pll-a", moves: "A" },
        { set: "pll", caseId: "pll-a", moves: "B" },
      ],
      main: [
        { set: "pll", caseId: "pll-a", moves: "B" },
        { set: "pll", caseId: "k", moves: "C" },
      ],
    });
    state = togglePick(state.mains, state.picks, two);
    expect(keepPlan(groups, state.picks, state.mains).main).toEqual([
      { set: "pll", caseId: "k", moves: "C" },
    ]);
  });
});
