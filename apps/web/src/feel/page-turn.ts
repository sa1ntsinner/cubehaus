import { type RefObject, useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { EDGE_PX } from "../input/use-swipe";
import { haptic } from "./haptics";
import { projection, reducedMotion, SPRINGS, springCurve } from "./spring";

/**
 * Pages turned by a finger drawn sideways (an open case of Algorithms): the pages go with
 * the finger, the one before and the one after beside the one in view; let go, they
 * settle on the app's sheet spring at the finger's own speed. A finger put down while they
 * settle takes them where they are, so the next turn never waits for the last. A drag up
 * or down stays the page's scroll, and the screen's left edge is the system's way back.
 *
 * `strip` stands in the surface the finger is drawn over; it holds the page in view and,
 * while a finger is down, its neighbours at one step to either side
 * (`[data-part="page-beside"]`, design/train.css). Only the strip moves.
 */
export interface PageTurn {
  enabled(): boolean;
  /** Whether there is a page that way: without one the strip gives way a little. */
  has(step: -1 | 1): boolean;
  /** A finger is down, or the strip still moves: the neighbours are wanted. */
  onLive(live: boolean): void;
  onTurn(step: -1 | 1): void;
}

const CLAIM_PX = 10;
/** Let go past this share of a step, the finger's speed counted in, the page turns. */
const TURN_SHARE = 0.4;
const CLICK_AFTER_MS = 400;

export function usePageTurn(
  strip: RefObject<HTMLElement | null>,
  turn: PageTurn,
  mounted: unknown,
): void {
  const latest = useRef(turn);
  latest.current = turn;
  // biome-ignore lint/correctness/useExhaustiveDependencies: bound again when the strip comes or goes.
  useEffect(() => {
    const element = strip.current;
    // The strip moves and its neighbours take no touch: what stands still under them does.
    const ground = element?.parentElement;
    if (!element || !ground) return;
    let take: {
      id: number;
      x: number;
      y: number;
      from: number;
      claimed: boolean;
      armed: boolean;
      trail: { x: number; t: number }[];
    } | null = null;
    let moving: { animation: Animation; to: number } | null = null;
    const step = () => element.getBoundingClientRect().width + gap();
    const gap = () =>
      Number.parseFloat(getComputedStyle(element).getPropertyValue("--gap")) ||
      32;
    const standing = () => {
      const value = getComputedStyle(element).translate;
      return !value || value === "none" ? 0 : Number.parseFloat(value) || 0;
    };
    const place = (x: number) => {
      element.style.translate = x === 0 ? "" : `${x}px 0`;
    };
    const live = (on: boolean) => flushSync(() => latest.current.onLive(on));

    /** The page has turned: the neighbour is the page now, standing where it stood. */
    const land = (to: number) => {
      const way = to < 0 ? 1 : -1;
      flushSync(() => latest.current.onTurn(way));
    };
    const settle = (from: number, to: number, speed: number) => {
      if (reducedMotion() || Math.abs(to - from) < 1) {
        place(0);
        if (to !== 0) land(to);
        live(false);
        return;
      }
      const curve = springCurve({
        ...SPRINGS.sheet,
        velocity: Math.max(0, (speed * 1000) / (to - from)),
      });
      const animation = element.animate(
        [{ translate: `${from}px 0` }, { translate: `${to}px 0` }],
        { duration: curve.duration, easing: curve.easing, fill: "forwards" },
      );
      place(to);
      moving = { animation, to };
      animation.finished.then(
        () => {
          moving = null;
          if (to !== 0) land(to);
          place(0);
          animation.cancel();
          live(false);
        },
        () => {},
      );
    };

    const down = (event: PointerEvent) => {
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      if (event.clientX < EDGE_PX || !latest.current.enabled()) return;
      if (
        event.target instanceof Element &&
        event.target.closest("input, textarea, [data-part='choice-layer']")
      )
        return;
      let from = 0;
      if (moving) {
        const { animation, to } = moving;
        from = standing();
        moving = null;
        animation.cancel();
        if (to !== 0) {
          // The turn under way is done; what is left of its move is this finger's.
          from -= to;
          land(to);
        }
        place(from);
      }
      take = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        from,
        claimed: from !== 0,
        armed: false,
        trail: [{ x: from, t: event.timeStamp }],
      };
      live(true);
    };
    const drop = () => {
      take = null;
      if (!moving) live(false);
    };
    const move = (event: PointerEvent) => {
      const now = take;
      if (!now || event.pointerId !== now.id) return;
      const dx = event.clientX - now.x;
      const dy = event.clientY - now.y;
      if (!now.claimed) {
        if (Math.abs(dy) > CLAIM_PX && Math.abs(dy) > Math.abs(dx)) {
          drop();
          return;
        }
        if (Math.abs(dx) < CLAIM_PX) return;
        now.claimed = true;
        // From here on the page goes with the finger, without a jump of these first px.
        // What it went past them counts: a flick may be heard as a single move.
        now.x += Math.sign(dx) * CLAIM_PX;
        ground.setPointerCapture?.(event.pointerId);
      }
      const width = step();
      const raw = now.from + event.clientX - now.x;
      const open = raw === 0 || latest.current.has(raw < 0 ? 1 : -1);
      const over = Math.abs(raw);
      const x = open
        ? raw
        : (Math.sign(raw) * over * width * 0.55) / (width + 0.55 * over);
      place(x);
      now.trail.push({ x: raw, t: event.timeStamp });
      if (now.trail.length > 6) now.trail.shift();
      const armed = open && Math.abs(x) > width * TURN_SHARE;
      if (armed !== now.armed) {
        now.armed = armed;
        if (armed) haptic("detent");
      }
    };
    const up = (event: PointerEvent) => {
      const now = take;
      if (!now || event.pointerId !== now.id) return;
      if (!now.claimed) {
        drop();
        return;
      }
      take = null;
      const swallow = (click: Event) => {
        click.preventDefault();
        click.stopPropagation();
      };
      ground.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(
        () => ground.removeEventListener("click", swallow, { capture: true }),
        CLICK_AFTER_MS,
      );
      const width = step();
      const x = Number.parseFloat(element.style.translate) || 0;
      const last = now.trail.at(-1);
      const first = now.trail.find(({ t }) => (last?.t ?? 0) - t <= 80);
      const span = last && first ? last.t - first.t : 0;
      const fresh = last !== undefined && event.timeStamp - last.t < 80;
      const speed =
        event.type === "pointercancel" || !fresh || !first || span <= 0
          ? 0
          : (last.x - first.x) / span;
      const heading = x + projection(speed, 0.99);
      const way = heading < 0 ? 1 : -1;
      const turns =
        Math.abs(heading) > width * TURN_SHARE &&
        // Drawn back past where it started is a change of mind, not a turn the other way;
        // a page caught on its way in may well be sent on.
        (now.from !== 0 || Math.sign(heading) === Math.sign(x)) &&
        latest.current.has(way);
      settle(x, turns ? -way * width : 0, speed);
    };
    ground.addEventListener("pointerdown", down);
    ground.addEventListener("pointermove", move);
    ground.addEventListener("pointerup", up);
    ground.addEventListener("pointercancel", up);
    return () => {
      ground.removeEventListener("pointerdown", down);
      ground.removeEventListener("pointermove", move);
      ground.removeEventListener("pointerup", up);
      ground.removeEventListener("pointercancel", up);
      moving?.animation.cancel();
      element.style.translate = "";
    };
  }, [strip, mounted]);
}
