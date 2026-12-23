/**
 * A screen come back to stands where it was left (DESIGN.md section 17c, *The way back*).
 * The browser keeps the scroll of an entry of the history itself, but it gives it back
 * before the screen has been drawn again, on a page that is still too short: the list was
 * back at its top. Here the place is kept by address and given back while the screen is
 * being drawn. A link to the same address, not a step back, starts at the top.
 */

/** For this long after a step back the page may still be growing to its height. */
const GROWS_MS = 700;

export function installPageReturn(win: Window = window): () => void {
  const left = new Map<string, number>();
  /** The address the page stands on, as far as this has seen. */
  let at = win.location.hash;
  let frame = 0;
  const stop = () => {
    win.cancelAnimationFrame(frame);
    frame = 0;
  };
  const scrolled = () => {
    at = win.location.hash;
    if (frame === 0) left.set(at, win.scrollY);
  };
  const popped = (event: PopStateEvent) => {
    const { hash } = win.location;
    // A scroll is told of a frame late. A link followed within that frame has changed the
    // address already, so the place is read here, while the page still stands as it was.
    if (event.state === null && frame === 0) left.set(at, win.scrollY);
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
  return () => {
    stop();
    for (const kind of hand) win.removeEventListener(kind, stop, quiet);
    win.removeEventListener("scroll", scrolled);
    win.removeEventListener("popstate", popped);
  };
}
