/**
 * What each line of a reconstruction achieved on the cube, read from the cube itself:
 * the state after the scramble and every line is looked at, and a line is named by what
 * became solved on it. Nothing is guessed: a line that achieved nothing nameable has no
 * name here. Every test is free of the cube's orientation, so rotations, slices and wide
 * moves never mislead it.
 */
import { cfopTracker } from "./cfop";
import { type CubeState, cubeFacelets, type Face } from "./cube";
import { type Method, type Reconstruction, reconState } from "./reconstruction";

const FACES = ["U", "L", "F", "R", "B", "D"] as const;
const OPPOSITE: Record<Face, Face> = {
  U: "D",
  D: "U",
  L: "R",
  R: "L",
  F: "B",
  B: "F",
};
/** The four faces round a face, in order. */
const ROUND: Record<Face, readonly Face[]> = {
  U: ["F", "R", "B", "L"],
  D: ["F", "R", "B", "L"],
  R: ["U", "B", "D", "F"],
  L: ["U", "B", "D", "F"],
  F: ["U", "R", "D", "L"],
  B: ["U", "R", "D", "L"],
};
/** A face's layer: the axis (toward R, U, F) and the coordinate on it. */
const layer = (face: Face, size: number): [axis: number, value: number] =>
  (
    ({
      R: [0, size],
      L: [0, 1],
      U: [1, size],
      D: [1, 1],
      F: [2, size],
      B: [2, 1],
    }) as const
  )[face] as [number, number];

type Flat = Face[];
const flat = (state: CubeState): Flat => FACES.flatMap((face) => state[face]);

interface Model {
  size: number;
  facelets: { face: Face; cubie: [number, number, number] }[];
  /** The facelets of each cubie. */
  cubies: Map<string, number[]>;
}
const models = new Map<number, Model>();
function model(size: number): Model {
  let made = models.get(size);
  if (!made) {
    const facelets = cubeFacelets(size);
    const cubies = new Map<string, number[]>();
    for (const [index, { cubie }] of facelets.entries()) {
      const key = cubie.join();
      cubies.set(key, [...(cubies.get(key) ?? []), index]);
    }
    made = { size, facelets, cubies };
    models.set(size, made);
  }
  return made;
}

/** Every face one colour: solved, however the cube is held. */
export function isSolved(state: CubeState): boolean {
  return FACES.every((face) =>
    state[face].every((colour) => colour === state[face][0]),
  );
}

// ---- 3×3 (and a larger cube once it is reduced to one) ----

const M3 = () => model(3);
const centre = (cube: Flat, face: Face) =>
  cube[FACES.indexOf(face) * 9 + 4] as Face;
/** A cubie whose every sticker is on the face of its own colour. */
const home = (cube: Flat, facelets: readonly number[]) =>
  facelets.every(
    (index) =>
      cube[index] ===
      centre(cube, (M3().facelets[index] as Model["facelets"][number]).face),
  );
const outer = (cubie: readonly number[]) =>
  cubie.filter((value) => value !== 2).length;

function faceIsOneColour(cube: Flat, face: Face): boolean {
  const from = FACES.indexOf(face) * 9;
  return cube
    .slice(from, from + 9)
    .every((colour) => colour === cube[from + 4]);
}

interface Tracker {
  /** Takes the state in as where things stand, naming nothing. */
  absorb(cube: Flat): void;
  /** What the line that ended in this state achieved, `turns` turns into the 3×3. */
  advance(cube: Flat, turns: number): string[];
}
/**
 * A first step found later than any real one is not that step: after a mistyped move a
 * cross can appear by chance at the very end, on another face. Such a solve gets no
 * names at all rather than a wrong one.
 */
const LATEST_BLOCK = 20;

function cfop(): Tracker {
  const tracker = cfopTracker();
  const read = (cube: Flat, turns: number) => {
    const state = Object.fromEntries(
      FACES.map((f, i) => [f, cube.slice(9 * i, 9 * i + 9)]),
    ) as CubeState;
    return tracker.advance(state, turns).labels;
  };
  return { absorb: (cube) => void read(cube, 0), advance: read };
}

