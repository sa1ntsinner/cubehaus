import { type CubeState, cubeState, type Face } from "./cube";
import { byCentres, crossSolved, slotsSolved } from "./pieces";

/** The bottom first: of two crosses made at once it is the likelier. */
const FACES = ["D", "U", "L", "F", "R", "B"] as const;
const BOTTOM = { D: "", U: "x2", F: "x'", B: "x", R: "z", L: "z'" };
const SIDES = ["F", "R", "B", "L"] as const;
const ORDINAL = ["1st pair", "2nd pair", "3rd pair", "4th pair"];
const LATEST_CROSS = [12, 20, 28, 36, 44];

function bottom(state: CubeState, colour: Face) {
  const face = FACES.find((f) => state[f][4] === colour);
  if (!face) throw new RangeError("Missing centre");
  return face === "D" ? state : cubeState(3, BOTTOM[face], state);
}

/**
 * What each line of a reconstruction finished: one state machine, sampled at the lines'
 * ends. A whole solve is cut into its steps by `splitSolve` (split.ts), which can look
 * ahead. Hold onto the cross colour, not the face it occupied, through grip changes.
 * A new milestone needs all the previous layers intact, even mid-algorithm.
 */
export function cfopTracker() {
  let colour: Face | null = null;
  // One turn can finish two crosses. Follow both until a pair tells which was meant.
  let rivals: Face[] = [];
  let pairs = 0,
    oriented = false,
    permuted = false,
    solved = false,
    lost = false;
  function advance(raw: CubeState, turns: number) {
    const labels: string[] = [];
    const result = { labels };
    if (lost || solved) return result;
    const first = colour === null;
    let level: Face[] = [];
    let held: CubeState | null = null;
    let count = -1;
    for (const face of FACES) {
      const own = raw[face][4] as Face;
      if (!first && !rivals.includes(own)) continue;
      const state = byCentres(bottom(raw, own));
      if (!crossSolved(state)) continue;
      const found = slotsSolved(state).length;
      if (found === count) level.push(own);
      if (found > count) {
        held = state;
        count = found;
        level = [own];
      }
    }
    if (!held) return result;
    if (first || count > pairs) {
      rivals = level;
      colour = level[0] ?? null;
    }
    if (first) {
      if (turns > (LATEST_CROSS[count] ?? 0)) {
        lost = true;
        return result;
      }
      labels.push(`${"x".repeat(count)}cross`);
    } else if (count > pairs) {
      labels.push(...ORDINAL.slice(pairs, count));
    }
    pairs = Math.max(count, pairs);
    if (count !== 4 || !held.U.every((c) => c === "U")) return result;
    const top = held;
    const all = SIDES.every(
      (side) => top[side][0] === top[side][1] && top[side][1] === top[side][2],
    );
    const whole = all && SIDES.every((side) => top[side][0] === side);
    if (all && !permuted) {
      labels.push(oriented ? "PLL" : "LL");
    } else if (!oriented) {
      labels.push("OLL");
    } else if (whole && permuted) {
      labels.push("AUF");
    }
    oriented = true;
    permuted ||= all;
    solved = whole;
    return result;
  }
  return { advance };
}
