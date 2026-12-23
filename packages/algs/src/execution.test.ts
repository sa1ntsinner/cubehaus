import { describe, expect, test } from "vitest";
import { scoreExecution } from "./execution";
import { calibration, timed } from "./execution-fixtures";
import { loadTrainerSet, trainerSetIds } from "./load-set";
import { loadOllcp } from "./ollcp-set";
import { rank } from "./rank";

describe("calibration", () => {
  test.each(calibration)(
    "$label: the algorithm cubers prefer is the cheaper execution",
    ({ set, preferred, alternative }) => {
      expect(scoreExecution(preferred, { set }).seconds).toBeLessThan(
        scoreExecution(alternative, { set }).seconds,
      );
    },
  );

  test.each(timed)(
    "$label takes about as long as a fast solver's",
    ({ set, moves, seconds, within }) => {
      const { raw } = scoreExecution(moves, { set, before: 0, after: 0 });
      expect(Math.abs(raw - seconds)).toBeLessThan(within);
    },
  );
});

describe("the execution found", () => {
  const plain = { before: 0, after: 0 } as const;

  test("the sexy move is the right wrist, the right index and the left index", () => {
    expect(scoreExecution("R U R' U'", plain).fingering).toBe(
      "R (right wrist) · U (right index flick) · R' (right wrist) · U' (left index flick)",
    );
  });

  test("the starting grip is chosen: a half turn starts with the thumb away from home", () => {
    const { fingering, regrips } = scoreExecution("R2 U R2", plain);
    expect(fingering).toMatch(
      /^R2 \(start thumb (under|on top), right wrist\)/,
    );
    expect(regrips).toBe(0);
  });

  test("a wrist that cannot turn further regrips, and the regrip is counted and paid", () => {
    const three = scoreExecution("R U R U R U", plain);
    expect(three.regrips).toBeGreaterThan(0);
    expect(three.fingering).toContain("regrip");
    expect(three.raw).toBeGreaterThan(
      scoreExecution("R U R' U R U", plain).raw,
    );
  });

  test("a regrip made while the other hand turns costs less than one that stops the algorithm", () => {
    // The left index turns U' while the right hand comes back for its third R.
    const hidden = scoreExecution("R U' R U' R", plain);
    expect(hidden.fingering).toContain("meanwhile");
    expect(hidden.raw).toBeLessThan(scoreExecution("R U R U R", plain).raw);
  });

  test("opposite faces turn together; the same finger twice does not", () => {
    const together = scoreExecution("U D", plain).raw;
    const apart =
      scoreExecution("U", plain).raw + scoreExecution("D", plain).raw;
    expect(together).toBeLessThan(apart);
    // U then U' then U again by one index has to wait for the finger.
    expect(scoreExecution("R' D' R D'", plain).raw).toBeGreaterThan(
      scoreExecution("R' D' R U'", plain).raw,
    );
  });

  test("changing the hand that holds the cube is paid for", () => {
    expect(scoreExecution("R U L U R U L", plain).raw).toBeGreaterThan(
      scoreExecution("R U R' U R U R'", plain).raw,
    );
    expect(scoreExecution("R U L", plain).fingering).toContain(
      "take the hold over",
    );
  });

  test("a wide u is the bottom layer's trick and a new hold", () => {
    expect(scoreExecution("u", plain).fingering).toContain("ring");
    expect(scoreExecution("u", plain).raw).toBeGreaterThan(
      scoreExecution("D", plain).raw,
    );
  });

  test("the parts add up, and the counts are the usual metrics", () => {
    const x = scoreExecution("x R2 U2 M2 x'", { set: "oll" });
    expect(x.seconds).toBeCloseTo(x.raw + x.risk + x.strain + x.flow);
    expect([x.stm, x.htm, x.qtm, x.rotations]).toEqual([3, 4, 8, 2]);
  });
});