/** A 1×2×3 block on face `side`, lying on face `floor`; its colour on the floor, or null. */
function blockOn(cube: Flat, side: Face, floor: Face): Face | null {
  const [sideAxis, sideAt] = layer(side, 3);
  const [floorAxis, floorAt] = layer(floor, 3);
  const seen = new Map<Face, Face>();
  for (const [key, facelets] of M3().cubies) {
    const cubie = key.split(",").map(Number);
    if (cubie[sideAxis] !== sideAt) continue;
    if (cubie[floorAxis] !== floorAt && cubie[floorAxis] !== 2) continue;
    for (const index of facelets) {
      const on = (M3().facelets[index] as Model["facelets"][number]).face;
      const colour = cube[index] as Face;
      const want = on === side ? centre(cube, side) : seen.get(on);
      if (want === undefined) seen.set(on, colour);
      else if (want !== colour) return null;
    }
  }
  return seen.get(floor) ?? null;
}

function roux(): Tracker {
  let first = false;
  let second: { side: Face; floor: Face } | null = null;
  let corners = false;
  let solved = false;
  let lost = false;

  const cornersOver = (cube: Flat, floor: Face) => {
    const top = OPPOSITE[floor];
    const [axis, value] = layer(top, 3);
    const stickers = M3()
      .facelets.map((facelet, index) => ({ ...facelet, index }))
      .filter(
        (facelet) =>
          facelet.cubie[axis] === value && outer(facelet.cubie) === 3,
      );
    return [top, ...ROUND[floor]].every((on) => {
      const colours = stickers
        .filter((sticker) => sticker.face === on)
        .map((sticker) => cube[sticker.index]);
      return colours.every((colour) => colour === colours[0]);
    });
  };

  const step = (cube: Flat, name: boolean, turns = 0): string[] => {
    const parts: string[] = [];
    if (lost) return parts;
    const blocks = FACES.flatMap((side) =>
      ROUND[side].flatMap((floor) => {
        const colour = blockOn(cube, side, floor);
        return colour ? [{ side, floor, colour }] : [];
      }),
    );
    if (!first && blocks.length > 0) {
      first = true;
      if (name && turns > LATEST_BLOCK) {
        lost = true;
        return [];
      }
      parts.push("FB");
    }
    const both = blocks.find((block) =>
      blocks.some(
        (other) =>
          other.side === OPPOSITE[block.side] &&
          other.floor === block.floor &&
          other.colour === block.colour,
      ),
    );
    if (!second && both) {
      second = both;
      parts.push("SB");
    }
    const whole = FACES.every((each) => faceIsOneColour(cube, each));
    const done =
      Boolean(both) && cornersOver(cube, (both ?? second)?.floor ?? "D");
    if (!corners && done) {
      corners = true;
      parts.push("CMLL");
    }
    if (!solved && whole && corners) {
      solved = true;
      parts.push("LSE");
    }
    return name ? parts : [];
  };
  return {
    absorb: (cube) => void step(cube, false),
    advance: (cube, turns) => step(cube, true, turns),
  };
}

// ---- larger cubes: centres, edges, then the 3×3 inside ----

function centresDone(state: CubeState, size: number): boolean {
  return FACES.every((face) => {
    const colour = state[face][size + 1];
    for (let row = 1; row < size - 1; row++)
      for (let col = 1; col < size - 1; col++)
        if (state[face][row * size + col] !== colour) return false;
    return true;
  });
}

/** Every edge's stickers along a side of a face agree: the edges are paired. */
function edgesDone(state: CubeState, size: number): boolean {
  const last = size - 1;
  return FACES.every((face) => {
    const at = (row: number, col: number) => state[face][row * size + col];
    for (let step = 2; step < last; step++)
      if (
        at(0, step) !== at(0, 1) ||
        at(last, step) !== at(last, 1) ||
        at(step, 0) !== at(1, 0) ||
        at(step, last) !== at(1, last)
      )
        return false;
    return true;
  });
}

/** The 3×3 a reduced cube is: its corners, one sticker of each edge and of each centre. */
function reduced(state: CubeState, size: number): Flat {
  const picks = [0, 1, size - 1];
  return FACES.flatMap((face) =>
    picks.flatMap((row) =>
      picks.map((col) => state[face][row * size + col] as Face),
    ),
  );
}

// ---- 2×2 ----

