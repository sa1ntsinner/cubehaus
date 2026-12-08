/**
 * The puzzles' tile pictures as solids (DESIGN.md section 10, the grid): each puzzle is
 * built in three dimensions, true to the real one, and drawn with the projection the
 * cubes' pictures use (puzzle-glyph.ts `isoCube`): an isometric view of the front, right
 * and top, x to the right, y up, z toward the front. A face turned to the viewer is drawn
 * with its stickers, the faces behind are hidden (every solid here is convex, so the
 * visible faces never cover each other), and the dark core is the outline of the whole.
 * The light is the cubes': the top in full light, the front a step darker, the right two.
 */

export type Vec = readonly [number, number, number];
export type Point = readonly [number, number];

export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const plus = (a: Vec, b: Vec): Vec => [
  a[0] + b[0],
  a[1] + b[1],
  a[2] + b[2],
];
export const minus = (a: Vec, b: Vec): Vec => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
export const times = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
export const crossV = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const unit = (a: Vec): Vec => times(a, 1 / Math.hypot(...a));
export const mix = (a: Vec, b: Vec, t: number): Vec =>
  plus(a, times(minus(b, a), t));

/** Toward the viewer: the cube pictures show the corner where x, y and z are largest. */
export const VIEW: Vec = unit([1, 1, 1]);

const C30 = Math.cos(Math.PI / 6);

/**
 * The cubes' isometric projection: a unit of length along x, y or z is one screen unit
 * along its axis. The cube [-1, 1]³ becomes the hexagon `isoCube` draws with a radius of 2
 * round the origin: the near corner (1, 1, 1) at its centre, the far top corner above it.
 */
export function project([x, y, z]: Vec): Point {
  return [(x - z) * C30, -y + (x + z) / 2];
}

/**
 * The light, from above the viewer's left shoulder: lightness = 0.767 + 0.3 n·L gives the
 * cube's top 1, its front 0.93 and its right 0.86, the steps `isoCube` has always used.
 */
const LIGHT: Vec = [0.311, 0.778, 0.545];

/**
 * How much darker a face is, in steps of 3.5 % (grid.css `data-shade`): 0 for a face
 * turned up like the cube's top, 2 for one turned like its front, 4 like its right.
 */
export function shadeOf(normal: Vec): number {
  const light = 0.767 + 0.3 * dot(unit(normal), LIGHT);
  return Math.max(0, Math.min(8, Math.round((1 - light) / 0.035)));
}

/** A rotation as a 3 × 3 matrix by rows. */
export type Turn = readonly [Vec, Vec, Vec];
export const turnVec = (m: Turn, v: Vec): Vec => [
  dot(m[0], v),
  dot(m[1], v),
  dot(m[2], v),
];
export function compose(a: Turn, b: Turn): Turn {
  const col = (j: number): Vec => [
    b[0][j] as number,
    b[1][j] as number,
    b[2][j] as number,
  ];
  const row = (r: Vec): Vec => [dot(r, col(0)), dot(r, col(1)), dot(r, col(2))];
  return [row(a[0]), row(a[1]), row(a[2])];
}
/** A turn about y by `deg` degrees, from +z toward +x (seen from above, clockwise). */
export function yaw(deg: number): Turn {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    [c, 0, s],
    [0, 1, 0],
    [-s, 0, c],
  ];
}
/**
 * The turn that takes the unit vector `from` onto `to` and `fromSide` as near as it goes
 * onto `toSide` (both square to their first vector): a frame onto a frame.
 */
export function frame(from: Vec, fromSide: Vec, to: Vec, toSide: Vec): Turn {
  const basis = (a: Vec, b: Vec) => {
    const u = unit(a);
    const v = unit(minus(b, times(u, dot(b, u))));
    return [u, v, crossV(u, v)] as const;
  };
  const [a1, a2, a3] = basis(from, fromSide);
  const [b1, b2, b3] = basis(to, toSide);
  // M = B Aᵀ: each row of M is Σ b_k[i] a_k.
  const row = (i: 0 | 1 | 2): Vec =>
    plus(plus(times(a1, b1[i]), times(a2, b2[i])), times(a3, b3[i]));
  return [row(0), row(1), row(2)];
}

/** One sticker on a solid's face, its corners in space. */
export interface Piece<C extends string> {
  corners: readonly Vec[];
  colour: C;
}
/** A flat face of a solid: its outline (the core's), its outward normal and its stickers. */
export interface SolidFace<C extends string> {
  outline: readonly Vec[];
  normal: Vec;
  pieces: readonly Piece<C>[];
}

/** Below this a face is seen so nearly edge on that its stickers would be slivers. */
export const EDGE_ON = 0.1;

/**
 * The faces turned toward the viewer. Those seen nearer edge on than `EDGE_ON` still give
 * the core its outline; the drawing leaves their stickers out (a sliver under a pixel).
 */
export function seenFaces<C extends string>(faces: readonly SolidFace<C>[]) {
  return faces.filter((face) => dot(unit(face.normal), VIEW) > 1e-6);
}

/** The convex hull of points on the screen, clockwise there (y down), no point repeated. */
export function hull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const turn = (o: Point, a: Point, b: Point) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (
        out.length >= 2 &&
        turn(out[out.length - 2] as Point, out[out.length - 1] as Point, p) <=
          1e-9
      )
        out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** Twice the signed area of a screen polygon. */
export function area2(points: readonly Point[]): number {
  let sum = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length] as Point;
    sum += p[0] * q[1] - q[0] * p[1];
  });
  return sum;
}

/** Points of a regular polygon in the plane through `centre` spanned by `u` and `v`. */
export function ring(
  centre: Vec,
  u: Vec,
  v: Vec,
  n: number,
  startDeg = 0,
): Vec[] {
  return Array.from({ length: n }, (_, k) => {
    const a = ((startDeg + (360 / n) * k) * Math.PI) / 180;
    return plus(centre, plus(times(u, Math.cos(a)), times(v, Math.sin(a))));
  });
}

/** A triangle a, b, c cut into n rows of small triangles (n² pieces), as Pyraminx and FTO. */
export function triangleGrid(a: Vec, b: Vec, c: Vec, n: number): Vec[][] {
  const at = (i: number, j: number) =>
    plus(a, plus(times(minus(b, a), i / n), times(minus(c, a), j / n)));
  const cells: Vec[][] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n - i; j++) {
      cells.push([at(i, j), at(i + 1, j), at(i, j + 1)]);
      if (j < n - i - 1)
        cells.push([at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]);
    }
  return cells;
}

/** Where the lines p1–p2 and p3–p4 of one plane meet. */
export function meet(p1: Vec, p2: Vec, p3: Vec, p4: Vec): Vec {
  // Solve p1 + t (p2 − p1) = p3 + s (p4 − p3) by least squares on the plane's two axes.
  const d1 = minus(p2, p1);
  const d2 = minus(p4, p3);
  const r = minus(p3, p1);
  const a = dot(d1, d1);
  const b = dot(d1, d2);
  const c = dot(d2, d2);
  const d = dot(d1, r);
  const e = dot(d2, r);
  const t = (d * c - b * e) / (a * c - b * b);
  return plus(p1, times(d1, t));
}

/** A turn of `deg` degrees about the unit axis `k`, right-handed. */
export function about(k: Vec, deg: number): Turn {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const [x, y, z] = unit(k);
  const t = 1 - c;
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
}

/** A direction in the horizontal plane, `deg` degrees from +z toward +x. */
export function horizontal(deg: number): Vec {
  const a = (deg * Math.PI) / 180;
  return [Math.sin(a), 0, Math.cos(a)];
}
