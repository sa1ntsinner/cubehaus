import { endsWith, undoes } from "@cubehaus/cube/turns";
import {
  drawLike,
  OPEN,
  type Open,
  type OpenSlot,
  openSlots,
  SLOT_PIECES,
  scrambleLike,
  scrambleTo,
  stateLike,
} from "@cubehaus/scramble/setup";
import type { CubeLayout } from "@cubehaus/scramble/state";
import { randomLayout } from "@cubehaus/scramble/state";
import type { BigSetId } from "./big-picture";

/**
 * The one place that writes the moves which bring a cube to a case. Whatever asks for them
 * says how the case is made today (its algorithm taken back is enough) and gets an
 * ordinary scramble: a state drawn from all those that show the case, everything the case
 * does not fix at random, and turns to it that say nothing of the answer. Never on the
 * page's own thread (apps/web, scramble/setup-worker).
 */
export type SetupAsk = {
  /** A set's id, one of the last slot's own sets, or `cross`: the cross alone. */
  set: string;
  /** Moves that make the case on a solved cube, seen as the page shows it. */
  moves: string;
  /** The slots whose pieces, like the last layer's, may be anywhere. */
  open?: readonly OpenSlot[];
  /** The case's algorithms: no scramble is one of them taken back, or ends so. */
  algs?: readonly string[];
  /** The scramble this case had last, not to be given again. */
  last?: string;
};

/** What a case of a 3×3 set leaves open. */
export function openOf(set: string): Open {
  if (set === "cross") return OPEN.allButCross;
  if (/^f2l/.test(set)) return OPEN.top;
  if (/^(oh-oll|oll$|oll-|ls-|vls|wv)/.test(set)) return OPEN.order;
  // The pair in with the top's edges turned up: what the corners do is not said.
  if (set === "vhls" || set === "zbls") return OPEN.edgesUp;
  if (/^(coll|ollcp)/.test(set)) return OPEN.edgeOrder;
  if (set === "cmll") return OPEN.middle;
  if (set === "sb") return OPEN.aroundBlocks;
  if (/^((oh-)?pll|zbll)/.test(set)) return OPEN.nothing;
  throw new RangeError(`No set-ups for ${set}`);
}

export const cubeOf = (set: string): 2 | 3 | 4 | 5 =>
  set.startsWith("two-")
    ? 2
    : set.startsWith("four-")
      ? 4
      : set.startsWith("five-")
        ? 5
        : 3;

export async function randomSetup(
  ask: SetupAsk,
  rng: () => number,
): Promise<string> {
  const size = cubeOf(ask.set);
  for (;;) {
    const scramble = await draw(ask, rng);
    if (scramble === ask.last) continue;
    // The solver, too, may end with the very turns of an algorithm.
    const told = ask.algs?.some(
      (alg) => undoes(scramble, alg, size) || endsWith(scramble, alg, size),
    );
    if (!told) return scramble;
  }
}

async function draw(
  { set, moves, open }: SetupAsk,
  rng: () => number,
): Promise<string> {
  const size = cubeOf(set);
  if (size === 2) {
    const { twoLike, twoScramble } = await import("./two-setup");
    return twoScramble(twoLike(moves, set === "two-oll", rng), rng);
  }
  if (size === 3) {
    if (!open) return scrambleLike(moves, openOf(set), rng);
    // A slot asked for as open is never one the draw has put right by itself.
    for (;;) {
      const layout = await stateLike(moves, openSlots(open), rng);
      if (open.every((slot) => !slotMade(layout, slot)))
        return scrambleTo(layout, rng);
    }
  }
  const { bigSetup } = await import("./big-setup");
  return bigSetup(set as BigSetId, moves, rng, {
    lead: (from, to, before) => scrambleTo(between(from, to), rng, before),
    random: (edges) => randomLayout(edges, new Map(), rng),
    // A big cube may be one swap away from any 3×3, and as often is as is not.
    mixTop: (layout) => drawLike(layout, OPEN.order, rng, false),
  });
}

type Orbit = CubeLayout["edges"];
/** What leads from one state to another, as a state of its own. */
function between(from: CubeLayout, to: CubeLayout): CubeLayout {
  const way = (a: Orbit, b: Orbit, ways: number): Orbit => {
    const pieces = b.pieces.map((piece) => a.pieces.indexOf(piece));
    return {
      pieces,
      orientation: b.orientation.map(
        (turn, at) =>
          (turn - (a.orientation[pieces[at] as number] as number) + ways) %
          ways,
      ),
    };
  };
  return {
    edges: way(from.edges, to.edges, 2),
    corners: way(from.corners, to.corners, 3),
  };
}

const slotMade = ({ edges, corners }: CubeLayout, slot: OpenSlot) => {
  const [edge, corner] = SLOT_PIECES[slot];
  return (
    edges.pieces[edge] === edge &&
    edges.orientation[edge] === 0 &&
    corners.pieces[corner] === corner &&
    corners.orientation[corner] === 0
  );
};
