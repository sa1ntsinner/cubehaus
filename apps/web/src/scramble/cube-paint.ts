/**
 * The cube in three dimensions on a 2D canvas: what is drawn where WebGL is not to be had
 * (DESIGN.md section 12a). Plainer than the WebGL picture, and as correct. A cube is a
 * convex body, so the faces turned toward the eye are all there is to draw. A turning
 * layer cuts it into slabs along the turn's axis; each slab is convex too, and the planes
 * between them stay where they are while one turns, so drawing the slabs from the far one
 * to the near one is exact. A sticker's rounded outline is laid out on the cube's face
 * and then projected, so it stays a rounded tile however flat the face is seen.
 */
import { cubeFacelets, type Face } from "@cubehaus/cube";
import {
  type CubeRenderer,
  type CubeScene,
  EYE,
  FIT,
  quietRgb,
  STICKER,
  STICKER_ROUND,
} from "./cube-gl";
import { aboutCubeAxis, apply, applyInverse, type Mat3 } from "./cube-math";

type Vec = [number, number, number];

const NORMAL: Record<Face, Vec> = {
  U: [0, 1, 0],
  D: [0, -1, 0],
  R: [1, 0, 0],
  L: [-1, 0, 0],
  F: [0, 0, 1],
  B: [0, 0, -1],
};
const LIGHT: Vec = [-0.3482, 0.796, 0.4975];
/** Points round each corner of a sticker. */
const CORNER_STEPS = 5;

interface Sticker {
  face: Face;
  /** Its rounded outline on the cube's surface, in order round it. */
  outline: Vec[];
  /** Its cubie's layer along each axis, from 0. */
  layer: Vec;
}
const geometry = new Map<number, Sticker[]>();

function stickers(size: number): Sticker[] {
  let made = geometry.get(size);
  if (made) return made;
  const cell = 2 / size;
  const half = (cell / 2) * STICKER;
  const round = (cell / 2) * STICKER_ROUND;
  made = cubeFacelets(size).map(({ face, cubie }) => {
    const normal = NORMAL[face];
    const axis = normal.findIndex((part) => part !== 0);
    const centre = cubie.map((at) => -1 + (at - 0.5) * cell) as Vec;
    centre[axis] = normal[axis] as number;
    const a = (axis + 1) % 3;
    const b = (axis + 2) % 3;
    const outline: Vec[] = [];
    for (let corner = 0; corner < 4; corner++) {
      const sa = corner === 0 || corner === 3 ? 1 : -1;
      const sb = corner < 2 ? 1 : -1;
      for (let step = 0; step <= CORNER_STEPS; step++) {
        const angle =
          (corner * Math.PI) / 2 + ((step / CORNER_STEPS) * Math.PI) / 2;
        const point = centre.slice() as Vec;
        point[a] =
          (point[a] as number) + sa * (half - round) + round * Math.cos(angle);
        point[b] =
          (point[b] as number) + sb * (half - round) + round * Math.sin(angle);
        outline.push(point);
      }
    }
    return { face, outline, layer: cubie.map((at) => at - 1) as Vec };
  });
  geometry.set(size, made);
  return made;
}

/** Draws the scene into a `width` × `height` box of the context, centred. */
function paint(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scene: CubeScene,
): void {
  const { size, facelets, palette, rotation, turn, quiet, unsaid } = scene;
  ctx.clearRect(0, 0, width, height);
  const unit = Math.min(width, height) / 2 / FIT;
  const project = (point: Vec): [number, number] => {
    const [x, y, z] = apply(rotation, point);
    const scale = (unit * EYE) / (EYE - z);
    return [width / 2 + x * scale, height / 2 - y * scale];
  };
  const eye = applyInverse(rotation, [0, 0, EYE]);
  const all = stickers(size);
  const bound = (layer: number) => -1 + (2 * layer) / size;
  const body = palette.body.css;

  // The slabs along the turn's axis: the turning one, and what is left on either side.
  const axis = turn?.axis ?? 0;
  const slabs: { low: number; high: number; spin: Mat3 | null }[] = turn
    ? [
        { low: 0, high: turn.low - 1, spin: null },
        {
          low: turn.low,
          high: turn.high,
          spin: aboutCubeAxis(turn.axis, turn.angle),
        },
        { low: turn.high + 1, high: size - 1, spin: null },
      ].filter((slab) => slab.high >= slab.low)
    : [{ low: 0, high: size - 1, spin: null }];
  const gap = (slab: { low: number; high: number }) => {
    const from = bound(slab.low);
    const to = bound(slab.high + 1);
    const at = eye[axis] as number;
    return at < from ? from - at : at > to ? at - to : 0;
  };
  slabs.sort((a, b) => gap(b) - gap(a));

  const fill = (points: readonly Vec[], colour: string) => {
    ctx.beginPath();
    for (const [index, point] of points.entries()) {
      const [x, y] = project(point);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = colour;
    ctx.fill();
  };

  ctx.lineJoin = "round";
  for (const slab of slabs) {
    const spin = (point: Vec): Vec =>
      slab.spin ? apply(slab.spin, point) : point;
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
      const a = (along + 1) % 3;
      const b = (along + 2) % 3;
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
      fill(
        [corner(a0, b0), corner(a1, b0), corner(a1, b1), corner(a0, b1)],
        body,
      );
      // The same colour round it closes the hair between two sides.
      ctx.strokeStyle = body;
      ctx.lineWidth = Math.max(1, unit * 0.02);
      ctx.stroke();
      // A cut face has no stickers: it is the inside of the cube.
      const outside =
        along !== axis || (at[along] as number) === (normal[along] as number);
      if (!outside) continue;
      const seen = apply(rotation, turned);
      const lit = Math.max(
        0,
        seen[0] * LIGHT[0] + seen[1] * LIGHT[1] + seen[2] * LIGHT[2],
      );
      const shade = 0.16 - 0.16 * lit;
      for (const [index, sticker] of all.entries()) {
        if (sticker.face !== face) continue;
        const layer = sticker.layer[axis] as number;
        if (layer < slab.low || layer > slab.high) continue;
        const own = palette.faces[facelets[index] as Face];
        const colour = !own
          ? body
          : quiet?.[index]
            ? unsaid
              ? palette.grey.css
              : `rgb(${quietRgb(own.rgb, palette.body.rgb).join(" ")})`
            : own.css;
        fill(sticker.outline.map(spin), colour);
        if (shade > 0.005) {
          ctx.fillStyle = `rgb(0 0 0 / ${shade.toFixed(3)})`;
          ctx.fill();
        }
      }
    }
  }
}

/** The 2D painter on a canvas, or nothing when the canvas has no 2D context to give. */
export function cubePaint(canvas: HTMLCanvasElement): CubeRenderer | null {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  let box = { width: 0, height: 0, ratio: 1 };
  let facelets = "";
  return {
    kind: "2d",
    resize(width, height, ratio) {
      box = { width, height, ratio };
      const w = Math.max(1, Math.round(width * ratio));
      const h = Math.max(1, Math.round(height * ratio));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
    },
    draw(scene) {
      ctx.setTransform(box.ratio, 0, 0, box.ratio, 0, 0);
      paint(ctx, box.width, box.height, scene);
      facelets = scene.facelets.join("");
    },
    drawn: () => facelets,
    dispose() {},
  };
}
