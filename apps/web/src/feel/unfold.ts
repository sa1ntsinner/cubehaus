/**
 * The cards of the last times opening into the whole session (DESIGN.md section 8, *Past
 * solves*). They are one object at two sizes: the open list is drawn whole and made small
 * enough that its first three cards lie on the three of the timer, then grows from there.
 * Nothing in it is cut or set again on the way, and all of it follows from one number, `p`,
 * 0 folded and 1 open. A finger sets `p` one to one, a tap and the way back run it on a
 * spring from wherever it is and at the speed it has, so it can be taken or turned round at
 * any moment. With a pointer the list comes whole out of the column of times it lies on.
 */
import { haptic } from "./haptics";
import {
  CLAIM_PX,
  type GrabSample,
  speedOf,
  stampOf,
  takeGrab,
} from "./history-grab";
import { projection, reducedMotion, SPRINGS, springAt } from "./spring";

export type Start = "tap" | "grab" | "key";

export interface Unfold {
  /** Folds it back and closes it; at once for a key. */
  shut(byPointer: boolean): void;
  /** The list under it was laid out anew: its places are read again. */
  refit(): void;
  destroy(): void;
}

/** A flick this fast, px per ms, decides on its own. */
export const FLICK = 0.5;
/** Pulled this share of the way out it opens; pushed this share back it closes. */
export const OPEN_SHARE = 0.08;
export const SHUT_SHARE = 0.2;

/**
 * Where a surface let go at `p`, moving at `speed` px per ms (positive opens) over `travel`
 * px, goes: the way it was being moved needs little, so a short pull is enough each way.
 */
export function opens(
  p: number,
  speed: number,
  travel: number,
  was: "open" | "shut",
): boolean {
  if (speed > FLICK) return true;
  if (speed < -FLICK) return false;
  const heading = p + projection(speed, 0.99) / Math.max(1, travel);
  return was === "shut" ? heading > OPEN_SHARE : heading > 1 - SHUT_SHARE;
}

/** Past open it gives less and less, as a list does at its end. */
export function eased(p: number): number {
  if (p <= 1) return Math.max(0, p);
  const over = p - 1;
  return 1 + (over * 0.12) / (0.12 + over);
}

/** Less motion asked for: the list and the timer fade into each other, ms. */
const FADE_MS = 120;
/** The cards it lies on are gone by this share of it, and the list comes after them. */
const FADE_TURN = 0.4;

