import type { Arrow } from "@cubehaus/algs";
import "../design/case-diagram.css";

/** The line of a hollow sticker, in stickers. */
const LINE = 0.065;

/** The top of the cube with its side stickers, as a cuber draws a last-layer case. */
export function CaseDiagram({
  stickers,
  orientationOnly,
  edgesOnTop = false,
  faces,
  arrows,
  marks,
  dimOthers = true,
  held,
}: {
  /**
   * One-handed: the side of the cube that lies in the hand. Its layer is under the fingers,
   * so its stickers are drawn hollow, in their own colours; the free side is solid.
   */
  held?: "left" | "right" | undefined;
  /** The same differing sticker indices on both sides of a comparison. */
  marks?: ReadonlySet<number> | undefined;
  /** The reference case keeps all its colours. */
  dimOthers?: boolean;
  /** PLL: which top piece goes where (`pllArrows`), drawn on the top face. */
  arrows?: readonly Arrow[] | undefined;
  stickers: string;
  /** The colour of each face as the person holds the cube (`holdingFaces`). */
  faces?: Record<string, string> | undefined;
  orientationOnly: boolean;
  /** COLL: the edges' side stickers say nothing (only that they are oriented): grey. */
  edgesOnTop?: boolean;
}) {
  // stickers: U 0–8 row by row from the back left, then the top rows of F, R, B, L as
  // each is seen from outside. Seen from above, B runs right to left, R and L top down.
  // `x` is a sticker that says nothing (a last-slot case's last layer), drawn grey.
  const at = (index: number) =>
    (edgesOnTop && [10, 13, 16, 19].includes(index)) || stickers[index] === "x"
      ? "grey"
      : (stickers[index] ?? "U");
  const paint = (face: string) => `var(--pz-${faces?.[face] ?? face})`;
  const fill = (colour: string) =>
    colour === "grey"
      ? "var(--pz-grey)"
      : orientationOnly
        ? colour === "U"
          ? paint("U")
          : "var(--pz-grey)"
        : paint(colour);
  const cells: {
    x: number;
    y: number;
    w: number;
    h: number;
    c: string;
    i: number;
  }[] = [];
  for (let i = 0; i < 9; i++)
    cells.push({
      x: 1 + (i % 3),
      y: 1 + Math.floor(i / 3),
      w: 1,
      h: 1,
      c: at(i),
      i,
    });
  const strip = 0.38;
  for (let k = 0; k < 3; k++) {
    cells.push({ x: 1 + k, y: 4, w: 1, h: strip, c: at(9 + k), i: 9 + k }); // F
    cells.push({ x: 4, y: 3 - k, w: strip, h: 1, c: at(12 + k), i: 12 + k }); // R
    cells.push({
      x: 3 - k,
      y: 1 - strip,
      w: 1,
      h: strip,
      c: at(15 + k),
      i: 15 + k,
    }); // B
    cells.push({
      x: 1 - strip,
      y: 1 + k,
      w: strip,
      h: 1,
      c: at(18 + k),
      i: 18 + k,
    }); // L
  }
  const quiet = (i: number, colour: string) =>
    dimOthers && marks && !marks.has(i)
      ? `color-mix(in srgb, ${colour}, var(--pz-body) 72%)`
      : colour;
  const gap = 0.07;
  return (
    <svg
      data-part="case-diagram"
      viewBox={`${1 - strip - gap} ${1 - strip - gap} ${3 + 2 * (strip + gap)} ${3 + 2 * (strip + gap)}`}
      aria-hidden="true"
    >
      {cells.map((cell) => {
        const colour = quiet(cell.i, fill(cell.c));
        const hollow =
          held === "left" ? cell.x < 2 : held === "right" && cell.x >= 3;
        // The line lies inside the sticker's own edge, so hollow and solid ones align.
        const inset = hollow ? (gap + LINE) / 2 : gap / 2;
        return (
          <rect
            key={`${cell.x},${cell.y}`}
            x={cell.x + inset}
            y={cell.y + inset}
            width={cell.w - 2 * inset}
            height={cell.h - 2 * inset}
            rx={hollow ? 0.12 - LINE / 2 : 0.12}
            fill={hollow ? "none" : colour}
            stroke={hollow ? colour : undefined}
            strokeWidth={hollow ? LINE : undefined}
            data-marked={marks?.has(cell.i) || undefined}
          />
        );
      })}
      {arrows && arrows.length > 0 && (
        <g data-part="case-arrows" fill="var(--pz-body)">
          {arrows.map((arrow) => (
            <ArrowLine key={`${arrow.from}-${arrow.to}`} arrow={arrow} />
          ))}
        </g>
      )}
    </svg>
  );
}

