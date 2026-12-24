/**
 * The cube in three dimensions on WebGL (DESIGN.md section 12a): the app's own renderer,
 * no library. Every cubie is a real body with rounded edges, so a turning layer shows
 * its own sides and the cut it leaves, and the depth buffer decides what is in front:
 * nothing is sorted and nothing can show through. A sticker is drawn in the fragment
 * shader as a rounded tile on its cubie's face, so its edge is as sharp as the screen at
 * any size and any angle.
 */
import { cubeFacelets, type Face } from "@cubehaus/cube";
import { aboutCubeAxis, type Mat3 } from "./cube-math";
import type { CubeTurn } from "./cube-motion";

export type Rgb = readonly [number, number, number];
export interface CubePalette {
  /** Each face's colour, as CSS has it and as bytes. */
  faces: Record<Face, { css: string; rgb: Rgb }>;
  body: { css: string; rgb: Rgb };
  /** A sticker nothing is said of, as the flat pictures draw it. */
  grey: { css: string; rgb: Rgb };
}
export interface CubeScene {
  size: number;
  /** The colour of each facelet, in the order of a state's faces (U L F R B D). */
  facelets: readonly Face[];
  /**
   * Stickers that step back, so the others are followed by the eye (a tracked pair): each
   * is drawn most of the way to the body's colour. In the order of `facelets`.
   */
  quiet?: readonly boolean[] | undefined;
  /** The quiet stickers are grey: nothing is said of them at all. */
  unsaid?: boolean | undefined;
  palette: CubePalette;
  /** The cube's attitude: model space to the eye's. */
  rotation: Mat3;
  turn?: CubeTurn | undefined;
}
export interface CubeRenderer {
  kind: "webgl" | "2d";
  /** The picture's box in CSS px and the screen's pixels to one of them. */
  resize(width: number, height: number, ratio: number): void;
  draw(scene: CubeScene): void;
  /** The facelet colours last drawn, for the tests. */
  drawn(): string;
  dispose(): void;
}

/** How far a quiet sticker goes toward the body's colour. */
export const QUIET = 0.72;
export const quietRgb = (rgb: Rgb, body: Rgb): Rgb => [
  Math.round(rgb[0] + (body[0] - rgb[0]) * QUIET),
  Math.round(rgb[1] + (body[1] - rgb[1]) * QUIET),
  Math.round(rgb[2] + (body[2] - rgb[2]) * QUIET),
];

/** The eye's distance from the cube's middle; the cube reaches from -1 to 1. */
export const EYE = 7.2;
/** A corner is √3 from the middle; nearer the eye it is drawn larger. */
const REACH = Math.sqrt(3);
/** Half the picture's shorter side, in the cube's units at its middle. */
export const FIT = (REACH * EYE) / (EYE - REACH) / 0.98;

/** A cubie's edge radius and a sticker's half side and corner radius, in half cubies. */
const BEVEL = 0.15;
export const STICKER = 0.82;
export const STICKER_ROUND = 0.2;

const AXES: readonly [Face, Face][] = [
  ["R", "L"],
  ["U", "D"],
  ["F", "B"],
];

const VERTEX = `
attribute vec3 aPosition;
attribute vec3 aNormal;
attribute vec2 aTile;
attribute vec4 aColour;
attribute vec4 aLayer;
uniform mat3 uView;
uniform mat3 uSpin;
uniform vec3 uAxis;
uniform vec2 uLayers;
uniform vec4 uLens;
varying vec3 vNormal;
varying vec2 vTile;
varying vec4 vColour;
void main() {
  float layer = dot(aLayer.xyz, uAxis);
  vec3 position = aPosition;
  vec3 normal = aNormal;
  if (layer > uLayers.x - 0.5 && layer < uLayers.y + 0.5) {
    position = uSpin * position;
    normal = uSpin * normal;
  }
  vec3 seen = uView * position;
  float away = ${EYE.toFixed(1)} - seen.z;
  vNormal = uView * normal;
  vTile = aTile;
  vColour = aColour;
  gl_Position = vec4(seen.x * uLens.x, seen.y * uLens.y, uLens.z * away + uLens.w, away);
}`;

