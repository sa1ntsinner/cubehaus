import { describe, expect, it } from "vitest";
import { inverseMove } from "./reconstruction";
import { splitSolve } from "./split";

const T = "R U R' U' R' F R2 U' R' U' R U R' F'";
const SUNE = "R U R' U R U2 R'";
const CROSS = "F R' D' L2 F' D";
/** Back right, back left, front left, front right. */
const PAIRS = ["R' U' R", "L U L'", "L' U' L", "U R U' R'"];

const undo = (moves: string) =>
  moves.split(" ").reverse().map(inverseMove).join(" ");
/** Each step as `kind slots: its own turns`. */
function read(solution: string, scramble = undo(solution)) {
  const split = splitSolve(scramble, solution);
  return split?.parts.map(
    (p) =>
      `${p.open ? "open " : ""}${p.step}${p.slots.length ? ` ${p.slots.join("+")}` : ""}: ${p.turns.join(" ")}`,
  );
}

describe("two steps joined in one turn", () => {
  it("gives each step its half and keeps the turn as it was made", () => {
    const solution = `R U R2 U' R ${T}`;
    const split = splitSolve(undo(solution), solution);
    expect(read(solution)?.slice(1)).toEqual([
      "pair FR: R U R'",
      "pair BR: R' U' R",
      `pll: ${T}`,
    ]);
    const [, first, second] = split?.parts ?? [];
    expect(first?.written).toEqual(["R", "U", "R2"]);
    expect(second?.written).toEqual(["R2", "U'", "R"]);
    // Every move is counted once.
    expect(
      split?.parts.flatMap((p) => split.moves.slice(p.from, p.to)).join(" "),
    ).toBe(solution);
  });

  it("parts the last pair from OLL, and OLL from PLL", () => {
    const oll = "R' U' F U R U' R' F' R";
    const before = `${CROSS} ${PAIRS.slice(0, 3).join(" ")}`;
    expect(read(`${before} U2 R U R2 ${oll.slice(3)} ${T}`)?.slice(-3)).toEqual(
      ["pair FR: U2 R U R'", `oll: ${oll}`, `pll: ${T}`],
    );
    const sune = `${SUNE.slice(0, -3)}`;
    const aPerm = "R' F R' B2 R F' R' B2 R2";
    expect(
      read(`${CROSS} ${PAIRS.join(" ")} ${sune} R2 ${aPerm.slice(3)} U`)?.slice(
        -3,
      ),
    ).toEqual([`oll: ${SUNE}`, `pll: ${aPerm}`, "auf: U"]);
  });

  it("leaves a last layer done in one go alone", () => {
    for (const alg of [
      "R U R' U R U' R' U R U2 R'",
      "R2 U R' U' R2 D R' U2 R D' R' U2 R'",
    ])
      expect(read(`${CROSS} ${PAIRS.join(" ")} ${alg}`)?.length).toBe(6);
  });
});

it("ends a cross where it shows when its last half turn is made in two", () => {
  // Inside the first D there is a whole D2, and a D' that takes it back.
  const cross = "F R' L2 F' D D";
  const steps = read(`${cross} ${PAIRS.join(" ")} ${SUNE} ${T}`);
  expect(steps?.[0]).toBe(`cross: ${cross}`);
  expect(steps?.[1]).toBe(`pair BR: ${PAIRS[0]}`);
});

it("takes a cross at any length", () => {
  const wander = "U U' ".repeat(12).trim();
  expect(
    read(`${wander} ${CROSS} ${PAIRS.join(" ")} ${SUNE} ${T}`)?.map(
      (step) => step.split(":")[0],
    ),
  ).toEqual([
    "cross",
    "pair BR",
    "pair BL",
    "pair FL",
    "pair FR",
    "oll",
    "pll",
  ]);
});

it("does not read a solve with blocks and corners first as a cross", () => {
  expect(
    read(
      "R U R' F U F' r U R' U M' U2 R U R' U R U2 R' M' U M U2 M' U M2 U M' U2 M' U2 M2",
    ),
  ).toBeUndefined();
});

it("follows the cross the solver went on with when one turn finishes two", () => {
  // L2 closes a cross on U and one on B. The pairs were made on B.
  const scramble = "R2 D B U D' B' L2 B L' B2 L2 R2 D2 R' F2 L' B D2 R' D";
  const solution = [
    "x y2 L' D F L D L2",
    "R U L' U' L R'",
    "F U' F' U2 L' U' L",
    "U2 y R U R2 U' R y'",
    "U' y R U' R' y'",
    "U R U' R2 D' r U r' D R2 U R'",
    "U2 R U' R' U' R U R D R' U' R D' R' U2 R' U",
  ].join(" ");
  expect(splitSolve(scramble, solution)?.colour).toBe("B");
  expect(read(solution, scramble)?.map((step) => step.split(":")[0])).toEqual([
    "cross",
    ...["pair FR", "pair FL", "pair BL", "pair BR"],
    ...["oll", "pll", "auf"],
  ]);
});

describe("a cross that was not closed first", () => {
  it("keeps the first pair apart from an edge put in later", () => {
    expect(
      read(
        `${CROSS} R' U' R L U L' M' U2 M L' U' L U R U' R' ${SUNE} ${T}`,
      )?.slice(0, 3),
    ).toEqual([
      `open cross: ${CROSS}`,
      "pair BR: R' U' R",
      "pair BL: L U L' M' U2 M",
    ]);
  });

  it("follows the pairs made with the cross layer a turn off", () => {
    const steps = read(`R U' R' D ${T}`);
    expect(steps?.[0]).toMatch(/^open /);
    expect(steps?.at(-1)).toBe(`pll: ${T}`);
  });
});

it("stops at the turn that solved the cube", () => {
  const solution = `${CROSS} ${PAIRS.join(" ")} ${SUNE} ${T}`;
  const steps = read(solution);
  for (const extra of ["U", "U U'", "R R'"])
    expect(read(`${solution} ${extra}`, undo(solution)), extra).toEqual(steps);
  // A closing rotation is shown with the last step.
  expect(read(`${solution} y'`, undo(solution))).toEqual([
    ...(steps ?? []).slice(0, -1),
    `pll: ${T} y'`,
  ]);
});
