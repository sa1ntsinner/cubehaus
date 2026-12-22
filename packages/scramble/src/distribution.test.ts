import type { EventId } from "@cubehaus/core";
import { describe, expect, test } from "vitest";
import { cubingGenerate } from "./cubing";
import { officialShape } from "./shapes";

// Many scrambles of every puzzle, read as a cuber would: no move that cancels or
// merges with its neighbour, and no move, at any position, much more common than its
// fair share. (Every Skewb scramble once began "U L": the state was random, the way
// it was written was not.)
//
// The scrambles come from the library's random states, which no seed reaches, so the
// bounds carry the chance instead. A random-state solver writes its solutions with some
// lean (a face a little more common at a position), so a move may come up to half again
// as often as its fair share; the bound is the count a move that common reaches with a
// chance under one in a million per run, all positions of all puzzles together (the exact
// binomial tail, split evenly over every count checked). A puzzle whose scrambles always
// begin the same way still fails at every count used here (the last test proves it).

type Reading = {
  // How many scrambles; slow puzzles take fewer.
  count: number;
  // The moves to count, without fixed padding or orientation suffixes.
  moves(scramble: string): string[];
  // The moves that are counted by position (all when absent): a move only some faces
  // have, such as 4x4x4's Rw Uw Fw, would weigh their faces.
  counted?(move: string): boolean;
  // The group a move belongs to for counting, and how many groups there are.
  family(move: string): string;
  // How many groups a move at this position can fall into.
  families: number | ((at: number) => number);
  // True when two neighbours cancel or merge, or break the event's own rule.
  clash?(before: string, after: string, beforeThat?: string): boolean;
  // The final wide turns that set a blindfolded orientation: the first of them must not
  // go round the axis of the turn before it.
  ending?: RegExp;
  // Positions to count (the rest have too few scrambles reaching them).
  positions?: number;
  // A random-state puzzle: the mean length of its (shortest) scrambles.
  meanLength?: [number, number];
};

const tokens = (scramble: string) => scramble.split(/\s+/).filter(Boolean);
const face = (move: string) => /[UDFBLR]/.exec(move)?.[0] ?? move;
const axis = (move: string) =>
  ({ U: "y", D: "y", F: "z", B: "z", L: "x", R: "x" })[face(move)] ?? move;
