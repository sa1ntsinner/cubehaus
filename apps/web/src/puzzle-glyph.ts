import type { EventId } from "@cubehaus/core";
import type { FaceLetter } from "@cubehaus/cube/holding";
import {
  about,
  area2,
  compose,
  crossV,
  dot,
  EDGE_ON,
  frame,
  horizontal,
  hull,
  meet,
  minus,
  mix,
  type Piece,
  plus,
  project,
  ring,
  type SolidFace,
  seenFaces,
  shadeOf,
  type Turn,
  times,
  triangleGrid,
  turnVec,
  unit,
  type Vec,
  VIEW,
  yaw,
} from "./puzzle-solid";

/**
 * The puzzle's own small picture on a session tile (DESIGN.md section 10, the grid): a
 * solved puzzle in the scramble picture's material, a dark core showing in thin seams
 * between bright tiles, drawn in a 100 × 100 box. Every puzzle is seen from the same
 * height and side as the cubes, a corner from above with the top, front and right, so the
 * set reads as one family: 2×2 to 7×7 differ by their grid; Skewb and Square-1 are cubes
 * cut their own way; Pyraminx, Megaminx and FTO are built as their solids and projected
 * the same way (puzzle-solid.ts); Clock stands up, turned a little from the viewer.
 * One-Handed, Blindfolded and Fewest Moves are their cube with the event's letters at
 * the foot; Multi-Blind is three cubes.
 */

type Point = readonly [number, number];
/** A sticker colour by its `--pz-*` name. */
export type GlyphColour =
  | "U"
  | "F"
  | "R"
  | "B"
  | "L"
  | "D"
  | "purple"
  | "cream"
  | "sky"
  | "lime"
  | "pink"
  | "grey";
export interface GlyphShape {
  d: string;
  /** A sticker's colour; none for the core. */
  colour?: GlyphColour;
  /**
   * How much less light the face takes, in steps of 3.5 % (puzzle-solid.ts `shadeOf`): a
   * cube's front 2, its right 4; none for a face in full light.
   */
  shade?: number;
  /** The rim of a body that has one to show (Clock's side): the core, a step lighter. */
  rim?: true;
}
export interface Glyph {
  shapes: GlyphShape[];
  /** The event's letters at the foot (`OH`, `BLD`, `FMC`). */
  mark?: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const add = ([a, b]: Point, [c, d]: Point): Point => [a + c, b + d];
const sub = ([a, b]: Point, [c, d]: Point): Point => [a - c, b - d];
const mul = ([a, b]: Point, k: number): Point => [a * k, b * k];
const len = ([a, b]: Point) => Math.hypot(a, b);

/** Where the lines p1–p2 and p3–p4 cross. */
function cross(p1: Point, p2: Point, p3: Point, p4: Point): Point {
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  const [x3, y3] = p3;
  const [x4, y4] = p4;
  const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
  return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
}

/** A convex polygon with each side moved `d` inward (its share of the seam). */
export function inset(points: readonly Point[], d: number): Point[] {
  const n = points.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = points[i] as Point;
    const [x2, y2] = points[(i + 1) % n] as Point;
    area += x1 * y2 - x2 * y1;
  }
  const sign = area > 0 ? 1 : -1;
  const lines = points.map((p, i) => {
    const q = points[(i + 1) % n] as Point;
    const [dx, dy] = sub(q, p);
    const l = Math.hypot(dx, dy) || 1;
    // Inward normal for the winding.
    const normal: Point = mul([-dy / l, dx / l], sign);
    return [add(p, mul(normal, d)), add(q, mul(normal, d))] as const;
  });
  return lines.map((line, i) => {
    const prev = lines[(i + n - 1) % n] as typeof line;
    return cross(prev[0], prev[1], line[0], line[1]);
  });
}