/**
 * A 2×2 case as a cuber draws one: the top's four stickers with the side stickers round
 * them. `stickers` is 12 letters (two.ts): U row by row from the back left, then the top
 * row of F, R, B and L as each is seen from outside. Seen from above, B runs right to
 * left, R and L top down. For OLL only the top's colour is drawn.
 *
 * With 20 letters (the bottom row of F, R, B and L after them: PBL and the bottom swaps,
 * where both layers matter) each side is drawn whole, as a 2 × 2 face folded out from
 * the top, its top layer's row next to the top and its bottom layer's row beyond, every
 * sticker as large as the top's and a wider gap between faces than inside one (2026-12-15:
 * two thin rings of strips, and in the list four loose faces, read poorly; a bar is now
 * two like squares side by side on a face, where the eye looks for it on the cube).
 */
export function TwoDiagram({
  stickers,
  faces,
  orientationOnly = false,
  arrow,
}: {
  stickers: string;
  faces?: Record<string, string> | undefined;
  orientationOnly?: boolean;
  /** Anti-CLL: two top corners across that change places (`acrossArrow`). */
  arrow?: Arrow | null | undefined;
}) {
  const paint = (face: string) => `var(--pz-${faces?.[face] ?? face})`;
  const fill = (letter: string) =>
    orientationOnly
      ? letter === "U"
        ? paint("U")
        : "var(--pz-grey)"
      : paint(letter);
  const at = (index: number) => stickers[index] ?? "U";
  const cells: { x: number; y: number; w: number; h: number; c: string }[] = [];
  for (let i = 0; i < 4; i++)
    cells.push({
      x: 1 + (i % 2),
      y: 1 + Math.floor(i / 2),
      w: 1,
      h: 1,
      c: at(i),
    });
  const whole = stickers.length >= 20;
  const gap = 0.08;
  // One ring of strips round the top, or two rows of whole stickers on each side.
  const strip = whole ? 1 : 0.42;
  const apart = whole ? 0.34 : 0;
  const rings = whole ? 2 : 1;
  for (let ring = 0; ring < rings; ring++) {
    const out = apart + ring * strip;
    const base = 4 + ring * 8;
    for (let k = 0; k < 2; k++) {
      cells.push({ x: 1 + k, y: 3 + out, w: 1, h: strip, c: at(base + k) }); // F
      cells.push({ x: 3 + out, y: 2 - k, w: strip, h: 1, c: at(base + 2 + k) }); // R
      cells.push({
        x: 2 - k,
        y: 1 - strip - out,
        w: 1,
        h: strip,
        c: at(base + 4 + k),
      }); // B
      cells.push({
        x: 1 - strip - out,
        y: 1 + k,
        w: strip,
        h: 1,
        c: at(base + 6 + k),
      }); // L
    }
  }
  // The body shows round the outermost stickers.
  const edge = whole ? apart + 2 * strip + 0.18 : strip + gap;
  return (
    <svg
      data-part="case-diagram"
      data-shape={whole ? "two-net" : "two"}
      viewBox={`${1 - edge} ${1 - edge} ${2 + 2 * edge} ${2 + 2 * edge}`}
      aria-hidden="true"
    >
      {cells.map((cell) => (
        <rect
          key={`${cell.x},${cell.y}`}
          x={cell.x + gap / 2}
          y={cell.y + gap / 2}
          width={cell.w - gap}
          height={cell.h - gap}
          rx={whole ? 0.14 : 0.12}
          data-letter={cell.c}
          fill={fill(cell.c)}
        />
      ))}
      {arrow && (
        // The arrow is laid out on a 3×3's top: the same face, two thirds the size.
        <g
          data-part="case-arrows"
          fill="var(--pz-body)"
          transform="translate(1 1) scale(0.6667) translate(-1 -1)"
        >
          <ArrowLine arrow={arrow} weight={3} />
        </g>
      )}
    </svg>
  );
}

/**
 * The top of a 4×4 or 5×5 with the top row of each side round it, as CaseDiagram draws a
 * 3×3's. `stickers` is `size * size` letters of U row by row from the back left, then the
 * top rows of F, R, B and L as each is seen from outside (big-picture.ts); `x` is a
 * sticker that says nothing, drawn grey.
 */
