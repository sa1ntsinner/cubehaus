import { describe, expect, it } from "vitest";
import { antiMoves, isAnti } from "./anti-cll";
import { TWO_ADJ } from "./data/two-adj";
import { TWO_ANTI } from "./data/two-anti";
import { TWO_CLL } from "./data/two-cll";
import { TWO_DIAG } from "./data/two-diag";
import { fixedFrame } from "./family";
import { cllPicture, pictureOf } from "./pictures";
import { applyTwo, SOLVED, sameTwo } from "./two";
import { goalOf } from "./two-build";
import {
  acrossOf,
  bottomBars,
  classesOf,
  inSet,
  membersOf,
  stateFromKey,
  stateKey,
  upright,
} from "./two-cases";
import { cllName, diagName } from "./two-names";

const flat = (moves: string) => fixedFrame(moves).join(" ");
const solved = (
  from: ReturnType<typeof stateFromKey>,
  auf: number,
  moves: string,
) =>
  goalOf("two-diag").some((g) =>
    sameTwo(
      g,
      upright(
        applyTwo(from, `${["", "U", "U2", "U'"][auf]} ${flat(moves)}`.trim()),
      ),
    ),
  );

describe("EG-1, EG-2 and Anti-CLL on the 2×2's model", () => {
  it("EG-1 has the bottom's corners swapped side by side, EG-2 across", () => {
    for (const [cases, set, bars] of [
      [TWO_ADJ, "two-adj", 1],
      [TWO_DIAG, "two-diag", 0],
    ] as const)
      for (const c of cases) {
        const s = stateFromKey(c.state);
        expect(inSet(set, s), c.id).toBe(true);
        expect(bottomBars(s), c.id).toBe(bars);
      }
  });

  it("one swap of both layers joins every CLL state to one EG-2 state, and back", () => {
    const eg2 = classesOf("two-diag");
    const met = classesOf("two-cll").map((keys) => {
      const found = new Set(
        keys.map((key) =>
          eg2.findIndex((k) =>
            k.includes(stateKey(acrossOf(stateFromKey(key)))),
          ),
        ),
      );
      expect(found.size).toBe(1);
      return [...found][0];
    });
    expect([...met].sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual(
      eg2.map((_, i) => i),
    );
    for (const s of membersOf("two-cll"))
      expect(sameTwo(acrossOf(acrossOf(s)), s)).toBe(true);
  });

  it("every algorithm solves its case, and is a CLL algorithm of the case it names with the swap after it", () => {
    const cll = new Map(TWO_CLL.map((c) => [c.id, c]));
    const twins = new Map(TWO_DIAG.map((c) => [c.id, c]));
    expect(TWO_ANTI).toHaveLength(43);
    for (const c of TWO_ANTI) {
      expect(isAnti(c.id)).toBe(true);
      const twin = twins.get(c.id.replace("two-anti-", "two-diag-"));
      expect.assert(twin, c.id);
      expect(twin.label).toBe(c.label);
      expect(diagName(c.state)).toBe(c.label);
      expect(twin.swap).toEqual(c.swap);
      const from = c.swap?.cll ? cll.get(c.swap.cll) : null;
      expect(from?.label ?? null, c.id).toBe(c.swap?.label);
      for (const a of [...c.algs, ...(c.retiredAlgs ?? [])])
        for (const moves of [a.moves, ...(a.aliases ?? [])])
          expect(solved(stateFromKey(c.state), a.auf, moves), moves).toBe(true);
      if (from) {
        expect(c.algs[0]?.moves).toBe(antiMoves(from.algs[0]?.moves as string));
        expect(cllPicture(c)).toBe(pictureOf(from));
      } else expect(c.algs[0]?.moves).toBe("R2 F2 R2");
    }
  });

  it("a pair on a side in the CLL case is two opposite colours in the EG-2 one", () => {
    const across: Record<string, string> = { F: "B", B: "F", R: "L", L: "R" };
    for (const c of TWO_ANTI) {
      const now = pictureOf(c);
      const cll = cllPicture(c);
      for (const i of [4, 6, 8, 10])
        if (cll[i] !== "U" && cll[i] === cll[i + 1])
          expect(across[now[i] as string], `${c.label} ${i}`).toBe(now[i + 1]);
    }
  });

  it("joins the swap to the turn an algorithm ends on, however the cube is held there", () => {
    expect(antiMoves("R U R' U R U2 R'")).toBe("R U R' U R U2 R F2 R2");
    expect(antiMoves("F R U R' U' F'")).toBe("F R U R' U' F R2 F2");
    // A closing turn of the top does nothing here; a half turn meets the swap's and goes.
    expect(antiMoves("R2 U2 R' U2 R2 U'")).toBe("R2 U2 R' U2 F2 R2");
    expect(antiMoves("x R D R'")).toBe("x R D R U2 R2");
  });

  it("CLL's names are COLL's, whose corners they are", () => {
    // Sune and Anti-Sune, played from solved backwards.
    const of = (inverse: string) =>
      cllName(stateKey(upright(applyTwo(SOLVED, inverse))));
    expect(of("R U2 R' U' R U' R'")).toMatch(/^S /);
    expect(of("R U R' U R U2 R'")).toMatch(/^AS /);
    expect(new Set(TWO_CLL.map((c) => cllName(c.state))).size).toBe(42);
  });
});