/** A closed path through the points with corners rounded by up to `r`. */
export function roundedPath(points: readonly Point[], r: number): string {
  const n = points.length;
  let d = "";
  points.forEach((p, i) => {
    const prev = points[(i + n - 1) % n] as Point;
    const next = points[(i + 1) % n] as Point;
    const toPrev = sub(prev, p);
    const toNext = sub(next, p);
    const k = Math.min(r, len(toPrev) / 2.2, len(toNext) / 2.2);
    const a = add(p, mul(toPrev, k / (len(toPrev) || 1)));
    const b = add(p, mul(toNext, k / (len(toNext) || 1)));
    d += `${i ? "L" : "M"}${r2(a[0])} ${r2(a[1])}Q${r2(p[0])} ${r2(p[1])} ${r2(b[0])} ${r2(b[1])}`;
  });
  return `${d}Z`;
}

/** A sticker: the piece's outline less its half of the seam, corners rounded. */
function sticker(
  outline: readonly Point[],
  colour: GlyphColour,
  seam: number,
  shade?: number,
): GlyphShape {
  const shape: GlyphShape = {
    d: roundedPath(inset(outline, seam / 2), seam * 0.9),
    colour,
  };
  if (shade) shape.shade = shade;
  return shape;
}

const core = (outline: readonly Point[], r: number): GlyphShape => ({
  d: roundedPath(outline, r),
});

/** A parallelogram face from `o` along `a` and `b`, cut into pieces by `cells`. */
function face(
  o: Point,
  a: Point,
  b: Point,
  cells: readonly (readonly Point[])[],
  colour: GlyphColour,
  seam: number,
  shade?: number,
): GlyphShape[] {
  const at = ([u, v]: Point) => add(o, add(mul(a, u), mul(b, v)));
  return cells.map((cell) => sticker(cell.map(at), colour, seam, shade));
}

function grid(n: number): Point[][] {
  const cells: Point[][] = [];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++)
      cells.push([
        [i / n, j / n],
        [(i + 1) / n, j / n],
        [(i + 1) / n, (j + 1) / n],
        [i / n, (j + 1) / n],
      ]);
  return cells;
}

const skewbCells: Point[][] = [
  [
    [0.5, 0],
    [1, 0.5],
    [0.5, 1],
    [0, 0.5],
  ],
  [
    [0, 0],
    [0.5, 0],
    [0, 0.5],
  ],
  [
    [1, 0],
    [1, 0.5],
    [0.5, 0],
  ],
  [
    [1, 1],
    [0.5, 1],
    [1, 0.5],
  ],
  [
    [0, 1],
    [0, 0.5],
    [0.5, 1],
  ],
];

/**
 * A cube's corner from above: the top, front and right faces as one hexagon around
 * (cx, cy) with corner radius `radius`, its faces cut by `cells` (a grid, or Skewb's).
 */
function isoCube(
  cx: number,
  cy: number,
  radius: number,
  cells: readonly (readonly Point[])[],
  pitch: number,
): GlyphShape[] {
  const c30 = Math.cos(Math.PI / 6);
  const top: Point = [cx, cy - radius];
  const upRight: Point = [cx + radius * c30, cy - radius / 2];
  const downRight: Point = [cx + radius * c30, cy + radius / 2];
  const bottom: Point = [cx, cy + radius];
  const downLeft: Point = [cx - radius * c30, cy + radius / 2];
  const upLeft: Point = [cx - radius * c30, cy - radius / 2];
  const centre: Point = [cx, cy];
  // A tenth of a sticker, at most 2.4: on 6×6 and 7×7 the seams stay hairlines (about
  // 0.8 px at the desktop size), so the grid reads as fine rather than as dark core.
  const seam = Math.max(0.8, Math.min(2.4, pitch * 0.1));
  return [
    core([top, upRight, downRight, bottom, downLeft, upLeft], radius * 0.12),
    // The top: from its far corner toward the right and the left.
    ...face(top, sub(upRight, top), sub(upLeft, top), cells, "U", seam),
    // The front (left) face: from the top's left corner along the edge and down.
    ...face(
      upLeft,
      sub(centre, upLeft),
      sub(downLeft, upLeft),
      cells,
      "F",
      seam,
      2,
    ),
    // The right face.
    ...face(
      centre,
      sub(upRight, centre),
      sub(bottom, centre),
      cells,
      "R",
      seam,
      4,
    ),
  ];
}

function cube(n: number, cx = 50, cy = 50, radius = 46): GlyphShape[] {
  return isoCube(cx, cy, radius, grid(n), radius / n);
}