export function TopDiagram({
  stickers,
  faces,
  size,
}: {
  stickers: string;
  faces?: Record<string, string> | undefined;
  size: number;
}) {
  const fill = (letter: string | undefined) =>
    !letter || letter === "x"
      ? "var(--pz-grey)"
      : `var(--pz-${faces?.[letter] ?? letter})`;
  const cells: { x: number; y: number; w: number; h: number; c: string }[] = [];
  const at = (index: number) => stickers[index] ?? "x";
  for (let i = 0; i < size * size; i++)
    cells.push({
      x: 1 + (i % size),
      y: 1 + Math.floor(i / size),
      w: 1,
      h: 1,
      c: at(i),
    });
  const strip = 0.42;
  const sides = size * size;
  for (let k = 0; k < size; k++) {
    cells.push({ x: 1 + k, y: 1 + size, w: 1, h: strip, c: at(sides + k) }); // F
    cells.push({
      x: 1 + size,
      y: size - k,
      w: strip,
      h: 1,
      c: at(sides + size + k),
    }); // R
    cells.push({
      x: size - k,
      y: 1 - strip,
      w: 1,
      h: strip,
      c: at(sides + 2 * size + k),
    }); // B
    cells.push({
      x: 1 - strip,
      y: 1 + k,
      w: strip,
      h: 1,
      c: at(sides + 3 * size + k),
    }); // L
  }
  const gap = 0.09;
  const edge = strip + gap;
  return (
    <svg
      data-part="case-diagram"
      data-shape="top"
      data-size={size}
      viewBox={`${1 - edge} ${1 - edge} ${size + 2 * edge} ${size + 2 * edge}`}
      aria-hidden="true"
    >
      {cells.map((cell) => (
        <rect
          key={`${cell.x},${cell.y}`}
          x={cell.x + gap / 2}
          y={cell.y + gap / 2}
          width={cell.w - gap}
          height={cell.h - gap}
          rx={0.14}
          data-letter={cell.c}
          fill={fill(cell.c)}
        />
      ))}
    </svg>
  );
}

/**
 * An F2L case: the cube's top, front and right faces seen from above the front right
 * corner, each sticker a parallelogram. `stickers` is 27 letters (f2l-state.ts): U row by
 * row from the back left, then F and R row by row from the top left as each is seen from
 * outside; `x` is a last-layer sticker that says nothing, drawn grey.
 *
 * A bigger cube is drawn the same way (`size` 4 or 5, three faces of `size * size`
 * letters): the last two centres stand on the top and the front, as the cube is held for
 * them, and a face left out of the letters is grey.
 *
 * A 28th letter is the bottom's sticker at the back, which nothing of this view shows
 * (the second block's last pair with its edge there): it lies beside the cube, under the
 * corner it is behind.
 */
export function SlotDiagram({
  stickers,
  faces,
  mirrored = false,
  size = 3,
}: {
  stickers: string;
  faces?: Record<string, string> | undefined;
  /** The front left slot: drawn in the mirror, seen from above the front left corner. */
  mirrored?: boolean;
  size?: number;
}) {
  // x to the right, y up, z towards the front; the cube spans 0–3 on each, whatever its
  // size, so every cube is drawn as large.
  const cos = Math.cos(Math.PI / 6);
  const project = (x: number, y: number, z: number) =>
    [(x - z) * cos, (x + z) / 2 - y] as const;
  type Corner = readonly [number, number, number];
  const cells: { at: number; corners: Corner[] }[] = [];
  const u = 3 / size;
  for (let i = 0; i < size * size; i++) {
    const r = Math.floor(i / size) * u;
    const c = (i % size) * u;
    cells.push({
      at: i,
      corners: [
        [c, 3, r],
        [c + u, 3, r],
        [c + u, 3, r + u],
        [c, 3, r + u],
      ],
    });
    cells.push({
      at: size * size + i,
      corners: [
        [c, 3 - r, 3],
        [c + u, 3 - r, 3],
        [c + u, 3 - u - r, 3],
        [c, 3 - u - r, 3],
      ],
    });
    cells.push({
      at: 2 * size * size + i,
      corners: [
        [3, 3 - r, 3 - c],
        [3, 3 - r, 3 - u - c],
        [3, 3 - u - r, 3 - u - c],
        [3, 3 - u - r, 3 - c],
      ],
    });
  }
  // A big cube's seams stay a hairline: its stickers are smaller.
  const inset = size > 3 ? 0.84 : 0.86;
  const points = (corners: Corner[]) => {
    const flat = corners.map(([x, y, z]) => project(x, y, z));
    const cx = flat.reduce((s, [px]) => s + px, 0) / 4;
    const cy = flat.reduce((s, [, py]) => s + py, 0) / 4;
    return flat
      .map(
        ([px, py]) =>
          `${(cx + (px - cx) * inset).toFixed(3)},${(cy + (py - cy) * inset).toFixed(3)}`,
      )
      .join(" ");
  };
  const fill = (letter: string) =>
    letter === "x" || !letter
      ? "var(--pz-grey)"
      : `var(--pz-${faces?.[letter] ?? letter})`;
  // Corners of the drawing: the top's back and the faces' bottom points.
  const [left] = project(0, 3, 3);
  const [right] = project(3, 3, 0);
  const [, top] = project(0, 3, 0);
  const [, bottom] = project(3, 0, 3);
  const pad = 0.1;
  const behind = size === 3 ? stickers[27] : undefined;
  const floor: Corner[] = [
    [3.3, 0, 1.1],
    [4.1, 0, 1.1],
    [4.1, 0, 1.9],
    [3.3, 0, 1.9],
  ];
  return (
    <svg
      data-part="case-diagram"
      data-shape="slot"
      data-size={size > 3 ? size : undefined}
      data-mirrored={mirrored ? "" : undefined}
      viewBox={`${left - pad} ${top - pad} ${right - left + 2 * pad} ${bottom - top + 2 * pad}`}
      aria-hidden="true"
    >
      <g
        transform={
          mirrored ? `translate(${left + right} 0) scale(-1 1)` : undefined
        }
      >
        <polygon
          points={(
            [
              [0, 3, 0],
              [3, 3, 0],
              [3, 0, 0],
              [3, 0, 3],
              [0, 0, 3],
              [0, 3, 3],
            ] as const
          )
            .map(([x, y, z]) => project(x, y, z).join(","))
            .join(" ")}
          fill="var(--pz-body)"
          stroke="var(--pz-body)"
          strokeWidth={0.16}
          strokeLinejoin="round"
        />
        {cells.map((cell) => {
          const colour = fill(stickers[cell.at] as string);
          return (
            <polygon
              key={cell.at}
              points={points(cell.corners)}
              fill={colour}
              stroke={colour}
              strokeWidth={size > 3 ? 0.3 / size : 0.1}
              strokeLinejoin="round"
            />
          );
        })}
        {behind && (
          <g data-part="case-behind">
            <polygon
              points={floor
                .map(([x, y, z]) => project(x, y, z).join(","))
                .join(" ")}
              fill="var(--pz-body)"
              stroke="var(--pz-body)"
              strokeWidth={0.16}
              strokeLinejoin="round"
            />
            <polygon
              points={points(floor)}
              fill={fill(behind)}
              stroke={fill(behind)}
              strokeWidth={0.1}
              strokeLinejoin="round"
            />
          </g>
        )}
      </g>
    </svg>
  );
}

