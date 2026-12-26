import { describe, expect, it } from "vitest";
import { cubeState } from "./cube";
import { readScramble } from "./own-scramble";
import {
  canonicalMove,
  caretAfter,
  countMoves,
  importText,
  inverseMove,
  isNotation,
  type Method,
  methodOf,
  nextStep,
  parseReconstruction,
  reconState,
  shareText,
  stepName,
  stepOf,
  stepsAt,
  turnsPerSecond,
} from "./reconstruction";
import { detectSteps, isSolved, reconResult } from "./reconstruction-steps";
import { splitSolve } from "./split";

const moves = (text: string, size = 3) =>
  parseReconstruction(text, size).steps.map((step) => step.move);

/** The scramble a solution solves: its moves undone, last first. */
function undo(solution: string, size = 3): string {
  return moves(solution, size).map(inverseMove).reverse().join(" ");
}
/** A scramble as it reads with the cube turned z2: what the solver's z2 undoes. */
const z2 = (alg: string) =>
  alg.replace(
    /[UDLR]/g,
    (face) => ({ U: "D", D: "U", L: "R", R: "L" })[face] ?? face,
  );

const SUNE = "R U R' U R U2 R'";
const T_PERM = "R U R' U' R' F R2 U' R' U' R U R' F'";
const CFOP = [
  "F R' D' L2 F' D", // cross
  "R' U' R", // back right
  "L U L'", // back left
  "L' U' L", // front left
  "U R U' R'", // front right
  SUNE,
  T_PERM,
  "U",
];

describe("reading the notation", () => {
  it("takes the moves a person pastes", () => {
    expect(moves("R’ U′ R`2 F'2 Rw r 3Rw' M2 x y' z2", 5)).toEqual([
      "R'",
      "U'",
      "R2'",
      "F2'",
      "Rw",
      "r",
      "3Rw'",
      "M2",
      "x",
      "y'",
      "z2",
    ]);
  });

  it("marks what is not a move of this cube and goes on", () => {
    const recon = parseReconstruction("R Q U 4Rw", 3);
    expect(recon.steps.map((step) => step.move)).toEqual(["R", "U"]);
    expect(
      recon.tokens
        .filter((token) => token.kind === "invalid")
        .map((t) => t.text),
    ).toEqual(["Q", "4Rw"]);
    expect(canonicalMove("M", 2)).toBeUndefined();
  });

  it("keeps the text after // out of the moves, a line at a time", () => {
    const recon = parseReconstruction(
      "z2 // inspection\nR U R' // 1st pair (3)\n// a note",
      3,
    );
    expect(recon.lines.map((line) => line.comment)).toEqual([
      "inspection",
      "1st pair (3)",
      "a note",
    ]);
    expect(recon.lines.map((line) => line.to - line.from)).toEqual([1, 3, 0]);
  });

  it("writes out commutators, conjugates, repeats and bracket rotations", () => {
    expect(moves("[R, U]")).toEqual(["R", "U", "R'", "U'"]);
    expect(moves("[F: R U R' U']")).toEqual(["F", "R", "U", "R'", "U'", "F'"]);
    expect(moves("(R U R' U')2")).toEqual([
      "R",
      "U",
      "R'",
      "U'",
      "R",
      "U",
      "R'",
      "U'",
    ]);
    expect(moves("(R U)'")).toEqual(["U'", "R'"]);
    expect(moves("[r] [u2] [f'] [l]")).toEqual(["x", "y2", "z'", "x'"]);
    expect(moves("R U R' (3) [3/12]")).toEqual(["R", "U", "R'"]);
    expect(moves("R U ) ] R'")).toEqual(["R", "U", "R'"]);
  });

  it("counts the moves made at the caret, through a group as it is written", () => {
    const recon = parseReconstruction("R U' [F, R] D", 3);
    expect(stepsAt(recon, 0)).toBe(0);
    expect(stepsAt(recon, 1)).toBe(1);
    // Inside U': not made until the caret is past it.
    expect(stepsAt(recon, 3)).toBe(1);
    expect(stepsAt(recon, 4)).toBe(2);
    // After F inside the commutator, after the whole of it, at the end.
    expect(stepsAt(recon, 7)).toBe(3);
    expect(stepsAt(recon, 11)).toBe(6);
    expect(stepsAt(recon, recon.text.length)).toBe(7);
    expect(caretAfter(recon, 2)).toBe(4);
    expect(caretAfter(recon, 0)).toBe(0);
  });

  it("knows a comment that is moves from one that is words", () => {
    expect(isNotation("z2 F' L D R' D2 U L' U L R' U R U2 L U L'", 3)).toBe(
      true,
    );
    expect(isNotation("bad cross, locked up", 3)).toBe(false);
    expect(isNotation("R U", 3)).toBe(false);
    expect(isNotation("R U R' U' nice", 3)).toBe(false);
    expect(isNotation(null, 3)).toBe(false);
  });
});

