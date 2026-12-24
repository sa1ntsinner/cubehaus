import type { TrainerCaseData } from "@cubehaus/algs/trainer";
import { pllArrows, slotMirrored, slotOf } from "@cubehaus/algs/trainer";
import { useContext } from "react";
import { ArrowLine } from "../scramble/TrainingDiagrams";
import {
  Held,
  isF2l,
  isTwo,
  Picture,
  stickersOf,
} from "../screens/case-picture";
import { plainSet, type TrainSet } from "../train-state";
import type { Know } from "./know";
import type { PartId } from "./parts";

/**
 * Pictures that say what is known (DESIGN.md section 14c, *Line and colour*): what a
 * person does not know yet is only its outline, what they learn or know is solid. One
 * drawing for a tile, for the case's own screen and for the parts of the solve.
 */
type Pt = readonly [number, number];
/** A sticker as the plane it lies in: where it starts, and its two sides. */
type Cell = { c: string; o: Pt; u: Pt; v: Pt };

/** A square with round corners laid into the sticker's plane, so they foreshorten too. */
function sticker({ o, u, v }: Cell, inset: number, round: number) {
  const at = (a: number, b: number) =>
    `${(o[0] + a * u[0] + b * v[0]).toFixed(3)} ${(o[1] + a * u[1] + b * v[1]).toFixed(3)}`;
  const across = Math.hypot(...u);
  const down = Math.hypot(...v);
  // A side's strip is thinner one way: its inset and corner stay as wide as a square's.
  const ia = across > 0.5 ? inset : inset / across;
  const ib = down > 0.5 ? inset : inset / down;
  const ra = Math.min(0.5 - ia, across > 0.5 ? round : round / across);
  const rb = Math.min(0.5 - ib, down > 0.5 ? round : round / down);
  const k = 0.4477;
  const [a0, a1, b0, b1] = [ia, 1 - ia, ib, 1 - ib];
  return (
    `M${at(a0 + ra, b0)}L${at(a1 - ra, b0)}C${at(a1 - ra * k, b0)} ${at(a1, b0 + rb * k)} ${at(a1, b0 + rb)}` +
    `L${at(a1, b1 - rb)}C${at(a1, b1 - rb * k)} ${at(a1 - ra * k, b1)} ${at(a1 - ra, b1)}` +
    `L${at(a0 + ra, b1)}C${at(a0 + ra * k, b1)} ${at(a0, b1 - rb * k)} ${at(a0, b1 - rb)}` +
    `L${at(a0, b0 + rb)}C${at(a0, b0 + rb * k)} ${at(a0 + ra * k, b0)} ${at(a0 + ra, b0)}Z`
  );
}

const COS = Math.cos(Math.PI / 6);
const iso = (x: number, y: number, z: number): Pt => [
  (x - z) * COS,
  (x + z) / 2 - y,
];
const X: Pt = [COS, 0.5];
const Z: Pt = [-COS, 0.5];
const DOWN: Pt = [0, 1];

/** The top from above with a strip of each side: 21 letters. */
function topCells(stickers: string, orientationOnly: boolean): Cell[] {
  const at = (i: number) => {
    const letter = stickers[i] ?? "U";
    return orientationOnly && letter !== "U" ? "x" : letter;
  };
  const box = (x: number, y: number, w: number, h: number, c: string) => ({
    c,
    o: [x, y] as Pt,
    u: [w, 0] as Pt,
    v: [0, h] as Pt,
  });
  const s = 0.38;
  return [
    ...Array.from({ length: 9 }, (_, i) =>
      box(1 + (i % 3), 1 + Math.floor(i / 3), 1, 1, at(i)),
    ),
    ...[0, 1, 2].flatMap((k) => [
      box(1 + k, 4, 1, s, at(9 + k)),
      box(4, 3 - k, s, 1, at(12 + k)),
      box(3 - k, 1 - s, 1, s, at(15 + k)),
      box(1 - s, 1 + k, s, 1, at(18 + k)),
    ]),
  ];
}

