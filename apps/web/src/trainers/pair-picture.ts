import { type CubeState, cubeState, type Face } from "@cubehaus/cube";
import type { Slot } from "@cubehaus/cube/pieces";
import { mirrorAlg } from "@cubehaus/scramble/f2l-state";

/**
 * A pair case's small picture from its cube, for the case picker (CasePicker.tsx): the
 * 27 letters SlotDiagram draws (the top, then F and R row by row as seen from outside),
 * as Algorithms' F2L pictures are: the pair in its colours, the first two layers below
 * it as they stand, every other piece grey (`x`). Any case the base holds can be drawn,
 * the 126 pair positions Algorithms has no picture for among them. A left slot is drawn
 * in the mirror and a back one turned to the front, as Algorithms draws them; `top`
 * keeps the top colour on the last layer's stickers too (the last slot sets, whose top's
 * orientation is the case).
 */

/** Each visible sticker's cubie: the faces and places of its other stickers. */
const PARTNERS: Record<string, readonly (readonly [Face, number])[]> = {
  U0: [
    ["B", 2],
    ["L", 0],
  ],
  U1: [["B", 1]],
  U2: [
    ["B", 0],
    ["R", 2],
  ],
  U3: [["L", 1]],
  U4: [],
  U5: [["R", 1]],
  U6: [
    ["L", 2],
    ["F", 0],
  ],
  U7: [["F", 1]],
  U8: [
    ["F", 2],
    ["R", 0],
  ],
  F0: [
    ["U", 6],
    ["L", 2],
  ],
  F1: [["U", 7]],
  F2: [
    ["U", 8],
    ["R", 0],
  ],
  F3: [["L", 5]],
  F4: [],
  F5: [["R", 3]],
  F6: [
    ["L", 8],
    ["D", 0],
  ],
  F7: [["D", 1]],
  F8: [
    ["R", 6],
    ["D", 2],
  ],
  R0: [
    ["U", 8],
    ["F", 2],
  ],
  R1: [["U", 5]],
  R2: [
    ["U", 2],
    ["B", 0],
  ],
  R3: [["F", 5]],
  R4: [],
  R5: [["B", 3]],
  R6: [
    ["F", 8],
    ["D", 2],
  ],
  R7: [["D", 5]],
  R8: [
    ["B", 6],
    ["D", 8],
  ],
};
export const PICTURE_PLACES = Object.keys(PARTNERS);

/** The colours of the cubie a visible sticker belongs to, its own first. */
export function cubieOf(state: CubeState, place: string): Face[] {
  const face = place[0] as Face;
  const at = Number(place.slice(1));
  return [
    state[face][at] as Face,
    ...(PARTNERS[place] ?? []).map(([f, i]) => state[f][i] as Face),
  ];
}

/** The pair's slot as the picture shows it: the mirror for a left slot, a y for a back one. */
const VIEW: Record<Slot, { mirror: boolean; turn: string }> = {
  FR: { mirror: false, turn: "" },
  BR: { mirror: false, turn: "y" },
  FL: { mirror: true, turn: "" },
  BL: { mirror: true, turn: "y" },
};
/** The slot's own places: what stands there is the pair or nothing to see. */
const SLOT_PLACES = new Set(["F5", "F8", "R3", "R6"]);
const SWAP: Partial<Record<string, string>> = { R: "L", L: "R" };

/**
 * A pair partly out of sight (a piece in a slot behind) is drawn from the side that
 * shows most of it: both pieces in sight keep the slot's own view.
 */
const SIDES = ["", "y", "y2", "y'"] as const;

/** How many of the pair's stickers its picture shows (tests). */
export function pairShown(setup: string, slot: Slot): number {
  return pairView(setup, slot).count;
}

export function pairPicture(setup: string, slot: Slot, top = false): string {
  return pairView(setup, slot, top).letters;
}

function pairView(setup: string, slot: Slot, top = false) {
  const view = VIEW[slot];
  const moves = view.mirror ? mirrorAlg(setup) : setup;
  const held = cubeState(3, `${moves} ${view.turn}`.trim());
  const centre = (face: Face) => held[face][4] as Face;
  const [up, down, front, right] = [
    centre("U"),
    centre("D"),
    centre("F"),
    centre("R"),
  ];
  const corner = [down, front, right].sort().join("");
  const edge = [front, right].sort().join("");
  const isPair = (cubie: readonly Face[]) => {
    const kind = [...cubie].sort().join("");
    return kind === corner || kind === edge;
  };
  const seen = (state: CubeState) => {
    const kinds = new Set<string>();
    let count = 0;
    for (const place of PICTURE_PLACES) {
      const cubie = cubieOf(state, place);
      if (!isPair(cubie)) continue;
      count++;
      kinds.add([...cubie].sort().join(""));
    }
    return { count, both: kinds.size === 2 };
  };
  let side: string = "";
  let state = held;
  let best = seen(held);
  if (!best.both)
    for (const turn of SIDES.slice(1)) {
      const turned = cubeState(3, `${moves} ${view.turn} ${turn}`.trim());
      const there = seen(turned);
      if (
        (there.both && !best.both) ||
        (there.both === best.both && there.count > best.count)
      ) {
        side = turn;
        state = turned;
        best = there;
      }
    }
  const letters = PICTURE_PLACES.map((place) => {
    const cubie = cubieOf(state, place);
    const own = cubie[0] as Face;
    if (isPair(cubie)) return own;
    const row = Number(place.slice(1));
    const lastLayer = place[0] === "U" || row < 3;
    if (lastLayer) return top && own === up ? own : "x";
    if (side === "" && SLOT_PLACES.has(place)) return "x";
    return own;
  });
  return {
    count: best.count,
    letters: letters
      .map((letter) => (view.mirror ? (SWAP[letter] ?? letter) : letter))
      .join(""),
  };
}
