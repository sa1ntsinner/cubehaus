import { loadTrainerSet } from "@cubehaus/algs/trainer";
import { expect, test } from "vitest";
import { lineOf, oneOfEachLine } from "./alg-line";
import { plainMoves } from "./learn/algs";
import { pictureStart } from "./learn/case-moves";

const none: ReadonlySet<string> = new Set();

test("a learner's list of F2L writes no line twice, whichever algorithm is in use", async () => {
  let dropped = 0;
  for (const set of ["f2l", "f2l-left", "f2l-back", "f2l-back-left"] as const)
    for (const c of await loadTrainerSet(set)) {
      const from = pictureStart(set, c, undefined);
      const line = (alg: (typeof c.algs)[number]) =>
        lineOf(set, alg, from, plainMoves).moves.join(" ");
      const listed = oneOfEachLine(
        set,
        c.algs,
        from,
        plainMoves,
        none,
        c.algs[0],
      );
      const lines = listed.map(line);
      expect([c.label, new Set(lines).size]).toEqual([c.label, lines.length]);
      // Nothing is lost: every way to turn it is there once, the first one first.
      expect(new Set(lines)).toEqual(new Set(c.algs.map(line)));
      expect(listed[0]).toBe(c.algs[0]);
      dropped += c.algs.length - listed.length;
      // The one in use stands in the place of its line, with no second beside it.
      const last = c.algs.at(-1);
      if (!last) continue;
      const used = oneOfEachLine(set, c.algs, from, plainMoves, none, last);
      expect(used).toContain(last);
      expect(used).toHaveLength(listed.length);
      // One's own stays as it was typed, beside a shipped one it reads like.
      const own = new Set([last.moves]);
      expect(
        oneOfEachLine(set, c.algs, from, plainMoves, own, c.algs[0]),
      ).toContain(last);
    }
  expect(dropped).toBeGreaterThan(0);
});

test("a fluent list writes no line twice as it stands", async () => {
  const twice: string[] = [];
  for (const set of ["f2l", "oll", "pll", "coll", "cmll"] as const)
    for (const c of await loadTrainerSet(set)) {
      const from = pictureStart(set, c, c.algs[0]);
      const lines = c.algs.map((alg) => lineOf(set, alg, from).moves.join(" "));
      if (new Set(lines).size < lines.length) twice.push(`${set} ${c.label}`);
    }
  expect(twice).toEqual([]);
});

test("a line says as many moves as it shows", async () => {
  const alg = (await loadTrainerSet("f2l"))
    .flatMap((c) => c.algs)
    .find((each) => each.moves === "d R' U2 R U R' U' R y");
  if (!alg) throw new Error("no such line");
  // Turned with the cube it is eight moves; written without that, two turns of the top meet.
  expect(lineOf("f2l", alg, undefined).count).toBe(8);
  const plain = lineOf("f2l", alg, undefined, plainMoves);
  expect(plain.moves.slice(plain.before ? 1 : 0).join(" ")).toBe(
    "F' U2 F U F' U' F",
  );
  expect(plain.count).toBe(7);
});