// One light from above the left shoulder and a little from everywhere: enough to tell
// the faces apart, never enough to change a colour's name.
const FRAGMENT = `
#extension GL_OES_standard_derivatives : enable
precision highp float;
uniform vec3 uBody;
varying vec3 vNormal;
varying vec2 vTile;
varying vec4 vColour;
const vec3 LIGHT = vec3(-0.3482, 0.7960, 0.4975);
const vec3 HALFWAY = vec3(-0.2012, 0.4600, 0.8648);
void main() {
  vec3 normal = normalize(vNormal);
  float lit = max(dot(normal, LIGHT), 0.0);
  vec2 q = abs(vTile) - vec2(${(STICKER - STICKER_ROUND).toFixed(3)});
  float edge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - ${STICKER_ROUND.toFixed(3)};
  float tile = vColour.a * clamp(0.5 - edge / max(fwidth(edge), 1e-5), 0.0, 1.0);
  float shine = pow(max(dot(normal, HALFWAY), 0.0), 24.0);
  vec3 body = uBody * (0.72 + 0.5 * lit) + vec3(0.11 * shine);
  vec3 sticker = vColour.rgb * (0.84 + 0.18 * lit);
  gl_FragColor = vec4(mix(body, sticker, tile), 1.0);
}`;

interface Mesh {
  size: number;
  count: number;
  shape: WebGLBuffer;
  colour: WebGLBuffer;
  index: WebGLBuffer;
  colours: Uint8Array;
  /** Where each facelet's vertices are: the first, and how many. */
  tiles: Uint32Array;
}

/** Floats to a vertex of the shape buffer: position, normal, place on the face. */
const SHAPE = 8;

function build(gl: WebGLRenderingContext, size: number): Mesh | null {
  const cell = 2 / size;
  const half = cell / 2;
  const round = half * BEVEL;
  // Fewer steps round an edge on the big cubes, whose cubies are a few pixels wide.
  const steps = size <= 3 ? 3 : size <= 5 ? 2 : 1;
  const rounded: number[] = [];
  for (let step = steps; step >= 0; step--)
    rounded.push(
      -(half - round) - round * Math.tan(((step / steps) * Math.PI) / 4),
    );
  for (let step = 0; step <= steps; step++)
    rounded.push(
      half - round + round * Math.tan(((step / steps) * Math.PI) / 4),
    );
  const plain = [-half, half];

  const facelet = new Map<string, number>();
  for (const [index, { face, cubie }] of cubeFacelets(size).entries())
    facelet.set(`${face}${cubie.join(",")}`, index);

  const shape: number[] = [];
  const colours: number[] = [];
  const layers: number[] = [];
  const indices: number[] = [];
  const tiles = new Uint32Array(6 * size * size * 2);
  const last = size - 1;
  const at = [0, 0, 0];
  for (at[0] = 0; at[0] <= last; at[0]++)
    for (at[1] = 0; at[1] <= last; at[1]++)
      for (at[2] = 0; at[2] <= last; at[2]++) {
        // A cubie inside the cube is seen only as the dark of a cut: a plain box.
        const inside = at.every((layer) => layer > 0 && layer < last);
        const grid = inside ? plain : rounded;
        const span = grid.length;
        for (let axis = 0; axis < 3; axis++)
          for (const sign of [1, -1]) {
            const b = (axis + 1) % 3;
            const c = (axis + 2) % 3;
            const outside = at[axis] === (sign > 0 ? last : 0);
            const first = shape.length / SHAPE;
            if (outside) {
              const face = (AXES[axis] as [Face, Face])[sign > 0 ? 0 : 1];
              const tile = facelet.get(
                `${face}${at.map((layer) => layer + 1).join(",")}`,
              );
              if (tile !== undefined) {
                tiles[tile * 2] = first;
                tiles[tile * 2 + 1] = span * span;
              }
            }
            for (const v of grid)
              for (const u of grid) {
                const point = [0, 0, 0];
                point[axis] = sign * half;
                point[b] = u;
                point[c] = v;
                const normal = [0, 0, 0];
                if (inside) normal[axis] = sign;
                else {
                  let length = 0;
                  for (let each = 0; each < 3; each++) {
                    const value = point[each] as number;
                    const held = Math.max(
                      -(half - round),
                      Math.min(half - round, value),
                    );
                    normal[each] = value - held;
                    point[each] = held;
                    length += (value - held) ** 2;
                  }
                  length = Math.sqrt(length);
                  for (let each = 0; each < 3; each++) {
                    normal[each] = (normal[each] as number) / length;
                    point[each] =
                      (point[each] as number) +
                      (normal[each] as number) * round;
                  }
                }
                for (let each = 0; each < 3; each++)
                  shape.push(
                    (point[each] as number) +
                      -1 +
                      ((at[each] as number) + 0.5) * cell,
                  );
                shape.push(normal[0] as number, normal[1] as number);
                shape.push(normal[2] as number, u / half, v / half);
                colours.push(0, 0, 0, outside ? 255 : 0);
                layers.push(at[0] as number, at[1] as number);
                layers.push(at[2] as number, 0);
              }
            for (let row = 0; row < span - 1; row++)
              for (let column = 0; column < span - 1; column++) {
                const a0 = first + row * span + column;
                const a1 = a0 + 1;
                const b0 = a0 + span;
                const b1 = b0 + 1;
                // Counter-clockwise as seen from outside the cubie.
                if (sign > 0) indices.push(a0, a1, b1, a0, b1, b0);
                else indices.push(a0, b1, a1, a0, b0, b1);
              }
          }
      }
  if (shape.length / SHAPE > 65535) return null;

  const made = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer()];
  const layer = gl.createBuffer();
  const [shapeBuffer, colourBuffer, indexBuffer] = made;
  if (!shapeBuffer || !colourBuffer || !indexBuffer || !layer) return null;
  gl.bindBuffer(gl.ARRAY_BUFFER, shapeBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shape), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, SHAPE * 4, 0);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, SHAPE * 4, 12);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, SHAPE * 4, 24);
  gl.bindBuffer(gl.ARRAY_BUFFER, layer);
  gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(layers), gl.STATIC_DRAW);
  gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, false, 0, 0);
  const bytes = new Uint8Array(colours);
  gl.bindBuffer(gl.ARRAY_BUFFER, colourBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW);
  gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(
    gl.ELEMENT_ARRAY_BUFFER,
    new Uint16Array(indices),
    gl.STATIC_DRAW,
  );
  return {
    size,
    count: indices.length,
    shape: shapeBuffer,
    colour: colourBuffer,
    index: indexBuffer,
    colours: bytes,
    tiles,
  };
}