function two(): (state: CubeState) => string[] {
  let base: "layer" | "face" | null = null;
  let oriented = false;
  let solved = false;
  const one = (state: CubeState, face: Face) =>
    state[face].every((colour) => colour === state[face][0]);
  const layered = (state: CubeState, face: Face) => {
    const [axis, value] = layer(face, 2);
    const facelets = model(2).facelets.map((facelet, index) => ({
      ...facelet,
      colour: flat(state)[index],
    }));
    return ROUND[face].every((side) => {
      const pair = facelets.filter(
        (facelet) => facelet.face === side && facelet.cubie[axis] === value,
      );
      return pair[0]?.colour === pair[1]?.colour;
    });
  };
  return (state) => {
    const parts: string[] = [];
    const faces = FACES.filter((face) => one(state, face));
    const whole = faces.length === 6;
    const both = faces.some((face) => faces.includes(OPPOSITE[face]));
    if (base === null) {
      if (faces.length > 0) {
        base = faces.some((face) => layered(state, face)) ? "layer" : "face";
        // A line that goes from nothing to solved is no step with a name.
        if (!whole) parts.push(base, ...(both ? ["OLL"] : []));
      }
    } else if (both && !oriented && !whole) parts.push("OLL");
    else if (whole && !solved && oriented)
      parts.push(base === "layer" ? "PLL" : "PBL");
    oriented ||= both;
    solved ||= whole;
    return parts;
  };
}

/**
 * The step each line achieved, in the community's names (`reconstruction.ts`), or null.
 * CFOP on a 3×3: `cross` to `xxxxcross` by the pairs solved with it, the pairs by their
 * order, `OLL`, `PLL`, `LL` where both came on one line, `AUF`. Roux: `FB`, `SB`,
 * `CMLL`, `LSE`. A 4×4 to 7×7: `centers`, `edges`, then the same on the 3×3 it has
 * become. A 2×2: `layer` or `face`, `OLL`, `PLL` or `PBL`. ZZ has no test of its own
 * here: edge orientation depends on how the cube is held. A first line of rotations
 * alone is `inspection`.
 */
export function detectSteps(
  recon: Reconstruction,
  scramble: string,
  method: Method,
): (string | null)[] {
  const { size } = recon;
  const tracker =
    method === "roux" ? roux() : method === "cfop" ? cfop() : null;
  const small = size === 2 ? two() : null;
  let centres = false;
  let paired = size === 3;

  // Turns made on the 3×3 so far (rotations are not turns).
  let turns = 0;
  const read = (state: CubeState, name: boolean): string[] => {
    if (small) {
      const named = small(state);
      return name ? named : [];
    }
    const parts: string[] = [];
    if (size > 3) {
      const now = centresDone(state, size);
      if (now && !centres && name) parts.push("centers");
      centres ||= now;
      const pairedNow = now && edgesDone(state, size);
      if (pairedNow && !paired) {
        paired = true;
        if (name) parts.push("edges");
        // What the 3×3 already holds as it appears was built on the way, not on a
        // line of its own.
        tracker?.absorb(reduced(state, size));
        turns = 0;
        return parts;
      }
      if (!pairedNow) return parts;
    }
    if (!tracker) return parts;
    const cube = size === 3 ? flat(state) : reduced(state, size);
    if (!name) {
      tracker.absorb(cube);
      return parts;
    }
    return [...parts, ...tracker.advance(cube, turns)];
  };

  read(reconState(recon, scramble, 0), false);
  let turned = false;
  return recon.lines.map((line) => {
    if (line.to === line.from) return null;
    const moves = recon.steps.slice(line.from, line.to);
    const rotations = moves.every((step) => /^[xyz]/.test(step.move));
    turns += moves.filter((step) => !/^[xyz]/.test(step.move)).length;
    const parts = read(reconState(recon, scramble, line.to), true);
    const first = !turned;
    turned = true;
    if (parts.length > 0) return parts.join(" + ");
    return first && rotations ? "inspection" : null;
  });
}

/**
 * Where the reconstruction leaves the cube: solved, or how many pieces are not home (a
 * 3×3 only; elsewhere the count is left out).
 */
export function reconResult(
  recon: Reconstruction,
  scramble: string,
): { solved: boolean; off: number | null } {
  const state = reconState(recon, scramble);
  if (isSolved(state)) return { solved: true, off: 0 };
  if (recon.size !== 3) return { solved: false, off: null };
  const cube = flat(state);
  let off = 0;
  for (const [key, facelets] of M3().cubies) {
    if (outer(key.split(",").map(Number)) < 2) continue;
    if (!home(cube, facelets)) off++;
  }
  return { solved: false, off };
}