/** The sticker colours a solid's faces take, by `--pz-*` name. */
type SolidColour = GlyphColour;

/** Fit a drawing's screen points into the tile: `size` across its longer side. */
interface Fit {
  cx: number;
  cy: number;
  /** The longest the drawing may be across or down, in the 100-unit box. */
  size: number;
}
export const TILE: Fit = { cx: 50, cy: 50, size: 92 };

function fitter(points: readonly Point[], { cx, cy, size }: Fit) {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const k = size / Math.max(x1 - x0, y1 - y0);
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  return {
    k,
    at: ([x, y]: Point): Point => [cx + (x - mx) * k, cy + (y - my) * k],
  };
}

/** The seam of a drawing: a tenth of a sticker's side, as the cubes have it. */
function seamFor(stickers: readonly (readonly Point[])[]): number {
  if (!stickers.length) return 1.5;
  const mean =
    stickers.reduce((sum, s) => sum + Math.abs(area2(s)) / 2, 0) /
    stickers.length;
  return Math.max(0.8, Math.min(2.4, Math.sqrt(mean) * 0.107));
}

/**
 * A convex solid drawn as the cubes are: the core is the outline of the faces in view,
 * each face turned to the viewer carries its stickers in its own light.
 */
export function drawSolid(
  faces: readonly SolidFace<SolidColour>[],
  fit: Fit = TILE,
): GlyphShape[] {
  const seen = seenFaces(faces);
  const outline = hull(seen.flatMap((face) => face.outline.map(project)));
  const { at } = fitter(outline, fit);
  const lit = seen.filter((face) => dot(unit(face.normal), VIEW) > EDGE_ON);
  const placed = lit.flatMap((face) =>
    face.pieces.map((piece) => ({
      points: piece.corners.map((c) => at(project(c))),
      colour: piece.colour,
      shade: shadeOf(face.normal),
    })),
  );
  const seam = seamFor(placed.map(({ points }) => points));
  return [
    core(outline.map(at), fit.size * 0.06),
    ...placed.map(({ points, colour, shade }) =>
      sticker(points, colour, seam, shade || undefined),
    ),
  ];
}

const solidFace = (
  outline: readonly Vec[],
  pieces: readonly Piece<SolidColour>[],
  normal?: Vec,
): SolidFace<SolidColour> => ({
  outline,
  pieces,
  // Every solid here stands round the origin, so a face's middle points outward.
  normal:
    normal ??
    unit(
      times(
        outline.reduce((sum, p) => plus(sum, p), [0, 0, 0] as Vec),
        1,
      ),
    ),
});

const turned = (
  faces: readonly SolidFace<SolidColour>[],
  m: Turn,
): SolidFace<SolidColour>[] =>
  faces.map((f) => ({
    outline: f.outline.map((p) => turnVec(m, p)),
    normal: turnVec(m, f.normal),
    pieces: f.pieces.map((piece) => ({
      ...piece,
      corners: piece.corners.map((p) => turnVec(m, p)),
    })),
  }));

/** Degrees round y from +z toward +x, 0 to 360. */
const azimuth = ([x, , z]: Vec) =>
  ((Math.atan2(x, z) * 180) / Math.PI + 360) % 360;

/**
 * Pyraminx: a regular tetrahedron on its yellow face, its tip up, each face cut into nine
 * triangles (three tips, three centres, three edges). Green front, red left, blue right
 * (DESIGN.md section 12); turned so the edge between green and blue faces the viewer, the
 * way the cubes show the edge between their front and right.
 */
export function pyraminxFaces(spin = 10): SolidFace<SolidColour>[] {
  const apex: Vec = [0, 1, 0];
  const rb = (2 * Math.SQRT2) / 3;
  const base = (deg: number): Vec => {
    const [x, , z] = horizontal(deg);
    return [x * rb, -1 / 3, z * rb];
  };
  const [b60, b180, b300] = [base(60), base(180), base(300)];
  const side = (a: Vec, b: Vec, colour: SolidColour) =>
    solidFace(
      [apex, a, b],
      triangleGrid(apex, a, b, 3).map((corners) => ({ corners, colour })),
    );
  const solid = [
    side(b300, b60, "F"),
    side(b60, b180, "B"),
    side(b180, b300, "R"),
    solidFace(
      [b60, b300, b180],
      triangleGrid(b60, b300, b180, 3).map((corners) => ({
        corners,
        colour: "D" as const,
      })),
    ),
  ];
  // The green-blue edge (toward 60°) to the viewer's 45°.
  return turned(solid, yaw(spin));
}

