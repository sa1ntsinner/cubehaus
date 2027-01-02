import { cubeState } from "@cubehaus/cube";
import { expect, it } from "vitest";
import {
  backTo,
  fromHolding,
  pairColours,
  progressOf,
  SOLVED,
  toEnter,
  withoutLast,
  withStep,
} from "./guide-text";

const SCRAMBLE =
  "D2 L2 D L D L' D' L' D' L' D L' F D L D' L' F' L D L' D' L D L' D' R' D R D2 R D' R' D L' D L D' U B R U2 F' L";
const LINES = [
  "z2 R' F D2 L' B' D'",
  "U R' U' R",
  "U' L U L'",
  "U2 L' U' L",
  "U R U' R' U R U' R'",
  "F R U R' U' F'",
  "R U' R U R U R U' R' U' R2 U2",
];
const written = (n: number) =>
  LINES.slice(0, n).reduce((text, line) => withStep(SCRAMBLE, text, line), "");

it("names every confirmed step and says which comes next", () => {
  for (let n = 0; n <= LINES.length; n++)
    expect(progressOf(SCRAMBLE, written(n))?.at).toBe(n);
  expect(written(7).split("\n").at(0)).toBe("z2 R' F D2 L' B' D' // cross");
  expect(written(2).split("\n").at(-1)).toBe("U R' U' R // 1st pair");
  expect(progressOf(SCRAMBLE, written(7))?.at).toBe(SOLVED);
  expect(progressOf(SCRAMBLE, written(3))?.cross?.join(" ")).toBe(LINES[0]);
});

it("steps back one line, or to any step that was made", () => {
  expect(withoutLast(written(5))).toBe(written(4));
  expect(backTo(SCRAMBLE, written(6), 2)).toBe(written(2));
  expect(backTo(SCRAMBLE, `z2\n${LINES[0]?.slice(3)}`, 0)).toBe("");
});

it("keeps a last algorithm open until the top is turned home", () => {
  const short = withStep(
    SCRAMBLE,
    written(6),
    (LINES[6] as string).replace(/ U2$/, ""),
  );
  expect(progressOf(SCRAMBLE, short)?.at).toBe(6);
  expect(progressOf(SCRAMBLE, withStep(SCRAMBLE, short, "U2"))?.at).toBe(
    SOLVED,
  );
});

it("asks about a solve that is not all there, and about no other", () => {
  const next = (text: string) => toEnter(progressOf(SCRAMBLE, text));
  expect(next("")?.at).toBe(0);
  expect(next(written(3))?.at).toBe(3);
  expect(next(written(7))).toBeNull();
  expect(next("R U hello")).toBeNull();
  // Seventeen moves and no cross: another method.
  expect(next("R U ".repeat(8))?.at).toBe(0);
  expect(next("R U ".repeat(9))).toBeNull();
});

it("has no place for a text that is not all moves", () => {
  expect(progressOf(SCRAMBLE, "R U hello")).toBeNull();
});

it("reads a typed cross from the person's own holding", () => {
  const bare = (LINES[0] as string).slice(3);
  expect(fromHolding(SCRAMBLE, bare, "DF")).toBe(LINES[0]);
  expect(fromHolding(SCRAMBLE, LINES[0] as string, "DF")).toBe(LINES[0]);
  expect(fromHolding(SCRAMBLE, "R U", "DF")).toBe("R U");
});

it("knows a pair by its colours, however the cube is held", () => {
  expect(pairColours(cubeState(3, "z2"), "U", "FR")).toEqual(["F", "L"]);
  expect(pairColours(cubeState(3, ""), "U", "FR")).toEqual(["B", "R"]);
});

it("recognises a saved final step by the name its moves earn", () => {
  const done = written(7);
  expect(progressOf(SCRAMBLE, done)?.finishedStep).toBe(true);
  expect(progressOf(SCRAMBLE, written(6))?.finishedStep).toBe(false);
  expect(progressOf(SCRAMBLE, LINES.join("\n"))?.finishedStep).toBe(false);
  expect(
    progressOf(SCRAMBLE, done.replace("// PLL", "// note"))?.finishedStep,
  ).toBe(false);
});

it("taking back an appended step leaves the editor's spacing and comments intact", () => {
  const typed = `${LINES[0]} // cross\n\n// next pair\n`;
  expect(withoutLast(withStep(SCRAMBLE, typed, "U R' U' R"))).toBe(typed);
});

it("recognises a saved pair only when its moves earn its name", () => {
  const pair = written(2);
  expect(progressOf(SCRAMBLE, pair)?.namedStep).toBe(true);
  expect(progressOf(SCRAMBLE, pair.replace("1st", "2nd"))?.namedStep).toBe(
    false,
  );
  expect(progressOf(SCRAMBLE, `${pair}\n// 1st pair`)?.namedStep).toBe(false);
});

it("distinguishes bare moves from notes and empty lines after a step", () => {
  const bare = (line: string) =>
    progressOf(SCRAMBLE, `${written(1)}\n${line}`)?.bareMoves;
  expect(bare("R U2 R'")).toBe(true);
  for (const line of ["", "  ", "// note", "R //", "R // cross"])
    expect(bare(line)).toBe(false);
});
