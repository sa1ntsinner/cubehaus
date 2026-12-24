import { expect, it, vi } from "vitest";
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

/** The same table, counting how often it is read. */
function counted(table: Int8Array, read: () => void): Int8Array {
  return new Proxy(table, {
    get(target, key) {
      read();
      return Reflect.get(target, key);
    },
  });
}

/** A table the code makes for itself, counting how often an entry is read. */
function watched<T extends Uint8Array | Int32Array>(
  table: T,
  read: () => void,
): T {
  return new Proxy(table, {
    get(target, key) {
      const value = Reflect.get(target, key);
      if (typeof value !== "function") {
        read();
        return value;
      }
      // `fill` gives the table back: it stays the watched one.
      return (...args: unknown[]) => {
        const result = value.apply(target, args);
        return result === target ? watched(target, read) : result;
      };
    },
    set: (target, key, value) => Reflect.set(target, key, value),
  });
}

// A file of its own, so the cross table is still unbuilt when the first test asks. The
// work is counted, not timed: a clock measured how busy the machine was as well.
it("builds the cross table once, a placing at a time, and reads 10,000 scrambles from it", () => {
  const tables = edgeMoveTables() as EdgeMove[];
  const own = [...tables];
  let reads = 0;
  let made = 0;
  let looked = 0;
  const look = () => {
    looked++;
  };
  const count = () => {
    reads++;
  };
  for (const [i, { place, flip }] of own.entries())
    tables[i] = { place: counted(place, count), flip: counted(flip, count) };
  for (const name of ["Uint8Array", "Int32Array"] as const)
    vi.stubGlobal(
      name,
      new Proxy(globalThis[name], {
        construct(target, args) {
          made++;
          return watched(Reflect.construct(target, args), look);
        },
      }),
    );
  try {
    crossLengths("R U F", ["D"]);
    // Where four edges go and which of them flip, for each way they can lie and each
    // turn. Turning every state by itself, flips and all, is sixteen times that.
    const placings = CROSS_STATES / 16;
    expect(reads).toBeGreaterThan(0);
    expect(reads).toBeLessThanOrEqual(placings * CROSS_MOVES.length * 4 * 2);
    // The turns, the distances and the queue that fills them.
    expect(made).toBeLessThanOrEqual(3);
    // Each state comes off the queue once, and each of its turns is one look at where it
    // goes and one at whether that is known.
    const turnsOfAll = CROSS_STATES * CROSS_MOVES.length;
    expect(looked).toBeGreaterThan(turnsOfAll);
    expect(looked).toBeLessThanOrEqual(turnsOfAll * 2 + CROSS_STATES * 2 + 100);

    reads = 0;
    made = 0;
    looked = 0;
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
    expect(reads).toBe(0);
    expect(made).toBe(0);
    // Two colours, each a look for every one of the 20 turns and one for the length.
    expect(looked).toBeLessThanOrEqual(10_000 * 2 * 21);
  } finally {
    vi.unstubAllGlobals();
    tables.splice(0, tables.length, ...own);
  }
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