export function unfold(
  dialog: HTMLElement,
  {
    start,
    axis,
    measure,
    paint,
    scroller,
    under,
    onShut,
  }: {
    start: Start;
    /** `y`: out of a phone's three cards, by a finger too. `x`: out of the column. */
    axis: "x" | "y";
    /** Read with the list open (`p` 1); the way it goes, px. */
    measure(): number;
    /** Draws it at `p`. */
    paint(p: number): void;
    scroller(): HTMLElement | null;
    /** What it lies on that says the same: the two are never seen through each other. */
    under?(): Iterable<Element>;
    /** Folded onto the times: the list is to close. */
    onShut(): void;
  },
): Unfold {
  let p = 1;
  /** Shares per second, for a move that is turned round half way. */
  let speedNow = 0;
  let goal: 0 | 1 = 1;
  let frame = 0;
  let gone = false;
  let way = read();

  function read(): number {
    place(1);
    return Math.max(1, measure());
  }

  function place(next: number) {
    p = next;
    dialog.style.setProperty(
      "--p",
      String(Math.round(Math.min(1, p) * 1000) / 1000),
    );
    // A card under a finger that moves the list is not pressed (design/history.css).
    dialog.toggleAttribute("data-moving", p !== 1);
    paint(p);
  }

  const travel = () => way;

  function settle(next: 0 | 1, speed = speedNow) {
    cancelAnimationFrame(frame);
    if (gone) return;
    goal = next;
    dialog.toggleAttribute("data-open", next === 1);
    const from = p;
    const done = () => {
      speedNow = 0;
      place(next);
      if (next === 0) {
        gone = true;
        onShut();
      }
    };
    // In landscape a card crosses much more of the sheet than the finger
    // travels vertically. Let that sideways motion settle below half a pixel.
    const rest =
      axis === "y" && dialog.clientWidth > dialog.clientHeight
        ? 0.5 / dialog.clientWidth
        : 1 / travel();
    if (Math.abs(next - from) < Math.min(0.002, rest)) {
      done();
      return;
    }
    if (reducedMotion()) {
      if (next === 1 && from > 0) done();
      else fade(next);
      return;
    }
    const spring = { ...SPRINGS.snappy, velocity: speed / (next - from) };
    const began = performance.now();
    let last = began;
    const step = (now: number) => {
      const t = Math.max(0, now - began) / 1000;
      const at = from + (next - from) * springAt(spring, t);
      if (now > last) speedNow = ((at - p) * 1000) / (now - last);
      last = now;
      // Under a pixel of the way, and not on its way past.
      if (t > 0.05 && Math.abs(next - at) < rest) {
        done();
        return;
      }
      place(at);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  let fading: Animation[] = [];
  let toward: 0 | 1;
  function fade(next: 0 | 1) {
    // Turned round half way, it goes back from where it is.
    if (fading.length > 0) {
      if (toward !== next) for (const run of fading) run.reverse();
      toward = next;
      return;
    }
    toward = next;
    if (next === 1) place(1);
    dialog.toggleAttribute("data-fade", true);
    const below = [...(under?.() ?? [])];
    const turn = below.length > 0 ? FADE_TURN : 0;
    const run = (element: Element, opacity: number[], offset: number[]) =>
      element.animate(
        { opacity, offset },
        { duration: FADE_MS, easing: "ease", fill: "both" },
      );
    const own = run(dialog, [0, 0, 1], [0, turn, 1]);
    fading = [own, ...below.map((part) => run(part, [1, 0, 0], [0, turn, 1]))];
    if (next === 0) for (const each of fading) each.reverse();
    own.onfinish = () => {
      if (goal === 1) still();
      else if (!gone) {
        gone = true;
        onShut();
      }
    };
  }
  function still() {
    dialog.removeAttribute("data-fade");
    for (const run of fading) run.cancel();
    fading = [];
  }

  function release(
    history: readonly GrabSample[],
    cancelled: boolean,
    at: number,
    was: "open" | "shut",
  ) {
    // Up opens.
    const speed = cancelled ? 0 : -speedOf(history, at);
    const open = cancelled ? was === "open" : opens(p, speed, travel(), was);
    if (open !== (was === "open")) haptic("detent");
    settle(open ? 1 : 0, (speed * 1000) / travel());
  }

  const grab = start === "grab" ? takeGrab() : null;
  if (grab) {
    goal = 0;
    const follow = () => place(eased((grab.startY - grab.y) / travel()));
    follow();
    if (grab.ended)
      release(
        grab.history,
        grab.cancelled,
        grab.endedAt ?? performance.now(),
        "shut",
      );
    else {
      grab.onMove = () => {
        cancelAnimationFrame(frame);
        follow();
      };
      grab.onEnd = (cancelled, at) =>
        release(grab.history, cancelled, at, "shut");
    }
  } else if (start === "key" && (axis === "y" || reducedMotion())) {
    place(1);
    settle(1);
  } else {
    place(0);
    settle(1, 0);
  }

  // ---- a finger on the open surface ----
  let pull: {
    id: number;
    x: number;
    y: number;
    from: number;
    claimed: boolean;
    list: boolean;
    was: "open" | "shut";
    history: GrabSample[];
  } | null = null;

  const mine = (event: TouchEvent, id: number) =>
    [...event.changedTouches].find(({ identifier }) => identifier === id);

  function drop() {
    if (pull && p !== goal) settle(goal);
    pull = null;
  }

  function onTouchStart(event: TouchEvent) {
    const touch = event.touches[0];
    const target = event.target instanceof Element ? event.target : null;
    if (
      gone ||
      !touch ||
      event.touches.length !== 1 ||
      !target ||
      target.closest(
        "input, [data-part='history-undo'], dialog[data-part='solve-window']",
      )
    ) {
      drop();
      return;
    }
    // A finger on a moving surface holds it where it is.
    cancelAnimationFrame(frame);
    speedNow = 0;
    pull = {
      id: touch.identifier,
      x: touch.clientX,
      y: touch.clientY,
      from: p,
      claimed: false,
      list: target.closest('[data-part="history-scroll"]') !== null,
      was: goal === 1 ? "open" : "shut",
      history: [{ y: touch.clientY, t: stampOf(event) }],
    };
  }

  function onTouchMove(event: TouchEvent) {
    const now = pull;
    const touch = now && mine(event, now.id);
    if (!now || !touch) return;
    const dy = touch.clientY - now.y;
    const dx = touch.clientX - now.x;
    if (!now.claimed) {
      const down = dy > 0 && dy > Math.abs(dx);
      const list = scroller();
      // Open, the list scrolls; down from its newest line there is nothing to scroll, and
      // the pull is the surface's from its first pixel, before the page takes it.
      if (p >= 1 && now.list && (!list || list.scrollTop > 0 || !down)) {
        if (Math.hypot(dx, dy) > CLAIM_PX) pull = null;
        return;
      }
      if (event.cancelable) event.preventDefault();
      if (Math.abs(dx) > CLAIM_PX && Math.abs(dx) > Math.abs(dy)) {
        drop();
        return;
      }
      if (Math.abs(dy) < CLAIM_PX) return;
      now.claimed = true;
      now.y = touch.clientY;
      now.from = p;
      now.history = [{ y: touch.clientY, t: stampOf(event) }];
      return;
    }
    if (event.cancelable) event.preventDefault();
    now.history.push({ y: touch.clientY, t: stampOf(event) });
    if (now.history.length > 8) now.history.shift();
    place(eased(now.from - dy / travel()));
  }

  function onTouchEnd(event: TouchEvent) {
    const now = pull;
    if (!now || !mine(event, now.id)) return;
    pull = null;
    if (now.claimed)
      release(
        now.history,
        event.type === "touchcancel",
        stampOf(event),
        now.was,
      );
    else if (p !== goal) settle(goal);
  }

  function onResize() {
    if (gone) return;
    const at = p;
    way = read();
    place(at);
    if (!pull && p !== goal) settle(goal, 0);
  }

  // H opens along the same path as a click. A key pressed straight
  // afterwards operates the open grid, never its moving coordinates.
  function takeKeys() {
    if (goal === 1 && p !== 1) settleImmediately();
  }
  function settleImmediately() {
    cancelAnimationFrame(frame);
    speedNow = 0;
    place(1);
  }
  if (axis === "x") dialog.addEventListener("keydown", takeKeys, true);
  if (axis === "y") {
    dialog.addEventListener("touchstart", onTouchStart, { passive: true });
    dialog.addEventListener("touchmove", onTouchMove, { passive: false });
    dialog.addEventListener("touchend", onTouchEnd, { passive: true });
    dialog.addEventListener("touchcancel", onTouchEnd, { passive: true });
  }
  window.addEventListener("resize", onResize);

  return {
    shut(byPointer) {
      if (byPointer) settle(0);
      else {
        cancelAnimationFrame(frame);
        if (gone) return;
        gone = true;
        onShut();
      }
    },
    refit: onResize,
    destroy() {
      cancelAnimationFrame(frame);
      gone = true;
      still();
      if (grab) {
        grab.onMove = undefined;
        grab.onEnd = undefined;
      }
      dialog.removeEventListener("keydown", takeKeys, true);
      dialog.removeEventListener("touchstart", onTouchStart);
      dialog.removeEventListener("touchmove", onTouchMove);
      dialog.removeEventListener("touchend", onTouchEnd);
      dialog.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("resize", onResize);
    },
  };
}
