import { cubeState, inverseMove, isSolved } from "@cubehaus/cube";
import { expect, it } from "vitest";
import { analyseSolve } from "./analysis";
import { caseMetrics } from "./case-metrics";
import { seededRandom } from "./fixture";
import { outerTurns, seenTurns } from "./grip";
import { beginGuided, proposeNext } from "./guided";
import { interpretTurns } from "./interpret";
import { compareSplits } from "./norms";
import { algorithmMetrics, analyze } from "./rhythm";
import { segments } from "./segments";
import type { SensorTurns } from "./slices";

type Hands = { half?: number; turn?: number; swap?: boolean };
/** What a cube reports of these moves: quarter turns, a slice's halves `half` ms apart. */
function reported(word: string, { half = 30, turn = 170, swap }: Hands = {}) {
  const written = word.split(" ");
  const moves: string[] = [];
  const offsets: number[] = [];
  let ms = -turn;
  for (const [i, move] of written.entries()) {
    const own = outerTurns(written.slice(0, i + 1)).slice(
      outerTurns(written.slice(0, i)).length,
    );
    if (!own.length) continue;
    ms += turn;
    if (swap) own.reverse();
    for (let k = 0; k < (move.includes("2") ? 2 : 1); k++) {
      if (k) ms += turn / 2;
      for (const [j, side] of own.entries()) {
        if (j) ms += half;
        // Both halves of an `M2` go the same way round: `R L'`, not `R L`.
        const back = /^[MES]2/.test(move) && j === 1;
        moves.push(
          side.includes("2") ? side.charAt(0) + (back ? "'" : "") : side,
        );
        offsets.push(ms);
      }
    }
  }
  return {
    scramble: seenTurns(written).reverse().map(inverseMove).join(" "),
    moves,
    offsets,
    ms,
    clock: "cube-clock" as const,
  };
}
const read = (raw: SensorTurns) =>
  interpretTurns(raw)
    .moves.map((m) => m.move)
    .join(" ");

const F2L = "F R' D' L2 F' D R' U' R L U L' L' U' L U R U' R'";
const T = "R U R' U' R' F R2 U' R' U' R U R' F'";
const U_PERM = "M2 U M U2 M' U M2";

it("reads a slice as one move, whichever half comes first and however fast", () => {
  for (const swap of [false, true])
    for (const [half, turn] of [
      [0, 90],
      [30, 130],
      [90, 170],
      [125, 250],
    ] as const)
      for (const word of ["M'", "M", "M2", U_PERM, `${F2L} ${U_PERM}`]) {
        if (word.startsWith("F") && half === 0) continue;
        const raw = reported(word, { half, turn, swap });
        expect(
          read(raw).replace(/L' L'/, "L2"),
          `${half}/${turn} ${word}`,
        ).toBe(word.replace("L' L'", "L2"));
      }
});

it("never makes an E of a G perm's D U', and leaves a slow R L' as two turns", () => {
  const g = "R2 U R' U R' U' R U' R2 D U' R' U R D'";
  for (const half of [30, 60, 100, 130, 200])
    for (const word of [g, `${F2L} R U R' U R U2 R' ${g}`]) {
      const words = read(reported(word, { turn: half })).split(" ");
      expect(words.slice(-6).join(" "), `${half}`).toBe("D U' R' U R D'");
    }
  expect(read(reported("R L' F R' L", { turn: 400 }))).toBe("R L' F R' L");
});

it("reads r U R' U' with a gyro as made, and without one by its outer turns", () => {
  const raw = reported("r U R' U'");
  expect(read(raw)).toBe("L F R' F'");
  expect(read({ ...raw, rotations: [{ move: "x", ms: 60 }] })).toBe(
    "r U R' U'",
  );
});

it("joins a slice whose halves came in two packets, by the cube's own clock", () => {
  const raw = reported("U M' U", { half: 45 });
  const notifications = [0, 200, 290, 420];
  expect(read({ ...raw, observations: { notifications } })).toBe("U M' U");
});