describe("counting", () => {
  const recon = parseReconstruction(
    "z2 y // inspection\nR U2 M' x Rw // step",
    3,
  );
  it("counts in each metric and leaves the inspection rotation out", () => {
    expect(countMoves(recon, "stm")).toBe(4);
    expect(countMoves(recon, "htm")).toBe(5);
    expect(countMoves(recon, "qtm")).toBe(6);
    // x inside the solve is a move of the hands; z2 y before it is not.
    expect(countMoves(recon, "etm")).toBe(5);
    expect(countMoves(recon, "stm", 0, 2)).toBe(0);
  });
  it("counts an inner layer of a big cube as a slice", () => {
    const big = parseReconstruction("2R 3Rw U", 5);
    expect(countMoves(big, "stm")).toBe(3);
    expect(countMoves(big, "htm")).toBe(4);
  });
  it("gives turns per second from the time", () => {
    expect(turnsPerSecond(50, 10000)).toBe(5);
    expect(turnsPerSecond(0, 10000)).toBeNull();
    expect(turnsPerSecond(50, 0)).toBeNull();
  });
});

describe("step names", () => {
  it("reads the spellings people use, in both languages", () => {
    expect(stepOf("Cross")).toBe("cross");
    expect(stepOf("x-cross")).toBe("xcross");
    expect(stepOf("XXCross (9)")).toBe("xxcross");
    expect(stepOf("F2L 1")).toBe("1st pair");
    expect(stepOf("2-я пара")).toBe("2nd pair");
    expect(stepOf("крест")).toBe("cross");
    expect(stepOf("OLL + PLL")).toBe("OLL + PLL");
    expect(stepOf("locked up here")).toBeNull();
    expect(stepName("xcross + 2nd pair", "ru")).toBe("X-кросс + 2-я пара");
    // As it is shown, as it used to be, and with the Russian letter.
    for (const typed of ["X-кросс", "xcross", "х-кросс", "Х-Крест"])
      expect(stepOf(typed)).toBe("xcross");
    expect(stepOf("ХХ-кросс")).toBe("xxcross");
    expect(stepName("cross", "ru")).toBe("крест");
  });
  it("knows the subsets, the joint pairs and the pseudo steps solvers write", () => {
    for (const [comment, step] of [
      ["EPLL", "PLL"],
      ["4th pair/ZBLS", "4th pair"],
      ["ZBLS", "4th pair"],
      ["2GLL", "ZBLL"],
      ["1LLL", "LL"],
      ["ELL", "LL"],
      ["EO", "EO"],
      ["OLS", "4th pair + OLL"],
      ["4th pair / VLS", "4th pair + OLL"],
      ["WVLS", "4th pair + OLL"],
      ["OLL(CP)", "OLL"],
      ["pseudo cross", "cross"],
      ["Pseudo-XXCross (8)", "xxcross"],
      ["pseudo 1st pair", "1st pair"],
      ["3rd/4th pairs", "3rd pair + 4th pair"],
      ["1st + 2nd pair", "1st pair + 2nd pair"],
      ["2nd pair & 3rd pair", "2nd pair + 3rd pair"],
      ["F2L 3+4", "3rd pair + 4th pair"],
      ["3/4 пара", "3rd pair + 4th pair"],
      ["yellow cross", "cross"],
      ["F2L pair 2", "2nd pair"],
      ["2nd slot", "2nd pair"],
      ["pseudo", null],
      ["3rd", null],
      ["4th pair, slow", null],
    ] as const)
      expect(stepOf(comment), comment).toBe(step);
  });
  it("reads repeats and moves written together, and turns of the cube as such", () => {
    const read = (text: string) => {
      const { steps, tokens } = parseReconstruction(text, 3);
      return [
        steps.map((s) => s.move).join(" "),
        tokens.filter((t) => t.kind === "invalid").map((t) => t.text),
      ];
    };
    const three = "R U R' U' R U R' U' R U R' U'";
    for (const text of ["3", "x3", "X3", "*3", "×3", "^3", " x3"])
      expect(read(`(R U R' U')${text}`), text).toEqual([three, []]);
    expect(read("(R U)x2 F")).toEqual(["R U R U F", []]);
    expect(read("(R U) x2 F")).toEqual(["R U x2 F", []]);
    expect(read("(R U)x3' F")).toEqual(["U' R' U' R' U' R' F", []]);
    expect(read("R U R'U'")).toEqual(["R U R' U'", []]);
    expect(read("RUR’U’ LF' R2U MU2")).toEqual([
      "R U R' U' L F' R2 U M U2",
      [],
    ]);
    // Words are not moves run together.
    expect(read("Full RUQ")).toEqual(["", ["Full", "RUQ"]]);
  });
  it("offers the step that comes next", () => {
    expect(nextStep("cfop", 3, [])).toBe("cross");
    expect(nextStep("cfop", 3, ["inspection", "cross"])).toBe("1st pair");
    expect(nextStep("cfop", 3, ["xxcross"])).toBe("3rd pair");
    expect(nextStep("cfop", 3, ["4th pair"])).toBe("OLL");
    expect(nextStep("cfop", 3, ["PLL"])).toBe("AUF");
    expect(nextStep("cfop", 3, ["AUF"])).toBeNull();
    expect(nextStep("roux", 3, ["FB"])).toBe("SB");
    expect(nextStep("roux", 3, ["CMLL"])).toBe("LSE");
    expect(nextStep("zz", 3, ["EOLine"])).toBe("left block");
    expect(nextStep("cfop", 5, [])).toBe("centers");
    expect(nextStep("cfop", 5, ["edges"])).toBe("cross");
  });
  it("tells the method from the labels written", () => {
    expect(methodOf(parseReconstruction("R // FB\nU // SB", 3))).toBe("roux");
    expect(methodOf(parseReconstruction("R // EOCross", 3))).toBe("zz");
    expect(methodOf(parseReconstruction("R // cross", 3))).toBe("cfop");
    expect(methodOf(parseReconstruction("R U", 3))).toBeNull();
  });
});

