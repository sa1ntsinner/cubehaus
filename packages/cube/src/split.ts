import { CORNER_PLACES, EDGE_PLACES } from "./cross";
import { type CubeState, cubeState, type Face } from "./cube";
import { byCentres, SLOTS, type Slot } from "./pieces";
import { parseReconstruction } from "./reconstruction";

/**
 * Cuts a whole CFOP solve into its steps, from the cube alone. It reads the solve to the
 * end first and then says what was done, so a cross that stood for a moment on another
 * colour, or a pair that went in while a cross edge was still out, is not mistaken for
 * the plan. Every test is made against the centres: rotations, wide turns and slices do
 * not mislead it.
 */
export type Part = {
  step: "cross" | "xcross" | "pair" | "oll" | "pll" | "auf";
  /**
   * Half-open interval of the moves written, including leading changes of grip. A turn
   * that ends one step and begins the next (`R U R2 U' R`) is counted in the first.
   */
  from: number;
  to: number;
  /** The step's own turns: its share of a turn that two steps have in common. */
  turns: string[];
  /** The turns as they were made, a shared one whole. */
  written: string[];
  /** Rotations that set the grip. A last one that tips the cross away from the bottom
   * opens the algorithm (`x R' U ...`) and counts with its turns. */
  lead: number;
  /** The rotation that puts the cross on D from that grip: empty when it is there. */
  tilt: string;
  /** Slots and cube in the grip after leading rotations, cross on D. */
  slots: Slot[];
  start: CubeState;
  /** An unfinished cross or a cancelled boundary between last-layer steps. */
  open?: true;
};
export type Split = { colour: Face; parts: Part[]; moves: string[] };

/** The bottom first: of two colours that fit a solve equally it is the likelier. */
const FACES = ["D", "U", "L", "F", "R", "B"] as const;
const BOTTOM = { D: "", U: "x2", F: "x'", B: "x", R: "z", L: "z'" };
const OPPOSITE = { U: "D", D: "U", L: "R", R: "L", F: "B", B: "F" } as const;
const rotation = (move: string) => /^[xyz]/.test(move);

// ---- what stands on the cube, for a cross on one face ----

type Spot = readonly (readonly [Face, number])[];
const spotOf = (row: readonly (Face | number)[]): Spot =>
  row.flatMap((face, i) =>
    i % 2 ? [] : [[face as Face, row[i + 1] as number] as const],
  );
const has = (spot: Spot, face: Face) => spot.some(([on]) => on === face);
const EDGES = EDGE_PLACES.map(spotOf);
const CORNERS = CORNER_PLACES.map(spotOf);
/** For each face the cross can lie on: its edges, its slots, and the layer across. */
const LAYERS = Object.fromEntries(
  FACES.map((face) => {
    const top = OPPOSITE[face];
    const slots = CORNERS.filter((c) => has(c, face)).map((corner) => {
      const sides = corner.map(([on]) => on).filter((on) => on !== face);
      return {
        sides,
        corner,
        edge: EDGES.find((e) => sides.every((on) => has(e, on))) as Spot,
      };
    });
    const rim = [...EDGES, ...CORNERS]
      .filter((spot) => has(spot, top))
      .flatMap((spot) => spot.filter(([on]) => on !== top));
    return [
      face,
      {
        top,
        slots,
        rim,
        cross: EDGES.filter((e) => has(e, face)),
      },
    ];
  }),
) as unknown as Record<
  Face,
  {
    top: Face;
    cross: Spot[];
    slots: { sides: Face[]; corner: Spot; edge: Spot }[];
    rim: Spot;
  }
>;

const isHome = (state: CubeState, spot: Spot) =>
  spot.every(([face, i]) => state[face][i] === state[face][4]);
const faceOf = (state: CubeState, colour: Face) =>
  FACES.find((face) => state[face][4] === colour) as Face;

/** The cross edges and the slots that stand, each named by its side colours. */
function standing(state: CubeState, colour: Face) {
  const face = faceOf(state, colour);
  const { cross, slots } = LAYERS[face];
  const name = (faces: readonly Face[]) =>
    faces
      .map((on) => state[on][4])
      .sort()
      .join("");
  return {
    edges: cross
      .filter((edge) => isHome(state, edge))
      .map((edge) => name(edge.map(([on]) => on).filter((on) => on !== face))),
    slots: slots
      .filter((s) => isHome(state, s.edge) && isHome(state, s.corner))
      .map((s) => name(s.sides)),
  };
}
type Standing = ReturnType<typeof standing>;

