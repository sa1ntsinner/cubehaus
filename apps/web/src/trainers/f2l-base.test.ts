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
  openPosition,
  secondsText,
  verdictOf,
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
