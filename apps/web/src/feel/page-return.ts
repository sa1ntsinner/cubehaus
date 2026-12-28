/**
 * A screen come back to stands where it was left (DESIGN.md section 17c, *The way back*).
 * The browser keeps the scroll of an entry of the history itself, but it gives it back
 * before the screen has been drawn again, on a page that is still too short: the list was
 * back at its top. Here the place is kept by address and given back while the screen is
 * being drawn. A link to the same address, not a step back, starts at the top.
 */

import { PLACED, RENAMED } from "../navigation";

/** For this long after a step back the page may still be growing to its height. */
const GROWS_MS = 700;

/** Where each address was left, kept through a reload. */
const KEY = "cubehaus.scroll";
function readKept(win: Window): Map<string, number> {
  try {
    const kept: unknown = JSON.parse(win.sessionStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(kept)) return new Map();
    return new Map(
      kept.filter(
        (each): each is [string, number] =>
          Array.isArray(each) &&
          typeof each[0] === "string" &&
          typeof each[1] === "number",
      ),
    );
  } catch {
    return new Map();
  }
}

export function installPageReturn(win: Window = window): () => void {
  const left = readKept(win);
  /** The address of the screen the page still shows, as far as this has been told. */
  let at = win.location.hash;
  let frame = 0;
  const stop = () => {
    win.cancelAnimationFrame(frame);
    frame = 0;
  };
  const keep = () => {
    if (frame === 0) left.set(at, win.scrollY);
  };
  const scrolled = () => {
    // The browser changes the address before it says so, and may tell of a scroll in
    // between: one of the screen that is left, or its own of the entry gone back to.
    // Neither is a place on the new address.
    if (win.location.hash === at) keep();
  };
  /** An address changed by the app itself, which no `popstate` tells of. */
  const changed = () => {
    const { hash } = win.location;
    if (hash === at) return;
    // A touch Back hides the departing layer before replacing its address.
    // The resulting zero belongs to the timer. Keep the last scroll instead.
    if (!win.document.querySelector('[data-part="screen-layer"][hidden]'))
      keep();
    stop();
    at = hash;
  };
  const popped = (event: PopStateEvent) => {
    const { hash } = win.location;
    // A scroll is told of a frame late. A link followed within that frame has changed the
    // address already, so the place is read here, while the page still stands as it was.
    if (event.state === null) keep();
    at = hash;
    stop();
    // An entry a link has just made has no state yet; one that was stood on has.
    if (event.state === null) {
      left.delete(hash);
      return;
    }
    giveBack(hash);
  };
  const giveBack = (hash: string) => {
    const y = left.get(hash) ?? 0;
    if (y <= 0) return;
    const until = win.performance.now() + GROWS_MS;
    const settle = (now: number) => {
      const page = win.document.scrollingElement;
      if (
        page &&
        page.scrollHeight - page.clientHeight >= y - 1 &&
        Math.abs(win.scrollY - y) > 1
      )
        win.scrollTo({ top: y, behavior: "instant" });
      frame =
        now < until && win.location.hash === hash
          ? win.requestAnimationFrame(settle)
          : 0;
    };
    frame = win.requestAnimationFrame(settle);
  };
  // The hand has the page from its first touch on.
  const hand = ["touchstart", "wheel", "pointerdown", "keydown"] as const;
  const quiet = { capture: true, passive: true } as const;
  for (const kind of hand) win.addEventListener(kind, stop, quiet);
  win.addEventListener("scroll", scrolled, { passive: true });
  win.addEventListener("popstate", popped);
  win.addEventListener("hashchange", changed);
  win.addEventListener(RENAMED, changed);
  // A place come back to as a whole has new entries (navigation.ts, openStack).
  const placed = () => {
    stop();
    at = win.location.hash;
    const y = left.get(at) ?? 0;
    if (y > 0) giveBack(at);
    else win.scrollTo({ top: 0, behavior: "instant" });
  };
  win.addEventListener(PLACED, placed);
  const save = () => {
    try {
      win.sessionStorage.setItem(KEY, JSON.stringify([...left].slice(-60)));
    } catch {
      // Without storage a reload starts at the top.
    }
  };
  win.addEventListener("pagehide", save);
  return () => {
    stop();
    for (const kind of hand) win.removeEventListener(kind, stop, quiet);
    win.removeEventListener("scroll", scrolled);
    win.removeEventListener("popstate", popped);
    win.removeEventListener("hashchange", changed);
    win.removeEventListener(RENAMED, changed);
    win.removeEventListener(PLACED, placed);
    win.removeEventListener("pagehide", save);
  };
}
