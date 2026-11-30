import { expect, test } from "vitest";
import {
  type MoveBox,
  moveAt,
  moveLines,
  moveUnder,
  reduceScrub,
  SCRUB,
  type ScrubInput,
  type ScrubOutput,
  type ScrubState,
  scrubDeadline,
  startScrub,
} from "./scrub";

// The finger on the scramble (DESIGN.md section 18a): a look, the page swipe's, or neither.

function run(inputs: ScrubInput[], from: ScrubState = startScrub()) {
  let state = from;
  const outputs: ScrubOutput[] = [];
  for (const input of inputs) {
    const result = reduceScrub(state, input);
    state = result.state;
    if (result.output.type !== "none") outputs.push(result.output);
  }
  return { state, outputs };
}
const down = (at: number, fields: Partial<ScrubInput> = {}): ScrubInput =>
  ({
    type: "down",
    id: 1,
    x: 100,
    y: 50,
    at,
    onMove: true,
    pages: true,
    ...fields,
  }) as ScrubInput;
const move = (at: number, x: number, y = 50, id = 1): ScrubInput => ({
  type: "move",
  id,
  x,
  y,
  at,
});
const up = (at: number, x = 100, y = 50, id = 1): ScrubInput => ({
  type: "up",
  id,
  x,
  y,
  at,
});
const tick = (at: number): ScrubInput => ({ type: "tick", at });

test("a finger that rests on a move begins the look after 90 ms, where it rests", () => {
  const pending = run([down(0)]);
  expect(pending.outputs).toEqual([]);
  expect(scrubDeadline(pending.state)).toBe(SCRUB.settleMs);
  expect(run([tick(89)], pending.state).outputs).toEqual([]);
  const begun = run([move(40, 103)], pending.state);
  expect(run([tick(90)], begun.state)).toEqual({
    state: { phase: "scrubbing", id: 1 },
    outputs: [{ type: "begin", x: 103, y: 50 }],
  });
});

test("a tap on a move shows that move and stays three seconds", () => {
  const { state, outputs } = run([down(0), up(60, 101, 51)]);
  expect(outputs).toEqual([{ type: "rest", begin: { x: 101, y: 51 } }]);
  expect(state).toEqual({ phase: "lingering", until: 60 + 3000 });
  expect(scrubDeadline(state)).toBe(3060);
});

test("a quick sideways move from touch-down is the page swipe's: nothing is shown", () => {
  const { state, outputs } = run([
    down(0),
    move(16, 108),
    move(32, 120),
    move(48, 150),
    tick(90),
    up(120, 180),
  ]);
  expect(outputs).toEqual([]);
  expect(state).toEqual({ phase: "idle" });
});

test("once the look has begun the touch never pages, however fast it then runs", () => {
  const { state, outputs } = run([
    down(0),
    tick(90),
    move(100, 140),
    move(116, 220),
  ]);
  expect(outputs.map((output) => output.type)).toEqual([
    "begin",
    "track",
    "track",
  ]);
  expect(state.phase).toBe("scrubbing");
});

test("a finger that rested and then moves, with the clock's tick late, still looks", () => {
  const { outputs } = run([down(0), move(120, 130)]);
  expect(outputs).toEqual([{ type: "begin", x: 130, y: 50 }]);
});

test("a quick move down the lines is a look, not a page: there is no page that way", () => {
  const { outputs } = run([down(0), move(20, 102, 58), move(40, 104, 70)]);
  expect(outputs).toEqual([{ type: "begin", x: 104, y: 70 }]);
});

test("where the scramble cannot be paged a sideways move is a look too", () => {
  const { outputs } = run([down(0, { pages: false }), move(30, 120)]);
  expect(outputs).toEqual([{ type: "begin", x: 120, y: 50 }]);
});

test("a move that left its place early but never went the swipe's distance looks once the swipe's time is over", () => {
  const moved = run([down(0), move(30, 108)]);
  expect(moved.outputs).toEqual([]);
  expect(scrubDeadline(moved.state)).toBe(SCRUB.swipeWithinMs);
  expect(run([tick(90)], moved.state).outputs).toEqual([]);
  expect(run([tick(250)], moved.state).outputs).toEqual([
    { type: "begin", x: 108, y: 50 },
  ]);
  expect(run([move(260, 109)], moved.state).outputs).toEqual([
    { type: "begin", x: 109, y: 50 },
  ]);
});

test("the page swipe's claim ends a pending look, and that contact does nothing more", () => {
  const { state, outputs } = run([
    down(0),
    { type: "taken", id: 1 },
    move(40, 160),
    tick(90),
  ]);
  expect(outputs).toEqual([]);
  expect(state).toEqual({ phase: "yielded", id: 1 });
});

test("a touch that is not on a move is not the look's at all", () => {
  const { state, outputs } = run([down(0, { onMove: false }), tick(90)]);
  expect(outputs).toEqual([]);
  expect(state).toEqual({ phase: "idle" });
});

test("a second finger ends the look at once, and the first does nothing more", () => {
  const { state, outputs } = run([
    down(0),
    tick(90),
    down(200, { id: 2, onMove: false }),
    move(220, 150),
    up(300),
  ]);
  expect(outputs).toEqual([
    { type: "begin", x: 100, y: 50 },
    { type: "end", quiet: false },
  ]);
  expect(state).toEqual({ phase: "idle" });
});

test("a second finger before the look began: no look", () => {
  const { outputs } = run([
    down(0),
    down(40, { id: 2, onMove: false }),
    tick(90),
    up(200),
  ]);
  expect(outputs).toEqual([]);
});

