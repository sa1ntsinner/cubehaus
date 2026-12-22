/**
 * Whether a 3×3 scramble is a drill's. A solve timed under a drill keeps the drill's name
 * (`Solve.drill`); one from before that, or from another timer, is judged by the state its
 * scramble leads to (`drillEvidence`).
 */

// The 54 stickers of a cube of side 3 about the origin: where each is and which way it
// faces. A turn moves those of its layer, so its effect is read from the geometry.
type Vector = readonly [number, number, number];
const AXES: Record<string, Vector> = {
  U: [0, 1, 0],
  D: [0, -1, 0],
  R: [1, 0, 0],
  L: [-1, 0, 0],
  F: [0, 0, 1],
  B: [0, 0, -1],
};
const FACES = Object.keys(AXES);
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** A quarter turn clockwise as seen from outside the face. */
const turned = (v: Vector, axis: Vector): Vector => {
  const along = dot(v, axis);
  // The part along the axis stays; the rest goes to v × axis.
  return [
    v[1] * axis[2] - v[2] * axis[1] + along * axis[0],
    v[2] * axis[0] - v[0] * axis[2] + along * axis[1],
    v[0] * axis[1] - v[1] * axis[0] + along * axis[2],
  ];
};

type Model = {
  /** `face * 4 + quarters`: where the sticker of each place goes. */
  turns: Uint8Array[];
  /**
   * One sticker of each piece, the 12 edges and then the 8 corners. A piece is home, and
   * the right way round, exactly when this one of its stickers is.
   */
  first: Uint8Array;
  /** Per face, bits of the edges above: the four of its cross. */
  crosses: number[];
  /** Per face, its four pairs: a corner's bit, then that of the edge that goes with it. */
  pairs: number[][];
};

function build(): Model {
  const stickers: { at: Vector; faces: Vector }[] = [];
  for (const x of [-1, 0, 1])
    for (const y of [-1, 0, 1])
      for (const z of [-1, 0, 1])
        for (const face of FACES) {
          const normal = AXES[face] as Vector;
          if (dot([x, y, z], normal) === 1)
            stickers.push({ at: [x, y, z], faces: normal });
        }
  const name = (at: Vector, faces: Vector) =>
    `${at.map(Math.round)}/${faces.map(Math.round)}`;
  const index = new Map(
    stickers.map(({ at, faces }, i) => [name(at, faces), i]),
  );
  const turns: Uint8Array[] = [];
  for (const face of FACES) {
    const axis = AXES[face] as Vector;
    const once = Uint8Array.from(stickers.keys());
    for (const [from, { at, faces }] of stickers.entries())
      if (dot(at, axis) === 1)
        once[from] = index.get(
          name(turned(at, axis), turned(faces, axis)),
        ) as number;
    let all = Uint8Array.from(stickers.keys());
    for (let quarters = 0; quarters < 4; quarters++) {
      turns.push(all);
      all = all.map((to) => once[to] as number);
    }
  }
  const pieces = new Map<string, { stickers: number[]; faces: string }>();
  for (const [i, { at }] of stickers.entries()) {
    const key = String(at);
    const piece = pieces.get(key) ?? {
      stickers: [],
      faces: FACES.filter((face) => dot(at, AXES[face] as Vector) === 1).join(
        "",
      ),
    };
    piece.stickers.push(i);
    pieces.set(key, piece);
  }
  const all = [...pieces.values()];
  const edges = all.filter(({ faces }) => faces.length === 2);
  const corners = all.filter(({ faces }) => faces.length === 3);
  return {
    turns,
    first: Uint8Array.from(
      [...edges, ...corners],
      ({ stickers: [first = 0] }) => first,
    ),
    crosses: FACES.map((face) =>
      edges.reduce(
        (bits, edge, i) => (edge.faces.includes(face) ? bits | (1 << i) : bits),
        0,
      ),
    ),
    pairs: FACES.map((face) =>
      corners.flatMap((corner, i) => {
        if (!corner.faces.includes(face)) return [];
        const beside = corner.faces.replace(face, "");
        return [1 << i, 1 << edges.findIndex((edge) => edge.faces === beside)];
      }),
    ),
  };
}
let model: Model | undefined;
/** Where the sticker of each piece (`first`) stands. */
const places = new Uint8Array(20);

/** Fewer turns than any drill's shortest case are a stand-in for a scramble, not one. */
const LEAST_TURNS = 6;
/** Turns of two faces only, this many or more, are a drill's: a short one may be a slip. */
const TWO_FACES_FROM = 10;
const letters = FACES.join("");

/**
 * What a 3×3 scramble says about itself. `drill`: a state a random one all but never is
 * (two faces turned and no other; every corner or every edge home; a cross home with a
 * pair of its first two layers, as every last-layer, pair and x-cross drill leaves it).
 * `cross`: a cross home and no more, which one random scramble in thirty thousand has too,
 * so alone it proves nothing. Null: nothing odd, no scramble, or one that cannot be read.
 * It runs over a whole history at once, so it reads the text and turns the cube in place.
 */
export function drillEvidence(scramble: string): "drill" | "cross" | null {
  model ??= build();
  const { turns: moves, first, crosses, pairs } = model;
  places.set(first);
  let turns = 0;
  let used = 0;
  for (let i = 0; i < scramble.length; i++) {
    let char = scramble[i] as string;
    if (char === " " || char === "\n" || char === "\t") continue;
    const face = letters.indexOf(char);
    if (face < 0) return null;
    let quarters = 1;
    char = scramble[i + 1] ?? " ";
    if (char === "2") {
      quarters = 2;
      char = scramble[++i + 1] ?? " ";
    }
    if (char === "'" || char === "’") {
      if (quarters === 1) quarters = 3;
      char = scramble[++i + 1] ?? " ";
    }
    if (char !== " " && char !== "\n" && char !== "\t") return null;
    turns++;
    used |= 1 << face;
    const turn = moves[face * 4 + quarters] as Uint8Array;
    for (let piece = 0; piece < 20; piece++)
      places[piece] = turn[places[piece] as number] as number;
  }
  if (turns < LEAST_TURNS) return null;
  // One bit or two set: no more than two faces.
  const but = used & (used - 1);
  if (turns >= TWO_FACES_FROM && (but & (but - 1)) === 0) return "drill";
  let home = 0;
  for (let piece = 0; piece < 20; piece++)
    if (places[piece] === first[piece]) home |= 1 << piece;
  const edges = home & 0xfff;
  const corners = home >> 12;
  if (edges === 0xfff || corners === 0xff) return "drill";
  let found: "cross" | null = null;
  for (let face = 0; face < 6; face++) {
    const cross = crosses[face] as number;
    if ((edges & cross) !== cross) continue;
    const own = pairs[face] as number[];
    for (let n = 0; n < own.length; n += 2)
      if (corners & (own[n] as number) && edges & (own[n + 1] as number))
        return "drill";
    found = "cross";
  }
  return found;
}
