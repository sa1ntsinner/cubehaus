import { EVENTS } from "@cubehaus/core";
import { holdingFaces } from "@cubehaus/cube/holding";
import { expect, test } from "vitest";
import {
  ftoFaces,
  heldColour,
  megaminxFaces,
  puzzleGlyph,
  pyraminxFaces,
  square1Faces,
} from "./puzzle-glyph";
import { dot, type Vec } from "./puzzle-solid";

const numbers = (d: string) =>
  Array.from(d.matchAll(/-?\d+(?:\.\d+)?/g), ([n]) => Number(n));

test("every puzzle has a picture inside its 100 × 100 box", () => {
  for (const { id } of EVENTS) {
    const { shapes } = puzzleGlyph(id);
    expect(shapes.length, id).toBeGreaterThan(4);
    for (const { d } of shapes) {
      expect(d, id).not.toMatch(/NaN|Infinity/);
      // Clock's dials are drawn with relative arcs; their absolute starts stay inside.
      for (const n of numbers(d.replace(/a[^MLQZ]*/g, "")))
        expect(Math.abs(n - 50), `${id} ${n}`).toBeLessThanOrEqual(52);
    }
  }
});

test("a cube shows its grid on three faces: 2×2 to 7×7 differ by their stickers", () => {
  for (const [id, n] of [
    ["222", 2],
    ["333", 3],
    ["444", 4],
    ["555", 5],
    ["666", 6],
    ["777", 7],
  ] as const) {
    const stickers = puzzleGlyph(id).shapes.filter(({ colour }) => colour);
    expect(stickers.length, id).toBe(3 * n * n);
    expect(new Set(stickers.map(({ colour }) => colour))).toEqual(
      new Set(["U", "F", "R"]),
    );
  }
  // Multi-Blind is three cubes, a band over the middle row of each one's two sides.
  expect(
    puzzleGlyph("333mbf").shapes.filter(
      ({ colour }) => colour === "U" || colour === "F" || colour === "R",
    ).length,
  ).toBe(3 * 21);
});

test("the events of a cube say themselves by its stickers, never by a hand or a face", () => {
  const shapes = (id: Parameters<typeof puzzleGlyph>[0]) =>
    puzzleGlyph(id).shapes;
  const count = (id: Parameters<typeof puzzleGlyph>[0], colour: string) =>
    shapes(id).filter((shape) => shape.colour === colour).length;
  // One-Handed: a 3×3, its left layer covered on the top and the front.
  expect(count("333oh", "U")).toBe(6);
  expect(count("333oh", "F")).toBe(6);
  expect(count("333oh", "R")).toBe(9);
  expect(count("333oh", "mask")).toBe(2);
  // Fewest Moves: a 3×3 and a pencil, its eraser at the top.
  expect(count("333fm", "U")).toBe(9);
  expect(count("333fm", "pencil")).toBe(2);
  expect(count("333fm", "pink")).toBe(1);
  // The Blindfolded events: their own cube, its top whole, a band over the middle layers.
  for (const [id, n, cubes] of [
    ["333bf", 3, 1],
    ["444bf", 4, 1],
    ["555bf", 5, 1],
    ["333mbf", 3, 3],
  ] as const) {
    expect(count(id, "U"), id).toBe(n * n * cubes);
    expect(count(id, "F"), id).toBe(2 * n * cubes);
    expect(count(id, "mask"), id).toBe(2 * cubes);
  }
  // No letters: the picture says the event, the name under it says it again in words.
  expect(Object.keys(puzzleGlyph("333oh"))).toEqual(["shapes"]);
});

