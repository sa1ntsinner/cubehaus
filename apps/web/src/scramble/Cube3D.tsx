import { cubeState, cubeTurn } from "@cubehaus/cube";
import { useEffect, useLayoutEffect, useRef } from "react";
import { reducedMotion } from "../feel/spring";
import {
  type CubeTurn,
  type CubeView,
  HOME_VIEW,
  paintCube,
} from "./cube-paint";

const FACES = ["U", "L", "F", "R", "B", "D"] as const;
/** A quarter turn takes this long, a half turn a little longer: brisk, as hands turn. */
const QUARTER_MS = 150;
const HALF_MS = 200;

/** The angle a move turns its layers by, about the axis toward R, U or F. */
function angleOf(move: string, size: number): CubeTurn | null {
  const turn = cubeTurn(move, size);
  if (!turn) return null;
  const quarter = -Math.PI / 2;
  let angle = turn.quarters === 3 ? -quarter : turn.quarters * quarter;
  if (turn.quarters === 2) {
    // A half turn goes the way its face turns: R2 as R does, L2 as L, R2' back.
    const letter = (/[A-Za-z]/.exec(move)?.[0] ?? "").toUpperCase();
    const forward = "LDBME".includes(letter) !== move.endsWith("'");
    angle = forward ? Math.PI : -Math.PI;
  }
  return { axis: turn.axis, low: turn.low, high: turn.high, angle };
}

/**
 * The cube after a scramble and some moves, in three dimensions (DESIGN.md section 12a).
 * When the moves change by one, the layer turns to the new state; a longer jump is shown
 * at once. A turn under way gives way to the next change. A drag turns the whole cube to
 * look at it from another side, and a double press brings it back.
 */
export function Cube3D({
  size,
  scramble,
  moves,
  label,
}: {
  size: number;
  scramble: string;
  /** The moves made after the scramble, in the engine's notation. */
  moves: readonly string[];
  label: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<CubeView>({ ...HOME_VIEW });
  // What is on the canvas: a state, and the turn carrying it to the next.
  const shown = useRef<{ key: string; moves: readonly string[] } | null>(null);
  const turning = useRef<{
    base: readonly string[];
    turn: CubeTurn;
    from: number;
    to: number;
    start: number;
    ms: number;
  } | null>(null);
  const frame = useRef(0);
  const palette = useRef<{
    colours: Record<string, string>;
    body: string;
  } | null>(null);
  const latest = useRef({ size, scramble, moves });
  latest.current = { size, scramble, moves };

  const draw = useRef((_now?: number) => {});
  draw.current = (now) => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;
    const { size, scramble } = latest.current;
    const style = getComputedStyle(element);
    palette.current ??= {
      colours: Object.fromEntries(
        FACES.map((face) => [
          face,
          style.getPropertyValue(`--pz-${face}`).trim() || "#888",
        ]),
      ),
      body: style.getPropertyValue("--pz-body").trim() || "#111",
    };
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    const width = element.clientWidth;
    const height = element.clientHeight;
    if (width === 0 || height === 0) return;
    if (
      element.width !== Math.round(width * ratio) ||
      element.height !== Math.round(height * ratio)
    ) {
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    const run = turning.current;
    let turn: CubeTurn | undefined;
    let base = shown.current?.moves ?? [];
    if (run) {
      const t = Math.min(1, ((now ?? performance.now()) - run.start) / run.ms);
      // Out fast, in gently: a layer pushed and stopping on its click.
      const eased = 1 - (1 - t) ** 3;
      base = run.base;
      turn = { ...run.turn, angle: run.from + (run.to - run.from) * eased };
      if (t >= 1) {
        turning.current = null;
        turn = undefined;
        base = shown.current?.moves ?? [];
      }
    }
    const state = cubeState(size, `${scramble} ${base.join(" ")}`);
    const colours = FACES.flatMap((face) =>
      state[face].map((colour) => palette.current?.colours[colour] ?? "#888"),
    );
    paintCube(ctx, width, height, {
      size,
      colours,
      body: palette.current.body,
      view: view.current,
      turn,
    });
    if (turning.current) frame.current = requestAnimationFrame(draw.current);
  };

  // The moves changed: one more or one fewer turns its layer; anything else is shown
  // as it is. What was turning is finished at once.
  const key = `${size}|${scramble}`;
  const joined = moves.join(" ");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `joined` stands for the moves.
  useLayoutEffect(() => {
    cancelAnimationFrame(frame.current);
    const before = shown.current;
    turning.current = null;
    shown.current = { key, moves };
    if (before && before.key === key && !reducedMotion()) {
      const old = before.moves;
      const grew =
        moves.length === old.length + 1 &&
        old.every((move, index) => move === moves[index]);
      const shrank =
        old.length === moves.length + 1 &&
        moves.every((move, index) => move === old[index]);
      const move = grew ? moves.at(-1) : shrank ? old.at(-1) : undefined;
      const turn = move ? angleOf(move, size) : null;
      if (turn) {
        turning.current = {
          base: grew ? old : moves,
          turn,
          from: grew ? 0 : turn.angle,
          to: grew ? turn.angle : 0,
          start: performance.now(),
          ms: Math.abs(turn.angle) > 2 ? HALF_MS : QUARTER_MS,
        };
      }
    }
    draw.current();
    return () => cancelAnimationFrame(frame.current);
  }, [key, joined]);

  // The box changed size, or the theme its colours: drawn again.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const again = () => {
      palette.current = null;
      draw.current();
    };
    const sized = new ResizeObserver(() => draw.current());
    sized.observe(element);
    const themed = new MutationObserver(again);
    themed.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "style", "class"],
    });
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", again);
    return () => {
      sized.disconnect();
      themed.disconnect();
      scheme.removeEventListener("change", again);
    };
  }, []);

  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  return (
    <canvas
      ref={canvas}
      data-part="cube-3d"
      role="img"
      aria-label={label}
      onPointerDown={(down) => {
        if (down.button !== 0) return;
        down.currentTarget.setPointerCapture(down.pointerId);
        drag.current = { id: down.pointerId, x: down.clientX, y: down.clientY };
      }}
      onPointerMove={(move) => {
        const from = drag.current;
        if (!from || from.id !== move.pointerId) return;
        // The cube follows the hand: a finger's width turns it a little under a third.
        view.current = {
          yaw: view.current.yaw + (move.clientX - from.x) * 0.011,
          pitch: Math.max(
            -1.45,
            Math.min(
              1.45,
              view.current.pitch + (move.clientY - from.y) * 0.011,
            ),
          ),
        };
        drag.current = { id: from.id, x: move.clientX, y: move.clientY };
        if (!turning.current) draw.current();
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onDoubleClick={() => {
        view.current = { ...HOME_VIEW };
        draw.current();
      }}
    />
  );
}
