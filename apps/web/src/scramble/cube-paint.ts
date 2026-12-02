/**
 * The cube in three dimensions, drawn on a canvas (DESIGN.md section 12a): the app's own
 * few hundred lines, no library. A cube is a convex body, so the faces turned toward the
 * eye are all there is to draw. A turning layer cuts it into slabs along the turn's axis;
 * each slab is convex too, and the planes between them stay where they are while one
 * turns, so drawing the slabs from the far one to the near one is exact: no depth
 * buffer, and nothing ever shows through.
 */
import { cubeFacelets, type Face } from "@cubehaus/cube";

type Vec = [number, number, number];
export interface CubeView {
  /** Radians round the vertical, then tilted toward the eye. */
  yaw: number;
  pitch: number;
}
/** Layers `low`…`high` along `axis` (toward R, U, F), turned `angle` radians about it. */
export interface CubeTurn {
  axis: 0 | 1 | 2;
  low: number;
  high: number;
  angle: number;
}
export interface CubePaint {
  size: number;
  /** A colour for each facelet, in the order of a state's faces (U L F R B D). */
  colours: readonly string[];
  body: string;
  view: CubeView;
  turn?: CubeTurn | undefined;
}

/** U, F and R in sight, as a cube is held. */
export const HOME_VIEW: CubeView = { yaw: -0.6, pitch: 0.52 };
const EYE = 7.2;
const NORMAL: Record<Face, Vec> = {
  U: [0, 1, 0],
  D: [0, -1, 0],
  R: [1, 0, 0],
  L: [-1, 0, 0],
  F: [0, 0, 1],
  B: [0, 0, -1],
};
const LIGHT: Vec = [-0.35, 0.8, 0.5];

interface Sticker {
  normal: Vec;
  /** Its four corners on the unit cube (-1…1), in order round it. */
  corners: [Vec, Vec, Vec, Vec];
  /** Its cubie's layer along each axis, from 0. */
  layer: Vec;
}
const geometry = new Map<number, Sticker[]>();

function stickers(size: number): Sticker[] {
  let made = geometry.get(size);
  if (made) return made;
  const cell = 2 / size;
  const inset = cell * 0.5 * 0.9;
  made = cubeFacelets(size).map(({ face, cubie }) => {
    const normal = NORMAL[face];
    const axis = normal.findIndex((part) => part !== 0);
    const centre = cubie.map((at) => -1 + (at - 0.5) * cell) as Vec;
    centre[axis] = normal[axis] as number;
    const [a, b] = [0, 1, 2].filter((each) => each !== axis) as [
      number,
      number,
    ];
    const corner = (da: number, db: number): Vec => {
      const point = centre.slice() as Vec;
      point[a] = (point[a] as number) + da * inset;
      point[b] = (point[b] as number) + db * inset;
      return point;
    };
    return {
      normal,
      corners: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)],
      layer: cubie.map((at) => at - 1) as Vec,
    };
  });
  geometry.set(size, made);
  return made;
}

function rotateAbout(point: Vec, axis: number, angle: number): Vec {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const [x, y, z] = point;
  if (axis === 0) return [x, y * cos - z * sin, y * sin + z * cos];
  if (axis === 1) return [x * cos + z * sin, y, -x * sin + z * cos];
  return [x * cos - y * sin, x * sin + y * cos, z];
}

/** Model space to the eye's: the cube turned by the view. */
function toEye(point: Vec, view: CubeView): Vec {
  return rotateAbout(rotateAbout(point, 1, view.yaw), 0, view.pitch);
}
/** The eye's place in the cube's own space. */
function eyeIn(view: CubeView): Vec {
  return rotateAbout(rotateAbout([0, 0, EYE], 0, -view.pitch), 1, -view.yaw);
}

/**
 * Draws the cube into a `width` × `height` box of the context (already scaled for the
 * screen's pixels), centred, as large as it can be at any angle.
 */
