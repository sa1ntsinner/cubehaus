import { type CubeState, cubeState } from "@cubehaus/cube";
import { pictureOf } from "./pictures";
import { viewOf } from "./recognition";
import { recolour } from "./show";
import type { TrainerCaseData } from "./types";

/**
 * The angle a last-layer case is met at: how many U turns its picture in Algorithms is
 * turned by (0 as drawn there, 1 after U, so the side drawn on the right is in front, 2
 * from the back, 3 from the left). Some cases look the same from several angles (H and
 * the N perms from all four, Z and E from two): those angles are one *look*, named by the
 * smallest of them, and a result never shows them as different things.
 */
export type AngleKind = "pll" | "oll" | "coll";

/** The kind of last layer a set's cases are, for angles; null for any other set. */
export function angleKind(set: string): AngleKind | null {
  if (set === "pll" || set.startsWith("oh-pll")) return "pll";
  if (set === "oll" || set.startsWith("oh-oll")) return "oll";
  if (set === "coll") return "coll";
  return null;
}

/** The 21-letter top of a cube as `pictureOf` writes it, each colour named by its face. */
export function topOf(state: CubeState): string {
  const name = new Map(
    (["U", "F", "R", "B", "L", "D"] as const).map((face) => [
      state[face][4] as string,
      face as string,
    ]),
  );
  const letters = [
    ...state.U,
    ...state.F.slice(0, 3),
    ...state.R.slice(0, 3),
    ...state.B.slice(0, 3),
    ...state.L.slice(0, 3),
  ];
  return letters.map((letter) => name.get(letter) ?? letter).join("");
}

/** The side stickers of the top edges in a 21-letter top: a COLL leaves them anywhere. */
const SIDE_EDGES = new Set([10, 13, 16, 19]);

/**
 * What decides a look, the same for any member of the case: for a PLL the whole top in any
 * colours; for an OLL where the top colour is; for a COLL the corners in any colours.
 */
function keyOf(top: string, kind: AngleKind): string {
  if (kind === "oll")
    return [...top].map((letter) => (letter === "U" ? "U" : "x")).join("");
  const kept =
    kind === "coll"
      ? [...top].map((letter, i) => (SIDE_EDGES.has(i) ? "x" : letter)).join("")
      : top;
  return [0, 1, 2, 3].map((k) => recolour(kept, k)).sort()[0] as string;
}

/** The look an angle belongs to: the smallest angle that looks the same. */
export function lookOf(
  c: TrainerCaseData,
  angle: number,
  kind: AngleKind,
): number {
  const own = keyOf(pictureOf(c, angle), kind);
  for (let a = 0; a < 4; a++)
    if (keyOf(pictureOf(c, a), kind) === own) return a;
  return angle;
}

/** The case's angles grouped by look, smallest first. */
export function looksOf(c: TrainerCaseData, kind: AngleKind): number[][] {
  const groups = new Map<number, number[]>();
  for (let a = 0; a < 4; a++) {
    const look = lookOf(c, a, kind);
    groups.set(look, [...(groups.get(look) ?? []), a]);
  }
  return [...groups.values()];
}

/** One case at one angle, as the question shows it. */
export type AngleView = {
  caseId: string;
  angle: number;
  look: number;
  /** The top and two sides, as `viewOf` (`@cubehaus/algs` recognition.ts). */
  view: string;
};

/** Every case at every angle: four views a case. */
export function angleViews(
  cases: readonly TrainerCaseData[],
  kind: AngleKind,
): AngleView[] {
  return cases.flatMap((c) =>
    [0, 1, 2, 3].map((angle) => ({
      caseId: c.id,
      angle,
      look: lookOf(c, angle, kind),
      view: viewOf(c, angle, 0, kind === "oll"),
    })),
  );
}

/** The key an item of the memory model has for a case at a look. */
export const viewItem = (caseId: string, look: number) => `${caseId}@${look}`;

/**
 * The look a scramble leaves the case at, read from the cube it makes; null when the
 * scramble does not make this case (or is not a cube's).
 */
export function angleFromScramble(
  c: TrainerCaseData,
  scramble: string,
  kind: AngleKind,
): number | null {
  let top: string;
  try {
    top = topOf(cubeState(3, scramble.trim()));
  } catch {
    return null;
  }
  const own = keyOf(top, kind);
  for (let a = 0; a < 4; a++)
    if (keyOf(pictureOf(c, a), kind) === own) return a;
  return null;
}

const QUARTERS: Record<string, number> = { U: 1, U2: 2, "U'": 3 };
const WRITTEN = ["", "U", "U2", "U'"];

/** The scramble with the top turned `turns` more quarter turns at its end, merged with a last U. */
export function turnTop(scramble: string, turns: number): string {
  const moves = scramble.trim().split(/\s+/).filter(Boolean);
  const n = ((turns % 4) + 4) % 4;
  if (n === 0) return moves.join(" ");
  const last = moves.at(-1);
  const had = last === undefined ? undefined : QUARTERS[last];
  const total = (n + (had ?? 0)) % 4;
  const kept = had === undefined ? moves : moves.slice(0, -1);
  return [...kept, WRITTEN[total] as string].filter(Boolean).join(" ");
}