test("a big cube's seams stay hairlines, so 6×6 and 7×7 read as a fine grid, not as core", () => {
  // The seam is the space between two stickers' paths: compare a sticker's span with
  // the face's pitch. On 7×7 a sticker keeps more than 84 % of its pitch (with the old
  // 1.5-unit seams 6×6 kept 77 %).
  const width = (d: string) => {
    const xs = numbers(d).filter((_, i) => i % 2 === 0);
    return Math.max(...xs) - Math.min(...xs);
  };
  for (const id of ["666", "777"] as const) {
    const n = id === "666" ? 6 : 7;
    const top = puzzleGlyph(id).shapes.filter(({ colour }) => colour === "U");
    const pitch = (2 * 46 * Math.cos(Math.PI / 6)) / n;
    const sticker = width((top[0] as { d: string }).d);
    expect(sticker / pitch, id).toBeGreaterThan(0.84);
  }
});

test("the cubes' colours follow the holding: yellow on top, green in front, orange right", () => {
  const faces = holdingFaces("DF");
  expect(heldColour("333", "U", faces)).toBe("D");
  expect(heldColour("333", "F", faces)).toBe("F");
  expect(heldColour("333", "R", faces)).toBe("L");
  expect(heldColour("skewb", "U", faces)).toBe("D");
  expect(heldColour("sq1", "U", faces)).toBe("D");
  expect(heldColour("333mbf", "R", faces)).toBe("L");
  // As scrambled: white on top.
  expect(heldColour("444", "U", holdingFaces("UF"))).toBe("U");
  // Puzzles that are not held as a cube keep their own colours.
  expect(heldColour("minx", "U", faces)).toBe("U");
  expect(heldColour("pyram", "F", faces)).toBe("F");
  expect(heldColour("fto", "R", faces)).toBe("R");
  expect(heldColour("333", "purple", faces)).toBe("purple");
});

/** The corners a path passes (its M, L and Q end points and controls), as points. */
const points = (d: string): [number, number][] => {
  const ns = numbers(d);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < ns.length; i += 2)
    out.push([ns[i] as number, ns[i + 1] as number]);
  return out;
};
const area = (ps: [number, number][]) =>
  Math.abs(
    ps.reduce((s, [x, y], i) => {
      const [u, v] = ps[(i + 1) % ps.length] as [number, number];
      return s + x * v - u * y;
    }, 0) / 2,
  );

test("the solids have their real pieces: per face 9 on Pyraminx and FTO, 11 on Megaminx", () => {
  const pyr = pyraminxFaces();
  expect(pyr).toHaveLength(4);
  for (const face of pyr) expect(face.pieces).toHaveLength(9);
  // Three tips, three centres point the face's way, three edges point the other.
  const minx = megaminxFaces();
  expect(minx).toHaveLength(12);
  for (const face of minx) {
    expect(face.outline).toHaveLength(5);
    expect(face.pieces).toHaveLength(11);
    expect(face.pieces.filter((p) => p.corners.length === 5)).toHaveLength(1);
  }
  expect(new Set(minx.map((f) => f.pieces[0]?.colour)).size).toBe(12);
  const fto = ftoFaces();
  expect(fto).toHaveLength(8);
  for (const face of fto) expect(face.pieces).toHaveLength(9);
  expect(new Set(fto.map((f) => f.pieces[0]?.colour)).size).toBe(8);
  // Square-1: eight wedges on top and bottom, each side a corner, an edge and a corner
  // in its outer layers; the middle cut shows on the right and left faces only.
  const sq1 = square1Faces();
  expect(sq1).toHaveLength(6);
  const byColour = new Map(
    sq1.map((f) => [f.pieces[0]?.colour, f.pieces.length]),
  );
  expect(byColour).toEqual(
    new Map([
      ["U", 8],
      ["D", 8],
      ["F", 7],
      ["R", 8],
      ["B", 7],
      ["L", 8],
    ]),
  );
});

test("every face of a solid is flat and every piece lies on its face", () => {
  for (const faces of [
    pyraminxFaces(),
    megaminxFaces(),
    ftoFaces(),
    square1Faces(),
  ])
    for (const face of faces) {
      const n = face.normal;
      const level = dot(face.outline[0] as Vec, n);
      for (const p of [
        ...face.outline,
        ...face.pieces.flatMap((x) => x.corners),
      ])
        expect(dot(p, n)).toBeCloseTo(level, 9);
    }
});

