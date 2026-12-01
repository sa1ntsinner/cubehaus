import { expect, test } from "vitest";
import { scoreExecution } from "./execution";
import { RESOLUTION, rank } from "./rank";

const alg = (moves: string) => ({ moves, auf: 0 });
const order = (
  options: string[],
  more: Parameters<typeof rank>[4],
  set: Parameters<typeof rank>[0] = "oll",
) => rank(set, "test-case", options.map(alg), 8, more).map((a) => a.moves);

const sune = "R U R' U R U2 R'";
const long = "R U R' U R U' R' U R U' R' U R U2 R'";
const short = "R U R'";

test("without anything said, the best execution leads and the rest follow by score", () => {
  expect(order([long, sune, short], {})).toEqual([short, sune, long]);
});

test("the established algorithm leads inside the resolution, and not outside it", () => {
  // Two algorithms for OLL 21, both in wide use, a few percent apart for the model.
  const one = "R U2 R' U' R U R' U' R U' R'";
  const other = "R U R' U R U' R' U R U2 R'";
  const [a, b] = [one, other].map(
    (m) => scoreExecution(m, { set: "oll" }).seconds,
  ) as [number, number];
  expect(Math.max(a, b) / Math.min(a, b) - 1).toBeLessThan(RESOLUTION);
  expect(order([one, other], { established: one })[0]).toBe(one);
  expect(order([one, other], { established: other })[0]).toBe(other);
  expect(order([long, short], { established: long })[0]).toBe(short);
});

test("a find of our own does not lead a case that has a public algorithm", () => {
  const isPublic = (m: string) => m !== short;
  expect(order([long, sune, short], { isPublic })).toEqual([sune, short, long]);
  // The established one still leads its tie among the public ones.
  expect(order([long, sune, short], { isPublic, established: long })[0]).toBe(
    sune,
  );
  // No public algorithm: the find leads.
  expect(order([long, short], { isPublic: () => false })[0]).toBe(short);
});

test("F2L: a readable algorithm leads inside the resolution, and a case with an idea keeps one", () => {
  const a = "R U R' U' R U R'";
  const b = "R U' R' U R U' R'";
  const readable = (x: { moves: string }) => x.moves !== a && x.moves !== short;
  expect(order([a, b], { readable }, "f2l")[0]).toBe(b);
  // Outside the resolution the unreadable one leads, unless the case had its idea.
  expect(order([short, long], { readable }, "f2l")[0]).toBe(short);
  expect(order([short, long], { readable, hadIdea: true }, "f2l")[0]).toBe(
    long,
  );
});
