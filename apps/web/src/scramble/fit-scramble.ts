import { type RefObject, useLayoutEffect } from "react";

/** How much smaller each try is, and the last one. */
const STEP = 0.01;
const LEAST = 0.75;

/**
 * The scramble's box reserves the lines its puzzle takes (`--lines`, `--plines` in
 * design/timer.css), so nothing under it moves from one scramble to the next. A random
 * scramble has no longest length worth reserving for: one in some hundreds needs a line
 * more. Its letters step down until it stands on the reserved lines, a few per cent, and
 * the rows keep their height (`--fit` scales the letters alone), so the box, its rows and
 * the time under them stay where they are.
 */
export function fitScramble(line: HTMLElement): void {
  const moves = line.querySelector<HTMLElement>(
    ':scope > [data-part="scramble-moves"]',
  );
  line.style.removeProperty("--fit");
  if (!moves) return;
  moves.removeAttribute("data-pair");
  fitLines(line, moves);
  // The last two then go down together (`move-pair`, design/timer.css), which takes no line
  // more. Only there: in WebKit a pair that cannot part measures a quarter of a pixel short,
  // and a scramble of one line broke into two for it.
  if (loneMove(moves)) moves.setAttribute("data-pair", "");
}

/** Whether the last line of several holds one move alone (a pair of Square-1 with its slash). */
export function loneMove(moves: HTMLElement): boolean {
  const all = [...moves.querySelectorAll<HTMLElement>("[data-move]")].filter(
    (move) => move.textContent !== "/",
  );
  const [before, last] = all.slice(-2).map((move) => move.offsetTop);
  return before !== undefined && last !== undefined && last > before + 1;
}

function fitLines(line: HTMLElement, moves: HTMLElement): void {
  // Multi-Blind reserves nothing (`min-content`): every cube has its own line.
  const kept = Number.parseFloat(getComputedStyle(line).minHeight);
  if (!(kept > 0)) return;
  const over = () => moves.getBoundingClientRect().height > kept + 1;
  for (let fit = 1 - STEP; over(); fit -= STEP) {
    // Past that it is not a long scramble but a box too small for the puzzle (a tiny
    // window): letters a person can read, and the box grows.
    if (fit < LEAST) {
      line.style.removeProperty("--fit");
      return;
    }
    line.style.setProperty("--fit", fit.toFixed(2));
  }
}

/** Scrambles just put on the page, their letters not fitted yet. */
const unfitted = new Set<HTMLElement>();

/**
 * Fits what is new. Whoever measures the page around a scramble calls this first: measured
 * before, a scramble a line too long would push the time away for one frame.
 */
export function fitNewScrambles(): void {
  for (const line of unfitted) fitScramble(line);
  unfitted.clear();
}

/** Keeps the scramble on show fitted: a new scramble, puzzle or size, and a new width. */
export function useFittedScramble(
  line: RefObject<HTMLElement | null>,
  scramble: string | null,
  size: number,
): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new size sets the letters anew.
  useLayoutEffect(() => {
    const element = line.current;
    if (!element || scramble === null) return;
    unfitted.add(element);
    // Observed anew, the line is reported before this frame is painted, with the page laid
    // out once for everything that changed with it. Fitting here as well would lay it out
    // on its own first, in the middle of a stop.
    let first = true;
    const watch = new ResizeObserver(() => {
      // The first report: already fitted when the page around it was measured before.
      if (first) fitNewScrambles();
      else fitScramble(element);
      first = false;
    });
    watch.observe(element);
    return () => {
      watch.disconnect();
      unfitted.delete(element);
      element.style.removeProperty("--fit");
    };
  }, [line, scramble, size]);
}
