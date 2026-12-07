import { expect, it } from "vitest";
import {
  CROSS_MOVES,
  CROSS_STATES,
  type CrossState,
  crossDistance,
  crossStateOf,
  decodeCross,
  type EdgeMove,
  edgeMoveTables,
  encodeCross,
  framedMoves,
  SOLVED_CROSS,
  solveCross,
  solveCrosses,
  unframedMove,
} from "./cross";
import type { Face } from "./cube";

// The cross code as it was before the turn table (build 30), kept here as the reference:
// a turn decodes the state, moves its four edges and encodes it again.
function referenceMove(state: CrossState, move: number): CrossState {
  const table = edgeMoveTables()[move] as EdgeMove;
  const { places, flips } = decodeCross(state);
  return encodeCross(
    places.map((place) => table.place[place] as number),
    flips.map((flip, k) => flip ^ (table.flip[places[k] as number] as number)),
  );
}

let reference: Uint8Array | undefined;
function referenceTable(): Uint8Array {
  if (reference) return reference;
  const table = new Uint8Array(CROSS_STATES).fill(255);
  const queue = new Int32Array(CROSS_STATES);
  let head = 0;
  let tail = 0;
  table[SOLVED_CROSS] = 0;
  queue[tail++] = SOLVED_CROSS;
  while (head < tail) {
    const state = queue[head++] as number;
    const next = (table[state] as number) + 1;
    for (let move = 0; move < CROSS_MOVES.length; move++) {
      const neighbour = referenceMove(state, move);
      if (table[neighbour] !== 255) continue;
      table[neighbour] = next;
      queue[tail++] = neighbour;
    }
  }
  reference = table;
  return table;
}

function referenceSolve(scramble: string, face: Face) {
  const table = referenceTable();
  let state = framedMoves(scramble, face).reduce(referenceMove, SOLVED_CROSS);
  const moves: string[] = [];
  while (table[state] !== 0) {
    const distance = table[state] as number;
    for (let move = 0; move < CROSS_MOVES.length; move++) {
      const next = referenceMove(state, move);
      if (table[next] === distance - 1) {
        moves.push(unframedMove(move, face));
        state = next;
        break;
      }
    }
  }
  return { moves, length: moves.length };
}

const OPPOSITE_OF = [5, 3, 4, 1, 2, 0];
function referenceSolves(scramble: string, face: Face, most: number) {
  const table = referenceTable();
  const found: string[][] = [];
  const path: number[] = [];
  const walk = (state: CrossState) => {
    if (found.length >= most) return;
    const distance = table[state] as number;
    if (distance === 0) {
      found.push(path.map((move) => unframedMove(move, face)));
      return;
    }
    const last = path.at(-1);
    for (let move = 0; move < CROSS_MOVES.length; move++) {
      if (last !== undefined) {
        const lastFace = Math.floor(last / 3);
        const thisFace = Math.floor(move / 3);
        if (lastFace === thisFace) continue;
        if (OPPOSITE_OF[thisFace] === lastFace && thisFace < lastFace) continue;
      }
      const next = referenceMove(state, move);
      if (table[next] !== distance - 1) continue;
      path.push(move);
      walk(next);
      path.pop();
      if (found.length >= most) return;
    }
  };
  walk(framedMoves(scramble, face).reduce(referenceMove, SOLVED_CROSS));
  return found;
}

it("gives every cross state the distance the reference gives it", () => {
  const table = referenceTable();
  for (let state = 0; state < CROSS_STATES; state++)
    if (crossDistance(state) !== table[state])
      throw new Error(
        `state ${state}: ${crossDistance(state)}, reference ${table[state]}`,
      );
}, 120_000);

it("solves a fixed sample of scrambles on every face as the reference does", () => {
  const faces: readonly Face[] = ["U", "L", "F", "R", "B", "D"];
  const turns = ["", "'", "2"];
  let seed = 2026;
  for (let round = 0; round < 300; round++) {
    const scramble = Array.from({ length: 1 + (round % 25) }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return `${faces[seed % 6]}${turns[(seed >>> 8) % 3]}`;
    }).join(" ");
    for (const face of faces) {
      expect(crossStateOf(scramble, face)).toBe(
        framedMoves(scramble, face).reduce(referenceMove, SOLVED_CROSS),
      );
      expect(solveCross(scramble, face)).toEqual(
        referenceSolve(scramble, face),
      );
      expect(solveCrosses(scramble, face, 4)).toEqual(
        referenceSolves(scramble, face, 4),
      );
    }
  }
}, 120_000);
