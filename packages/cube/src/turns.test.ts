import { expect, test } from "vitest";
import { randomTurns } from "./plan";
import { algorithmName, endsWith, takenBack, tidy, undoes } from "./turns";

test("a tidy scramble never turns a side it has just turned", () => {
  expect(tidy(["R", "U", "R'"])).toBe(true);
  expect(tidy(["R", "R2"])).toBe(false);
  expect(tidy(["R", "L", "R'"])).toBe(false);
  expect(tidy(["R", "L", "U", "R'"])).toBe(true);
  expect(tidy(["Rw", "R"])).toBe(false);
});

test("an algorithm has one name however it is written", () => {
  const same = (a: string, b: string, n = 3) =>
    expect(algorithmName(a, n)).toBe(algorithmName(b, n));
  const other = (a: string, b: string, n = 3) =>
    expect(algorithmName(a, n)).not.toBe(algorithmName(b, n));
  same("R U R' U'", "U2 R U R' U'");
  same("R U R' F", "y R U R' F");
  same("R U R' F", "y F U F' L");
  same("r U R'", "L F R'");
  same("M' U M", "R' L F L' R");
  same("x R U R'", "R F R'");
  same("R L U F", "L R U F");
  same("F R U R' U' F' U", "F R U R' U' F'");
  same("F R U R' U' F' y U", "F R U R' U' F'");
  other("R U R' U' F", "R U R' U F");
  other("F R U R' U' F'", "F' L' U' L U F");
  same("R U R'", "L F L'", 2);
  same("Rw U2 Rw", "Lw F2 Lw", 4);
  same("Rw U Rw'", "3Lw F 3Lw'", 5);
  other("Rw U Rw'", "R U R'", 4);
});

test("a scramble that is an algorithm taken back is known as one", () => {
  const sexy = "R U R' U' R' F R2 U' R' U' R U R' F'";
  const back = takenBack(sexy.split(" "));
  expect(undoes(back.join(" "), sexy, 3)).toBe(true);
  expect(undoes(["U", ...back, "U2"].join(" "), sexy, 3)).toBe(true);
  expect(undoes(["R2", ...back].join(" "), sexy, 3)).toBe(false);
  let seed = 7;
  const rng = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  for (const n of [2, 3, 4, 5])
    for (let i = 0; i < 30; i++) {
      const turns = randomTurns(12, rng).join(" ");
      expect(undoes(takenBack(turns.split(" ")).join(" "), turns, n)).toBe(
        true,
      );
      expect(undoes(turns, turns, n)).toBe(false);
    }
});

test("a scramble that ends with the answer taken back is known as one", () => {
  const ends = (scramble: string, algorithm: string, n = 3) =>
    expect(endsWith(scramble, algorithm, n), `${scramble} / ${algorithm}`);
  ends("F2 L2 D B R U' R'", "R U R'").toBe(true);
  ends("F2 L2 D B R U' R' U2", "U2 R U R'").toBe(true);
  ends("F2 L2 D B R U' R'", "R U' R'").toBe(false);
  ends("F2 L2 D B R U' R' F", "R U R'").toBe(false);
  ends("F2 L2 D L R U' R'", "R U R'").toBe(true);
  ends("F2 U2 D B L F' L'", "r U L'").toBe(true);
  ends("D2 F2 B U F' R B", "y R U' L' U'").toBe(false);
  ends("D2 L2 B U B'", "y R U' R'").toBe(true);
  ends("D2 L2 B U B'", "y' R U' R'").toBe(false);
  ends("D2 L2 F B U B'", "y' L' U L").toBe(false);
  ends("D2 L2 R F U' F'", "y' R U R'").toBe(true);
  ends("D F Rw U' Rw'", "Rw U Rw'", 4).toBe(true);
});
