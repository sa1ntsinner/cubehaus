import { puzzles } from "cubing/puzzles";
import { randomScrambleForEvent } from "cubing/scramble";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { cubingGenerate } from "./cubing";
import {
  createPyraminxSolver,
  MOST_DRAWS,
  type PyraminxMoves,
  type PyraminxSolver,
  splitPyraminx,
} from "./pyraminx";

vi.mock("cubing/scramble", { spy: true });

let solver: PyraminxSolver;
let kpuzzle: Awaited<
  ReturnType<NonNullable<typeof puzzles.pyraminx>["kpuzzle"]>
>;

beforeAll(async () => {
  kpuzzle = await (
    puzzles.pyraminx as NonNullable<typeof puzzles.pyraminx>
  ).kpuzzle();
  const moves = Object.fromEntries(
    (["U", "L", "R", "B"] as const).map((face) => [
      face,
      kpuzzle.moveToTransformation(face).transformationData,
    ]),
  ) as unknown as PyraminxMoves;
  solver = createPyraminxSolver(moves);
}, 60_000);

describe("Pyraminx: exactly 11 main moves, as the official program writes it", () => {
  test("the table covers the 933,120 states and the hardest is 11 moves away", () => {
    expect(solver.census()).toMatchObject({ states: 933_120, deepest: 11 });
    expect(solver.distance(solver.stateOf(""))).toBe(0);
    expect(solver.distance(solver.stateOf("U"))).toBe(1);
    expect(solver.distance(solver.stateOf("U L"))).toBe(2);
  });

  test("200 random runs of turns: 11 main moves, no vertex twice in a row, same state with the same tips", () => {
    const distances = new Map<number, number>();
    const random = seeded(11);
    const pick = (from: readonly string[]) =>
      from[Math.floor(random() * from.length)] as string;
    for (let i = 0; i < 200; i++) {
      // The library turns the puzzle and does not write the scramble: its own search for
      // one can take seconds.
      const library = [
        ...Array.from(
          { length: 30 },
          () => pick(["U", "L", "R", "B"]) + pick(["", "'"]),
        ),
        ...["u", "l", "r", "b"].flatMap((tip) =>
          pick(["", tip, `${tip}'`])
            .split(" ")
            .filter(Boolean),
        ),
      ].join(" ");
      const { main, tips } = splitPyraminx(library);
      const state = solver.stateOf(main);
      distances.set(
        solver.distance(state),
        (distances.get(solver.distance(state)) ?? 0) + 1,
      );
      const eleven = solver.elevenMoves(state);
      const moves = eleven.split(" ");
      expect(moves, library).toHaveLength(11);
      for (let j = 1; j < moves.length; j++)
        expect((moves[j] as string)[0], eleven).not.toBe(
          (moves[j - 1] as string)[0],
        );
      const official = [eleven, tips].filter(Boolean).join(" ");
      expect(
        kpuzzle
          .defaultPattern()
          .applyAlg(official)
          .isIdentical(kpuzzle.defaultPattern().applyAlg(library)),
        `${library} -> ${official}`,
      ).toBe(true);
    }
    console.info(
      "distances from solved, tips aside:",
      JSON.stringify([...distances].sort((a, b) => a[0] - b[0])),
    );
  }, 120_000);
});

