/**
 * The list of times opening out of itself (DESIGN.md section 8, *Past solves*). The times on
 * the timer and the whole session are one object at two sizes: the surface starts exactly
 * over the times it grows from and ends at its own place, and every part of it (its edges,
 * where its lines stand, how close they stand) follows from one number, `p`, 0 folded and
 * 1 open. A finger sets `p` one to one, a tap and the way back run it on the sheet spring
 * from wherever it is and at the speed it has, so it can be taken or turned round at any
 * moment. Up from the foot on a phone, to the left out of the file with a pointer.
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

export interface Box {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Fold {
  /** The times it opens out of, in the window; null when none are on screen. */
  from: Box;
  /** Where it stands open. */
  to: Box;
  /** From an open line to the same solve's line in the folded times. */
  shift: { x: number; y: number };
  /** The folded lines' pitch less the open lines', px. */
  pitch: number;
  /** From the open surface's chevron to the one it was opened by. */
  mark: { x: number; y: number };
}

export type Start = "tap" | "grab" | "key";

export interface Unfold {
  /** Folds it back and closes it; at once for a key. */
  shut(byPointer: boolean): void;
  open(): void;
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

export function unfold(
  dialog: HTMLElement,
  {
    start,
    axis,
    measure,
    scroller,
    onShut,
  }: {
    start: Start;
    axis: "x" | "y";
    /** Read with the surface open (`p` 1), so its own lines stand at their places. */
    measure(): Fold;
    scroller(): HTMLElement | null;
    /** Folded onto the times: the surface is to close. */
    onShut(): void;
  },
): Unfold {
  let p = 1;
  /** Shares per second, for a move that is turned round half way. */
  let speedNow = 0;
  let goal: 0 | 1 = 1;
  let frame = 0;
  let gone = false;
  /** Folding from a list scrolled away from its newest line. */
  let far = false;
  let fold = read();

  function read(): Fold {
    set("--p", "1");
    for (const name of ["--cut-t", "--cut-r", "--cut-b", "--cut-l"])
      set(name, "0px");
    for (const name of ["--dx", "--dy", "--squash", "--mx", "--my"])
      set(name, "0px");
    return measure();
  }

  function set(name: string, value: string) {
    dialog.style.setProperty(name, value);
  }

  function place(next: number) {
    p = next;
    const left = 1 - p;
    const px = (value: number) => `${Math.round(value * 100) / 100}px`;
    const { from, to, shift, pitch, mark } = fold;
    set("--p", String(Math.round(Math.min(1, p) * 1000) / 1000));
    // A line under a finger that moves the surface is not pressed (design/history.css).
    dialog.toggleAttribute("data-moving", p < 1);
    set("--cut-t", px((from.top - to.top) * left));
    set("--cut-r", px(Math.max(0, (to.right - from.right) * left)));
    set("--cut-b", px(Math.max(0, (to.bottom - from.bottom) * left)));
    set("--cut-l", px(Math.max(0, (from.left - to.left) * left)));
    set("--dx", px(shift.x * left));
    set("--dy", px(shift.y * left));
    set("--squash", px(pitch * Math.max(0, left)));
    set("--mx", px(mark.x * Math.max(0, left)));
    set("--my", px(mark.y * Math.max(0, left)));
    // Folding from far down the list: the lines dip out half way and the newest, the ones
    // it folds onto, come back in.
    if (far && p < 0.5) {
      const list = scroller();
      if (list) list.scrollTop = newest(list);
    }
  }

  /** Where the newest line is in sight: the top on a phone, else the foot. */
  function newest(list: HTMLElement): number {
    return axis === "y" ? 0 : list.scrollHeight - list.clientHeight;
  }

  const travel = () =>
    Math.max(
      1,
      axis === "y"
        ? fold.from.top - fold.to.top
        : fold.from.left - fold.to.left,
    );

  function settle(next: 0 | 1, speed = speedNow) {
    cancelAnimationFrame(frame);
    if (gone) return;
    goal = next;
    dialog.toggleAttribute("data-open", next === 1);
    const list = scroller();
    far = next === 0 && !!list && Math.abs(list.scrollTop - newest(list)) > 1;
    dialog.toggleAttribute("data-far", far);
    const from = p;
    const done = () => {
      speedNow = 0;
      place(next);
      if (next === 0) {
        gone = true;
        onShut();
      }
    };
    if (reducedMotion() || Math.abs(next - from) < 0.002) {
      done();
      return;
    }
    const spring = { ...SPRINGS.sheet, velocity: speed / (next - from) };
    const began = performance.now();
    let last = began;
    const step = (now: number) => {
      const t = Math.max(0, now - began) / 1000;
      const at = from + (next - from) * springAt(spring, t);
      if (now > last) speedNow = ((at - p) * 1000) / (now - last);
      last = now;
      // Under half a pixel of the way, and not on its way past.
      if (t > 0.05 && Math.abs(next - at) * travel() < 0.5) {
        done();
        return;
      }
      place(at);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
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
  } else if (start === "key") {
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
    fold = read();
    place(at);
    if (!pull && p !== goal) settle(goal, 0);
  }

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
    open: () => settle(1),
    destroy() {
      cancelAnimationFrame(frame);
      gone = true;
      if (grab) {
        grab.onMove = undefined;
        grab.onEnd = undefined;
      }
      dialog.removeEventListener("touchstart", onTouchStart);
      dialog.removeEventListener("touchmove", onTouchMove);
      dialog.removeEventListener("touchend", onTouchEnd);
      dialog.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("resize", onResize);
    },
  };
}
