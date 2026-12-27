import { describe, expect, it } from "vitest";
import { practiceOf } from "./spots";

describe("practiceOf", () => {
  it("leads a solve's mark to its step's trainer; a lockup to none", () => {
    expect(practiceOf("cross", {})?.route).toBe(
      "#/trainers/cross/practice/cross",
    );
    expect(practiceOf("oll", {})?.route).toBe(
      "#/trainers/oll/practice/recognise",
    );
    expect(practiceOf("pll", {})?.route).toBe(
      "#/trainers/pll/practice/recognise",
    );
    // F2L: the slot with the most cases in Mine, on Mine.
    expect(practiceOf("f2l", {})).toEqual({
      route: "#/trainers/f2l/practice",
      choices: [],
    });
    expect(practiceOf("f2l", { f2l: 1, "f2l-back": 2 })).toEqual({
      route: "#/trainers/f2l-back/practice",
      choices: [["trainer.pool.f2l-back", "mine"]],
    });
    expect(practiceOf("lockup", {})).toBeNull();
  });

  it("starts F2L on the case the person named, only for F2L", () => {
    const named = { set: "f2l-left", caseId: "f2l-left-23" };
    expect(practiceOf("f2l", {}, named)).toEqual({
      route: "#/trainers/f2l-left/practice",
      choices: [["trainer.pool.f2l-left", "mine"]],
      first: named,
    });
    expect(practiceOf("pll", {}, named)?.first).toBeUndefined();
  });
});
