/**
 * A screen come back to stands where it was left (DESIGN.md section 17c, *The way back*).
 * The browser keeps the scroll of an entry of the history itself, but it gives it back
 * before the screen has been drawn again, on a page that is still too short: the list was
 * back at its top. Here the place is kept by address and given back while the screen is
 * being drawn. A link to the same address, not a step back, starts at the top.
 */

import { RENAMED } from "../navigation";

/** For this long after a step back the page may still be growing to its height. */
const GROWS_MS = 700;

export function installPageReturn(win: Window = window): () => void {
  const left = new Map<string, number>();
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
    // Told before the next screen is drawn: the page still stands as it was left.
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
  return () => {
    stop();
    for (const kind of hand) win.removeEventListener(kind, stop, quiet);
    win.removeEventListener("scroll", scrolled);
    win.removeEventListener("popstate", popped);
    win.removeEventListener("hashchange", changed);
    win.removeEventListener(RENAMED, changed);
  };
}
