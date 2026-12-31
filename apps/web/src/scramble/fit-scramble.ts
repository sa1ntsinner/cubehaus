import { type RefObject, useLayoutEffect } from "react";

/** The smallest readable percentage, including the last try. */
const LEAST = 75;
/** The smallest letters there are at the usual text size (`--text-floor`), px. */
const FLOOR = 11;

/**
 * With the system's text enlarged the smallest letters start larger, and may come back to
 * where they start without it: a Megaminx kept too large for its lines ran over the time.
 */
function leastOf(line: HTMLElement): number {
  if (!document.documentElement.hasAttribute("data-large-text")) return LEAST;
  const size = Number.parseFloat(getComputedStyle(line).fontSize);
  return size > 0 ? Math.min(LEAST, Math.ceil((100 * FLOOR) / size)) : LEAST;
}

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
  const side =
    innerWidth > innerHeight &&
    line.parentElement?.hasAttribute("data-touch-phone");
  const size = side ? "--landscape-fit" : "--fit";
  const pair = side ? "data-landscape-pair" : "data-pair";
  line.style.removeProperty(size);
  if (!moves) return;
  moves.removeAttribute(pair);
  fitLines(line, moves, size);
  // The last two then go down together (`move-pair`, design/timer.css), which takes no line
  // more. Only there: in WebKit a pair that cannot part measures a quarter of a pixel short,
  // and a scramble of one line broke into two for it.
  if (loneMove(moves)) moves.setAttribute(pair, "");
}

/** Whether the last line of several holds one move alone (a pair of Square-1 with its slash). */
export function loneMove(moves: HTMLElement): boolean {
  const all = [...moves.querySelectorAll<HTMLElement>("[data-move]")].filter(
    (move) => move.textContent !== "/",
  );
  const [before, last] = all.slice(-2).map((move) => move.offsetTop);
  return before !== undefined && last !== undefined && last > before + 1;
}

function fitLines(line: HTMLElement, moves: HTMLElement, size: string): void {
  // Multi-Blind reserves nothing (`min-content`): every cube has its own line.
  const kept = Number.parseFloat(getComputedStyle(line).minHeight);
  if (!(kept > 0)) return;
  const over = () => moves.getBoundingClientRect().height > kept + 1;
  if (!over()) return;
  const least = leastOf(line);
  for (let fit = 99; over(); fit--) {
    // Past that it is not a long scramble but a box too small for the puzzle (a tiny
    // window): letters a person can read, and the box grows.
    if (fit < least) {
      line.style.removeProperty(size);
      return;
    }
    line.style.setProperty(size, (fit / 100).toFixed(2));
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
    let fitted: DOMRect | undefined;
    let frame = 0;
    const refit = () => {
      unfitted.delete(element);
      fitScramble(element);
      fitted = element.getBoundingClientRect();
    };
    const watch = new ResizeObserver(() => {
      if (!fitted) {
        fitNewScrambles();
        fitted = element.getBoundingClientRect();
      } else if (!frame) {
        // Fitting can shrink the observed box. Ignore that report and
        // coalesce further changes outside the observer's delivery.
        frame = requestAnimationFrame(() => {
          frame = 0;
          const { width, height } = element.getBoundingClientRect();
          if (width !== fitted?.width || height !== fitted.height) refit();
        });
      }
    });
    // Run before the phone measures its spacer, even when this line was
    // mounted after the timer. Waiting for the observer would miss a paint.
    window.addEventListener("resize", refit, true);
    watch.observe(element);
    return () => {
      window.removeEventListener("resize", refit, true);
      cancelAnimationFrame(frame);
      watch.disconnect();
      unfitted.delete(element);
      element.style.removeProperty("--fit");
      element.style.removeProperty("--landscape-fit");
      element.style.removeProperty("--portrait-leading");
      element.style.removeProperty("--landscape-leading");
      const moves = element.querySelector('[data-part="scramble-moves"]');
      moves?.removeAttribute("data-pair");
      moves?.removeAttribute("data-landscape-pair");
    };
  }, [line, scramble, size]);
}
