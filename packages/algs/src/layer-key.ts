import { cubeState } from "@cubehaus/cube";
import { crossSolved, slotsSolved } from "@cubehaus/cube/pieces";
import { f2lKey, f2lOf, f2lReady } from "@cubehaus/scramble/f2l";
import { lastLayerOf } from "@cubehaus/scramble/last-layer";
import { fullKey, solvedLastLayer } from "@cubehaus/scramble/last-layer-state";
import type { KPattern } from "cubing/kpuzzle";
import { closeFrame } from "./family";
import { inverse, normalize, turns } from "./pair-state";
import { kpuzzle } from "./verify";

export const counts = { wv: 27, vhls: 32, vls: 216, zbls: 302, zbll: 493 };
export type LayerSet = keyof typeof counts;
export const inserts = ["R U' R'", "R U R'", "F' U F", "F' U' F"] as const;

export function projection(set: LayerSet, p: KPattern) {
  if (!f2lReady(p)) return null;
  if (set === "zbls") {
    const pair = f2lOf(p),
      key = f2lKey(pair);
    if (!key) return null;
    const flips = p.patternData.EDGES?.orientation.slice(0, 4).join("");
    if (!flips) return null;
    const at = pair.corner < 4 ? pair.corner : pair.edge;
    const rotate = (i: number) => flips.slice(i) + flips.slice(0, i);
    return `${key}-${at < 4 ? rotate(at) : [0, 1, 2, 3].map(rotate).sort()[0]}`;
  }
  if (set === "zbll") {
    if (f2lKey(f2lOf(p))) return null;
    const top = lastLayerOf(p);
    return top.eo.some(Boolean) ? null : fullKey(top);
  }
  for (const [i, insert] of inserts.entries()) {
    const end = p.applyAlg(insert);
    if (f2lKey(f2lOf(end))) continue;
    const top = lastLayerOf(end);
    const eo = top.eo.join("");
    if (set === "vhls") return `${i}-${eo}`;
    if (i !== 0) return null;
    return set === "wv"
      ? eo === "0000"
        ? top.co.join("")
        : null
      : `${eo}-${top.co.join("")}`;
  }
  return null;
}
export async function layerKey(set: LayerSet, input: string) {
  const moves = normalize(input);
  if (!moves) return null;
  const start = (await kpuzzle())
    .defaultPattern()
    .applyAlg(inverse(closeFrame(moves)));
  return alignedProjection(set, start);
}

export function alignedProjection(set: LayerSet, start: KPattern) {
  // A joined pair fixes a unique insertion angle. Read the twists in that
  // frame even when the writing includes its own initial U.
  const key = projection(set, start);
  if (key || (set !== "wv" && set !== "vls")) return key;
  for (const u of turns.slice(1)) {
    const aligned = projection(set, start.applyAlg(u));
    if (aligned) return aligned;
  }
  return null;
}

export async function layerSetup(
  set: LayerSet,
  picture: string,
  moves: string,
) {
  const start = (await kpuzzle()).defaultPattern().applyAlg(inverse(picture));
  return turns.findIndex((u) => {
    const end = start.applyAlg(`${u} ${moves}`.trim());
    if (!f2lReady(end) || f2lKey(f2lOf(end))) return false;
    const top = lastLayerOf(end);
    if (set === "zbll") return fullKey(top) === fullKey(solvedLastLayer());
    return (
      !top.eo.some(Boolean) &&
      (set === "vhls" || set === "zbls" || !top.co.some(Boolean))
    );
  });
}

export function layerGoal(set: LayerSet, sequence: string) {
  const state = cubeState(3, sequence);
  if (!crossSolved(state) || slotsSolved(state).length !== 4) return false;
  if (set === "vhls" || set === "zbls")
    return [1, 3, 5, 7].every((i) => state.U[i] === "U");
  if (!state.U.every((f) => f === "U")) return false;
  return (
    set !== "zbll" ||
    turns.some((u) =>
      Object.values(cubeState(3, `${sequence} ${u}`.trim())).every((face) =>
        face.every((f) => f === face[4]),
      ),
    )
  );
}
