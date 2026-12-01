import type { CubeState, Face } from "@cubehaus/cube";
import { puzzles } from "cubing/puzzles";

/**
 * A second model of the 4×4 and 5×5: cubing.js's, read sticker by sticker. Its puzzle
 * geometry gives every sticker's place in space and the piece and twist it belongs to;
 * from the place we name the face, row and column as our own model does, so the two can
 * be compared cell by cell after any algorithm. Tests only.
 */
type Sticker = {
  coords: number[];
  orbit: string;
  ord: number;
  ori: number;
  face: number;
};
type Model = {
  apply: (alg: string) => CubeState;
};

const models = new Map<number, Promise<Model>>();

async function load(n: number): Promise<Model> {
  const loader = puzzles[`${n}x${n}x${n}`];
  if (!loader?.pg) throw new Error(`No cubing.js model of the ${n}×${n}`);
  const [geometry, kpuzzle] = await Promise.all([
    loader.pg(),
    loader.kpuzzle(),
  ]);
  const data = geometry.get3d() as unknown as {
    stickers: Sticker[];
    faces: { name: string }[];
  };
  const counts = new Map(
    kpuzzle.definition.orbits.map((o) => [o.orbitName, o.numOrientations]),
  );
  const half = Math.max(
    ...data.stickers.flatMap((s) => s.coords.map(Math.abs)),
  );
  const cells = data.stickers.map((s) => {
    // The sticker's middle, and the face it lies on: the axis it sits at the end of.
    const mid = [0, 1, 2].map(
      (axis) =>
        [0, 1, 2, 3].reduce(
          (sum, i) => sum + (s.coords[i * 3 + axis] ?? 0),
          0,
        ) / 4,
    ) as [number, number, number];
    const layer = (v: number) =>
      Math.min(n, Math.max(1, Math.floor(((v + half) / (2 * half)) * n) + 1));
    const [x, y, z] = mid.map(layer) as [number, number, number];
    const out = mid.findIndex((v) => Math.abs(Math.abs(v) - half) < 1e-6);
    const positive = (mid[out] as number) > 0;
    const face = (["RL", "UD", "FB"][out] as string)[positive ? 0 : 1] as Face;
    // The inverse of cube.ts's `surface`.
    const [r, c] =
      face === "U"
        ? [z - 1, x - 1]
        : face === "D"
          ? [n - z, x - 1]
          : face === "F"
            ? [n - y, x - 1]
            : face === "B"
              ? [n - y, n - x]
              : face === "R"
                ? [n - y, n - z]
                : [n - y, z - 1];
    return { ...s, at: face, cell: r * n + c };
  });
  // A sticker's colour when solved is its own face's; pieces alike (a face's centres)
  // share an `ord`, so the first sticker of a piece and twist names the colour.
  const solved = new Map<string, Face>();
  for (const cell of cells) {
    const key = `${cell.orbit}/${cell.ord}/${cell.ori}`;
    if (!solved.has(key)) solved.set(key, cell.at);
  }
  return {
    apply(alg) {
      const { patternData } = kpuzzle.defaultPattern().applyAlg(alg);
      const state = Object.fromEntries(
        ["U", "L", "F", "R", "B", "D"].map((f) => [f, Array<Face>(n * n)]),
      ) as CubeState;
      for (const cell of cells) {
        const orbit = patternData[cell.orbit];
        const count = counts.get(cell.orbit) ?? 1;
        const piece = orbit?.pieces[cell.ord] as number;
        const twist = orbit?.orientation[cell.ord] as number;
        const from = (count - twist + cell.ori) % count;
        const colour =
          solved.get(`${cell.orbit}/${piece}/${from}`) ??
          // A piece with one way up that counts (a centre): any twist is the same colour.
          solved.get(`${cell.orbit}/${piece}/0`);
        if (!colour) throw new Error(`No colour for ${cell.orbit} ${piece}`);
        state[cell.at][cell.cell] = colour;
      }
      return state;
    },
  };
}

/** The cube after an algorithm on cubing.js's model, in our model's shape. */
export async function cubingState(n: number, alg: string): Promise<CubeState> {
  let model = models.get(n);
  if (!model) {
    model = load(n);
    models.set(n, model);
  }
  return (await model).apply(alg);
}