describe("what a line achieved", () => {
  const detect = (
    lines: string[],
    scramble: string,
    method: Method = "cfop",
    size = 3,
  ) =>
    detectSteps(parseReconstruction(lines.join("\n"), size), scramble, method);

  it("names a whole CFOP solve with its inspection", () => {
    const lines = ["z2", ...CFOP];
    const scramble = z2(undo(CFOP.join(" ")));
    expect(detect(lines, scramble)).toEqual([
      "inspection",
      "cross",
      "1st pair",
      "2nd pair",
      "3rd pair",
      "4th pair",
      "OLL",
      "PLL",
      "AUF",
    ]);
    const recon = parseReconstruction(lines.join("\n"), 3);
    expect(reconResult(recon, scramble)).toEqual({ solved: true, off: 0 });
    expect(isSolved(reconState(recon, scramble))).toBe(true);
  });

  it("calls a cross an xcross when a pair is solved with it, and counts on from there", () => {
    const lines = [CFOP[0], ...CFOP.slice(2)] as string[];
    expect(detect(lines, undo(lines.join(" ")))).toEqual([
      "xcross",
      "2nd pair",
      "3rd pair",
      "4th pair",
      "OLL",
      "PLL",
      "AUF",
    ]);
    const two = [CFOP[0], ...CFOP.slice(3)] as string[];
    expect(detect(two, undo(two.join(" ")))[0]).toBe("xxcross");
    expect(detect(two, undo(two.join(" ")))[1]).toBe("3rd pair");
  });

  it("names two pairs that came on one line, and skipped steps as what stands", () => {
    const multi = [
      CFOP[0],
      `${CFOP[1]} ${CFOP[2]}`,
      CFOP[3],
      CFOP[4],
      T_PERM,
    ] as string[];
    expect(detect(multi, undo(multi.join(" ")))).toEqual([
      "cross",
      "1st pair + 2nd pair",
      "3rd pair",
      "4th pair + OLL",
      "PLL",
    ]);
    // The last layer done on one line (a one-look, or a skipped PLL).
    const oneLook = [...CFOP.slice(0, 5), SUNE] as string[];
    expect(detect(oneLook, undo(oneLook.join(" "))).at(-1)).toBe("LL");
  });

  it("names nothing on a line that achieved nothing, and never a wrong solve as solved", () => {
    const lines = [...CFOP.slice(0, 3), "U2", ...CFOP.slice(3)] as string[];
    const scramble = undo(CFOP.join(" "));
    expect(detect(lines, scramble).slice(0, 4)).toEqual([
      "cross",
      "1st pair",
      "2nd pair",
      null,
    ]);
    const wrong = parseReconstruction(lines.join("\n"), 3);
    expect(reconResult(wrong, scramble).solved).toBe(false);
    // The last move left out: the cube is one turn of the top away.
    const short = parseReconstruction(CFOP.slice(0, -1).join("\n"), 3);
    expect(reconResult(short, scramble)).toEqual({ solved: false, off: 8 });
    // One move mistyped in the cross: nothing after it is named.
    const typo = [(CFOP[0] as string).replace("L2", "L"), ...CFOP.slice(1)];
    expect(detect(typo, scramble).every((step) => step === null)).toBe(true);
    expect(
      reconResult(parseReconstruction(typo.join("\n"), 3), scramble).solved,
    ).toBe(false);
  });

  it("follows the cross whatever colour it is on and however the cube is turned", () => {
    const turned = ["x'", ...CFOP.map((line) => line)];
    // The same solve held another way: the scramble seen through x'.
    const scramble = `${undo(CFOP.join(" "))} x`;
    expect(detect(turned, scramble)).toEqual([
      "inspection",
      "cross",
      "1st pair",
      "2nd pair",
      "3rd pair",
      "4th pair",
      "OLL",
      "PLL",
      "AUF",
    ]);
  });

  it("names a Roux solve", () => {
    const lines = ["F' D B L U L'", "R' U' R", SUNE, "U M' U2 M U'"];
    const scramble = undo(lines.join(" "));
    expect(detect(lines, scramble, "roux")).toEqual([
      "FB",
      "SB",
      "CMLL",
      "LSE",
    ]);
    expect(
      reconResult(parseReconstruction(lines.join("\n"), 3), scramble).solved,
    ).toBe(true);
    // Read as CFOP the same lines have no cross to find: no step is invented.
    expect(detect(lines, scramble).slice(0, 2)).toEqual([null, null]);
  });

  it("finds the 3×3 inside a reduced big cube, and its centres and edges before", () => {
    const scramble = undo(CFOP.join(" "), 4);
    expect(detect(CFOP, scramble, "cfop", 4)).toEqual([
      "cross",
      "1st pair",
      "2nd pair",
      "3rd pair",
      "4th pair",
      "OLL",
      "PLL",
      "AUF",
    ]);
    const lines = ["Rw U' Rw'", ...CFOP];
    expect(detect(lines, `${scramble} Rw U Rw'`, "cfop", 5)[0]).toBe(
      "centers + edges",
    );
    expect(detect(lines, `${scramble} Rw U Rw'`, "cfop", 5)[1]).toBe("cross");
  });

  it("names a 2×2 solved by layers", () => {
    const lines = ["R' U' R U2", SUNE, "R U R' U' R' F R2 U' R' U' R U R' F'"];
    const scramble = undo(lines.join(" "), 2);
    const steps = detect(lines, scramble, "cfop", 2);
    expect(steps.at(-1)).toBe("PLL");
    expect(
      reconResult(parseReconstruction(lines.join("\n"), 2), scramble),
    ).toEqual({
      solved: true,
      off: 0,
    });
  });
});