/** The same numbers every run (mulberry32). */
function seeded(seed: number): () => number {
  let at = seed;
  return () => {
    at = (at + 0x6d2b79f5) | 0;
    let t = Math.imul(at ^ (at >>> 15), 1 | at);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** How far the counts are from the ones expected, in standard deviations of chi-square. */
function farOff(counts: readonly number[], expected: readonly number[]) {
  const chi = counts.reduce((sum, n, i) => {
    const e = expected[i] as number;
    return sum + (n - e) ** 2 / e;
  }, 0);
  const freedom = counts.length - 1;
  return (chi - freedom) / Math.sqrt(2 * freedom);
}

describe("Pyraminx: the state is drawn, never searched for", () => {
  const DRAWS = 400_000;

  // Seeded numbers handed in, and the way the app draws: the system's own random bits,
  // here the same ones every run.
  test.each([
    ["numbers handed in", () => seeded(20261223)],
    [
      "the system's random bits",
      () => {
        const random = seeded(20261224);
        vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => {
          const bits = array as unknown as Uint32Array;
          for (let i = 0; i < bits.length; i++)
            bits[i] = Math.floor(random() * 2 ** 32);
          return array;
        });
        return undefined;
      },
    ],
  ])(
    "every state at least 6 moves from solved is as likely as any other: %s",
    (_, source) => {
      // What a fair draw gives: the states at each distance, by how many tips are turned.
      const { byDistance } = solver.census();
      const ways = [1, 8, 24, 32, 16]; // of 81: no tip turned, one, two, three, four
      const cells = byDistance.flatMap((states, distance) =>
        ways.flatMap((tips, turned) =>
          distance + turned >= 6
            ? [{ key: `${distance}/${turned}`, of: states * tips }]
            : [],
        ),
      );
      const all = cells.reduce((sum, cell) => sum + cell.of, 0);

      const random = source();
      const drawn = new Map<string, number>();
      // The states cut into parts of equal size: the arrangement of the edges.
      const parts = new Array<number>(720).fill(0);
      const tipTurns = Array.from({ length: 4 }, () => [0, 0, 0]);
      for (let i = 0; i < DRAWS; i++) {
        const { state, tips } = solver.randomState(random);
        const turned = tips.filter((turn) => turn > 0).length;
        const key = `${solver.distance(state)}/${turned}`;
        drawn.set(key, (drawn.get(key) ?? 0) + 1);
        const part = Math.floor(state / (64 * 81));
        parts[part] = (parts[part] as number) + 1;
        for (const [tip, turn] of tips.entries()) {
          const turns = tipTurns[tip] as number[];
          turns[turn] = (turns[turn] as number) + 1;
        }
      }

      if (!random)
        // Every number came from the system: a state and four tips a draw.
        expect(
          vi.mocked(crypto.getRandomValues).mock.calls.length,
        ).toBeGreaterThanOrEqual(DRAWS * 5);

      // Cells a draw of this size hardly meets are counted together.
      const big = cells.filter((cell) => (cell.of / all) * DRAWS >= 10);
      const counts = big.map((cell) => drawn.get(cell.key) ?? 0);
      const expected = big.map((cell) => (cell.of / all) * DRAWS);
      counts.push(DRAWS - counts.reduce((sum, n) => sum + n, 0));
      expected.push(DRAWS - expected.reduce((sum, n) => sum + n, 0));
      expect(Math.abs(farOff(counts, expected))).toBeLessThan(4);

      // Half of the 720 arrangements can be reached, each as often as the next.
      const reached = parts.filter((n) => n > 0);
      expect(reached).toHaveLength(360);
      const even = (of: number[]) => of.map(() => DRAWS / of.length);
      expect(Math.abs(farOff(reached, even(reached)))).toBeLessThan(4);
      for (const turns of tipTurns)
        expect(Math.abs(farOff(turns, even(turns)))).toBeLessThan(4);
      vi.restoreAllMocks();
    },
    60_000,
  );

  test("this check sees a draw that leans", () => {
    const even = [1000, 1000, 1000, 1000];
    expect(farOff([1100, 1000, 950, 950], even)).toBeGreaterThan(4);
  });

  test("a scramble reaches the state drawn, with the tips drawn", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { state, tips } = solver.randomState(seeded(seed));
      const written = splitPyraminx(solver.randomScramble(seeded(seed)));
      expect(written.main.split(" ")).toHaveLength(11);
      expect(solver.stateOf(written.main)).toBe(state);
      expect(written.tips.split(" ").filter(Boolean)).toEqual(
        ["b", "r", "l", "u"].flatMap((tip, i) =>
          tips[i] === 0 ? [] : [tips[i] === 1 ? tip : `${tip}'`],
        ),
      );
    }
  });

  test("random numbers that only ever give the solved state end in an error", () => {
    let asked = 0;
    expect(() =>
      solver.randomState(() => {
        asked++;
        return 0;
      }),
    ).toThrow();
    expect(asked).toBe(MOST_DRAWS * 5);
  });

  test("the library is not asked for a Pyraminx scramble", async () => {
    // It searches for the shortest solution of the state it drew, tips and all, and one in
    // some thousands took seconds.
    vi.mocked(randomScrambleForEvent).mockClear();
    expect(await cubingGenerate("pyram")).toMatch(/^[ULRB]/);
    expect(randomScrambleForEvent).not.toHaveBeenCalled();
  });
});
