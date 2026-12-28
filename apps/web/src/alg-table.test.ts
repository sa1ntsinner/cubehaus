import { loadTrainerSet } from "@cubehaus/algs/trainer";
import { expect, test } from "vitest";
import { evenCells } from "./alg-cells";
import { algParts, lineOf } from "./alg-line";
import { algTable, cellsIn } from "./alg-table";

test("a turn of the cube before the moves stands apart from them", () => {
  expect(algParts("y' R2 U2 R y")).toEqual({
    held: "y'",
    body: ["R2", "U2", "R", "y"],
  });
  // Two in a row stay among the moves.
  expect(algParts("x y R U").held).toBe("");
});

test("a case's rows take as few lines as they can, in even halves", () => {
  const at = (room: number, ...rows: number[]) => cellsIn(room, { rows });
  expect(at(14, 7, 9, 13)).toBe(13);
  expect(at(12, 13, 13, 13)).toBe(7);
  // Never one or two moves alone under a full line.
  for (const room of [9, 10, 11, 12, 13, 14])
    for (let n = 4; n <= 24; n++) {
      const cells = at(room, n);
      const last = n % cells || cells;
      expect(n <= cells || last > 2, `${n} in ${room}`).toBe(true);
    }
});

test("the shared width keeps a final pair together across the PLL list", () => {
  const rows = [9, 10, 11, 12, 13, 14, 18];
  const cells = cellsIn(13, { rows }, true);
  expect(cells).toBeLessThanOrEqual(13);
  for (const n of rows) expect(n % cells).not.toBe(1);
});

test("the setup leaves no move alone under the cells of the rows", () => {
  // T: fourteen moves over rows of thirteen.
  expect(evenCells(14, 13)).toBe(7);
  expect(evenCells(12, 13)).toBe(13);
  for (let cells = 6; cells <= 14; cells++)
    for (let n = 6; n <= 24; n++) {
      const to = evenCells(n, cells);
      expect(to).toBeLessThanOrEqual(cells);
      expect(n <= to || (n % to || to) >= 2, `${n} in ${cells}`).toBe(true);
    }
});

test("the table reads every row as it is written, and the longest name", () => {
  const table = (...moves: string[]) =>
    algTable(
      { algs: moves.map((m) => ({ moves: m, auf: 0 })) as never },
      (alg) => lineOf("coll", alg, undefined).moves,
    );
  expect(table("R U R' U'", "x R U R' U'").rows).toEqual([4, 5]);
  expect(table("R U2 R'").signs).toBe(2);
  expect(table("3Rw' U R").signs).toBe(4);
});

test("the shipped cases lose no move to the columns", async () => {
  for (const set of ["pll", "f2l", "coll"] as const)
    for (const c of await loadTrainerSet(set))
      for (const alg of c.algs) {
        const { held, body } = algParts(alg.moves);
        expect([held, ...body].filter(Boolean).join(" ")).toBe(alg.moves);
      }
});