/** A block of the cube some rows high, seen from above its front right corner. */
function isoCells(
  top: string,
  rows: readonly { f: string; r: string }[],
): Cell[] {
  const h = rows.length;
  return [
    ...Array.from({ length: 9 }, (_, i) => ({
      c: top[i] ?? "x",
      o: iso(i % 3, h, Math.floor(i / 3)),
      u: X,
      v: Z,
    })),
    ...rows.flatMap((row, r) =>
      [0, 1, 2].flatMap((k) => [
        { c: row.f[k] ?? "x", o: iso(k, h - r, 3), u: X, v: DOWN },
        {
          c: row.r[k] ?? "x",
          o: iso(3, h - r, 3 - k),
          u: [-Z[0], -Z[1]] as Pt,
          v: DOWN,
        },
      ]),
    ),
  ];
}
/** The block's dark body: its outline with the corners taken off. */
function bodyPath(h: number) {
  const p = [
    iso(0, h, 0),
    iso(3, h, 0),
    iso(3, 0, 0),
    iso(3, 0, 3),
    iso(0, 0, 3),
    iso(0, h, 3),
  ];
  const r = 0.2;
  const path = p.map((q, i) => {
    const to = (e: Pt) => {
      const l = Math.hypot(e[0] - q[0], e[1] - q[1]);
      return `${(q[0] + ((e[0] - q[0]) * r) / l).toFixed(3)} ${(q[1] + ((e[1] - q[1]) * r) / l).toFixed(3)}`;
    };
    return `${i ? "L" : "M"}${to(p[(i + 5) % 6] as Pt)}Q${q[0].toFixed(3)} ${q[1].toFixed(3)} ${to(p[(i + 1) % 6] as Pt)}`;
  });
  return `${path.join("")}Z`;
}

/**
 * A sticker's line on the page (design/tokens.css): its colour, as dark as the theme asks.
 * `x` is a sticker nothing is said of, `.` the inside of a block that is not whole.
 */
const LINES: Record<string, string> = {
  U: "var(--pz-white-line)",
  F: "var(--pz-green-line)",
  R: "var(--pz-red-line)",
  B: "var(--pz-blue-line)",
  L: "var(--pz-orange-line)",
  D: "var(--pz-yellow-line)",
  x: "var(--pz-plain-line)",
  ".": "var(--pz-inside-line)",
};
const INSET = 0.045;
const ROUND = 0.13;
function Cells({
  cells,
  solid,
  body = false,
  line,
}: {
  cells: readonly Cell[];
  solid: (i: number) => boolean;
  /** Over the block's dark body, where a line keeps the sticker's own colour. */
  body?: boolean;
  line: number;
}) {
  const faces = useContext(Held);
  return cells.map((cell, i) => {
    const full = solid(i);
    const letter = faces?.[cell.c] ?? cell.c;
    const colour =
      cell.c === "x"
        ? "var(--pz-grey)"
        : cell.c === "."
          ? "var(--pz-inside)"
          : `var(--pz-${letter})`;
    return (
      <path
        // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
        key={i}
        d={sticker(
          cell,
          full ? INSET : INSET + line / 2,
          full ? ROUND : ROUND - line / 2,
        )}
        fill={
          full
            ? colour
            : !body && letter === "D"
              ? "var(--pz-yellow-wash)"
              : "none"
        }
        stroke={full ? "none" : body ? colour : (LINES[letter] ?? colour)}
        strokeWidth={full ? undefined : line}
        strokeOpacity={body && !full && cell.c === "x" ? 0.6 : undefined}
      />
    );
  });
}

const LINE = 0.07;
const FINE = 0.1;

/** Beside the cube's foot: the sticker under an edge that lies at the bottom's back. */
const behindCell = (c: string): Cell => ({
  c,
  o: iso(3.3, 0, 1.1),
  u: [0.8 * X[0], 0.8 * X[1]],
  v: [0.8 * Z[0], 0.8 * Z[1]],
});

/**
 * 27 letters (the top, the front, the right) as the cube from above that corner; a 28th is
 * a sticker out of sight that the case is told by (the second block).
 */
export function CubePicture({
  stickers,
  know = "known",
  mirrored = false,
  small = false,
}: {
  stickers: string;
  know?: Know;
  mirrored?: boolean;
  /** A tile: its outline is drawn heavier, to be seen at that size. */
  small?: boolean;
}) {
  const rows = [0, 1, 2].map((r) => ({
    f: stickers.slice(9 + r * 3, 12 + r * 3),
    r: stickers.slice(18 + r * 3, 21 + r * 3),
  }));
  const full = know !== "new";
  const behind = stickers[27] ? behindCell(stickers[27]) : null;
  return (
    <svg
      data-part="know-picture"
      data-know={know}
      data-shape="cube"
      data-mirrored={mirrored ? "" : undefined}
      viewBox="-2.66 -3.06 5.32 6.12"
      aria-hidden="true"
    >
      {full && <path d={bodyPath(3)} fill="var(--pz-body)" />}
      <Cells
        cells={isoCells(stickers.slice(0, 9), rows)}
        solid={() => full}
        line={small ? FINE : LINE}
      />
      {behind && (
        <g data-part="case-behind">
          {full && <path d={sticker(behind, 0, ROUND)} fill="var(--pz-body)" />}
          <Cells
            cells={[behind]}
            solid={() => full}
            line={small ? FINE : LINE}
          />
        </g>
      )}
    </svg>
  );
}

/** COLL: which edge stands where is not the case's, and a set-up may bring others. */
const cornersOnly = (stickers: string) =>
  [...stickers]
    .map((letter, i) => (i > 9 && i % 3 === 1 ? "x" : letter))
    .join("");