test("the drawings show the faces turned to the viewer, in the colours of those faces", () => {
  const colours = (id: Parameters<typeof puzzleGlyph>[0]) =>
    new Set(
      puzzleGlyph(id)
        .shapes.map(({ colour }) => colour)
        .filter(Boolean),
    );
  const stickers = (id: Parameters<typeof puzzleGlyph>[0]) =>
    puzzleGlyph(id).shapes.filter(({ colour }) => colour);
  // Pyraminx: its green front and its blue right, nine each.
  expect(colours("pyram")).toEqual(new Set(["F", "B"]));
  expect(stickers("pyram")).toHaveLength(18);
  // Megaminx: green to the viewer, white over it, red and purple at its sides, cream
  // and light blue under it; 11 each.
  expect(colours("minx")).toEqual(
    new Set(["F", "U", "R", "purple", "cream", "sky"]),
  );
  expect(stickers("minx")).toHaveLength(66);
  // FTO: green and red in front, purple and white over them.
  expect(colours("fto")).toEqual(new Set(["U", "purple", "F", "R"]));
  expect(stickers("fto")).toHaveLength(36);
  // Square-1 and Skewb as a cube: top, front, right.
  expect(colours("sq1")).toEqual(new Set(["U", "F", "R"]));
  expect(stickers("sq1")).toHaveLength(8 + 7 + 8);
  expect(colours("skewb")).toEqual(new Set(["U", "F", "R"]));
  expect(stickers("skewb")).toHaveLength(15);
  // Clock: nine white dials, four pins (two up, two down); the rim and four wheels show.
  expect(stickers("clock").filter(({ colour }) => colour === "U")).toHaveLength(
    9,
  );
  expect(
    stickers("clock").filter(
      ({ colour }) => colour === "D" || colour === "grey",
    ),
  ).toHaveLength(4);
  expect(puzzleGlyph("clock").shapes.filter(({ rim }) => rim)).toHaveLength(5);
  // The faces take the light as the cube's do: the top in full light, the sides darker.
  expect(stickers("minx").some(({ shade }) => !shade)).toBe(true);
  expect(stickers("minx").some(({ shade }) => (shade ?? 0) >= 2)).toBe(true);
});

test("no picture has a sticker too small to see or a point outside its box", () => {
  for (const { id } of EVENTS) {
    for (const { d, colour, open } of puzzleGlyph(id).shapes) {
      for (const [x, y] of points(d)) {
        expect(x, id).toBeGreaterThanOrEqual(0);
        expect(x, id).toBeLessThanOrEqual(100);
        expect(y, id).toBeGreaterThanOrEqual(0);
        expect(y, id).toBeLessThanOrEqual(100);
      }
      // Seen at 32 px a sticker keeps at least about a pixel square of colour.
      // A pen line (a finger, the eyes' lashes) has its width instead of an area.
      if (colour && !open)
        expect(area(points(d)), `${id} ${d.slice(0, 30)}`).toBeGreaterThan(3);
    }
  }
});

test("the solids are as big in their box as the cubes, give or take", () => {
  const extent = (id: Parameters<typeof puzzleGlyph>[0]) => {
    const ps = puzzleGlyph(id).shapes.flatMap(({ d }) => points(d));
    const xs = ps.map(([x]) => x);
    const ys = ps.map(([, y]) => y);
    return Math.max(
      Math.max(...xs) - Math.min(...xs),
      Math.max(...ys) - Math.min(...ys),
    );
  };
  const cube = extent("333");
  for (const id of ["pyram", "minx", "fto", "sq1", "skewb", "clock"] as const)
    expect(Math.abs(extent(id) - cube), id).toBeLessThan(8);
});
