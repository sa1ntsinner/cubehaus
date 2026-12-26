import { parseReconstruction } from "@cubehaus/cube";
import { describe, expect, it } from "vitest";
import {
  cubeFor,
  draftSolve,
  EMPTY_DRAFT,
  eventFor,
  keepDraft,
  notRead,
  type OwnDraft,
  ownSolve,
  ownState,
  readDraft,
  saveCheck,
} from "./own-recon";
import { textFor } from "./text";

const THREE = "D2 L2 B2 U' F2 U R2 D' B2 U2 R' B U' L' D2 F' R' B' U2";
const draft = (over: Partial<OwnDraft>): OwnDraft => ({
  ...EMPTY_DRAFT,
  ...over,
});

function memory() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

describe("the draft", () => {
  it("is kept on the device and read back as it was", () => {
    const store = memory();
    const kept = draft({ scramble: THREE, time: "12.3", text: "R U // x" });
    keepDraft(store, kept);
    expect(readDraft(store)).toEqual(kept);
  });
  it("leaves no trace once empty, and reads anything else as empty", () => {
    const store = memory();
    keepDraft(store, draft({ scramble: "R" }));
    keepDraft(store, EMPTY_DRAFT);
    expect(store.items.size).toBe(0);
    store.setItem("cubehaus.recon.own", "{not json");
    expect(readDraft(store)).toEqual(EMPTY_DRAFT);
    store.setItem("cubehaus.recon.own", '{"scramble":3,"size":12}');
    expect(readDraft(store)).toEqual(EMPTY_DRAFT);
    expect(readDraft(null)).toEqual(EMPTY_DRAFT);
  });
});

describe("which cube and which event", () => {
  it("follows the scramble, else the session, and a choice by hand over both", () => {
    expect(ownState(draft({ scramble: THREE }), "444").size).toBe(3);
    expect(ownState(draft({}), "555").size).toBe(5);
    expect(ownState(draft({}), "pyram").size).toBe(3);
    expect(ownState(draft({ scramble: THREE, size: 4 }), "333").size).toBe(4);
  });
  it("keeps the session's cube while the scramble could be its", () => {
    expect(cubeFor("R U", 3)).toBe(3);
    expect(cubeFor("R U F' R2", 2)).toBe(2);
    expect(cubeFor(THREE, 2)).toBe(2);
    expect(cubeFor(`${THREE} Rw`, 3)).toBe(4);
    expect(cubeFor(`${"R U F ".repeat(10)} 3Rw`, 4)).toBe(6);
    expect(cubeFor(THREE, 5)).toBe(3);
    expect(cubeFor("", 5)).toBe(5);
    expect(cubeFor("R U F'", undefined)).toBe(2);
  });
  it("keeps the session's own event for its cube", () => {
    expect(eventFor(3, "333oh")).toBe("333oh");
    expect(eventFor(3, "444")).toBe("333");
    expect(eventFor(4, undefined)).toBe("444");
  });
  it("names the words that are not moves", () => {
    expect(ownState(draft({ scramble: "R U Q" }), "333").invalid).toEqual([
      "Q",
    ]);
  });
});

describe("saving", () => {
  it("asks for a whole scramble, a time and moves, in that order", () => {
    expect(saveCheck(draft({ scramble: "R Q", time: "9" }), 4)).toBe(
      "scramble",
    );
    expect(saveCheck(draft({ scramble: THREE }), 4)).toBe("time");
    expect(saveCheck(draft({ scramble: THREE, time: "nine" }), 4)).toBe("time");
    expect(saveCheck(draft({ scramble: THREE, time: "9.5" }), 0)).toBe("moves");
    expect(saveCheck(draft({ scramble: THREE, time: "9.5" }), 4)).toBe("ok");
  });
  it("becomes a solve entered by hand, with its scramble, time and steps", () => {
    const solve = ownSolve(
      draft({ scramble: `Scramble: ${THREE}`, time: "1:02.5+", text: "R U" }),
      { id: "s1", event: "333oh" },
      1_700_000_000_000,
    );
    expect(solve).toMatchObject({
      sessionId: "s1",
      event: "333oh",
      input: "manual",
      scramble: THREE,
      timeMs: 62_500,
      plus2: 1,
      dnf: false,
      solution: "R U",
      startedAt: 1_700_000_000_000,
    });
    expect(solve.id).not.toBe("own");
  });
  it("shows a draft without a time as a solve of no time", () => {
    const solve = draftSolve(draft({ scramble: THREE }), null, 0);
    expect(solve.timeMs).toBe(0);
    expect(solve.solution).toBeNull();
  });
});

describe("a word that is no move", () => {
  const named = (text: string, caret: number | null = text.length) =>
    notRead(parseReconstruction(text, 3), textFor("en"), caret);

  it("is not named while it is still being written", () => {
    for (const text of ["R U /", "R U 3", "R U Lq"])
      expect(named(text)).toBeNull();
    // The one before it was finished.
    expect(named("Ra U Lq")).toBe("“Ra” is not a move of a 3×3.");
  });

  it("is named once the caret is past it, or nobody writes", () => {
    expect(named("R U Lq ")).toBe("“Lq” is not a move of a 3×3.");
    expect(named("R U Lq", null)).toBe("“Lq” is not a move of a 3×3.");
  });
});
