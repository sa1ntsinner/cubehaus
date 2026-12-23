import { joined } from "./joins";
import { type Metrics, metricsOf } from "./metrics";
import type { TrainerCaseData } from "./types";

/**
 * Anti-CLL: a 2×2 whose bottom corners need a swap across (EG-2), solved with the CLL
 * algorithm a person knows. A swap of two corners across on both layers, `R2 F2 R2`, stands
 * between the two: play the CLL case the state would be without it, then the swap. The CLL
 * algorithm leaves both layers one swap from solved, whatever turn of the top it ends on,
 * so a turn of the top at its end is left out. The swap is written on the face the algorithm
 * ends on, where its first turn joins the last one: `… R'` and `R2 F2 R2` make `… R F2 R2`.
 */
export const LAYER_SWAP = "R2 F2 R2";

// Where each face goes in a turn of the whole cube.
const ROLL: Record<string, string> = {
  x: "FUBD",
  y: "RFLB",
  z: "URDL",
};
const roll = (face: string, token: string) => {
  const ring = ROLL[token.charAt(0)] ?? "";
  const at = ring.indexOf(face);
  const n = token.includes("2") ? 2 : token.endsWith("'") ? 3 : 1;
  return at < 0 ? face : ring.charAt((at + n) % 4);
};
const AXES = ["UD", "FB", "RL"];
const axisOf = (face: string) =>
  AXES.findIndex((axis) => axis.includes(face.toUpperCase()));

export function antiMoves(cll: string): string {
  const out = cll.trim().split(/\s+/).filter(Boolean);
  // The face the top is on once the algorithm is played: it is held turned after an `x`.
  let top = "U";
  for (const token of out) top = roll(top, token);
  while (out.length > 1) {
    const last = out.at(-1) as string;
    // A turn of the cube at the end is undone; one of the top does nothing here.
    if (last.charAt(0) in ROLL)
      top = roll(
        top,
        `${last.replace("'", "")}${last.endsWith("'") ? "" : "'"}`,
      );
    else if (last.charAt(0) !== top) break;
    out.pop();
  }
  const last = (out.at(-1) ?? "").charAt(0);
  const across = (axis: number) => axis !== axisOf(top);
  // The swap's outer face: the one just turned, else the right, the front or the top.
  const outer =
    /[RLFBUD]/.test(last) && across(axisOf(last))
      ? last
      : (["R", "F"].find((face) => across(axisOf(face))) as string);
  const inner = ["F", "R", "U"].find(
    (face) => across(axisOf(face)) && axisOf(face) !== axisOf(outer),
  );
  return joined([...out, `${outer}2`, `${inner}2`, `${outer}2`].join(" "));
}

type Alg = { moves: string; auf: number; metrics: Metrics };
/** A person's CLL algorithm as the Anti-CLL case of it is played. */
export const antiAlg = ({ moves, auf }: Pick<Alg, "moves" | "auf">): Alg => {
  const played = antiMoves(moves);
  return { moves: played, auf, metrics: metricsOf(played) };
};

/** Whether a case is Anti-CLL's: the state of an EG-2 case, solved another way. */
export const isAnti = (id: string) => id.startsWith("two-anti");

/** The CLL case an Anti-CLL case is played as; null for the swap alone and other sets. */
export const cllOf = (c: {
  id: string;
  swap?: TrainerCaseData["swap"] | undefined;
}) => (isAnti(c.id) ? (c.swap?.cll ?? null) : null);