/** The centre of a top place, 0–8 row by row from the back left. */
const centre = (place: number) => ({
  x: 1.5 + (place % 3),
  y: 1.5 + Math.floor(place / 3),
});

/**
 * One arrow between two top places: a hairline with a small solid head, kept clear of the
 * stickers' centres at both ends. An arrow between two neighbouring corners runs close to
 * their side of the face, so it never crosses an edge piece's own arrow.
 */
/** `weight` thickens it where the top is a small part of the drawing (a 2×2's both layers). */
export function ArrowLine({
  arrow,
  weight = 1,
}: {
  arrow: Arrow;
  weight?: number;
}) {
  let a = centre(arrow.from);
  let b = centre(arrow.to);
  if (arrow.piece === "corner" && (a.x === b.x || a.y === b.y)) {
    const out = 0.3;
    if (a.x === b.x) {
      const dx = a.x < 2.5 ? -out : out;
      a = { ...a, x: a.x + dx };
      b = { ...b, x: b.x + dx };
    } else {
      const dy = a.y < 2.5 ? -out : out;
      a = { ...a, y: a.y + dy };
      b = { ...b, y: b.y + dy };
    }
  }
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  const inset = 0.2;
  const head = 0.24 * weight;
  const wing = 0.11 * weight;
  const tip = { x: b.x - ux * inset, y: b.y - uy * inset };
  const tail = { x: a.x + ux * inset, y: a.y + uy * inset };
  const headAt = (p: { x: number; y: number }, sx: number, sy: number) => {
    const bx = p.x - sx * head;
    const by = p.y - sy * head;
    return `${p.x},${p.y} ${bx - sy * wing},${by + sx * wing} ${bx + sy * wing},${by - sx * wing}`;
  };
  const start = arrow.both
    ? { x: tail.x + ux * head * 0.9, y: tail.y + uy * head * 0.9 }
    : tail;
  const end = { x: tip.x - ux * head * 0.9, y: tip.y - uy * head * 0.9 };
  return (
    <g>
      <line
        x1={start.x}
        y1={start.y}
        x2={end.x}
        y2={end.y}
        stroke="var(--pz-body)"
        strokeWidth={0.065 * weight}
        strokeLinecap={weight > 1 ? "butt" : "round"}
      />
      <polygon points={headAt(tip, ux, uy)} />
      {arrow.both && <polygon points={headAt(tail, -ux, -uy)} />}
    </g>
  );
}