it("keeps the bottom at the bottom after a wide turn it could not see", async () => {
  // `r` shows as L, and M then seems to tip the cube over.
  for (const own of ["r U R' U' M U R U' R'", "M U R U R' U' R' F R F' M'"]) {
    const raw = reported(`${F2L} ${own} ${T}`);
    const steps = (await analyseSolve(raw)).steps;
    expect(steps.at(-1)?.moves.join(" "), own).toBe(T);
  }
});

it("weighs a half turn alike from a cube and from a line", async () => {
  const word = `${F2L} R U R' U R U2 R' ${T}`;
  const raw = reported(word);
  const cube = await analyseSolve(raw);
  const line = await analyseSolve({
    scramble: raw.scramble,
    solution: word.replace("L' L'", "L2"),
    holding: "UF",
    colours: ["D"],
  });
  // A line tells the grip of its cross, a cube does not: the rest is held one way.
  const losses = (r: typeof cube) => r.steps.slice(1).map((s) => s.lossSeconds);
  expect(losses(cube)).toEqual(losses(line));
  expect(cube.steps[0]?.modelSeconds).toBeLessThanOrEqual(
    line.steps[0]?.modelSeconds ?? 0,
  );
  expect(cube.steps[0]?.moves).toContain("L2");
});

it("gives one answer for a solve, reported in face turns or written in slices", async () => {
  const random = seededRandom(31);
  let slices = 0;
  for (let i = 0; i < 24; i++) {
    let state = beginGuided(
      Array.from(
        { length: 20 },
        (_, k) => "RUFLDB"[(k * 5 + i + Math.floor(random() * 2)) % 6],
      ).join(" "),
    );
    for (let k = 0; k < 9 && !isSolved(state.cube); k++) {
      const all = await proposeNext(state, { holding: "UF", colours: ["D"] });
      const inner = all.filter((item) => /[Mr]/.test(item.moves));
      const from = inner.length && random() < 0.6 ? inner : all;
      const next = from[Math.floor(random() * from.length)];
      if (!next) throw Error();
      state = next.after;
    }
    if (!isSolved(state.cube)) continue;
    const raw = reported(state.moves.join(" "), { swap: i % 2 === 0 });
    const a = await analyseSolve(raw);
    const reading = a.interpretation?.moves ?? [];
    const first = reading.findIndex((m) => !/^[xyz]/.test(m.move));
    const written = {
      ...raw,
      moves: reading.map((m) => m.move),
      offsets: reading.map((m, k) => (k <= first ? 0 : m.ms)),
    };
    slices += written.moves.filter((m) => /^[MES]/.test(m)).length;
    const name = raw.moves.join(" ");
    expect(
      isSolved(
        cubeState(3, written.moves.join(" "), cubeState(3, raw.scramble)),
      ),
      name,
    ).toBe(true);
    const b = await analyseSolve(written);
    const plain = (steps: typeof a.steps) =>
      steps.map(({ observedMoves: _, ...step }) => step);
    expect(plain(b.steps), name).toEqual(plain(a.steps));
    expect(b.advice, name).toEqual(a.advice);
    expect(b.findings, name).toEqual(a.findings);
    const times = Array.from({ length: 60 }, () => 9000);
    expect(compareSplits(b, times), name).toEqual(compareSplits(a, times));
    expect(
      caseMetrics(written).map((r) => [r.caseId, r.ms]),
      name,
    ).toEqual(caseMetrics(raw).map((r) => [r.caseId, r.ms]));
    // These read the turns alone, without the whole base.
    const quick = interpretTurns(raw).moves;
    const start = quick.findIndex((m) => !/^[xyz]/.test(m.move));
    const same = {
      ...raw,
      moves: quick.map((m) => m.move),
      offsets: quick.map((m, k) => (k <= start ? 0 : m.ms)),
    };
    expect(analyze([same]).last, name).toEqual(analyze([raw]).last);
    expect(algorithmMetrics([same, same, same]), name).toEqual(
      algorithmMetrics([raw, raw, raw]),
    );
    expect(segments(same.scramble, same.moves, same.offsets), name).toEqual(
      segments(raw.scramble, raw.moves, raw.offsets),
    );
  }
  expect(slices).toBeGreaterThan(10);
}, 60_000);