const base = (move: string) => move.replace(/['2]$/, "");
// Same face and the same layers: the two merge into one turn.
const sameTurn = (a: string, b: string) => base(a) === base(b);
// Three turns on one axis in a row: the outer two commute into one.
const cube = {
  family: face,
  families: 6,
  clash: (before: string, after: string, beforeThat?: string) =>
    face(before) === face(after) ||
    (beforeThat !== undefined &&
      axis(beforeThat) === axis(before) &&
      axis(before) === axis(after) &&
      face(beforeThat) === face(after)),
};
const bigCube = {
  family: face,
  families: 6,
  clash: sameTurn,
};
// Blindfolded: the random-state part only, without the final wide turns.
const blind = (scramble: string) =>
  tokens(scramble.split("\n")[0] ?? "").filter(
    (move) => !/w|^[xyz]/.test(move),
  );

const readings: Record<EventId, Reading> = {
  "333": { count: 300, moves: tokens, ...cube, meanLength: [17, 21.5] },
  "333oh": { count: 150, moves: tokens, ...cube, meanLength: [17, 21.5] },
  "333bf": { count: 150, moves: blind, ...cube, ending: /^[RFU]w/ },
  "333mbf": { count: 75, moves: blind, ...cube, ending: /^[RFU]w/ },
  "333fm": {
    count: 150,
    moves: (scramble) => tokens(scramble).slice(3, -3),
    ...cube,
    // The first inner move is never on F or B, which would merge with the padding, so
    // the second leans to them: both are read against four faces.
    families: (at) => (at < 2 ? 4 : 6),
  },
  "222": {
    count: 400,
    moves: tokens,
    family: face,
    families: 3,
    clash: (a, b) => face(a) === face(b),
    meanLength: [7.5, 10],
  },
  "444": {
    count: 30,
    moves: tokens,
    ...bigCube,
    counted: (move) => !move.includes("w"),
    positions: 40,
  },
  "444bf": {
    count: 20,
    moves: (scramble) =>
      tokens(scramble).filter((move) => !/^[xyz]/.test(move)),
    ...bigCube,
    counted: (move) => !move.includes("w"),
    positions: 40,
  },
  "555": { count: 150, moves: tokens, ...bigCube },
  "555bf": {
    count: 100,
    moves: (scramble) => tokens(scramble).filter((move) => !/^3/.test(move)),
    ...bigCube,
    ending: /^3/,
  },
  "666": {
    count: 100,
    moves: tokens,
    ...bigCube,
    counted: (move) => !move.startsWith("3"),
  },
  "777": { count: 100, moves: tokens, ...bigCube },
  skewb: {
    count: 400,
    moves: tokens,
    family: base,
    families: 4,
    clash: (a, b) => base(a) === base(b),
    meanLength: [7.5, 10],
  },
  pyram: {
    count: 150,
    // The 11 main moves; the tips are drawn apart.
    moves: (scramble) =>
      tokens(scramble).filter((move) => /^[ULRB]/.test(move)),
    family: base,
    families: 4,
    clash: (a, b) => base(a) === base(b),
  },
  fto: {
    count: 30,
    moves: tokens,
    family: base,
    // The library's solver opens on four of the eight faces (L, R, B, D) for about
    // seven moves and leans to them after: read against four.
    families: 4,
    clash: (a, b) => base(a) === base(b),
  },
  // Each pin's setting: 12 values (-5 to 6), at a fixed place in the scramble.
  clock: {
    count: 400,
    moves: (scramble) => tokens(scramble).filter((move) => move !== "y2"),
    family: (move) => move.replace(/^[A-Z]+/, ""),
    families: 12,
  },
  // R and D turns of fixed places; only the direction is drawn, so ++ and -- each half.
  minx: {
    count: 200,
    moves: (scramble) => tokens(scramble).filter((move) => /^[RD]/.test(move)),
    family: (move) => move.slice(1),
    families: 2,
    positions: 70,
  },
  // A (top, bottom) turn and a slash in turn. The turns a random shape allows are not
  // equally likely, so only the neighbours are read, and the first turns must vary.
  sq1: {
    count: 40,
    moves: (scramble) => tokens(scramble),
    family: (move) => move,
    families: 1,
    positions: 0,
    clash: (before, after) =>
      after === "(0,0)" || (before === "/" && after === "/"),
  },
};

// How much more often than its fair share a move may come at a position.
const LEAN = 1.5;
// The chance a run fails when every generator is within that lean.
const RUN_FAILURE = 1e-6;
// Counts checked per puzzle at most; each count gets an even part of the chance.
const CHECKS_PER_PUZZLE = 1000;
const perCheck =
  RUN_FAILURE / (Object.keys(readings).length * CHECKS_PER_PUZZLE);

const logFactorials = [0];
const logFactorial = (n: number) => {
  for (let i = logFactorials.length; i <= n; i++)
    logFactorials.push((logFactorials[i - 1] as number) + Math.log(i));
  return logFactorials[n] as number;
};
// The chance of at least k of n when each comes with chance p.
function tail(n: number, k: number, p: number): number {
  if (p >= 1) return 1;
  let sum = 0;
  for (let j = k; j <= n; j++)
    sum += Math.exp(
      logFactorial(n) -
        logFactorial(j) -
        logFactorial(n - j) +
        j * Math.log(p) +
        (n - j) * Math.log(1 - p),
    );
  return sum;
}
// The fewest of n that a move with the given fair share reaches only by a chance under
// perCheck (n + 1 when no count is that rare).
const bounds = new Map<string, number>();
function bound(n: number, families: number): number {
  const id = `${n} ${families}`;
  let k = bounds.get(id);
  if (k === undefined) {
    const p = Math.min(1, LEAN / families);
    k = 0;
    while (k <= n && tail(n, k, p) > perCheck) k++;
    bounds.set(id, k);
  }
  return k;
}

function check(event: EventId, scrambles: string[]) {
  const reading = readings[event];
  const lists = scrambles.map((scramble) => reading.moves(scramble));
  const countedLists = lists.map((moves) =>
    reading.counted ? moves.filter(reading.counted) : moves,
  );
  // Neighbours.
  for (const [n, moves] of lists.entries())
    for (let i = 1; i < moves.length; i++)
      expect(
        reading.clash?.(
          moves[i - 1] as string,
          moves[i] as string,
          moves[i - 2],
        ),
        `${event} #${n}: ${moves.join(" ")} at ${i}`,
      ).not.toBe(true);
  // The join of a blindfolded scramble and its orientation.
  if (reading.ending)
    for (const line of scrambles.flatMap((scramble) => scramble.split("\n"))) {
      const moves = tokens(line);
      const at = moves.findIndex((move) => reading.ending?.test(move));
      if (at > 0)
        expect(axis(moves[at] as string), `${event}: ${line}`).not.toBe(
          axis(moves[at - 1] as string),
        );
    }
  // Every position's moves.
  const longest = Math.max(...countedLists.map((moves) => moves.length));
  const positions = Math.min(reading.positions ?? longest, longest);
  let checks = 0;
  for (let at = 0; at < positions; at++) {
    const counts = new Map<string, number>();
    let reached = 0;
    for (const moves of countedLists) {
      const move = moves[at];
      if (move === undefined) continue;
      reached++;
      const family = reading.family(move);
      counts.set(family, (counts.get(family) ?? 0) + 1);
    }
    if (reached < 20) continue;
    const families =
      typeof reading.families === "number"
        ? reading.families
        : reading.families(at);
    const most = bound(reached, families) - 1;
    checks += families;
    for (const [family, count] of counts)
      expect(
        count,
        `${event}: "${family}" at move ${at + 1} in ${count} of ${reached}`,
      ).toBeLessThanOrEqual(most);
  }
  expect(checks, `${event}: counts checked`).toBeLessThanOrEqual(
    CHECKS_PER_PUZZLE,
  );
  if (reading.meanLength) {
    const mean =
      lists.reduce((sum, moves) => sum + moves.length, 0) / lists.length;
    expect(mean, `${event}: mean length`).toBeGreaterThanOrEqual(
      reading.meanLength[0],
    );
    expect(mean, `${event}: mean length`).toBeLessThanOrEqual(
      reading.meanLength[1],
    );
  }
}

describe("scrambles are spread fairly", () => {
  for (const event of Object.keys(readings) as EventId[]) {
    test(`${event}: ${readings[event].count} scrambles`, async () => {
      const scrambles: string[] = [];
      for (let i = 0; i < readings[event].count; i++) {
        const scramble = await cubingGenerate(event);
        expect(scramble).toMatch(officialShape[event]);
        scrambles.push(scramble);
      }
      check(event, scrambles);
      if (event === "sq1")
        expect(
          new Set(scrambles.map((scramble) => tokens(scramble)[0])).size,
        ).toBeGreaterThan(scrambles.length / 4);
    }, 300_000);
  }

  test("the check catches a puzzle that always begins the same way", () => {
    const biased = Array.from({ length: 400 }, (_, i) =>
      i % 10 ? "U L R" : "R B U",
    );
    expect(() => check("skewb", biased)).toThrow();
    // At every puzzle's own count, one first move every time is over the bound.
    for (const [event, reading] of Object.entries(readings)) {
      if (reading.positions === 0) continue;
      const families =
        typeof reading.families === "number"
          ? reading.families
          : reading.families(0);
      expect(bound(reading.count, families), event).toBeLessThanOrEqual(
        reading.count,
      );
    }
  });
});
