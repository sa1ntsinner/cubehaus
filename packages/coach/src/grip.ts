import { type CubeState, cubeState, cubeTurn, type Face } from "@cubehaus/cube";
import { renameTurns } from "@cubehaus/cube/holding";
import { SLOTS, type Slot } from "@cubehaus/cube/pieces";

export const grip = (cube: CubeState) => `${cube.U[4]}${cube.F[4]}`;

// Index the 24 grips relative to the current centres, each in its shortest
// spelling: `z2`, not `x2 y2`. Of two turns, the one about the vertical is last.
const rotations = new Map<string, string>([[grip(cubeState(3, "")), ""]]);
const tilts = ["x", "x2", "x'", "z", "z2", "z'"];
const spins = ["y", "y2", "y'"];
for (const moves of [
  ...[...spins, ...tilts],
  ...tilts.flatMap((tilt) => spins.map((spin) => `${tilt} ${spin}`)),
]) {
  const held = grip(cubeState(3, moves));
  if (!rotations.has(held)) rotations.set(held, moves);
}

/** The same turn of the whole cube, spelt as people write it. */
const shortest = new Map<string, string>();
function spelt(run: string) {
  let word = shortest.get(run);
  if (word === undefined) {
    const short = rotations.get(grip(cubeState(3, run))) as string;
    word = short.split(" ").length < run.split(" ").length ? short : run;
    if (short === "") word = "";
    shortest.set(run, word);
  }
  return word;
}

/** Parts of a sequence as one, with no more turns of the whole cube than it takes. */
export function join(...parts: string[]) {
  const word = parts.filter(Boolean).join(" ");
  return word
    .replace(/(?<!\S)[xyz][2']?(?: [xyz][2']?)+(?!\S)/g, spelt)
    .replace(/ {2,}/g, " ")
    .trim();
}

export function rotateTo(cube: CubeState, holding: string) {
  const relative = [...holding]
    .map((colour) =>
      (Object.keys(cube) as Face[]).find((face) => cube[face][4] === colour),
    )
    .join("");
  const turns = rotations.get(relative);
  if (turns === undefined) throw new RangeError("Invalid grip");
  return turns;
}

const down = { D: "", U: "x2", F: "x'", B: "x", R: "z", L: "z'" };
export function putDown(cube: CubeState, colour: Face) {
  const face = (Object.keys(cube) as Face[]).find((f) => cube[f][4] === colour);
  if (!face) throw new RangeError("Missing centre");
  return down[face];
}

// Cross search takes only outer turns in the original scramble frame.
// Subtract the middle layer's rotation from both outer layers, then follow
// the centres for the next turn. Works for slices, wides and rotations.
export function outerTurns(moves: readonly string[]): string[] {
  let centres = cubeState(3, "");
  const out: string[] = [];
  for (const move of moves) {
    const t = cubeTurn(move, 3);
    if (!t) throw new RangeError(`Invalid move: ${move}`);
    const middle = t.low <= 1 && t.high >= 1 ? t.quarters : 0;
    const left = (middle - (t.low === 0 ? t.quarters : 0) + 4) % 4;
    const right = ((t.high === 2 ? t.quarters : 0) - middle + 4) % 4;
    const suffix = ["", "", "2", "'"];
    if (left) out.push(`${centres["LDB"[t.axis] as Face][4]}${suffix[left]}`);
    if (right) out.push(`${centres["RUF"[t.axis] as Face][4]}${suffix[right]}`);
    if (middle) centres = cubeState(3, move, centres);
  }
  return out;
}

export const SPINS = ["", "y", "y2", "y'"] as const;
const renames = new Map<string, Record<Face, Face>>();
/** For each face, where a whole-cube rotation takes it. */
function carriedBy(rotation: string) {
  let map = renames.get(rotation);
  if (!map) {
    const cube = cubeState(3, rotation);
    map = Object.fromEntries(
      (Object.keys(cube) as Face[]).map((face) => [cube[face][4], face]),
    ) as Record<Face, Face>;
    renames.set(rotation, map);
  }
  return map;
}
/** The same turns of the same faces, written after the cube is turned whole. */
export const regrip = (moves: readonly string[], rotation: string) =>
  rotation
    ? renameTurns(moves.join(" "), carriedBy(rotation))
        .split(" ")
        .filter(Boolean)
    : [...moves];
/** The slot's name after the cube is turned about the vertical. */
export function slotAfter(slot: Slot, spin: string): Slot {
  const map = carriedBy(spin);
  const faces = [...slot].map((face) => map[face as Face]);
  return SLOTS.find((s) => faces.every((face) => s.includes(face))) as Slot;
}

const parallel = (a: string, b: string) =>
  ["UD", "FB", "RL"].some((axis) => axis.includes(a) && axis.includes(b));
/**
 * What a cube that reports only its outer turns, by the colour of the centre, sees of
 * these moves: a wide turn is the opposite face's, a slice is two turns, a rotation is
 * nothing. Two quarters the same way are one half turn. A turn and its undoing both
 * stay, as the hands made them.
 */
export function seenTurns(moves: readonly string[]): string[] {
  const out: string[] = [];
  for (const turn of outerTurns(moves)) {
    let at = out.length - 1;
    while (
      at >= 0 &&
      out[at]?.[0] !== turn[0] &&
      parallel(out[at]?.[0] as string, turn[0] as string)
    )
      at--;
    if (at >= 0 && out[at] === turn && !turn.includes("2"))
      out[at] = `${turn[0]}2`;
    else out.push(turn);
  }
  return out;
}
/** The turns in one fixed order, as two opposite faces turn in either. */
export function inOrder(turns: readonly string[]): string[] {
  const out = [...turns];
  for (let i = 1; i < out.length; i++)
    for (
      let at = i;
      at > 0 &&
      out[at - 1]?.[0] !== out[at]?.[0] &&
      parallel(out[at - 1]?.[0] as string, out[at]?.[0] as string) &&
      "UDFBRL".indexOf(out[at]?.[0] as string) <
        "UDFBRL".indexOf(out[at - 1]?.[0] as string);
      at--
    )
      [out[at - 1], out[at]] = [out[at] as string, out[at - 1] as string];
  return out;
}

/** The turns with opposite faces next to each other in either order, one face first. */
export function eitherOrder(turns: readonly string[]): string[][] {
  let ways: string[][] = [[]];
  for (let from = 0, both = 0; from < turns.length; ) {
    const face = turns[from]?.[0] as string;
    let to = from + 1;
    while (turns[to]?.[0] === face || parallel(face, turns[to]?.[0] ?? "-"))
      to++;
    const run = turns.slice(from, to);
    const one = run.filter((turn) => turn[0] === face);
    const other = run.filter((turn) => turn[0] !== face);
    // Three such places are more than any cross has: past them one order will do.
    const orders =
      other.length > 0 && both++ < 3
        ? [
            [...one, ...other],
            [...other, ...one],
          ]
        : [run];
    ways = ways.flatMap((way) => orders.map((order) => [...way, ...order]));
    from = to;
  }
  return ways;
}

export const AUF = ["", "U", "U2", "U'"];
/** Turns of the top next to each other written as one. */
export function combineAuf(moves: string) {
  const out: string[] = [];
  for (const token of moves.split(" ")) {
    const a = AUF.indexOf(out.at(-1) ?? "");
    const b = AUF.indexOf(token);
    if (a > 0 && b > 0) {
      out.pop();
      const sum = AUF[(a + b) % 4];
      if (sum) out.push(sum);
    } else out.push(token);
  }
  return out.join(" ");
}
