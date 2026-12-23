import { parseReconstruction } from "@cubehaus/cube";
import { expect, it } from "vitest";
import {
  eraseBack,
  labelLine,
  modifyMove,
  nameSteps,
  newStep,
  reconSize,
  shareBlock,
  splitTimes,
  totalsText,
  typeMove,
} from "./recon";

const SUNE = "R U R' U R U2 R'";
const T_PERM = "R U R' U' R' F R2 U' R' U' R U R' F'";
const LINES = [
  "F R' D' L2 F' D",
  "R' U' R",
  "L U L'",
  "L' U' L",
  "U R U' R'",
  SUNE,
  T_PERM,
  "U",
];
const undo = (alg: string) =>
  alg
    .split(/\s+/)
    .map((move) => (move.endsWith("'") ? move.slice(0, -1) : `${move}'`))
    .reverse()
    .join(" ");
const SCRAMBLE = undo(LINES.join(" "));
const given = {
  size: 3,
  scramble: SCRAMBLE,
  method: "cfop" as const,
  language: "en" as const,
  busy: -1,
};

it("offers the editor for cubes only, and not for a repeat or a solve without a scramble", () => {
  const solve = { event: "333", scramble: "R U" } as const;
  expect(reconSize(solve)).toBe(3);
  expect(reconSize({ ...solve, event: "777" })).toBe(7);
  expect(reconSize({ ...solve, event: "333oh" })).toBe(3);
  expect(reconSize({ ...solve, event: "333fm" })).toBeUndefined();
  expect(reconSize({ ...solve, event: "pyram" })).toBeUndefined();
  expect(reconSize({ ...solve, event: "sq1" })).toBeUndefined();
  expect(reconSize({ ...solve, scramble: "" })).toBeUndefined();
  expect(reconSize({ ...solve, repeatOf: "a" })).toBeUndefined();
});

it("types moves with their spaces and turns a move on when its key comes again", () => {
  let edit = typeMove("", 0, "R", false);
  expect(edit).toEqual({ text: "R", caret: 1 });
  edit = typeMove(edit.text, edit.caret, "U", false);
  expect(edit).toEqual({ text: "R U", caret: 3 });
  edit = typeMove(edit.text, edit.caret, "U", true);
  expect(edit.text).toBe("R U2");
  edit = typeMove(edit.text, edit.caret, "U", true);
  expect(edit.text).toBe("R U'");
  edit = typeMove(edit.text, edit.caret, "U", true);
  expect(edit).toEqual({ text: "R", caret: 1 });
  // Not again: a second U is a second move.
  expect(typeMove("R U", 3, "U", false).text).toBe("R U U");
  // In the middle of a line, and in the words after //.
  expect(typeMove("R F", 1, "U", false)).toEqual({ text: "R U F", caret: 3 });
  expect(typeMove("R // O", 6, "L", false).text).toBe("R // OL");
});

it("changes the move before the caret with ', 2 and w", () => {
  expect(modifyMove("R U", 3, "'")).toEqual({ text: "R U'", caret: 4 });
  expect(modifyMove("R U'", 4, "'").text).toBe("R U");
  expect(modifyMove("R U'", 4, "2").text).toBe("R U2'");
  expect(modifyMove("R", 1, "w").text).toBe("Rw");
  expect(modifyMove("Rw2", 3, "w").text).toBe("R2");
  expect(modifyMove("M", 1, "w").text).toBe("M");
  // Three layers on the cubes that have them, between two and none.
  expect(modifyMove("Rw'", 3, "w", 7).text).toBe("3Rw'");
  expect(modifyMove("3Rw'", 4, "w", 7).text).toBe("R'");
  expect(modifyMove("Rw", 2, "w", 5).text).toBe("R");
  expect(modifyMove("R ", 2, "'").text).toBe("R ");
});

it("erases a whole move, a line break, a selection, or one letter of the words", () => {
  expect(eraseBack("R U2'", 5)).toEqual({ text: "R", caret: 1 });
  expect(eraseBack("R\nU", 2)).toEqual({ text: "RU", caret: 1 });
  expect(eraseBack("R U F", 2, 5)).toEqual({ text: "R ", caret: 2 });
  expect(eraseBack("R // ab", 7).text).toBe("R // a");
  expect(eraseBack("", 0)).toEqual({ text: "", caret: 0 });
});

