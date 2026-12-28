/**
 * What every menu and list hung from a control goes by (DESIGN.md section 17c, *Menus stand
 * by what opened them*): it is placed from the control as it opens, and while it is open
 * the control is watched, whatever moves it: a scroll, a window that grows, a line that
 * comes or goes above it, a glide, another device's change. Moved, the menu is placed
 * again; gone (out of the page, folded away, scrolled out of what shows it), the menu
 * closes. No list of the things that can move a control is ever whole, so its place is
 * read in each frame instead, for as long as the menu is open.
 */

type Box = Pick<DOMRect, "left" | "top" | "right" | "bottom">;

/** Whether any of the box is inside every frame that shows it. */
export function seenIn(box: Box, frames: readonly Box[]): boolean {
  if (box.right <= box.left || box.bottom <= box.top) return false;
  return frames.every(
    (frame) =>
      box.right > frame.left &&
      box.left < frame.right &&
      box.bottom > frame.top &&
      box.top < frame.bottom,
  );
}

/** Its middle: a control pressed in a little is where it was. */
const middle = (box: Box) => ({
  x: (box.left + box.right) / 2,
  y: (box.top + box.bottom) / 2,
});
export function movedFrom(before: Box, now: Box): boolean {
  const a = middle(before);
  const b = middle(now);
  return Math.abs(a.x - b.x) >= 1 || Math.abs(a.y - b.y) >= 1;
}

/** What a frame shows between the bars held at its edges. */
function uncovered(frame: Box, bars: readonly Element[]): Box {
  let { top, bottom } = frame;
  for (const bar of bars) {
    const box = bar.getBoundingClientRect();
    if (box.bottom <= box.top) continue;
    if (box.top <= frame.top + 1) top = Math.max(top, box.bottom);
    else if (box.bottom >= frame.bottom - 1) bottom = Math.min(bottom, box.top);
  }
  return { left: frame.left, right: frame.right, top, bottom };
}

/** The boxes that cut off what leaves them, around an element, and the window. */
function framesOf(element: Element): (() => Box)[] {
  const frames: (() => Box)[] = [
    () => ({ left: 0, top: 0, right: innerWidth, bottom: innerHeight }),
  ];
  for (
    let around = element.parentElement;
    around && around !== document.body && around !== document.documentElement;
    around = around.parentElement
  ) {
    const style = getComputedStyle(around);
    if (style.overflowX !== "visible" || style.overflowY !== "visible") {
      const frame = around;
      // A row that stays at its head or foot while the rest scrolls covers what is there.
      const bars = [...frame.children].filter(
        (child) =>
          !child.contains(element) &&
          getComputedStyle(child).position === "sticky" &&
          child.clientWidth * 2 > frame.clientWidth,
      );
      frames.push(() => uncovered(frame.getBoundingClientRect(), bars));
    }
    // What is fixed is shown by the window alone, a dialog by itself and the window.
    if (style.position === "fixed") break;
  }
  return frames;
}

/**
 * Watches the control a menu hangs from until the returned function is called. `find` is
 * asked each frame, as the control's own node may be made anew while the menu is open.
 */
export function holdToAnchor(
  find: () => Element | null | undefined,
  act: { moved?(): void; gone(): void },
): () => void {
  const first = find();
  if (!first) {
    act.gone();
    return () => {};
  }
  let element = first;
  let frames = framesOf(element);
  let last: Box = element.getBoundingClientRect();
  let frame = requestAnimationFrame(function look() {
    frame = requestAnimationFrame(look);
    const now = find();
    if (now && now !== element) {
      element = now;
      frames = framesOf(element);
    }
    const box = element.getBoundingClientRect();
    if (
      !now?.isConnected ||
      !seenIn(
        box,
        frames.map((of) => of()),
      )
    ) {
      cancelAnimationFrame(frame);
      act.gone();
      return;
    }
    if (!movedFrom(last, box)) return;
    last = box;
    act.moved?.();
  });
  return () => cancelAnimationFrame(frame);
}