describe("what follows", () => {
  test("a rotation costs time everywhere and view most of all between pairs", () => {
    const f2l = scoreExecution("R U R' y R U R'", { set: "f2l" });
    const oll = scoreExecution("R U R' y R U R'", { set: "oll" });
    expect(f2l.flow).toBeGreaterThan(oll.flow);
    expect(oll.flow).toBeGreaterThan(0);
  });

  test("a cube left turned is the next step's cost, except when the solve is over", () => {
    expect(scoreExecution("x R U R'", { set: "oll" }).flow).toBeGreaterThan(
      scoreExecution("x R U R' x'", { set: "oll" }).flow,
    );
    // PLL: the last rotation is not made at all.
    expect(scoreExecution("x R U R' x'", { set: "pll", after: 0 }).raw).toBe(
      scoreExecution("x R U R'", { set: "pll", after: 0 }).raw,
    );
  });

  test("a hand left away from home is paid by the next step, not by the last one", () => {
    expect(scoreExecution("R U R' U R", { set: "oll" }).flow).toBeGreaterThan(
      scoreExecution("R U R' U R U' R'", { set: "oll" }).flow,
    );
    expect(scoreExecution("R U R' U R", { set: "pll", after: 0 }).flow).toBe(0);
  });

  test("U turns before and after are made, and join the algorithm's own", () => {
    const bare = scoreExecution("R U R'", { set: "pll", before: 0, after: 0 });
    const both = scoreExecution("R U R'", { set: "pll", before: 1, after: 2 });
    expect(both.raw).toBeGreaterThan(bare.raw);
    // U' before an algorithm that starts with U is no turn at all.
    expect(
      scoreExecution("U R U' R'", { set: "f2l", before: 3 }).raw,
    ).toBeLessThan(scoreExecution("U R U' R'", { set: "f2l", before: 0 }).raw);
    // Left out, the cost is the mean over the four of them.
    const mean =
      [0, 1, 2, 3]
        .map((before) => scoreExecution("R U R'", { set: "oll", before }).raw)
        .reduce((a, b) => a + b) / 4;
    expect(scoreExecution("R U R'", { set: "oll" }).raw).toBeCloseTo(mean);
  });
});

describe("other ways of holding the cube", () => {
  test("one hand: slower, no slices to speak of, and the table helps", () => {
    const two = scoreExecution("R U R' U'", { set: "pll" });
    const one = scoreExecution("R U R' U'", { set: "oh-pll" });
    expect(one.raw).toBeGreaterThan(two.raw);
    expect(one.fingering).not.toMatch(/left|right/);
    expect(
      scoreExecution("L F", { set: "oh-pll", table: false }).raw,
    ).toBeGreaterThan(scoreExecution("L F", { set: "oh-pll" }).raw);
    expect(
      scoreExecution("M2 U M2", { set: "oh-pll" }).seconds,
    ).toBeGreaterThan(scoreExecution("R2 U R2", { set: "oh-pll" }).seconds);
  });

  test("the right hand's one-handed set is the left's in a mirror", () => {
    expect(
      scoreExecution("L' U' L U", { set: "oh-pll-right" }).raw,
    ).toBeCloseTo(scoreExecution("R U R' U'", { set: "oh-pll" }).raw);
  });

  test("a big cube: wide and inner turns are slower and riskier, a 5×5 more so", () => {
    const outer = scoreExecution("R U R'", { set: "four-l2e" });
    const wide = scoreExecution("Rw U Rw'", { set: "four-l2e" });
    const inner = scoreExecution("2R U 2R'", { set: "four-l2e" });
    expect(wide.raw).toBeGreaterThan(outer.raw);
    expect(inner.risk).toBeGreaterThan(wide.risk);
    expect(
      scoreExecution("3Rw U 3Rw'", { set: "five-l2e" }).raw,
    ).toBeGreaterThan(scoreExecution("Rw U Rw'", { set: "five-l2e" }).raw);
    expect(scoreExecution("R U R'", { set: "five-l2e" }).raw).toBeGreaterThan(
      outer.raw,
    );
  });

  test("a 4×4's Lw is Rw and a turn of the cube: the usual parity algorithm ends upright", () => {
    const parity = "Rw U2 x Rw U2 Rw U2 Rw' U2 Lw U2 Rw' U2 Rw U2 Rw' U2 Rw'";
    expect(scoreExecution(parity, { set: "four-parity" }).flow).toBeLessThan(
      scoreExecution(`${parity} x`, { set: "four-parity" }).flow,
    );
  });
});

test("execution-led lists are in the order the scorer gives them", async () => {
  const sets = await Promise.all(
    trainerSetIds.map(async (set) => ({
      set,
      cases: await loadTrainerSet(set),
    })),
  );
  for (const { set, cases } of [
    ...sets,
    { set: "ollcp" as const, cases: await loadOllcp() },
  ])
    for (const c of cases) {
      // Independent listings take precedence in the pair and last-layer
      // sets. Their order is checked by f2l-lists and listed-order.
      if (set.startsWith("f2l") || ["pll", "oll", "coll", "cmll"].includes(set))
        continue;
      if (set.startsWith("two-")) {
        // What people print by score, then what only our search found by score.
        const cost = c.algs
          .slice(1)
          .map((a) => scoreExecution(a.moves, { set: "two-cll" }).seconds);
        const falls = cost.filter((s, i) => i && s < (cost[i - 1] as number));
        expect(falls.length, c.id).toBeLessThanOrEqual(1);
        continue;
      }
      // The default may be the established algorithm inside the model's resolution
      // (rank.ts); the rest are by score, cheapest first.
      const rest = c.algs.slice(1);
      expect(
        rank(set, c.id, rest, rest.length, {}).map((a) => a.moves),
        c.id,
      ).toEqual(rest.map((a) => a.moves));
    }
});