it("starts a new step on a new line", () => {
  expect(newStep("R U ", 4)).toEqual({ text: "R U\n", caret: 4 });
  expect(newStep("R U F", 3)).toEqual({ text: "R U\nF", caret: 4 });
});

it("writes a step's name on its line and takes it off", () => {
  expect(labelLine("R U\nF", 0, "cross").text).toBe("R U // cross\nF");
  expect(labelLine("R U // cross\nF", 0, "xcross").text).toBe(
    "R U // xcross\nF",
  );
  expect(labelLine("R U // cross", 0, null).text).toBe("R U");
});

it("names the finished steps from the cube and leaves the line being written", () => {
  const text = LINES.slice(0, 3).join("\n");
  const named = nameSteps(text, text.length, { ...given, busy: 2 });
  expect(named.text).toBe(
    "F R' D' L2 F' D // cross\nR' U' R // 1st pair\nL U L'",
  );
  // The caret was at the end of the line being written: it still is.
  expect(named.caret).toBe(named.text.length);
});

it("turns a cross into an xcross where a pair came with it, and keeps a person's own words", () => {
  const lines = [LINES[0], ...LINES.slice(2)];
  const scramble = undo(lines.join(" "));
  const text = `${lines[0]} // cross\n${lines[1]} // my favourite pair\n${lines[2]}`;
  expect(nameSteps(text, 0, { ...given, scramble }).text.split("\n")).toEqual([
    `${lines[0]} // xcross`,
    `${lines[1]} // my favourite pair`,
    `${lines[2]} // 3rd pair`,
  ]);
  expect(
    nameSteps(`${lines[0]}`, 0, { ...given, scramble, language: "ru" }).text,
  ).toBe(`${lines[0]} // X-кросс`);
  expect(
    nameSteps(LINES[0] as string, 0, { ...given, language: "ru" }).text,
  ).toBe(`${LINES[0]} // крест`);
});

it("gives the block cubers paste, with the names read from the cube", () => {
  const block = shareBlock({
    head: "10.00  3×3",
    scramble: SCRAMBLE,
    text: LINES.join("\n"),
    size: 3,
    method: "cfop",
    metric: "stm",
    timeMs: 10000,
    language: "en",
  });
  const rows = block.split("\n");
  expect(rows[0]).toBe("10.00  3×3");
  expect(rows[1]).toBe(`Scramble: ${SCRAMBLE}`);
  expect(rows[3]).toBe("F R' D' L2 F' D // cross");
  expect(rows.at(-3)).toBe("U // AUF");
  expect(rows.at(-1)).toBe("41 STM, 4.10 TPS");
});

it("counts the total, with turns per second only when there is a time", () => {
  const recon = parseReconstruction("z2\nR U R' U'", 3);
  expect(totalsText(recon, "stm", 2000)).toBe("4 STM, 2.00 TPS");
  expect(totalsText(recon, "etm", 0)).toBe("4 ETM");
  expect(
    totalsText(parseReconstruction("// nothing yet", 3), "stm", 2000),
  ).toBeNull();
});

it("puts a recorded split beside the last line of its part, or beside none", () => {
  const text = [
    "z2 // inspection",
    "R // cross",
    "U // 1st pair",
    "F // 2nd pair",
    "D // OLL",
    "L // PLL",
    "U // AUF",
  ].join("\n");
  const recon = parseReconstruction(text, 3);
  const parts = (names: string[]) =>
    names.map((name, index) => ({ name, durationMs: 1000 + index }));
  expect(splitTimes(recon, parts(["Cross", "F2L", "OLL", "PLL"]))).toEqual([
    null,
    1000,
    null,
    1001,
    1002,
    null,
    1003,
  ]);
  expect(splitTimes(recon, parts(["Cross", "F2L", "LL"]))).toEqual([
    null,
    1000,
    null,
    1001,
    null,
    null,
    1002,
  ]);
  // A split nobody wrote a step for, or a line no split covers: no times at all.
  expect(
    splitTimes(recon, parts(["Cross", "F2L", "OLL", "PLL", "Extra"])),
  ).toEqual(recon.lines.map(() => null));
  const loose = parseReconstruction("R // cross\nU\nF // OLL", 3);
  expect(splitTimes(loose, parts(["Cross", "LL"]))).toEqual([null, null, null]);
  expect(splitTimes(recon, undefined)).toEqual(recon.lines.map(() => null));
});
