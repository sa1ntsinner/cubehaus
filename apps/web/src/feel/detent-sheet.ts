/**
 * The whole session's sheet on a phone (DESIGN.md section 8): it follows the finger from
 * the strip of last times up to its stops, half the screen and the whole of it, and back
 * down and away. Its place is its top edge (`--top`, design/history.css): the solves stand
 * still at the foot, newest nearest the thumb, and the edge rising over them shows more.
 * Letting go settles on the stop a flick is heading to, on the sheet spring, from where
 * the sheet stands and at the finger's own speed; a finger can take it again at any time.
 * With less motion asked for, it goes from stop to stop at once.
 */
import {
  nextStop,
  rubberTop,
  type Stop,
  type Stops,
  shown,
  stopAfter,
  stopsFor,
} from "./detents";
import { haptic } from "./haptics";
import {
  CLAIM_PX,
  type GrabSample,
  speedOf,
  stampOf,
  takeGrab,
} from "./history-grab";
import { reducedMotion, SPRINGS, springAt, springCurve } from "./spring";

/** Where the sheet's edge stands over a finger that pulls it: the handle under the finger. */
const HANDLE_PX = 20;

export interface DetentSheet {
  /** Goes to a stop; `away` closes the sheet once it is down. */
  to(stop: Stop, speed?: number): void;
  /** The stop it stands at, or is on its way to. */
  stop(): Stop;
  destroy(): void;
}