const PHI = (1 + Math.sqrt(5)) / 2;

/**
 * Megaminx: a regular dodecahedron, white on top, each face cut as the puzzle is: a
 * centre pentagon, five edges and five corners, the cuts parallel to the face's edges.
 * The standard scheme: round white green, red, blue, yellow, purple; under them cream
 * (between green and red), pink, lime, orange and light blue; grey at the bottom. Turned
 * so the corner of white, green and red faces the viewer, as a cube's corner does.
 */
export function megaminxFaces(depth = 0.42): SolidFace<SolidColour>[] {
  const ip = 1 / PHI;
  const vertices: Vec[] = [];
  for (const x of [-1, 1])
    for (const y of [-1, 1]) for (const z of [-1, 1]) vertices.push([x, y, z]);
  for (const a of [-1, 1])
    for (const b of [-1, 1])
      vertices.push(
        [0, a * ip, b * PHI],
        [a * ip, b * PHI, 0],
        [a * PHI, 0, b * ip],
      );
  const normals: Vec[] = [];
  for (const a of [-1, 1])
    for (const b of [-1, 1])
      normals.push([0, a * PHI, b], [a, 0, b * PHI], [a * PHI, b, 0]);
  // Up is the normal (0, φ, 1); its neighbour (1, 0, φ) turns toward the front at 9°, so
  // the shared corner of front and right stands at the viewer's 45°.
  const up = unit([0, PHI, 1]);
  const m = frame(up, unit([1, 0, PHI]), [0, 1, 0], horizontal(9));
  const around: [number, SolidColour][] = [
    [9, "F"],
    [81, "R"],
    [153, "B"],
    [225, "D"],
    [297, "purple"],
  ];
  const below: [number, SolidColour][] = [
    [45, "cream"],
    [117, "pink"],
    [189, "lime"],
    [261, "L"],
    [333, "sky"],
  ];
  const nearest = (list: [number, SolidColour][], az: number) =>
    (
      list.reduce((best, item) =>
        Math.abs(((item[0] - az + 540) % 360) - 180) <
        Math.abs(((best[0] - az + 540) % 360) - 180)
          ? item
          : best,
      ) as [number, SolidColour]
    )[1];
  return normals.map((n0) => {
    const n = unit(turnVec(m, unit(n0)));
    const top = Math.max(...vertices.map((v) => dot(v, unit(n0))));
    const own = vertices
      .filter((v) => dot(v, unit(n0)) > top - 1e-6)
      .map((v) => turnVec(m, v));
    const centre = times(
      own.reduce((s, p) => plus(s, p), [0, 0, 0] as Vec),
      1 / own.length,
    );
    // Order the five corners round the normal.
    const u = unit(minus(own[0] as Vec, centre));
    const w = crossV(n, u);
    const corners = [...own].sort((p, q) => {
      const a = Math.atan2(dot(minus(p, centre), w), dot(minus(p, centre), u));
      const b = Math.atan2(dot(minus(q, centre), w), dot(minus(q, centre), u));
      return a - b;
    });
    const colour: SolidColour =
      n[1] > 0.9
        ? "U"
        : n[1] < -0.9
          ? "grey"
          : nearest(n[1] > 0 ? around : below, azimuth(n));
    return solidFace(
      corners,
      megaminxPieces(corners, centre, depth, colour),
      n,
    );
  });
}

