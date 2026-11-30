/**
 * Springs as CSS easing (DESIGN.md section 15a). A spring is named the way Apple names it:
 * `response`, the time in seconds it takes to get most of the way, and `damping`, where
 * 1 settles without passing the target. The app never overshoots (section 1), so every
 * preset is critically damped; only a release that carries the finger's speed starts with
 * a velocity. The curve is sampled into a CSS `linear()` easing and a duration, so the
 * compositor runs it: CSS transitions, keyframes and the Web Animations API all take it.
 */

export interface Spring {
  /** Seconds to get most of the way (Apple's `response`). */
  response: number;
  /** 1: no overshoot. Below 1 it passes the target and comes back. */
  damping?: number;
  /**
   * The value's speed at the start, in distances per second: a finger that let go at
   * 1200 px/s with 400 px to go starts at 3.
   */
  velocity?: number;
}

export interface SpringCurve {
  /** A CSS `linear()` easing from 0 to 1. */
  easing: string;
  /** Milliseconds until it is within `rest` of the target and stays there. */
  duration: number;
}

/** Where the value stands at `t` seconds, from 0 toward 1. */
export function springAt(spring: Spring, t: number): number {
  const { response, damping = 1, velocity = 0 } = spring;
  const omega = (2 * Math.PI) / response;
  // Displacement from the target: it starts at -1 with the given speed.
  if (damping >= 1) {
    const u = (-1 + (velocity - omega) * t) * Math.exp(-omega * t);
    return 1 + u;
  }
  const decay = damping * omega;
  const wd = omega * Math.sqrt(1 - damping * damping);
  const u =
    Math.exp(-decay * t) *
    (-Math.cos(wd * t) + ((velocity - decay) / wd) * Math.sin(wd * t));
  return 1 + u;
}

/**
 * The curve as CSS. It ends once the value is within `rest` of the target (0.1 %: about
 * a pixel for a whole-screen move) and stays there; the last step to 1 cannot be seen.
 */
export function springCurve(spring: Spring, rest = 0.001): SpringCurve {
  const stepMs = 2;
  let last = 0;
  for (let ms = 0; ms <= 3000; ms += stepMs)
    if (Math.abs(1 - springAt(spring, ms / 1000)) > rest) last = ms;
  const duration = Math.max(stepMs, last + stepMs);
  const points = Math.min(48, Math.max(12, Math.round(duration / 12)));
  const values: string[] = [];
  for (let i = 0; i <= points; i += 1) {
    const value =
      i === points ? 1 : springAt(spring, (duration * i) / points / 1000);
    values.push(String(Math.round(value * 10000) / 10000));
  }
  return { easing: `linear(${values.join(", ")})`, duration };
}

/**
 * The presets, one per kind of move (design/motion.css carries the same as tokens;
 * spring.test.ts keeps the two equal).
 * - press: a control coming back from under the finger.
 * - snappy: a small part changing place (the section ground, a tick, a toggle).
 * - sheet: a whole surface (a sheet rising, a screen pushed in).
 */
export const SPRINGS = {
  press: { response: 0.22 },
  snappy: { response: 0.26 },
  sheet: { response: 0.3 },
} as const satisfies Record<string, Spring>;

/**
 * Where a flick would come to rest, as a scroll view decelerates (Apple's projection):
 * `velocity` in px per ms, the answer in px from where the finger let go.
 */
export function projection(velocity: number, deceleration = 0.998): number {
  return (velocity * deceleration) / (1 - deceleration);
}

/** Whether the person asked for less motion. */
export function reducedMotion(): boolean {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
