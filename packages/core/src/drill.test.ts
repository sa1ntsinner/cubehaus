import { expect, test } from "vitest";
import { drillEvidence } from "./drill";

test("a scramble is judged by the state it leads to", () => {
  // Standard scrambles, and one that cannot be read or is not there, say nothing.
  expect(
    drillEvidence("D2 B2 U' F2 L2 U R2 D' B2 U2 L' F D2 R B' U L2 D F' R2"),
  ).toBeNull();
  expect(drillEvidence("")).toBeNull();
  expect(drillEvidence("Rw U2 x M")).toBeNull();
  // A stand-in for a scramble, too short for one.
  expect(drillEvidence("R")).toBeNull();
  // A T permutation, written as people write it, with and without a turn before it.
  const t = "R U R' U' R' F R2 U' R' U' R U R' F'";
  expect(drillEvidence(t)).toBe("drill");
  expect(drillEvidence(`U2 ${t} U'`)).toBe("drill");
  // The same case on another face.
  expect(drillEvidence("R B R' B' R' U R2 B' R' B' R B R' U'")).toBe("drill");
  // R and U alone, twenty turns.
  expect(
    drillEvidence("R U R2 U' R U2 R' U R U' R2 U R' U2 R U R2 U' R' U"),
  ).toBe("drill");
  // Every half turn read, with or without a prime.
  expect(drillEvidence("R2' U2 R2 U2 R2’ U2")).toBe("drill");
});