/** One Megaminx face's eleven stickers. */
export function megaminxPieces(
  corners: readonly Vec[],
  centre: Vec,
  depth: number,
  colour: SolidColour,
): Piece<SolidColour>[] {
  const c = (k: number) => corners[(k + 5) % 5] as Vec;
  const cut = (k: number) => {
    const inward = minus(centre, mix(c(k), c(k + 1), 0.5));
    return [
      plus(c(k), times(inward, depth)),
      plus(c(k + 1), times(inward, depth)),
    ] as const;
  };
  const onEdge = (k: number, by: number) => {
    const [p, q] = cut(by);
    return meet(c(k), c(k + 1), p, q);
  };
  const inner = (k: number) => {
    const [a, b] = cut(k - 1);
    const [p, q] = cut(k);
    return meet(a, b, p, q);
  };
  const pieces: Piece<SolidColour>[] = [
    { corners: [0, 1, 2, 3, 4].map(inner), colour },
  ];
  for (let k = 0; k < 5; k++) {
    pieces.push(
      { corners: [c(k), onEdge(k, k - 1), inner(k), onEdge(k - 1, k)], colour },
      {
        corners: [onEdge(k, k - 1), onEdge(k, k + 1), inner(k + 1), inner(k)],
        colour,
      },
    );
  }
  return pieces;
}

/**
 * Face Turning Octahedron: a regular octahedron standing on a corner, each face cut into
 * nine triangles. Its scheme as the scramble picture has it: white, purple, green and
 * red round one corner, blue, orange, grey and yellow round the other. That corner is up,
 * and the edge between green and red faces the viewer.
 */
export function ftoFaces(lean = -30): SolidFace<SolidColour>[] {
  const colours: [Vec, SolidColour][] = [
    [[1, 1, 1], "U"],
    [[-1, 1, 1], "purple"],
    [[1, -1, 1], "R"],
    [[1, 1, -1], "B"],
    [[-1, -1, 1], "F"],
    [[-1, 1, -1], "L"],
    [[1, -1, -1], "grey"],
    [[-1, -1, -1], "D"],
  ];
  const solid = colours.map(([[x, y, z], colour]) => {
    const a: Vec = [x, 0, 0];
    const b: Vec = [0, y, 0];
    const c: Vec = [0, 0, z];
    return solidFace(
      [a, b, c],
      triangleGrid(a, b, c, 3).map((corners) => ({ corners, colour })),
    );
  });
  // The corner +z up; the green-red edge (toward −y from it) to the viewer's 45°.
  const up = frame([0, 0, 1], [0, -1, 0], [0, 1, 0], horizontal(45));
  // Leaning toward the viewer about the level line across the view.
  return turned(solid, compose(about(horizontal(135), -lean), up));
}

/**
 * Square-1, solved: a cube in three layers. The top and bottom layers are eight wedges
 * each: a corner of 60° and an edge of 30° in turn, so each side shows a corner's side, an
 * edge's side and a corner's side; the thinner middle layer is two halves cut through the
 * middle along a line 15° off the right and left faces, so the right face's middle sticker
 * is cut where the cut comes out. White on top, as the cubes (held colours apply).
 */
export function square1Faces(middle = 0.2): SolidFace<SolidColour>[] {
  const t = Math.tan(Math.PI / 12);
  const faces: SolidFace<SolidColour>[] = [];
  // The top and bottom: wedges round the middle, (x, z) turned by quarters.
  const quarter = ([x, z]: Point): Point => [z, -x];
  const wedges: Point[][] = [];
  let edge: Point[] = [
    [0, 0],
    [-t, 1],
    [t, 1],
  ];
  let corner: Point[] = [
    [0, 0],
    [t, 1],
    [1, 1],
    [1, t],
  ];
  for (let k = 0; k < 4; k++) {
    wedges.push(edge, corner);
    edge = edge.map(quarter);
    corner = corner.map(quarter);
  }
  for (const [y, colour] of [
    [1, "U"],
    [-1, "D"],
  ] as const)
    faces.push(
      solidFace(
        [
          [-1, y, -1],
          [1, y, -1],
          [1, y, 1],
          [-1, y, 1],
        ],
        wedges.map((w) => ({
          corners: w.map(([x, z]): Vec => [x, y, z]),
          colour,
        })),
        [0, y, 0],
      ),
    );
  // The sides: `out` the face's direction, `along` across it (−1 to 1).
  const sides: [Vec, Vec, SolidColour, number | null][] = [
    [[0, 0, 1], [1, 0, 0], "F", null],
    [[1, 0, 0], [0, 0, -1], "R", -t],
    [[0, 0, -1], [-1, 0, 0], "B", null],
    [[-1, 0, 0], [0, 0, 1], "L", -t],
  ];
  for (const [out, along, colour, slice] of sides) {
    const at = (s: number, y: number): Vec =>
      plus(plus(out, times(along, s)), [0, y, 0]);
    const band = (y0: number, y1: number, cuts: readonly number[]) => {
      const marks = [-1, ...cuts, 1];
      return marks.slice(1).map((s1, i) => {
        const s0 = marks[i] as number;
        return {
          corners: [at(s0, y1), at(s1, y1), at(s1, y0), at(s0, y0)],
          colour,
        };
      });
    };
    faces.push(
      solidFace(
        [at(-1, 1), at(1, 1), at(1, -1), at(-1, -1)],
        [
          ...band(middle, 1, [-t, t]),
          ...band(-middle, middle, slice === null ? [] : [slice]),
          ...band(-1, -middle, [-t, t]),
        ],
        out,
      ),
    );
  }
  return faces;
}

