import { describe, expect, it } from "vitest";
import { afterRoute, type PractisedFrom, trainerOf } from "./practice-return";

const from: PractisedFrom = {
  id: "s58",
  no: 58,
  scroll: { body: 40, box: 0 },
  trainer: "#/trainers/pll/",
};

describe("trainerOf", () => {
  it("keeps the trainer's prefix of an exercise's address", () => {
    expect(trainerOf("#/trainers/pll/practice/recognise")).toBe(
      "#/trainers/pll/",
    );
    expect(trainerOf("#/trainers/f2l-left/practice")).toBe(
      "#/trainers/f2l-left/",
    );
  });
});

describe("afterRoute", () => {
  it("keeps the solve while the trainer's own address changes", () => {
    expect(
      afterRoute(
        from,
        "#/trainers/pll/practice/recognise",
        "#/trainers/pll/practice/recognise/epll",
      ),
    ).toEqual({ from, back: null });
  });

  it("gives the solve back when the trainer is left for the timer", () => {
    for (const timer of ["", "#", "#/"])
      expect(
        afterRoute(from, "#/trainers/pll/practice/recognise", timer),
      ).toEqual({ from: null, back: from });
  });

  it("forgets it on any other screen, and on the timer after one", () => {
    for (const next of [
      "#/settings",
      "#/progress",
      "#/trainers/oll/practice/recognise",
      "#/train/pll/learn",
    ])
      expect(
        afterRoute(from, "#/trainers/pll/practice/recognise", next),
      ).toEqual({ from: null, back: null });
    expect(afterRoute(null, "#/settings", "#/")).toEqual({
      from: null,
      back: null,
    });
  });

  it("does not give it back on a way to the timer from elsewhere", () => {
    expect(afterRoute(from, "#/settings", "#/")).toEqual({
      from: null,
      back: null,
    });
  });
});