export function detentSheet(
  dialog: HTMLElement,
  {
    start,
    onStop,
    onAway,
  }: {
    /** `grab`: a finger pulled it up from the strip and still holds it. */
    start: Stop | "grab";
    onStop?(stop: Stop): void;
    /** Down and out of sight: the sheet is to close. */
    onAway(): void;
  },
): DetentSheet {
  let stops: Stops = measure();
  let top = stops.away;
  let target: Stop = "away";
  let frame = 0;
  let gone = false;

  function measure(): Stops {
    const inset =
      Number.parseFloat(
        getComputedStyle(dialog).getPropertyValue("--safe-top"),
      ) || 0;
    return stopsFor(dialog.clientHeight || window.innerHeight, inset);
  }

  function place(y: number) {
    top = y;
    dialog.style.setProperty("--top", `${Math.round(y * 10) / 10}px`);
    dialog.style.setProperty("--shown", String(shown(y, stops)));
  }

  function mark(stop: Stop) {
    target = stop;
    dialog.dataset.stop = stop;
    onStop?.(stop);
  }

  function settle(stop: Stop, speed = 0) {
    cancelAnimationFrame(frame);
    if (gone) return;
    const from = top;
    const to = stops[stop];
    mark(stop);
    const done = () => {
      if (stop === "away") {
        gone = true;
        onAway();
      }
    };
    if (reducedMotion() || Math.abs(to - from) < 1) {
      place(to);
      done();
      return;
    }
    const spring = {
      ...SPRINGS.sheet,
      velocity: (speed * 1000) / (to - from),
    };
    const { duration } = springCurve(spring);
    const began = performance.now();
    const step = (now: number) => {
      const t = now - began;
      if (t >= duration) {
        place(to);
        done();
        return;
      }
      place(from + (to - from) * springAt(spring, t / 1000));
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  /** Under a finger: the edge follows it, held back past the top. */
  function follow(y: number) {
    place(rubberTop(y, stops, stops.away));
  }

  function release(
    history: readonly GrabSample[],
    cancelled: boolean,
    at: number,
    from: Stop,
  ) {
    const speed = cancelled ? 0 : speedOf(history, at);
    const stop = cancelled ? from : stopAfter(top, speed, stops, from);
    if (stop !== target && stop !== "away") haptic("detent");
    settle(stop, speed);
  }

  // ---- a pull that began on the strip ----
  const grab = start === "grab" ? takeGrab() : null;
  if (grab) {
    mark("half");
    follow(grab.y - HANDLE_PX);
    if (grab.ended)
      release(
        grab.history,
        grab.cancelled,
        grab.endedAt ?? performance.now(),
        "away",
      );
    else {
      grab.onMove = (y) => {
        cancelAnimationFrame(frame);
        follow(y - HANDLE_PX);
      };
      grab.onEnd = (cancelled, at) =>
        release(grab.history, cancelled, at, "away");
    }
  } else {
    place(stops.away);
    settle(start === "grab" ? "half" : start);
  }

  // ---- a finger on the sheet itself ----
  interface Pull {
    id: number;
    y: number;
    x: number;
    from: number;
    claimed: boolean;
    handle: boolean;
    /** The stop the sheet stood at, or was going to, when the finger came down. */
    stop: Stop;
    history: GrabSample[];
  }
  let pull: Pull | null = null;

  const scroller = () =>
    dialog.querySelector<HTMLElement>('[data-part="history-scroll"]');

  /** The stop the sheet stands at or is going to (`target` outside a touch handler). */
  const stopNow = (): Stop => target;

  function resume() {
    const stop = pull?.stop;
    pull = null;
    if (stop && top !== stops[stop]) settle(stop);
  }

  function onTouchStart(event: TouchEvent) {
    const sheetStop = stopNow();
    const touch = event.touches[0];
    if (event.touches.length !== 1 || !touch || gone) {
      resume();
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest("input, [data-part='history-undo']")) {
      resume();
      return;
    }
    // A finger on a moving sheet holds it where it is.
    cancelAnimationFrame(frame);
    pull = {
      id: touch.identifier,
      y: touch.clientY,
      x: touch.clientX,
      from: top,
      claimed: false,
      handle: !target.closest('[data-part="history-scroll"]'),
      stop: sheetStop,
      history: [{ y: touch.clientY, t: stampOf(event) }],
    };
  }

  function onTouchMove(event: TouchEvent) {
    const current = pull;
    if (!current) return;
    const touch = [...event.changedTouches].find(
      ({ identifier }) => identifier === current.id,
    );
    if (!touch) return;
    const dy = touch.clientY - current.y;
    const dx = touch.clientX - current.x;
    if (!current.claimed) {
      if (Math.abs(dx) > CLAIM_PX && Math.abs(dx) > Math.abs(dy)) {
        resume();
        return;
      }
      if (Math.abs(dy) < CLAIM_PX) return;
      // At the top stop the list scrolls; it gives the pull back only when a finger goes
      // down from its oldest line, and the handle always pulls.
      const list = scroller();
      const full = target === "full";
      if (full && !current.handle && !(dy > 0 && list && list.scrollTop <= 0)) {
        resume();
        return;
      }
      current.claimed = true;
      current.from = top - dy;
    }
    event.preventDefault();
    current.history.push({ y: touch.clientY, t: stampOf(event) });
    if (current.history.length > 8) current.history.shift();
    follow(current.from + dy);
  }

  function onTouchEnd(event: TouchEvent) {
    const current = pull;
    if (
      !current ||
      ![...event.changedTouches].some(
        ({ identifier }) => identifier === current.id,
      )
    )
      return;
    pull = null;
    if (current.claimed)
      release(
        current.history,
        event.type === "touchcancel",
        stampOf(event),
        current.stop,
      );
    else if (top !== stops[target]) settle(target);
  }

  function onResize() {
    stops = measure();
    if (!pull && !gone) settle(target);
  }

  dialog.addEventListener("touchstart", onTouchStart, { passive: true });
  dialog.addEventListener("touchmove", onTouchMove, { passive: false });
  dialog.addEventListener("touchend", onTouchEnd, { passive: true });
  dialog.addEventListener("touchcancel", onTouchEnd, { passive: true });
  window.addEventListener("resize", onResize);

  return {
    to(stop, speed = 0) {
      settle(stop === "away" ? "away" : stop, speed);
    },
    stop: () => target,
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

export { nextStop };
