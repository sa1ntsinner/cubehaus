import type { Face } from "@cubehaus/cube";
import { type CubeState, cubeState, cubeTurn } from "@cubehaus/cube";
import { CORNER_PLACES, EDGE_PLACES } from "@cubehaus/cube/cross";
import {
  crossSolved,
  findPiece,
  SLOTS,
  type Slot,
  slotsSolved,
} from "@cubehaus/cube/pieces";
import type { F2lSetId } from "./f2l-order";

export const pairSets = {
  FR: "f2l",
  FL: "f2l-left",
  BR: "f2l-back",
  BL: "f2l-back-left",
} as const satisfies Record<Slot, F2lSetId>;
export const turns = ["", "U", "U2", "U'"] as const;
export const inverse = (moves: string) =>
  moves
    .split(" ")
    .reverse()
    .map((t) =>
      t.endsWith("2") ? t : t.endsWith("'") ? t.slice(0, -1) : `${t}'`,
    )
    .join(" ");
export function normalize(input: string, n = 3) {
  const tokens = input.trim().replaceAll("’", "'").split(/\s+/);
  if (
    tokens.length > 256 ||
    tokens.some(
      (t) => !/^\d*[URFDLBurfdlbMESxyz]w?2?'?$/.test(t) || !cubeTurn(t, n),
    )
  )
    return null;
  return tokens.map((t) => t.replace("2'", "2")).join(" ");
}

export function pairFaces(state: CubeState, slot: Slot) {
  return [`D${slot}`, slot]
    .map((name) => {
      const { facing } = findPiece(state, name);
      return [...name].map((c) => facing[c]).join("");
    })
    .join("");
}

export function canonical(faces: string) {
  let key = faces,
    auf = 0;
  for (let k = 1; k < 4; k++) {
    const rotate = (s: string) =>
      s.includes("U")
        ? s.replace(/[FRBL]/g, (c) => "LFRB"["FRBL".indexOf(c)] as string)
        : s;
    faces = rotate(faces.slice(0, 3)) + rotate(faces.slice(3));
    if (faces < key) {
      key = faces;
      auf = k;
    }
  }
  return { key, auf };
}

export function inspectPair(slot: Slot, moves: string) {
  const setup = inverse(moves);
  return pairAt(cubeState(3, setup), slot);
}

export function pairAt(state: CubeState, slot: Slot) {
  if (!crossSolved(state)) return null;
  const done = slotsSolved(state);
  if (done.includes(slot)) return null;
  const faces = pairFaces(state, slot);
  const requires = SLOTS.filter((s) => s !== slot && !done.includes(s));
  return { ...canonical(faces), requires, faces };
}

/** The other slots a pair's own pieces stand in: they are open whatever else is solved. A
 * corner on top is over a slot, not in it. */
export const heldSlots = (key: string, slot: Slot): Slot[] =>
  SLOTS.filter(
    (s) =>
      s !== slot &&
      [key.slice(0, 3), key.slice(3)].some(
        (piece) =>
          !piece.includes("U") && [...s].every((face) => piece.includes(face)),
      ),
  );

export function simplify(word: string) {
  const out: string[] = [];
  for (const t of word.split(" ")) {
    const last = out.at(-1);
    if (last && last[0] === t[0]) {
      out.pop();
      const power = (s: string) =>
        s.endsWith("'") ? 3 : s.endsWith("2") ? 2 : 1;
      const n = (power(t) + power(last)) % 4;
      if (n) out.push(t.charAt(0) + ["", "", "2", "'"][n]);
    } else out.push(t);
  }
  return out.join(" ");
}

// A move applied to a solved cube tells us where every sticker went.
// Transfer the colours of the actual start through that permutation.
export function after(state: CubeState, { moves }: { moves: string }) {
  const map = cubeState(3, moves);
  const result = cubeState(3, "");
  for (const places of [CORNER_PLACES, EDGE_PLACES]) {
    for (const to of places) {
      const piece = to.flatMap((f, i) =>
        i % 2 ? [] : [map[f as Face][to[i + 1] as number] as Face],
      );
      const from = places.find((row) =>
        piece.every((f) => row.some((v) => v === f)),
      );
      if (!from) throw Error(moves);
      piece.forEach((f, i) => {
        const source = from[from.indexOf(f) + 1] as number;
        result[to[i * 2] as Face][to[i * 2 + 1] as number] = state[f][
          source
        ] as Face;
      });
    }
  }
  return result;
}
