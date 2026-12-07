import { expect, it } from "vitest";
import {
  CROSS_MOVES,
  CROSS_STATES,
  type CrossState,
  crossLengths,
  crossMove,
  decodeCross,
  type EdgeMove,
  edgeMoveTables,
  encodeCross,
} from "./cross";

// A file of its own, so the cross table is still unbuilt when the first test asks.
it("builds the cross table and reads 10,000 scrambles in well under 200 ms", () => {
  const start = Date.now();
  crossLengths("R U F", ["D"]);
  const faces = "RLUDFB";
  const turns = ["", "'", "2"];
  let seed = 7;
  for (let round = 0; round < 10_000; round++) {
    const scramble = Array.from({ length: 20 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return `${faces[seed % 6]}${turns[(seed >>> 8) % 3]}`;
    }).join(" ");
    crossLengths(scramble, ["D", "U"]);
  }
  expect(Date.now() - start).toBeLessThan(200);
});

it("turns every cross state as the edge tables move its four edges", () => {
  const tables = edgeMoveTables();
  for (let state = 0; state < CROSS_STATES; state++) {
    const { places, flips } = decodeCross(state);
    for (let move = 0; move < CROSS_MOVES.length; move++) {
      const table = tables[move] as EdgeMove;
      const expected = encodeCross(
        places.map((place) => table.place[place] as number),
        flips.map(
          (flip, k) => flip ^ (table.flip[places[k] as number] as number),
        ),
      );
      if (crossMove(state as CrossState, move) !== expected)
        throw new Error(`state ${state}, move ${move}`);
    }
  }
}, 120_000);
