/**
 * The way back from a screen of its own (Settings, Progress, Algorithms) to the timer
 * under it. Going back is going back in the history, never a new entry: each entry a
 * screen of its own stands on is marked with how many entries lie between it and the
 * timer it came from, so its way back (the link, Escape, a swipe from the left edge)
 * steps back over all of them at once, and the browser's Back and Forward still walk
 * the same entries. A screen opened straight from an address has no timer behind it:
 * its way back replaces the address instead, so Back still leaves the page in one step.
 */

export const DEPTH = "cubehausDepth";
/** How many open windows the entry in view stands for (input/window-levels.ts). */
export const WINDOWS = "cubehausWindows";
/** The entries of open windows a link pressed in one of them leaves behind it. */
let standing = 0;
export function noteWindows(count: number): void {
  standing = count;
}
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
  // Read once: the address after this one has nothing of theirs between.
  const windows = standing;
  standing = 0;
  const known = current?.[DEPTH];
  if (typeof known === "number") return known;
  const depth =
    to !== "over" || from === null
      ? 0
      : from === "timer"
        ? 1 + windows
        : from === "over" && before > 0
          ? before + 1 + windows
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

/** A level inside one screen that has no address of its own (an open case on a phone). */
const LEVEL = "cubehausLevel";

/** The level the entry in view stands for, if it is one. */
export function levelHere(win: Window = window): string | null {
  const level = state(win)?.[LEVEL];
  return typeof level === "string" ? level : null;
}

/**
 * Opens a level inside the screen in view as an entry of the same address, so the
 * system's Back, the browser's swipe, the way back and a swipe from the left edge all
 * lead to the level under it (DESIGN.md section 17c, *The way back*). The entry counts
 * one more step to the timer, so the timer's way back still steps over all of them.
 */
export function openLevel(name: string, win: Window = window): void {
  if (levelHere(win) === name) return;
  const depth = depthHere(win);
  win.history.pushState(
    {
      ...(state(win) ?? {}),
      [DEPTH]: depth > 0 ? depth + 1 : 0,
      [LEVEL]: name,
      [WINDOWS]: 0,
    },
    "",
  );
}

/**
 * Closes a level opened by `openLevel`: back in the history when its entry is in view
 * (the owner hears `popstate` and closes it); `true` when that is on its way.
 */
export function closeLevel(name: string, win: Window = window): boolean {
  if (levelHere(win) !== name) return false;
  win.history.back();
  return true;
}

/**
 * The screen a nested one goes back to, where its way back names one (Settings › Account
 * to Settings, a person to People, Weak spots to Today); null where the way back is the
 * timer's.
 */
export function parentOf(route: string): string | null {
  if (route === "#/settings/account" || route.startsWith("#/settings/account/"))
    return "#/settings";
  if (route === "#/profile/edit" || route === "#/people") return "#/profile";
  if (/^#\/u\/[^/]+$/.test(route)) return "#/people";
  if (route === "#/weak") return "#/today";
  return null;
}

/**
 * A nested screen opened straight from the timer (the command palette, a goal): its
 * parent's entry is put under it, so the history reads timer, parent, screen and the
 * system's Back goes where the way back does. Returns the screen's new depth.
 */
export function standOnParent(parent: string, win: Window = window): number {
  const here = win.location.hash;
  win.history.replaceState({ ...(state(win) ?? {}), [DEPTH]: 1 }, "", parent);
  win.history.pushState({ ...(state(win) ?? {}), [DEPTH]: 2 }, "", here);
  return 2;
}
