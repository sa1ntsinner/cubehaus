/**
 * How the person holds the cube while solving: the colour on top and the colour in
 * front, named by the faces the colours have when scrambling (WCA: white on top, green
 * in front). So `U` is white, `D` yellow, `F` green, `B` blue, `R` red, `L` orange, and
 * a holding is two letters, top then front: `UF` is the scrambling orientation, `DF`
 * yellow on top with green in front.
 *
 * Official scrambles are applied in the scrambling orientation. A drill that means the
 * faces as the person holds them (a last-layer case on their top) is written for the cube
 * as held while solving, and its picture is drawn with `holdingFaces`. `renameTurns`
 * turns such a scramble into the scrambling orientation's letters.
 */
export type FaceLetter = "U" | "D" | "F" | "B" | "R" | "L";

const VECTOR: Record<FaceLetter, readonly [number, number, number]> = {
  U: [0, 1, 0],
  D: [0, -1, 0],
  F: [0, 0, 1],
  B: [0, 0, -1],
  R: [1, 0, 0],
  L: [-1, 0, 0],
};
const LETTERS = Object.keys(VECTOR) as FaceLetter[];
const OPPOSITE: Record<FaceLetter, FaceLetter> = {
  U: "D",
  D: "U",
  F: "B",
  B: "F",
  R: "L",
  L: "R",
};

export const DEFAULT_HOLDING = "DF";

/** The colours that can be in front with `top` on top, in the order F, R, B, L of a turn. */
export function frontsFor(top: FaceLetter): FaceLetter[] {
  const ring: FaceLetter[] = ["F", "R", "B", "L", "U", "D"];
  return ring.filter((f) => f !== top && f !== OPPOSITE[top]);
}

/** All 24 holdings. */
export const HOLDINGS: readonly string[] = LETTERS.flatMap((top) =>
  frontsFor(top).map((front) => `${top}${front}`),
);

export function isHolding(value: unknown): value is string {
  return typeof value === "string" && HOLDINGS.includes(value);
}

const letterOf = (v: readonly number[]): FaceLetter =>
  LETTERS.find((l) => VECTOR[l].every((x, i) => x === v[i])) as FaceLetter;

/**
 * For each face as held (U is the top while solving), the face it is when scrambling,
 * which is also its colour's name.
 */
export function holdingFaces(holding: string): Record<FaceLetter, FaceLetter> {
  const h = isHolding(holding) ? holding : DEFAULT_HOLDING;
  const top = h[0] as FaceLetter;
  const front = h[1] as FaceLetter;
  const [a, b, c] = VECTOR[top];
  const [d, e, f] = VECTOR[front];
  const right = letterOf([b * f - c * e, c * d - a * f, a * e - b * d]);
  return {
    U: top,
    D: OPPOSITE[top],
    F: front,
    B: OPPOSITE[front],
    R: right,
    L: OPPOSITE[right],
  };
}

/** The face each whole-cube turn follows, and the turn that follows each face. */
const AXIS: Record<string, FaceLetter> = { x: "R", y: "U", z: "F" };
const TURN_OF: Record<FaceLetter, string> = {
  R: "x",
  L: "x'",
  U: "y",
  D: "y'",
  F: "z",
  B: "z'",
};

const SLICE: Record<string, FaceLetter> = { M: "L", E: "D", S: "F" };
const SLICE_OF: Record<FaceLetter, string> = {
  L: "M",
  R: "M'",
  D: "E",
  U: "E'",
  F: "S",
  B: "S'",
};

/**
 * The turns renamed face by face (`R` becomes the face held on the right). A rotation
 * keeps every turn's direction, so only the letter changes; wide turns keep their `w` or
 * their small letter, and a big cube's turns their layer (`2R`, `3Rw`). A whole-cube turn
 * is renamed by the face it follows: x goes with R, so where R becomes L it is x the other
 * way. A slice likewise: M goes with L, E with D and S with F.
 */
export function renameTurns(
  turns: string,
  faces: Record<FaceLetter, FaceLetter>,
): string {
  return turns
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((turn) => {
      const centre = /^([xyzMES])(2?)('?)$/.exec(turn);
      if (centre) {
        const [, axis = "", twice, back] = centre;
        const slice = SLICE[axis];
        const named = slice
          ? SLICE_OF[faces[slice]]
          : TURN_OF[faces[AXIS[axis] as FaceLetter]];
        const turned = named.endsWith("'");
        const letter = named[0] as string;
        if (twice) return `${letter}2`;
        return `${letter}${turned !== Boolean(back) ? "'" : ""}`;
      }
      const [, layer = "", face = "", rest = ""] =
        /^(\d*)(.)(.*)$/.exec(turn) ?? [];
      const upper = face.toUpperCase();
      if (!(upper in faces)) throw new Error(`Cannot rename ${turn}`);
      const named = faces[upper as FaceLetter];
      return `${layer}${face === upper ? named : named.toLowerCase()}${rest}`;
    })
    .join(" ");
}

/**
 * The holding with `face`'s colour at the bottom (a cross on that colour), the cube turned
 * whole from `holding`: the front colour stays in front where it can; where it cannot (it
 * goes to the top or the bottom), the colour that was on top comes to the front.
 */
export function holdingWithBottom(holding: string, face: FaceLetter): string {
  const faces = holdingFaces(holding);
  const top = OPPOSITE[face];
  const front =
    faces.F !== face && faces.F !== top
      ? faces.F
      : faces.U !== face && faces.U !== top
        ? faces.U
        : (frontsFor(top)[0] as FaceLetter);
  return `${top}${front}`;
}
