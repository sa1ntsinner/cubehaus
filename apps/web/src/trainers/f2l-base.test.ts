import { loadBase, loadPairs, pairSets, ranked } from "@cubehaus/algs/base";
import { cubeState } from "@cubehaus/cube";
import { crossSolved, slotsSolved } from "@cubehaus/cube/pieces";
import { describe, expect, it } from "vitest";
import {
  casePosition,
  comparable,
  ESTIMATE_DIGITS,
  freeAnswer,
  gapText,
  inverse,
  lostShown,
  nextAfter,
  openPosition,
  secondsText,
  verdictOf,
  waySaid,
} from "./f2l-base";

// A fixed sequence, so a failure can be played again.
function seeded(seed: number) {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return value / 2147483647;
  };
}

describe("the F2L trainer's positions", () => {
  it("keeps the cross and leaves exactly the pairs asked for open", () => {
    const random = seeded(7);
    for (const count of [2, 3, 4]) {
      for (let i = 0; i < 20; i++) {
        const { setup, state, open } = openPosition(count, random);
        expect(crossSolved(state)).toBe(true);
        expect(open.length).toBe(count);
        expect(cubeState(3, setup)).toEqual(state);
      }
    }
  });

  it("opens the filtered slots first", () => {
    const random = seeded(11);
    for (let i = 0; i < 20; i++) {
      const { open } = openPosition(1, random, ["BL"]);
      expect(open).toEqual(["BL"]);
    }
  });

  it("undoes moves exactly", () => {
    const moves = "R U2 F' D L'";
    expect(cubeState(3, `${moves} ${inverse(moves)}`)).toEqual(
      cubeState(3, ""),
    );
  });
});

describe("the base's answers for the trainer", () => {
  it("ranks every open pair and judges a pick against the best", async () => {
    const pairs = await loadPairs();
    const random = seeded(3);
    const { state, open } = openPosition(3, random);
    const ranking = pairs.rankPairs(state, "fast");
    expect(ranking.map((option) => option.slot).sort()).toEqual(
      [...open].sort(),
    );
    const best = ranking[0];
    const worst = ranking.at(-1);
    if (!best || !worst) throw Error("no ranking");
    expect(verdictOf(ranking, best.slot)).toEqual({ verdict: "best", lost: 0 });
    const last = verdictOf(ranking, worst.slot);
    expect(last.lost).toBeCloseTo(worst.cost - best.cost);
    // The picture after the answer plays the best pair on the setup: the base's after().
    const { setup } = openPosition(3, seeded(3));
    expect(cubeState(3, `${setup} ${best.moves}`)).toEqual(
      pairs.after(state, best),
    );
  });

  it("says of the next pair what is true of the cube shown after the best one", async () => {
    const pairs = await loadPairs();
    const random = seeded(5);
    let said = 0;
    for (let i = 0; i < 60; i++) {
      const { setup, state } = openPosition(2 + (i % 3), random);
      const best = pairs.rankPairs(state, "fast")[0];
      if (!best) throw new Error("no pair");
      const then = nextAfter(pairs, state, best);
      if (!then) continue;
      said++;
      const end = cubeState(3, `${setup} ${best.moves} ${then.follow}`);
      expect(
        slotsSolved(end),
        `${setup} | ${best.moves} | ${then.follow}`,
      ).toEqual(expect.arrayContaining([best.slot, then.next]));
    }
    expect(said).toBeGreaterThan(10);
  });

  it("sets up the named case and finds an answer that is never slower with free slots", async () => {
    const pairs = await loadPairs();
    const set = await loadBase(pairSets.FR);
    const random = seeded(5);
    for (const entry of set.cases.slice(0, 12)) {
      const insertion = ranked(pairSets.FR, entry, "fast")[0]?.moves;
      if (!insertion) continue;
      const { state } = casePosition("FR", insertion, ["FL", "BR"], random);
      expect(crossSolved(state)).toBe(true);
      expect(slotsSolved(state)).toContain("BL");
      const plain = pairs.options("FR", state, [], "fast")[0];
      expect(plain?.caseId).toBe(entry.id);
      const answer = freeAnswer(pairs, state, "FR", ["FL", "BR"], "fast");
      expect(answer.best).not.toBeNull();
      expect(answer.saved).toBeGreaterThanOrEqual(0);
    }
  });
});

it("a set-up never turns one side twice in a row", () => {
  const random = seeded(5);
  for (let i = 0; i < 20; i++) {
    const { setup } = casePosition("FR", "U2 U R U' R'", ["FL"], random);
    const sides = setup.split(" ").map((move) => move.replace(/[2']/g, ""));
    expect(sides.filter((side, k) => side === sides[k - 1])).toEqual([]);
  }
});

describe("the seconds on one screen", () => {
  it("say a difference as the figures shown make it", () => {
    // 0.46 and 0.36 read 0.5 and 0.4 to one place, a saving of 0.1, not 0.2 or 0.10.
    const digits = ESTIMATE_DIGITS;
    expect(digits).toBe(1);
    expect(gapText(0.46, 0.36, digits)).toBe("0.1");
    expect(comparable(0.12)).toBe(true);
    expect(comparable(0.3)).toBe(true);
    expect(comparable(0.31)).toBe(false);
    expect(gapText(1.44, 0.56, 1)).toBe("0.8");
    // A figure on the edge reads as its difference is counted: 0.705 - 0.34 = 0.37.
    expect(secondsText(0.705, 2)).toBe("0.71");
    expect(gapText(0.705, 0.34, 2)).toBe("0.37");
  });
});

it("what a learner reads puts the pairs in without turning the cube", async () => {
  const pairs = await loadPairs();
  const random = seeded(9);
  let followed = 0;
  for (let i = 0; i < 90; i++) {
    const { setup, state } = openPosition(2 + (i % 3), random);
    const ranking = pairs.rankPairs(state, "fast");
    for (const option of ranking) {
      const moves = waySaid(option.moves, true);
      expect(moves).not.toMatch(/[xyzd]/);
      expect(slotsSolved(cubeState(3, `${setup} ${moves}`))).toContain(
        option.slot,
      );
    }
    const best = ranking[0];
    const then = best && nextAfter(pairs, state, best);
    if (!best || !then) continue;
    followed++;
    const line = [setup, best.moves, then.follow].map((x) => waySaid(x, true));
    const end = slotsSolved(cubeState(3, line.filter(Boolean).join(" ")));
    expect(end).toContain(best.slot);
    expect(end).toContain(then.next);
  }
  expect(followed).toBeGreaterThan(3);
});

it("one answer's loss is the same number in the answer and in the last twenty", async () => {
  const pairs = await loadPairs();
  const random = seeded(4);
  for (let i = 0; i < 40; i++) {
    const { state } = openPosition(3, random);
    const ranking = pairs.rankPairs(state, "fast");
    const [best, ...rest] = ranking;
    for (const mine of rest)
      expect(secondsText(lostShown(ranking, mine.slot))).toBe(
        gapText(mine.cost, best?.cost ?? 0, ESTIMATE_DIGITS),
      );
  }
});