/** A circle in space, as the outline of its projection: a closed path of four curves. */
function ellipse(at: (p: Point) => Point, centre: Vec, u: Vec, v: Vec): string {
  const c = at(project(centre));
  const pu = at(project(plus(centre, u)));
  const pv = at(project(plus(centre, v)));
  const a: Point = [pu[0] - c[0], pu[1] - c[1]];
  const b: Point = [pv[0] - c[0], pv[1] - c[1]];
  const kk = 0.5523;
  const pt = (s: number, t: number): Point => [
    c[0] + a[0] * s + b[0] * t,
    c[1] + a[1] * s + b[1] * t,
  ];
  const q = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ] as const;
  let d = `M${r2(pt(1, 0)[0])} ${r2(pt(1, 0)[1])}`;
  for (let i = 0; i < 4; i++) {
    const [s0, t0] = q[i] as readonly [number, number];
    const [s1, t1] = q[(i + 1) % 4] as readonly [number, number];
    const c1 = pt(s0 + kk * s1, t0 + kk * t1);
    const c2 = pt(s1 + kk * s0, t1 + kk * t0);
    const e = pt(s1, t1);
    d += `C${r2(c1[0])} ${r2(c1[1])} ${r2(c2[0])} ${r2(c2[1])} ${r2(e[0])} ${r2(e[1])}`;
  }
  return `${d}Z`;
}

/**
 * Clock: the round body standing up, its front with nine dials at twelve and the four
 * pins between them, seen from the cubes' height and turned `turn` degrees from facing
 * the viewer, so its rim shows above and at one side. White dials with dark hands in
 * front, as the scramble picture draws the front.
 */
export function clockDrawing(turn = 15, fit: Fit = TILE): GlyphShape[] {
  const n = horizontal(45 - turn);
  const thick = 0.3;
  const u = unit(crossV([0, 1, 0], n));
  const v: Vec = [0, 1, 0];
  const front = times(n, thick / 2);
  const back = times(n, -thick / 2);
  const rim = [...ring(front, u, v, 72), ...ring(back, u, v, 72)];
  const outline = hull(rim.map(project));
  const { at } = fitter(outline, fit);
  const shade = shadeOf(n);
  const onFace = (x: number, y: number): Vec =>
    plus(front, plus(times(u, x), times(v, y)));
  const shapes: GlyphShape[] = [
    { d: roundedPath(outline.map(at), 1.5), rim: true },
    core(
      ring(front, u, v, 72).map((p) => at(project(p))),
      0,
    ),
  ];
  const dial = 0.23;
  const step = 0.5;
  for (const y of [step, 0, -step])
    for (const x of [-step, 0, step]) {
      const c = onFace(x, y);
      shapes.push({
        d: ellipse(at, c, times(u, dial), times(v, dial)),
        colour: "U",
        ...(shade ? { shade } : {}),
      });
      const tip = at(project(onFace(x, y + dial * 0.78)));
      const l = at(project(onFace(x - 0.045, y)));
      const r = at(project(onFace(x + 0.045, y)));
      shapes.push({
        d: `M${r2(l[0])} ${r2(l[1])}L${r2(tip[0])} ${r2(tip[1])}L${r2(r[0])} ${r2(r[1])}Z${ellipse(at, c, times(u, 0.05), times(v, 0.05))}`,
      });
    }
  for (const y of [step / 2, -step / 2])
    for (const x of [-step / 2, step / 2])
      shapes.push({
        d: ellipse(at, onFace(x, y), times(u, 0.062), times(v, 0.062)),
        colour: "grey",
        ...(shade ? { shade } : {}),
      });
  return shapes;
}