test("lifted, the step stays 3 s and then goes quietly", () => {
  const lifted = run([down(0), tick(90), move(200, 140), up(1000, 140)]);
  expect(lifted.outputs.at(-1)).toEqual({ type: "rest", begin: null });
  expect(lifted.state).toEqual({ phase: "lingering", until: 4000 });
  expect(run([tick(3999)], lifted.state).outputs).toEqual([]);
  expect(run([tick(4000)], lifted.state)).toEqual({
    state: { phase: "idle" },
    outputs: [{ type: "end", quiet: true }],
  });
});

test("a new touch on a move within the stay goes on from there: nothing ends in between", () => {
  const lifted = run([down(0), tick(90), up(1000)]);
  const again = run([down(2000), tick(3999), tick(4000)], lifted.state);
  expect(again.outputs).toEqual([{ type: "begin", x: 100, y: 50 }]);
  expect(again.state.phase).toBe("scrubbing");
  // And lifted again, the three seconds start over.
  expect(run([up(5000)], again.state).state).toEqual({
    phase: "lingering",
    until: 8000,
  });
});

test("a touch elsewhere ends a standing step at once", () => {
  const lifted = run([down(0), tick(90), up(1000)]);
  expect(run([down(1500, { onMove: false })], lifted.state)).toEqual({
    state: { phase: "idle" },
    outputs: [{ type: "end", quiet: false }],
  });
});

test("a page swipe that begins on a move ends a standing step at once", () => {
  const lifted = run([down(0), tick(90), up(1000)]);
  const { outputs, state } = run(
    [down(1500), move(1516, 110), move(1532, 130)],
    lifted.state,
  );
  expect(outputs).toEqual([{ type: "end", quiet: false }]);
  expect(state.phase).toBe("yielded");
});

test("a timer start, another scramble or another screen ends it at once, from any state", () => {
  const stop: ScrubInput = { type: "stop" };
  expect(run([down(0), tick(90), stop])).toEqual({
    state: { phase: "idle" },
    outputs: [
      { type: "begin", x: 100, y: 50 },
      { type: "end", quiet: false },
    ],
  });
  expect(run([down(0), tick(90), up(500), stop]).outputs.at(-1)).toEqual({
    type: "end",
    quiet: false,
  });
  expect(run([down(0), stop]).outputs).toEqual([]);
  expect(run([stop]).outputs).toEqual([]);
});

test("a touch the system took: a look under way stays as a lifted one does", () => {
  const { state, outputs } = run([
    down(0),
    tick(90),
    { type: "cancel", id: 1, at: 500 },
  ]);
  expect(outputs.at(-1)).toEqual({ type: "rest", begin: null });
  expect(state).toEqual({ phase: "lingering", until: 3500 });
  expect(run([down(0), { type: "cancel", id: 1, at: 50 }])).toEqual({
    state: { phase: "idle" },
    outputs: [],
  });
});

// ---- which move ----

const box = (n: number, left: number, top: number, width = 20): MoveBox => ({
  n,
  left,
  right: left + width,
  top,
  bottom: top + 24,
});
// Two lines of three moves, 10 px apart across and 4 px between the lines.
const lines = moveLines([
  box(0, 10, 0),
  box(1, 40, 0),
  box(2, 70, 0),
  box(3, 10, 28),
  box(4, 40, 28),
  box(5, 70, 28, 30),
]);

test("moves are read as lines, top to bottom", () => {
  expect(lines.map((line) => line.map((move) => move.n))).toEqual([
    [0, 1, 2],
    [3, 4, 5],
  ]);
});

test("a touch-down is on a move within its cell, and the timer's beside the moves", () => {
  expect(moveAt(lines, 50, 12)).toBe(1);
  // The gap between two moves belongs to the nearer one; between lines to the nearer line.
  expect(moveAt(lines, 33, 12)).toBe(0);
  expect(moveAt(lines, 37, 12)).toBe(1);
  expect(moveAt(lines, 50, 25)).toBe(1);
  expect(moveAt(lines, 50, 27)).toBe(4);
  // A little past a line's end still answers; further out is the timer's ground.
  expect(moveAt(lines, 110, 40)).toBe(5);
  expect(moveAt(lines, 113, 40)).toBeNull();
  expect(moveAt(lines, 50, -13)).toBeNull();
  expect(moveAt(lines, 50, 65)).toBeNull();
  expect(moveAt([], 50, 12)).toBeNull();
});

test("a sliding finger walks the moves, across lines, and stays on the ends beyond them", () => {
  expect(moveUnder(lines, 50, 12, null)).toBe(1);
  expect(moveUnder(lines, 80, 12, 1)).toBe(2);
  expect(moveUnder(lines, 300, 12, 2)).toBe(2);
  expect(moveUnder(lines, -40, 12, 0)).toBe(0);
  expect(moveUnder(lines, 80, 40, 2)).toBe(5);
  expect(moveUnder(lines, 50, 400, 5)).toBe(4);
  expect(moveUnder(lines, 50, -400, 4)).toBe(1);
});

test("the current move holds on for 3 px past its edge, so a boundary does not flicker", () => {
  // The boundary between 0 and 1 is at x = 35.
  expect(moveUnder(lines, 36, 12, null)).toBe(1);
  expect(moveUnder(lines, 37, 12, 0)).toBe(0);
  expect(moveUnder(lines, 39, 12, 0)).toBe(1);
  expect(moveUnder(lines, 33, 12, 1)).toBe(1);
  expect(moveUnder(lines, 31, 12, 1)).toBe(0);
  // Between the lines (the boundary is at y = 26).
  expect(moveUnder(lines, 50, 28, 1)).toBe(1);
  expect(moveUnder(lines, 50, 30, 1)).toBe(4);
});