/** The last layer over a finished first two. */
function topOf(state: CubeState, colour: Face) {
  const { top, rim } = LAYERS[faceOf(state, colour)];
  const oriented = state[top].every((c) => c === state[top][4]);
  const first = new Map<Face, string>();
  const permuted =
    oriented &&
    rim.every(([face, i]) => {
      const seen = first.get(face);
      if (seen === undefined) first.set(face, state[face][i] as string);
      return seen === undefined || seen === state[face][i];
    });
  const solved = permuted && isHome(state, rim);
  return { oriented, permuted, solved };
}
const isDone = (state: CubeState) =>
  FACES.every((face) => state[face].every((c) => c === state[face][4]));

// ---- the turns ----

const quarters = (move: string) =>
  move.includes("2") ? 2 : move.endsWith("'") ? 3 : 1;
const letterOf = (move: string) => move.replace(/2?'?$/, "");
const turnBy = (letter: string, n: number) =>
  `${letter}${["", "", "2", "'"][n]}`;

/** A step while it is being found: where it starts and ends, on the cube and in the text. */
type Draft = {
  step: Part["step"];
  from: number;
  to: number;
  begin: CubeState;
  end: CubeState;
  /** This step's share of a turn it has in common with the step before, or after. */
  head?: string;
  tail?: string;
  /** The slots that stand once it is made, by their side colours. */
  slots: string[];
  open?: true;
};
type Point = { at: number; state: CubeState; tail?: string; head?: string };

type Solve = { moves: readonly string[]; states: CubeState[] };

/** Turns made in the first `at` moves, rotations aside. */
const turnsTo = ({ moves }: Pick<Solve, "moves">, at: number) =>
  moves.slice(0, at).filter((move) => !rotation(move)).length;

/** The cube after every move, up to the turn that solves it: later ones are no step's. */
function follow(scramble: string, moves: readonly string[]): Solve {
  let last = cubeState(3, scramble);
  const states = [last];
  for (const move of moves) {
    if (turnsTo({ moves }, states.length - 1) && isDone(last)) break;
    last = cubeState(3, move, last);
    states.push(last);
  }
  return { moves, states };
}

/**
 * Where a turn could have been two made as one: `R U R' R' U' R` is written
 * `R U R2 U' R`. The cube never stood there, but the solver counted it. Only a half turn
 * is looked into: a quarter could hide a half and a quarter, but in real solves that is a
 * chance, or the first half of `U' U'`.
 */
function* inside(
  { moves, states }: Solve,
  from: number,
  to: number,
): Generator<Point> {
  for (let at = from; at < to; at++) {
    const move = moves[at] as string;
    if (rotation(move) || quarters(move) !== 2) continue;
    for (const part of [1, 3]) {
      const half = turnBy(letterOf(move), part);
      yield {
        at: at + 1,
        tail: half,
        head: half,
        state: cubeState(3, half, states[at]),
      };
    }
  }
}

/** Cuts a draft at a point inside it. */
function cut(
  draft: Draft,
  step: Part["step"],
  point: Point,
  slots: string[],
): [Draft, Draft] {
  const { tail: _, ...start } = draft;
  const { head: __, ...rest } = draft;
  return [
    {
      ...start,
      step,
      slots,
      to: point.at,
      end: point.state,
      ...(point.tail ? { tail: point.tail } : {}),
    },
    {
      ...rest,
      from: point.at,
      begin: point.state,
      ...(point.head ? { head: point.head } : {}),
    },
  ];
}

const within = (some: readonly string[], all: readonly string[]) =>
  some.every((each) => all.includes(each));

/** The milestones as the turns show them, for one colour. */
function milestones(solve: Solve, colour: Face): Draft[] {
  const { states } = solve;
  const drafts: Draft[] = [];
  let from = 0,
    pairs = -1,
    oriented = false,
    permuted = false;
  for (const [to, end] of states.entries()) {
    const { edges, slots } = standing(end, colour);
    if (edges.length < 4) continue;
    let step: Part["step"] | null = null;
    if (slots.length > pairs) {
      step = pairs >= 0 ? "pair" : slots.length ? "xcross" : "cross";
      pairs = slots.length;
    }
    if (slots.length === 4) {
      const top = topOf(end, colour);
      if (top.permuted && !permuted) step ??= oriented ? "pll" : "oll";
      else if (top.oriented && !oriented) step ??= "oll";
      else if (top.solved) step ??= "auf";
      oriented ||= top.oriented;
      permuted ||= top.permuted;
    }
    if (!step) continue;
    drafts.push({
      ...{ step, from, to, slots },
      begin: states[from] as CubeState,
      end,
    });
    from = to;
  }
  return drafts;
}

/** The fewest turns that put a pair in, and that do anything to a last layer. */
const SHORT = { pair: 3, top: 5 };
/** Turns past which a cross that brings this many slots is looked into again. */
const LONG_CROSS = [Number.POSITIVE_INFINITY, 14, 14, 16, 0];
/** An X-cross this long with a cross inside a half turn is a cross and then a pair. */
const JOINED_CROSS = 10;

/**
 * Looks inside a cross that brought pairs, or a step that brought several, for the steps
 * it was made of. `done` holds the slots that stood before it.
 */
function openUp(
  solve: Solve,
  draft: Draft,
  colour: Face,
  done: readonly string[],
): Draft[] {
  const { from, to, step } = draft;
  const isCross = step === "cross" || step === "xcross";
  const after = standing(draft.end, colour);
  const fresh = after.slots.filter((slot) => !done.includes(slot));
  const top =
    after.slots.length === 4 ? topOf(draft.end, colour) : { oriented: false };
  const news = ({ slots }: Standing) =>
    slots.filter((slot) => fresh.includes(slot));
  const some = (seen: Standing, least: number) => {
    const count = news(seen).length;
    return within(done, seen.slots) && count >= least && count < fresh.length;
  };
  // A pair and the last layer can end on one turn, their join hidden in another.
  const all = (seen: Standing) =>
    !isCross && top.oriented && seen.slots.length === 4;
  /** Turns on each side of a point inside a turn, the shared one counted on both. */
  const long = ({ at }: Point, rest: number) =>
    (isCross || turnsTo(solve, at) - turnsTo(solve, from) >= SHORT.pair) &&
    turnsTo(solve, to) - turnsTo(solve, at) + 1 >= rest;
  const divide = (point: Point, gained: readonly string[], open?: true) => {
    const now = [...done, ...gained];
    const [first, rest] = cut(
      draft,
      isCross ? (gained.length ? "xcross" : "cross") : "pair",
      point,
      now,
    );
    if (open) first.open = true;
    if (now.length === 4) return [first, ...splitTop(solve, rest, colour)];
    return [first, ...openUp(solve, { ...rest, step: "pair" }, colour, now)];
  };

  const turns = turnsTo(solve, to);
  const doubtful = isCross
    ? turns > (LONG_CROSS[fresh.length] as number)
    : fresh.length > 1 || (top.oriented && after.slots.length === 4);
  if (!doubtful && !(isCross && fresh.length && turns > JOINED_CROSS))
    return [draft];
  const least = isCross ? 0 : 1;
  for (const point of inside(solve, from, to)) {
    const seen = standing(point.state, colour);
    if (seen.edges.length < 4) continue;
    if (
      (some(seen, least) && long(point, SHORT.pair)) ||
      (all(seen) && long(point, SHORT.top))
    )
      return divide(point, news(seen));
  }
  if (!doubtful || fresh.length < 2) return [draft];

  // Pairs that went in beside a cross layer that was a turn off, or an edge short.
  for (let at = from; at < to; at++) {
    const state = solve.states[at] as CubeState;
    const face = faceOf(state, colour);
    for (const turn of ["", "2", "'"]) {
      const seen = standing(cubeState(3, face + turn, state), colour);
      if (seen.edges.length === 4 && some(seen, least))
        return divide({ at, state }, news(seen), isCross || undefined);
    }
  }
  for (let at = from + 1; at < to; at++) {
    const state = solve.states[at] as CubeState;
    const seen = standing(state, colour);
    if (seen.edges.length !== 3 || !some(seen, 1)) continue;
    if (!isCross) return divide({ at, state }, news(seen));
    // The cross it was made beside: the three edges, before that pair.
    for (let start = from; start <= at; start++) {
      const early = solve.states[start] as CubeState;
      const stood = standing(early, colour);
      if (!within(seen.edges, stood.edges)) continue;
      if (news(stood).length < news(seen).length)
        return divide({ at: start, state: early }, news(stood), true);
    }
  }
  return [draft];
}

// A long last layer can hide an OLL ending and PLL opening that cancelled.
// Use the missing turn only to locate the boundary, never as a recorded move.
function cancelledTop({ states, moves }: Solve, draft: Draft, colour: Face) {
  for (let at = draft.from + 1; at < draft.to; at++) {
    const last = moves[at - 1] as string;
    const next = moves.slice(at, draft.to).find((move) => !rotation(move));
    if (rotation(last) || !next) continue;
    const state = states[at] as CubeState;
    for (const face of FACES) {
      if (last.startsWith(face) || next.startsWith(face)) continue;
      for (const n of [1, 2, 3]) {
        const trial = cubeState(3, turnBy(face, n), state);
        const top = topOf(trial, colour);
        if (!top.oriented || top.permuted) continue;
        const { edges, slots } = standing(trial, colour);
        if (edges.length === 4 && slots.length === 4) return { at, state };
      }
    }
  }
}

/** A last layer done in one go, unless a turn inside it hides the end of OLL. */
function splitTop(solve: Solve, draft: Draft, colour: Face): Draft[] {
  const start = topOf(draft.begin, colour);
  const end = topOf(draft.end, colour);
  const step = start.permuted ? "auf" : start.oriented ? "pll" : "oll";
  if (step === "oll" && end.permuted) {
    for (const point of inside(solve, draft.from, draft.to)) {
      const { edges, slots } = standing(point.state, colour);
      if (edges.length < 4 || slots.length < 4) continue;
      const top = topOf(point.state, colour);
      if (!top.oriented || top.permuted) continue;
      const [oll, pll] = cut(draft, "oll", point, slots);
      return [oll, { ...pll, step: "pll" }];
    }
    if (turnsTo(solve, draft.to) - turnsTo(solve, draft.from) >= 16) {
      const point = cancelledTop(solve, draft, colour);
      if (point) {
        const [oll, pll] = cut(draft, "oll", point, draft.slots);
        return [
          { ...oll, open: true },
          { ...pll, step: "pll", open: true },
        ];
      }
    }
  }
  return [{ ...draft, step }];
}

/**
 * Ends each step where it was done, when that is hidden in a turn: in `... R U R2 U' R`
 * the first pair is in after `R U R'`, but shows only once `R' U' R` has put it back. The
 * rest of the turns are the next step's.
 */
function trim(solve: Solve, drafts: readonly Draft[], colour: Face): Draft[] {
  const out = [...drafts];
  for (const [i, draft] of out.entries()) {
    const next = out[i + 1];
    const { step, from, to, slots } = draft;
    if (!next || draft.tail || step === "pll" || step === "auf") continue;
    const isCross = step === "cross" || step === "xcross";
    for (const point of inside(solve, from, to)) {
      const seen = standing(point.state, colour);
      if (seen.edges.length < 4 || !within(slots, seen.slots)) continue;
      if (step === "oll") {
        const top = topOf(point.state, colour);
        if (!top.oriented || top.permuted) continue;
      }
      const made = turnsTo(solve, point.at) - turnsTo(solve, from);
      if (!isCross && made < SHORT.pair) continue;
      const [first, rest] = cut(draft, step, point, slots);
      out[i] = first;
      out[i + 1] = {
        ...next,
        from: rest.from,
        begin: rest.begin,
        ...(rest.head ? { head: rest.head } : {}),
      };
      break;
    }
  }
  return out;
}

/**
 * The colour the solve was built on: the one whose cross and pairs came earliest, all
 * counted. Another colour's can stand by chance, but not one after another, and its last
 * pairs come only as the cube is solved.
 */
function colourOf({ states }: Solve): Face | null {
  const last = states.at(-1) as CubeState;
  let best: { colour: Face; sum: number } | null = null;
  for (const face of FACES) {
    const colour = last[face][4] as Face;
    const reached: number[] = [];
    for (const [at, state] of states.entries()) {
      const { edges, slots } = standing(state, colour);
      if (edges.length === 4)
        while (reached.length <= slots.length) reached.push(at);
      if (reached.length === 5) break;
    }
    if (reached.length < 5) continue;
    const sum = reached.reduce((a, b) => a + b, 0);
    if (!best || sum < best.sum) best = { colour, sum };
  }
  return best?.colour ?? null;
}

/** The latest turn a cross needs no second look at: another method may close one later. */
const LATE_CROSS = 16;
/** All the corners done before the cross: Roux and its like, not CFOP. */
const cornersFirst = ({ states }: Solve, cross: number) =>
  states
    .slice(0, cross)
    .some((state) =>
      FACES.every((face) =>
        [2, 6, 8].every((i) => state[face][i] === state[face][0]),
      ),
    );

/** How many of the leading rotations only set the grip for the step. */
function gripTurns(
  states: readonly CubeState[],
  moves: readonly string[],
  { step, from, to, head }: Draft,
  colour: Face,
) {
  if (head) return 0;
  const faces: Face[] = [];
  for (let at = from; at <= to; at++) {
    faces.push(faceOf(states[at] as CubeState, colour));
    if (at === to || !rotation(moves[at] as string)) break;
  }
  const down = faces.lastIndexOf("D");
  if (down >= 0) return down;
  return step === "cross" || step === "xcross"
    ? faces.length - 1
    : faces.lastIndexOf(faces[0] as Face);
}

/** Read a full reconstruction up to the turn that solves the cube. Null if none does. */
export function splitSolve(scramble: string, solution: string): Split | null {
  const moves = parseReconstruction(solution, 3).steps.map((s) => s.move);
  const solve = follow(scramble, moves);
  const { states } = solve;
  const solvedAt = states.length - 1;
  if (!isDone(states[solvedAt] as CubeState) || !turnsTo(solve, solvedAt))
    return null;
  const colour = colourOf(solve);
  if (!colour) return null;
  const found = milestones(solve, colour);
  const cross = found[0];
  if (
    !cross ||
    (turnsTo(solve, cross.to) > LATE_CROSS && cornersFirst(solve, cross.to))
  )
    return null;
  let done: string[] = [];
  const opened = found.flatMap((draft) => {
    const now =
      draft.step === "oll"
        ? splitTop(solve, draft, colour)
        : draft.step === "pll" || draft.step === "auf"
          ? [draft]
          : openUp(solve, draft, colour, done);
    done = draft.slots;
    return now;
  });
  const drafts = trim(solve, opened, colour);

  // An algorithm's closing rotation goes with it, not with the turn of the top after it.
  const [before, last] = drafts.slice(-2);
  if (before && last?.step === "auf")
    while (rotation(moves[last.from] as string)) before.to = ++last.from;
  else {
    const end = last ?? before;
    while (end && rotation(moves[end.to] ?? "")) end.to++;
  }

  const parts = drafts.map((draft, i): Part => {
    const { step, from, to, head, tail, open } = draft;
    const lead = gripTurns(states, moves, draft, colour);
    const raw = head ? draft.begin : (states[from + lead] as CubeState);
    const tilt = BOTTOM[faceOf(raw, colour)];
    const frame = tilt ? cubeState(3, tilt, raw) : raw;
    const own = moves.slice(from, to);
    const written = moves.slice(head ? from - 1 : from, to);
    if (tail) own[own.length - 1] = tail;
    const stood = drafts[i - 1]?.slots ?? [];
    const gained = draft.slots.filter((slot) => !stood.includes(slot));
    return {
      step,
      from,
      to,
      lead,
      tilt,
      start: byCentres(frame),
      slots: SLOTS.filter((slot) => {
        const colours = [...slot].map((face) => frame[face as Face][4]);
        return gained.includes(colours.sort().join(""));
      }),
      turns: head ? [head, ...own] : own,
      written,
      ...(open ? { open } : {}),
    };
  });
  return { colour, parts, moves };
}