describe("sharing", () => {
  const scramble = "R U R' U'";
  const text = "z2 // inspection\nU R U' R' // cross";
  it("writes the block cubers post and reads it back", () => {
    const block = shareText({
      head: "9.26  3×3",
      scramble,
      reconstruction: text,
      totals: "4 STM, 0.43 TPS",
    });
    expect(block).toBe(
      "9.26  3×3\nScramble: R U R' U'\n\nz2 // inspection\nU R U' R' // cross\n\n4 STM, 0.43 TPS",
    );
    expect(importText(block, 3, scramble)).toBe(text);
  });
  it("leaves plain typing as it is", () => {
    expect(importText("R U R'\nnot moves at all", 3, scramble)).toBe(
      "R U R'\nnot moves at all",
    );
  });
  it("drops the scramble's own line from another tool's paste", () => {
    expect(importText(`${scramble}\n\n${text}`, 3, scramble)).toBe(text);
  });
});

it("steps the same cube the engine does", () => {
  const recon = parseReconstruction("[R, U]", 3);
  expect(reconState(recon, "F")).toEqual(cubeState(3, "F R U R' U'"));
});

describe("CFOP boundaries per move", () => {
  function split(lines: string[]) {
    const moves = lines.join(" ");
    return splitSolve(undo(moves), moves);
  }
  it("counts all slots brought by the cross and separates AUF", () => {
    for (const n of [0, 1, 2, 3]) {
      const solve = split([CFOP[0] as string, ...CFOP.slice(1 + n)]);
      expect(solve?.parts[0]?.slots).toHaveLength(n);
      expect(solve?.parts.slice(1, 5 - n).flatMap((p) => p.slots)).toEqual(
        ["BR", "BL", "FL", "FR"].slice(n),
      );
      expect(solve?.parts.slice(-3).map((p) => p.step)).toEqual([
        "oll",
        "pll",
        "auf",
      ]);
    }
  });
  it("follows the same colour through a rotation and a wide turn, and reads skips", () => {
    const solve = split([
      ...CFOP.slice(0, 2),
      "x x' r r'",
      ...CFOP.slice(2, 5),
      "M2 U M U2 M' U M2",
    ]);
    expect(solve?.parts.map((p) => p.step)).toEqual([
      "cross",
      "pair",
      "pair",
      "pair",
      "pair",
      "pll",
    ]);
    expect(split([...CFOP.slice(0, 5), SUNE])?.parts.at(-1)?.step).toBe("oll");
    expect(split(CFOP.slice(0, 5))?.parts.at(-1)?.step).toBe("pair");
  });
  it("keeps a pseudo insertion together through the D offset and restore", () => {
    const solve = split(["D R U' R' D'"]);
    expect(solve?.parts.at(-1)).toMatchObject({
      step: "pair",
      from: 0,
      to: 5,
      slots: ["FR", "FL"],
    });
  });
});

it("Cyrillic letters that look like a move's are read as that move; other words are not", () => {
  const typed = "М' U2 // М\nх R у' В2 Е\nR'ВU2";
  const recon = parseReconstruction(typed, 3);
  expect(recon.text).toBe(typed);
  expect(recon.steps.map(({ move }) => move)).toEqual([
    "M'",
    "U2",
    "x",
    "R",
    "y'",
    "B2",
    "E",
    "R'",
    "B",
    "U2",
  ]);
  expect(recon.tokens.filter(({ kind }) => kind === "invalid")).toEqual([]);
  expect(
    parseReconstruction("Ф Вот Ра", 3).tokens.map(({ kind }) => kind),
  ).toEqual(["invalid", "invalid", "invalid"]);
  expect(readScramble("М' U2 х", 3)).toEqual({
    scramble: "M' U2 x",
    invalid: [],
  });
});