function compile(gl: WebGLRenderingContext): WebGLProgram | null {
  const program = gl.createProgram();
  if (!program) return null;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    // The program keeps what it needs of it.
    gl.deleteShader(shader);
  }
  for (const [index, name] of [
    "aPosition",
    "aNormal",
    "aTile",
    "aColour",
    "aLayer",
  ].entries())
    gl.bindAttribLocation(program, index, name);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

const transposed = (m: Mat3) =>
  new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);

/**
 * A renderer on the canvas's WebGL context, or nothing when the browser gives none (the
 * caller then draws on a 2D canvas instead). The context is the canvas's for good, so a
 * canvas that got one is never handed to the 2D painter.
 */
export function cubeGl(canvas: HTMLCanvasElement): CubeRenderer | null {
  let gl: WebGLRenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: true,
      depth: true,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: "low-power",
    });
  } catch {
    gl = null;
  }
  if (!gl || gl.isContextLost()) return null;
  if (!gl.getExtension("OES_standard_derivatives")) return null;
  const context = gl;
  let program: WebGLProgram | null = null;
  let mesh: Mesh | null = null;
  let uniforms: Record<string, WebGLUniformLocation | null> = {};
  let facelets = "";
  let painted = "";
  let palette: CubePalette | null = null;
  let lost = false;
  let pending: CubeScene | null = null;

  const prepare = () => {
    program = compile(context);
    if (!program) return false;
    // biome-ignore lint/correctness/useHookAtTopLevel: WebGL's useProgram, not a React hook.
    context.useProgram(program);
    uniforms = Object.fromEntries(
      ["uView", "uSpin", "uAxis", "uLayers", "uLens", "uBody"].map((name) => [
        name,
        context.getUniformLocation(program as WebGLProgram, name),
      ]),
    );
    for (let index = 0; index < 5; index++)
      context.enableVertexAttribArray(index);
    context.enable(context.DEPTH_TEST);
    context.enable(context.CULL_FACE);
    context.clearColor(0, 0, 0, 0);
    return true;
  };
  if (!prepare()) return null;

  const release = () => {
    if (!mesh) return;
    context.deleteBuffer(mesh.shape);
    context.deleteBuffer(mesh.colour);
    context.deleteBuffer(mesh.index);
    mesh = null;
  };

  const draw = (scene: CubeScene) => {
    pending = scene;
    if (lost) return;
    if (!mesh || mesh.size !== scene.size) {
      release();
      mesh = build(context, scene.size);
      painted = "";
      if (!mesh) return;
    }
    const letters = scene.facelets.join("");
    const quiet = scene.quiet;
    const key = quiet
      ? `${letters}|${scene.unsaid ? "x" : ""}${quiet.map((q) => (q ? 1 : 0)).join("")}`
      : letters;
    if (key !== painted || palette !== scene.palette) {
      facelets = letters;
      painted = key;
      palette = scene.palette;
      const { colours, tiles } = mesh;
      const body = scene.palette.body.rgb;
      for (let tile = 0; tile < scene.facelets.length; tile++) {
        const own = scene.palette.faces[scene.facelets[tile] as Face].rgb;
        const rgb = !quiet?.[tile]
          ? own
          : scene.unsaid
            ? scene.palette.grey.rgb
            : quietRgb(own, body);
        const first = tiles[tile * 2] as number;
        const end = first + (tiles[tile * 2 + 1] as number);
        for (let vertex = first; vertex < end; vertex++) {
          colours[vertex * 4] = rgb[0];
          colours[vertex * 4 + 1] = rgb[1];
          colours[vertex * 4 + 2] = rgb[2];
        }
      }
      context.bindBuffer(context.ARRAY_BUFFER, mesh.colour);
      context.bufferSubData(context.ARRAY_BUFFER, 0, colours);
    }
    const width = context.drawingBufferWidth;
    const height = context.drawingBufferHeight;
    context.viewport(0, 0, width, height);
    context.clear(context.COLOR_BUFFER_BIT | context.DEPTH_BUFFER_BIT);
    const shorter = Math.min(width, height);
    const near = EYE - 2;
    const far = EYE + 2;
    context.uniform4f(
      uniforms.uLens ?? null,
      ((EYE / FIT) * shorter) / width,
      ((EYE / FIT) * shorter) / height,
      (far + near) / (far - near),
      (-2 * far * near) / (far - near),
    );
    context.uniformMatrix3fv(
      uniforms.uView ?? null,
      false,
      transposed(scene.rotation),
    );
    const turn = scene.turn;
    context.uniformMatrix3fv(
      uniforms.uSpin ?? null,
      false,
      transposed(aboutCubeAxis(turn?.axis ?? 0, turn?.angle ?? 0)),
    );
    context.uniform3f(
      uniforms.uAxis ?? null,
      turn?.axis === 0 ? 1 : 0,
      turn?.axis === 1 ? 1 : 0,
      turn?.axis === 2 ? 1 : 0,
    );
    // No turn: no layer is between these.
    context.uniform2f(
      uniforms.uLayers ?? null,
      turn ? turn.low : 99,
      turn ? turn.high : -99,
    );
    const body = scene.palette.body.rgb;
    context.uniform3f(
      uniforms.uBody ?? null,
      body[0] / 255,
      body[1] / 255,
      body[2] / 255,
    );
    context.drawElements(
      context.TRIANGLES,
      mesh.count,
      context.UNSIGNED_SHORT,
      0,
    );
  };

  // The system may take the context away (a tab long in the background, a GPU reset):
  // what was made in it is gone, and is made again when it comes back.
  const onLost = (event: Event) => {
    event.preventDefault();
    lost = true;
    mesh = null;
    program = null;
  };
  const onRestored = () => {
    lost = false;
    facelets = "";
    painted = "";
    if (prepare() && pending) draw(pending);
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);

  return {
    kind: "webgl",
    resize(width, height, ratio) {
      const w = Math.max(1, Math.round(width * ratio));
      const h = Math.max(1, Math.round(height * ratio));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
    },
    draw,
    drawn: () => facelets,
    dispose() {
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      if (!lost) {
        release();
        if (program) context.deleteProgram(program);
      }
      // Give the context back rather than wait for the canvas to be collected: a browser
      // allows only a few at a time. A canvas still in the page keeps its own, since it
      // can never be given another.
      setTimeout(() => {
        if (!canvas.isConnected)
          context.getExtension("WEBGL_lose_context")?.loseContext();
      }, 0);
    },
  };
}