function TopPicture({
  stickers,
  know,
  orientationOnly,
  small,
  arrows,
}: {
  stickers: string;
  know: Know;
  orientationOnly: boolean;
  small: boolean;
  /** PLL: which piece goes where. */
  arrows: boolean;
}) {
  const full = know !== "new";
  return (
    <svg
      data-part="know-picture"
      data-know={know}
      data-shape="top"
      viewBox="0.5 0.5 4 4"
      aria-hidden="true"
    >
      {full && (
        <rect
          x="0.53"
          y="0.53"
          width="3.94"
          height="3.94"
          rx="0.26"
          fill="var(--pz-body)"
        />
      )}
      <Cells
        cells={topCells(stickers, orientationOnly)}
        solid={() => full}
        line={small ? FINE : LINE}
      />
      {arrows && full && (
        <g data-part="swap" fill="var(--pz-body)">
          {pllArrows(stickers).map((arrow) => (
            <ArrowLine
              key={`${arrow.piece}${arrow.from}${arrow.to}`}
              arrow={arrow}
            />
          ))}
        </g>
      )}
    </svg>
  );
}

/**
 * A case, drawn as far as it is known. The sets of other puzzles and of the last slot
 * keep the app's own diagrams, which step back while the case is new.
 */
export function KnowPicture({
  set,
  c,
  stickers = stickersOf(set, c),
  know,
  small = false,
  arrows = false,
}: {
  set: TrainSet;
  c: TrainerCaseData;
  stickers?: string | undefined;
  know: Know;
  small?: boolean;
  /** PLL: which piece goes where, on the case's own screen. */
  arrows?: boolean;
}) {
  if (isF2l(set) || set === "sb")
    return (
      <CubePicture
        stickers={stickers}
        know={know}
        mirrored={slotMirrored(slotOf(set) ?? "fr")}
        small={small}
      />
    );
  if (!isTwo(set) && stickers.length === 21 && !/^(four|five)-/.test(set))
    return (
      <TopPicture
        stickers={set === "coll" ? cornersOnly(stickers) : stickers}
        know={know}
        orientationOnly={plainSet(set) === "oll"}
        arrows={arrows && plainSet(set) === "pll"}
        small={small}
      />
    );
  return (
    <span data-part="know-diagram" data-know={know}>
      <Picture set={set} stickers={stickers} />
    </span>
  );
}

const BLOCKS: Record<
  PartId,
  { top: string; rows: readonly { f: string; r: string }[] }
> = {
  // The cross with its own side up, as it is looked at when it is made.
  cross: { top: "xDxDDDxDx", rows: [{ f: "xFx", r: "xLx" }] },
  f2l: {
    top: ".........",
    rows: [
      { f: "FFF", r: "RRR" },
      { f: "FFF", r: "RRR" },
    ],
  },
  oll: { top: "UUUUUUUUU", rows: [{ f: "xxx", r: "xxx" }] },
  pll: { top: "UUUUUUUUU", rows: [{ f: "FFF", r: "RRR" }] },
};

/**
 * A part of the solve as the layers of the cube it makes, coloured in from the ground up
 * as far as it is known.
 */
export function PartBlock({ part, share }: { part: PartId; share: number }) {
  const { top, rows } = BLOCKS[part];
  const h = rows.length;
  const cells = isoCells(top, rows);
  const foot = (c: Cell) => c.o[1] + c.u[1] + c.v[1];
  const order = cells
    .map((cell, i) => ({ cell, i }))
    .filter(({ cell }) => cell.c !== ".")
    .sort((a, b) => foot(b.cell) - foot(a.cell) || a.cell.o[0] - b.cell.o[0]);
  // Any of it shows as one sticker at least, and only all of it as the whole.
  const count =
    share <= 0
      ? 0
      : share >= 1
        ? order.length
        : Math.min(
            order.length - 1,
            Math.max(1, Math.round(share * order.length)),
          );
  const on = new Set(order.slice(0, count).map(({ i }) => i));
  if (count > 0)
    for (const [i, cell] of cells.entries()) if (cell.c === ".") on.add(i);
  const box = [-2.66, -h - 0.06, 5.32, 3 + h + 0.12] as const;
  return (
    <svg
      data-part="part-block"
      data-block={part}
      data-filled={count === 0 ? "none" : share >= 1 ? "all" : "some"}
      viewBox={box.join(" ")}
      style={{ aspectRatio: `${box[2]} / ${box[3]}` }}
      aria-hidden="true"
    >
      {count > 0 && <path d={bodyPath(h)} fill="var(--pz-body)" />}
      <Cells
        cells={cells}
        solid={(i) => on.has(i)}
        body={count > 0}
        line={0.06}
      />
    </svg>
  );
}