/** The tile drawings of the puzzles that are not cubes; sizes even out how big each looks. */
export const solids = {
  pyram: () => drawSolid(pyraminxFaces(), { ...TILE, size: 92 }),
  minx: () => drawSolid(megaminxFaces(), { ...TILE, size: 86 }),
  fto: () => drawSolid(ftoFaces(), { ...TILE, size: 92 }),
  sq1: () => drawSolid(square1Faces()),
  clock: () => clockDrawing(15, { ...TILE, size: 86 }),
};

const cubeSize: Partial<Record<EventId, number>> = {
  "333": 3,
  "222": 2,
  "444": 4,
  "555": 5,
  "666": 6,
  "777": 7,
  "333oh": 3,
  "333bf": 3,
  "333fm": 3,
  "444bf": 4,
  "555bf": 5,
};

const marks: Partial<Record<EventId, string>> = {
  "333oh": "OH",
  "333bf": "BLD",
  "444bf": "BLD",
  "555bf": "BLD",
  "333fm": "FMC",
};

function draw(event: EventId, withMark: boolean): Glyph {
  const size = cubeSize[event];
  if (size !== undefined) {
    const mark = withMark ? marks[event] : undefined;
    // A mark takes the cube's lower right corner; the cube steps up and left a little.
    const shapes = mark ? cube(size, 44, 44, 41) : cube(size);
    return mark ? { shapes, mark } : { shapes };
  }
  switch (event) {
    case "333mbf":
      // Three cubes: two behind, one in front.
      return {
        shapes: [
          ...cube(3, 28, 32, 25),
          ...cube(3, 72, 32, 25),
          ...cube(3, 50, 66, 30),
        ],
      };
    case "pyram":
      return { shapes: solids.pyram() };
    case "skewb":
      return { shapes: isoCube(50, 50, 46, skewbCells, 23) };
    case "minx":
      return { shapes: solids.minx() };
    case "sq1":
      return { shapes: solids.sq1() };
    case "clock":
      return { shapes: solids.clock() };
    case "fto":
      return { shapes: solids.fto() };
    default:
      return { shapes: cube(3) };
  }
}

/** Puzzles held as a cube: their pictures take the colours the person holds. */
const heldAsCube = new Set<EventId>([
  ...(Object.keys(cubeSize) as EventId[]),
  "333mbf",
  "skewb",
  "sq1",
]);

/**
 * A sticker's colour as the person holds the puzzle while solving (Settings, colour on
 * top and in front; `holdingFaces`), the way the trainer draws its cases: a cube drawn
 * with white on top shows yellow there for someone who solves yellow on top. Puzzles not
 * held as a cube (Megaminx, Pyraminx, FTO, Clock) keep their own colours.
 */
export function heldColour(
  event: EventId,
  colour: GlyphColour,
  faces: Readonly<Record<FaceLetter, FaceLetter>>,
): GlyphColour {
  if (!heldAsCube.has(event) || !(colour in faces)) return colour;
  return faces[colour as FaceLetter];
}

const drawn = new Map<string, Glyph>();

/**
 * The tile picture of a puzzle, drawn once and kept. Without its mark (`OH`, `BLD`,
 * `FMC`) where the name under it already says it: the plain cube.
 */
export function puzzleGlyph(event: EventId, withMark = true): Glyph {
  const key = withMark ? event : `${event} bare`;
  let glyph = drawn.get(key);
  if (!glyph) {
    glyph = draw(event, withMark);
    drawn.set(key, glyph);
  }
  return glyph;
}
