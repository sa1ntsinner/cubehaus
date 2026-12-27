import { cubeState, type Face } from "@cubehaus/cube";
import { pieceMask } from "@cubehaus/cube/pieces";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { reducedMotion } from "../feel/spring";
import { STILL } from "../feel/still-copy";
import {
  type CubePalette,
  type CubeRenderer,
  cubeGl,
  type Rgb,
} from "./cube-gl";
import {
  aboutAxis,
  angleBetween,
  fromYawPitch,
  HOME,
  multiply,
  normalize,
  type Quat,
  rolled,
  slerp,
  toMatrix,
} from "./cube-math";
import {
  angleOf,
  type CubeTurn,
  ease,
  reverses,
  stepBetween,
  type TurnStep,
  turnMs,
  WAITING_MOST,
} from "./cube-motion";
import { cubePaint } from "./cube-paint";
import { type Unsaid, unsaidMask } from "./unsaid";

const FACES = ["U", "L", "F", "R", "B", "D"] as const;
const TEST = import.meta.env.VITE_TEST_HOOKS === "1";

/** A flick lets the cube run on for about this long, in ms (the decay's time constant). */
const COAST_MS = 130;
/** Radians per ms: slower than the first is no flick, and no flick is faster than the second. */
const COAST_LEAST = 0.0009;
const COAST_MOST = 0.014;
const COAST_STOP = 0.00015;
/** The way back to the home view. */
const HOME_MS = 280;
/** Two presses this close in time and place are a double press. */
const DOUBLE_MS = 350;
const DOUBLE_PX = 28;
const PRESS_PX = 6;

interface Running {
  step: TurnStep;
  turn: CubeTurn;
  from: number;
  to: number;
  start: number;
  ms: number;
}

let reader: CanvasRenderingContext2D | null | undefined;
/** A CSS colour as bytes, whatever form the theme wrote it in. */
function rgbOf(css: string): Rgb {
  if (reader === undefined)
    reader = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true });
  if (!reader) return [128, 128, 128];
  reader.clearRect(0, 0, 1, 1);
  reader.fillStyle = "#888";
  reader.fillStyle = css;
  reader.fillRect(0, 0, 1, 1);
  const [r = 128, g = 128, b = 128] = reader.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

function paletteOf(element: Element): CubePalette {
  const style = getComputedStyle(element);
  const colour = (name: string, fallback: string) => {
    const css = style.getPropertyValue(name).trim() || fallback;
    return { css, rgb: rgbOf(css) };
  };
  return {
    faces: Object.fromEntries(
      FACES.map((face) => [face, colour(`--pz-${face}`, "#888")]),
    ) as CubePalette["faces"],
    body: colour("--pz-body", "#111"),
    grey: colour("--pz-grey", "#9b9ea4"),
  };
}

/**
 * The cube after a scramble and some moves, in three dimensions (DESIGN.md section 12a).
 * When the moves change by one, the layer turns to the new state; a longer jump is shown
 * at once. A drag rolls the whole cube under the finger, a flick lets it run on a little,
 * and a double press brings it back. `slot` is the time a player gives each move, when
 * one is playing: a turn never takes longer than its slot.
 */