export function paintCube(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  paint: CubePaint,
): void {
  const { size, colours, body, view, turn } = paint;
  ctx.clearRect(0, 0, width, height);
  // A corner is √3 from the middle; nearer the eye it is drawn larger.
  const reach = Math.sqrt(3);
  const unit =
    ((Math.min(width, height) / 2) * 0.98) / ((reach * EYE) / (EYE - reach));
  const project = (point: Vec): [number, number] => {
    const [x, y, z] = toEye(point, view);
    const scale = (unit * EYE) / (EYE - z);
    return [width / 2 + x * scale, height / 2 - y * scale];
  };
  const eye = eyeIn(view);
  const all = stickers(size);
  const bound = (layer: number) => -1 + (2 * layer) / size;

  // The slabs along the turn's axis: the turning one, and what is left on either side.
  const axis = turn?.axis ?? 0;
  const slabs: { low: number; high: number; angle: number }[] = turn
    ? [
        { low: 0, high: turn.low - 1, angle: 0 },
        { low: turn.low, high: turn.high, angle: turn.angle },
        { low: turn.high + 1, high: size - 1, angle: 0 },
      ].filter((slab) => slab.high >= slab.low)
    : [{ low: 0, high: size - 1, angle: 0 }];
  const gap = (slab: { low: number; high: number }) => {
    const from = bound(slab.low);
    const to = bound(slab.high + 1);
    const at = eye[axis] as number;
    return at < from ? from - at : at > to ? at - to : 0;
  };
  slabs.sort((a, b) => gap(b) - gap(a));

  const quad = (corners: readonly Vec[], fill: string, round: number) => {
    const points = corners.map(project);
    ctx.beginPath();
    if (round <= 0) {
      for (const [index, [x, y]] of points.entries()) {
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    } else {
      const mid = (a: [number, number], b: [number, number]) =>
        [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
      const start = mid(
        points[3] as [number, number],
        points[0] as [number, number],
      );
      ctx.moveTo(start[0], start[1]);
      for (let index = 0; index < 4; index++) {
        const corner = points[index] as [number, number];
        const next = mid(corner, points[(index + 1) % 4] as [number, number]);
        ctx.arcTo(corner[0], corner[1], next[0], next[1], round);
      }
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };

  ctx.lineJoin = "round";
  for (const slab of slabs) {
    const spin = (point: Vec) =>
      slab.angle === 0 ? point : rotateAbout(point, axis, slab.angle);
    const from = bound(slab.low);
    const to = bound(slab.high + 1);
    // The slab's own six sides in the core's colour, then the stickers on them.
    for (const [face, normal] of Object.entries(NORMAL) as [Face, Vec][]) {
      const turned = spin(normal);
      const along = normal.findIndex((part) => part !== 0);
      const at: Vec = [0, 0, 0];
      at[along] =
        along === axis
          ? (normal[along] as number) > 0
            ? to
            : from
          : (normal[along] as number);
      const centre = spin(at);
      const facing =
        turned[0] * (eye[0] - centre[0]) +
        turned[1] * (eye[1] - centre[1]) +
        turned[2] * (eye[2] - centre[2]);
      if (facing <= 0) continue;
      const [a, b] = [0, 1, 2].filter((each) => each !== along) as [
        number,
        number,
      ];
      const span = (each: number): [number, number] =>
        each === axis ? [from, to] : [-1, 1];
      const [a0, a1] = span(a);
      const [b0, b1] = span(b);
      const corner = (va: number, vb: number): Vec => {
        const point = at.slice() as Vec;
        point[a] = va;
        point[b] = vb;
        return spin(point);
      };
      const side = [
        corner(a0, b0),
        corner(a1, b0),
        corner(a1, b1),
        corner(a0, b1),
      ];
      quad(side, body, 0);
      ctx.strokeStyle = body;
      ctx.lineWidth = Math.max(1, unit * 0.03);
      ctx.stroke();
      // A cut face has no stickers: it is the inside of the cube.
      const outside =
        along !== axis || (at[along] as number) === (normal[along] as number);
      if (!outside) continue;
      const lit =
        turned[0] * LIGHT[0] + turned[1] * LIGHT[1] + turned[2] * LIGHT[2];
      const shade = Math.max(0, Math.min(0.16, 0.1 - lit * 0.12));
      const radius = (unit * 2 * 0.16) / size;
      for (const [index, sticker] of all.entries()) {
        if (sticker.normal !== NORMAL[face]) continue;
        const layer = sticker.layer[axis] as number;
        if (layer < slab.low || layer > slab.high) continue;
        const corners = sticker.corners.map(spin);
        quad(corners, colours[index] ?? body, radius);
        if (shade > 0.005) {
          ctx.fillStyle = `rgb(0 0 0 / ${shade.toFixed(3)})`;
          ctx.fill();
        }
      }
    }
  }
}
