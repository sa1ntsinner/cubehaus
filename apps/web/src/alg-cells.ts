import {
  type CSSProperties,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { AlgTable } from "./alg-table";

/**
 * Moves to a line where `room` of them fit: as few lines as may be, none that ends a row
 * with one or two moves alone, and of the numbers that do equally well the smallest, so a
 * long algorithm falls into even halves (7 and 6, not 12 and 1).
 */
export function cellsIn(
  room: number,
  { rows }: Pick<AlgTable, "rows">,
  shared = false,
): number {
  const most = Math.max(4, room);
  const cost = (cells: number, n: number) => {
    const last = n % cells || cells;
    const lines = Math.ceil(n / (shared ? cells : evenCells(n, cells)));
    return lines + (n > cells && last <= 2 ? 0.2 : 0);
  };
  const total = (cells: number) =>
    rows.reduce((sum, n) => sum + cost(cells, n), 0);
  // Case rows cannot shorten a line individually. Prefer a shared width that
  // leaves no single move, keeping at least half the available columns.
  let best = most;
  let together: number | undefined;
  for (let cells = most; cells >= 4; cells--) {
    if (total(cells) <= total(best) + 1e-9) best = cells;
    if (
      shared &&
      cells * 2 >= most &&
      !rows.some((n) => n > cells && n % cells === 1) &&
      (together === undefined || total(cells) <= total(together) + 1e-9)
    )
      together = cells;
  }
  return together ?? best;
}

/**
 * Moves to a line for one row: as many as in the others, or where that would leave one or
 * two of its moves alone, even lines of fewer cells.
 */
export function evenCells(n: number, cells: number): number {
  const lonely = (each: number) => n > each && (n % each || each) <= 2;
  if (!lonely(cells)) return cells;
  const even = Math.ceil(n / Math.ceil(n / cells));
  for (let each = even; each < cells; each++) if (!lonely(each)) return each;
  return even;
}

/** How many moves of `signs` letters fit on a line as wide as `letters` of them. */
const roomFor = (letters: number, signs: number): number =>
  1 + Math.floor((letters - signs) / (signs + CELL_GAP[0]));

/** What a letter of the moves' face takes, in ems. */
const LETTER = 0.6;
/** The gap after the longest name, in letters: the least there is, and with room to spare. */
const CELL_GAP = [0.55, 1.1] as const;

/**
 * The cells of a table of moves (alg-table.ts): how many stand on a line and how wide they
 * are, as the custom properties its rows read. It follows from the width there is, so it is
 * measured before the first paint and again as the width or the size of the text changes.
 * `box` holds rows marked `data-cells`, all of one width.
 */
export function useAlgCells(
  box: RefObject<HTMLElement | null>,
  table: Pick<AlgTable, "signs" | "rows">,
  shared = false,
): { style: CSSProperties; cells: number } {
  const [{ cells, gap }, setCells] = useState({
    cells: 8,
    gap: CELL_GAP[0] as number,
  });
  const first = useRef(true);
  const key = JSON.stringify(table);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key is the table.
  useLayoutEffect(() => {
    const at = box.current;
    if (!at) return;
    const measure = () => {
      const row = at.querySelector<HTMLElement>("[data-cells]");
      if (!row?.clientWidth) return;
      const letter = LETTER * Number.parseFloat(getComputedStyle(row).fontSize);
      // The last cell on a line needs no gap after it.
      const across = row.clientWidth / letter;
      const room = across - table.signs;
      const next = cellsIn(roomFor(across, table.signs), table, shared);
      const spare = room / Math.max(1, next - 1) - table.signs;
      const wide = Math.max(CELL_GAP[0], Math.min(CELL_GAP[1], spare));
      // Down to a hundredth, so the last cell still fits.
      const to = { cells: next, gap: Math.floor(wide * 100) / 100 };
      // The opening plate measures its rows before React renders again.
      // Later resizes go through React alone, outside observer delivery.
      if (first.current && at.dataset.part === "advice-lines") {
        at.style.setProperty("--cells", String(next));
        at.style.setProperty("--cell", `${table.signs + to.gap}ch`);
      }
      setCells((was) =>
        was.cells === to.cells && was.gap === to.gap ? was : to,
      );
    };
    measure();
    first.current = false;
    const seen = new ResizeObserver(measure);
    seen.observe(at);
    // A stretched list can stay the same size while the move column
    // narrows or its text grows. Each move is one line (1.5em) tall.
    if (at.dataset.part === "advice-lines") {
      const row = at.querySelector("[data-cells]");
      if (row) seen.observe(row);
      if (row?.firstElementChild) seen.observe(row.firstElementChild);
    }
    return () => seen.disconnect();
  }, [key, shared]);
  return {
    style: {
      "--cells": cells,
      "--cell": `${table.signs + gap}ch`,
    } as CSSProperties,
    cells,
  };
}