export function Cube3D({
  size,
  scramble,
  moves,
  label,
  slot,
  faces,
  marked,
  unsaid,
  view,
  locked = false,
}: {
  size: number;
  scramble: string;
  /** The moves made after the scramble, in the engine's notation. */
  moves: readonly string[];
  label: string;
  slot?: number | undefined;
  /**
   * The colour each face's letter stands for, when the scramble is written as the cube is
   * held (`holdingFaces`): the picture is then the cube in the person's hands.
   */
  faces?: Readonly<Record<Face, Face>> | undefined;
  /**
   * Pieces to follow, each named by its home faces (`DFR`, `FR`; 3×3 only): every other
   * sticker steps back toward the body's colour.
   */
  marked?: readonly string[] | undefined;
  /** What the picture says nothing of: grey, as on the flat pictures (3×3 only). */
  unsaid?: Unsaid | undefined;
  /** The view it starts from and returns to, when not the home view. */
  view?: Quat | undefined;
  /** Not turned by hand: what is on show is all there is to see. */
  locked?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // WebGL first; a canvas that could not give it is replaced by one for the 2D painter.
  const [plain, setPlain] = useState(
    () => TEST && new URLSearchParams(location.search).get("cube") === "2d",
  );
  const renderer = useRef<CubeRenderer | null>(null);
  const home = view ?? HOME;
  const attitude = useRef<Quat>(home);
  const palette = useRef<CubePalette | null>(null);
  const frame = useRef(0);
  const seen = useRef(true);
  // The moves the cube is to end at, the turns on their way there and the one under way.
  const logical = useRef<{ key: string; moves: readonly string[] } | null>(
    null,
  );
  const waiting = useRef<TurnStep[]>([]);
  const running = useRef<Running | null>(null);
  const frozen = useRef<CubeTurn | null>(null);
  const coast = useRef<{ x: number; y: number; at: number } | null>(null);
  const homing = useRef<{ from: Quat; start: number } | null>(null);
  const colours = useRef<{
    key: string;
    facelets: Face[];
    quiet: boolean[] | undefined;
  } | null>(null);
  const markedKey = marked?.join(" ") ?? "";
  const facesKey = faces ? FACES.map((face) => faces[face]).join("") : "";
  const unsaidKey = unsaid ? JSON.stringify(unsaid) : "";
  const latest = useRef({
    size,
    scramble,
    slot,
    faces,
    marked,
    unsaid,
    unsaidKey,
    home,
  });
  latest.current = {
    size,
    scramble,
    slot,
    faces,
    marked,
    unsaid,
    unsaidKey,
    home,
  };
  const timing = useRef<{ stamps: number[]; cost: number[] }>({
    stamps: [],
    cost: [],
  });

  const begin = (step: TurnStep, start: number): Running | null => {
    const turn = angleOf(step.move, latest.current.size);
    if (!turn) return null;
    return {
      step,
      turn,
      from: step.forward ? 0 : turn.angle,
      to: step.forward ? turn.angle : 0,
      start,
      ms: turnMs(turn.angle, latest.current.slot, waiting.current.length),
    };
  };
  const angleAt = (run: Running, now: number) =>
    run.from + (run.to - run.from) * ease((now - run.start) / run.ms);

  const render = useRef((_now: number) => {});
  render.current = (now) => {
    frame.current = 0;
    const element = canvas.current;
    const target = renderer.current;
    if (!element || !target) return;
    const width = element.clientWidth;
    const height = element.clientHeight;
    if (width === 0 || height === 0) return;
    const began = TEST ? performance.now() : 0;
    palette.current ??= paletteOf(element);
    target.resize(width, height, Math.min(3, window.devicePixelRatio || 1));
    let busy = false;

    const back = homing.current;
    if (back) {
      const t = (now - back.start) / HOME_MS;
      if (t >= 1) {
        attitude.current = latest.current.home;
        homing.current = null;
      } else {
        attitude.current = slerp(back.from, latest.current.home, ease(t));
        busy = true;
      }
    }
    const run = coast.current;
    if (run) {
      const dt = Math.min(64, Math.max(0, now - run.at));
      const speed = Math.hypot(run.x, run.y);
      if (speed < COAST_STOP) coast.current = null;
      else {
        // The angle covered while the speed dies away over these ms.
        const keep = Math.exp(-dt / COAST_MS);
        const angle = speed * COAST_MS * (1 - keep);
        attitude.current = normalize(
          multiply(aboutAxis([run.y, run.x, 0], angle), attitude.current),
        );
        coast.current = { x: run.x * keep, y: run.y * keep, at: now };
        busy = true;
      }
    }

    // The turn under way; one that has ended hands its time over to the next.
    let turn: CubeTurn | undefined;
    let clock = now;
    for (;;) {
      const current = running.current;
      if (current) {
        if (clock - current.start < current.ms) {
          turn = { ...current.turn, angle: angleAt(current, clock) };
          break;
        }
        clock = Math.min(now, current.start + current.ms);
        running.current = null;
      }
      const next = waiting.current.shift();
      if (!next) break;
      running.current = begin(next, clock);
    }
    clock = now;
    if (turn) busy = true;
    const base = running.current?.step.base ?? logical.current?.moves ?? [];
    if (frozen.current) turn = frozen.current;

    const { size, scramble, faces: held, marked: followed } = latest.current;
    const key = `${size}|${scramble}|${base.join(" ")}|${held ? FACES.map((face) => held[face]).join("") : ""}|${followed?.join(" ") ?? ""}|${latest.current.unsaidKey}`;
    if (colours.current?.key !== key) {
      const state = cubeState(size, `${scramble} ${base.join(" ")}`);
      const letters = FACES.flatMap((face) => state[face]);
      colours.current = {
        key,
        facelets: held ? letters.map((letter) => held[letter]) : letters,
        quiet:
          size !== 3
            ? undefined
            : latest.current.unsaid
              ? unsaidMask(state, latest.current.unsaid)
              : followed?.length
                ? pieceMask(state, followed).map((on) => !on)
                : undefined,
      };
    }
    target.draw({
      size,
      facelets: colours.current.facelets,
      quiet: colours.current.quiet,
      unsaid: latest.current.unsaid !== undefined,
      palette: palette.current,
      rotation: toMatrix(attitude.current),
      turn,
    });
    if (TEST) {
      const log = timing.current;
      log.stamps.push(now);
      log.cost.push(performance.now() - began);
      if (log.stamps.length > 2000) {
        log.stamps.splice(0, 1000);
        log.cost.splice(0, 1000);
      }
    }
    if (busy && seen.current)
      frame.current = requestAnimationFrame(render.current);
  };
  const invalidate = useRef(() => {});
  invalidate.current = () => {
    if (frame.current === 0 && seen.current)
      frame.current = requestAnimationFrame(render.current);
  };

  // The renderer lives as long as its canvas.
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const made = plain ? cubePaint(element) : cubeGl(element);
    if (!made && !plain) {
      setPlain(true);
      return;
    }
    renderer.current = made;
    if (made) element.dataset.renderer = made.kind;
    render.current(performance.now());
    // A still copy of the screen is being taken (feel/still-copy.ts): its picture is read
    // from the canvas in this same task, the only one a WebGL canvas keeps it for.
    const again = () => {
      cancelAnimationFrame(frame.current);
      render.current(performance.now());
    };
    element.addEventListener(STILL, again);
    return () => {
      element.removeEventListener(STILL, again);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      renderer.current = null;
      made?.dispose();
    };
  }, [plain]);

  // The moves changed: one more or one fewer turns its layer; anything else is shown as
  // it is. A turn under way is finished first, or turned round when its move is undone.
  const key = `${size}|${scramble}`;
  const joined = moves.join(" ");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `joined` stands for the moves.
  useLayoutEffect(() => {
    const before = logical.current;
    logical.current = { key, moves };
    const now = performance.now();
    const step =
      before && before.key === key && seen.current && !reducedMotion()
        ? stepBetween(before.moves, moves)
        : null;
    const current = running.current;
    if (!step || !angleOf(step.move, size)) {
      waiting.current = [];
      running.current = null;
    } else if (
      current &&
      waiting.current.length === 0 &&
      reverses(current.step, step)
    ) {
      const from = angleAt(current, now);
      const to = step.forward ? current.turn.angle : 0;
      const whole = Math.abs(current.turn.angle) || 1;
      running.current = {
        step,
        turn: current.turn,
        from,
        to,
        start: now,
        ms: Math.max(
          40,
          (turnMs(current.turn.angle, slot) * Math.abs(to - from)) / whole,
        ),
      };
    } else {
      waiting.current.push(step);
      // Too many to watch: what is turning ends where it was going, the oldest are skipped.
      if (waiting.current.length > WAITING_MOST) {
        running.current = null;
        waiting.current.splice(0, waiting.current.length - WAITING_MOST);
      }
    }
    cancelAnimationFrame(frame.current);
    render.current(now);
  }, [key, joined]);

  // Another view to rest in: the cube turns to it, as it comes home from a drag.
  const homeKey = home.join(" ");
  const restsAt = useRef(homeKey);
  useEffect(() => {
    if (restsAt.current === homeKey) return;
    restsAt.current = homeKey;
    coast.current = null;
    if (reducedMotion()) attitude.current = latest.current.home;
    else homing.current = { from: attitude.current, start: performance.now() };
    invalidate.current();
  }, [homeKey]);

  // Another colour scheme or other pieces to follow: the same cube, drawn again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the keys stand for the props.
  useEffect(() => {
    invalidate.current();
  }, [markedKey, facesKey, unsaidKey]);

  // The box changed size, the theme its colours, or the picture came into sight: drawn
  // again. Out of sight nothing is drawn at all.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `plain` names the canvas.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const again = () => {
      palette.current = null;
      invalidate.current();
    };
    const sized = new ResizeObserver(() => {
      cancelAnimationFrame(frame.current);
      render.current(performance.now());
    });
    sized.observe(element);
    const themed = new MutationObserver(again);
    themed.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "style", "class"],
    });
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", again);
    let inView = true;
    const sight = () => {
      const now = inView && document.visibilityState !== "hidden";
      if (now === seen.current) return;
      seen.current = now;
      if (now) invalidate.current();
      else {
        cancelAnimationFrame(frame.current);
        frame.current = 0;
        // What was moving is where it was going when it is looked at again.
        waiting.current = [];
        running.current = null;
        coast.current = null;
      }
    };
    const watched = new IntersectionObserver((entries) => {
      inView = entries.at(-1)?.isIntersecting ?? true;
      sight();
    });
    watched.observe(element);
    document.addEventListener("visibilitychange", sight);
    return () => {
      sized.disconnect();
      themed.disconnect();
      watched.disconnect();
      scheme.removeEventListener("change", again);
      document.removeEventListener("visibilitychange", sight);
    };
  }, [plain]);

  // They come and go with the canvas itself, in the same step: taken away after the paint,
  // they answered for a cube that was no longer there.
  useLayoutEffect(() => {
    if (!TEST) return;
    const hooks = {
      kind: () => renderer.current?.kind,
      attitude: () => attitude.current,
      drawn: () => renderer.current?.drawn(),
      busy: () =>
        Boolean(
          running.current ||
            waiting.current.length ||
            coast.current ||
            homing.current,
        ),
      timing: () => timing.current,
      setView(yaw: number, pitch: number) {
        attitude.current = fromYawPitch(yaw, pitch);
        render.current(performance.now());
      },
      freeze(move: string, part: number) {
        const turn = move ? angleOf(move, latest.current.size) : null;
        frozen.current = turn ? { ...turn, angle: turn.angle * part } : null;
        render.current(performance.now());
      },
    };
    const global = window as unknown as { __cube3d?: typeof hooks };
    global.__cube3d = hooks;
    return () => {
      if (global.__cube3d === hooks) delete global.__cube3d;
    };
  }, []);

  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    at: number;
    /** Where and when it went down, and how far it has gone since. */
    downX: number;
    downY: number;
    downAt: number;
    moved: number;
    /** The finger's speed in px per ms, smoothed. */
    vx: number;
    vy: number;
  } | null>(null);
  const pressed = useRef<{ x: number; y: number; at: number } | null>(null);
  /** The px of finger travel that turn the cube one radian: its near side keeps up. */
  const reach = () => {
    const element = canvas.current;
    const side = element
      ? Math.min(element.clientWidth, element.clientHeight)
      : 300;
    return Math.max(40, side * 0.3);
  };
  return (
    <span
      data-part="cube-grip"
      draggable={false}
      data-locked={locked || undefined}
      onPointerDown={(down) => {
        if (locked || down.button !== 0 || drag.current) return;
        try {
          down.currentTarget.setPointerCapture(down.pointerId);
        } catch {
          // A pointer that is already gone cannot be held.
        }
        // A hand on the cube stops it at once.
        coast.current = null;
        homing.current = null;
        drag.current = {
          id: down.pointerId,
          x: down.clientX,
          y: down.clientY,
          at: down.timeStamp,
          downX: down.clientX,
          downY: down.clientY,
          downAt: down.timeStamp,
          moved: 0,
          vx: 0,
          vy: 0,
        };
      }}
      onPointerMove={(move) => {
        const from = drag.current;
        if (!from || from.id !== move.pointerId) return;
        const dx = move.clientX - from.x;
        const dy = move.clientY - from.y;
        if (dx === 0 && dy === 0) return;
        attitude.current = rolled(attitude.current, dx, dy, reach());
        const dt = Math.max(1, move.timeStamp - from.at);
        const blend = Math.min(1, dt / 40);
        drag.current = {
          ...from,
          x: move.clientX,
          y: move.clientY,
          at: move.timeStamp,
          moved: from.moved + Math.hypot(dx, dy),
          vx: from.vx + (dx / dt - from.vx) * blend,
          vy: from.vy + (dy / dt - from.vy) * blend,
        };
        invalidate.current();
      }}
      onPointerUp={(up) => {
        const from = drag.current;
        if (!from || from.id !== up.pointerId) return;
        drag.current = null;
        if (from.moved < PRESS_PX && up.timeStamp - from.downAt < 400) {
          const last = pressed.current;
          if (
            last &&
            up.timeStamp - last.at < DOUBLE_MS &&
            Math.hypot(up.clientX - last.x, up.clientY - last.y) < DOUBLE_PX
          ) {
            pressed.current = null;
            if (reducedMotion() || angleBetween(attitude.current, home) < 0.01)
              attitude.current = home;
            else
              homing.current = {
                from: attitude.current,
                start: performance.now(),
              };
            invalidate.current();
          } else
            pressed.current = {
              x: up.clientX,
              y: up.clientY,
              at: up.timeStamp,
            };
          return;
        }
        pressed.current = null;
        // A flick: the finger was still moving when it left.
        if (reducedMotion() || up.timeStamp - from.at > 70) return;
        const per = reach();
        let x = from.vx / per;
        let y = from.vy / per;
        const speed = Math.hypot(x, y);
        if (speed < COAST_LEAST) return;
        if (speed > COAST_MOST) {
          x *= COAST_MOST / speed;
          y *= COAST_MOST / speed;
        }
        coast.current = { x, y, at: performance.now() };
        invalidate.current();
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
    >
      <canvas
        key={plain ? "2d" : "webgl"}
        ref={canvas}
        data-part="cube-3d"
        data-locked={locked || undefined}
        role="img"
        aria-label={label}
        draggable={false}
      />
    </span>
  );
}
