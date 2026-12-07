/**
 * The way back from a screen of its own (Settings, Progress, Algorithms) to the timer
 * under it. Going back is going back in the history, never a new entry: each entry a
 * screen of its own stands on is marked with how many entries lie between it and the
 * timer it came from, so its way back (the link, Escape, a swipe from the left edge)
 * steps back over all of them at once, and the browser's Back and Forward still walk
 * the same entries. A screen opened straight from an address has no timer behind it:
 * its way back replaces the address instead, so Back still leaves the page in one step.
 */

const DEPTH = "cubehausDepth";
/** The tour's entry stands right over a timer entry (it was opened from the timer). */
const TOUR = "cubehausTourOverTimer";

/** The screens a route shows; only the timer and the screens over it matter here. */
export type Screen = "timer" | "over" | "other";

type State = Record<string, unknown> | null;

function state(win: Window): State {
  const value = win.history.state as unknown;
  return value && typeof value === "object" ? (value as State) : null;
}

/** How many entries back the timer stands from the entry in view (0: none behind it). */
export function depthHere(win: Window = window): number {
  const depth = state(win)?.[DEPTH];
  return typeof depth === "number" && depth > 0 ? depth : 0;
}

/**
 * Marks the entry in view, after an address change from `from` to `to`. An entry that is
 * already marked (Back or Forward onto it, a reload) keeps its mark.
 */
export function noteRoute(
  from: Screen | null,
  to: Screen,
  before: number,
  win: Window = window,
): number {
  const current = state(win);
  const known = current?.[DEPTH];
  if (typeof known === "number") return known;
  const depth =
    to !== "over" || from === null
      ? 0
      : from === "timer"
        ? 1
        : from === "over" && before > 0
          ? before + 1
          : 0;
  // The timer's own entries need no mark (it has nothing behind it to go back to), so
  // opening the timer leaves the history as it found it.
  if (to === "over")
    win.history.replaceState({ ...(current ?? {}), [DEPTH]: depth }, "");
  return depth;
}

/** Changes the address without a new entry, and says so as a link would. */
export function replaceRoute(hash: string, win: Window = window): void {
  if (win.location.hash === hash) return;
  win.history.replaceState(win.history.state, "", hash);
  win.dispatchEvent(new HashChangeEvent("hashchange"));
}

/** Back to the timer under the screen in view. */
export function backToTimer(win: Window = window): void {
  const depth = depthHere(win);
  if (depth > 0) win.history.go(-depth);
  else replaceRoute("#/", win);
}

/**
 * One step back within the screens over the timer (Settings › Account to Settings): back
 * in the history when the step before is one of them, else the address replaced.
 */
export function backWithin(hash: string, win: Window = window): void {
  if (depthHere(win) > 1) win.history.back();
  else replaceRoute(hash, win);
}

/** Marks the tour's entry when it was opened from the timer, so closing it goes back. */
export function noteTour(from: string, to: string, win: Window = window): void {
  if (to !== "#/tour" || from === to || (from !== "" && from !== "#/")) return;
  win.history.replaceState({ ...(state(win) ?? {}), [TOUR]: true }, "");
}

/**
 * Closes the tour's address. Opened from the timer, it goes back to the timer's own entry,
 * so Back after the tour is not a press that only steps over a second timer entry; opened
 * any other way (an address, Settings) it is replaced by the timer's, as before. On a
 * touch screen a guard entry of input/back-field.ts may stand on top while the tour has
 * the focus: its owner takes it off (with a Back of its own), and the step back from the
 * tour follows that one, so the two never pass each other.
 */
export function leaveTour(win: Window = window): void {
  if (win.location.hash !== "#/tour") return;
  if (state(win)?.[TOUR] !== true) {
    replaceRoute("#/", win);
    return;
  }
  let steps = 0;
  const done = () => {
    win.removeEventListener("popstate", step);
    win.clearTimeout(fallback);
  };
  function step() {
    if (win.location.hash !== "#/tour" || steps > 2) {
      done();
      return;
    }
    if (state(win)?.cubehausBack === true) return;
    steps++;
    win.history.back();
  }
  // Nothing came back (a guard that was never taken off): the address is replaced.
  const fallback = win.setTimeout(() => {
    done();
    if (win.location.hash === "#/tour") replaceRoute("#/", win);
  }, 1000);
  win.addEventListener("popstate", step);
  step();
}
