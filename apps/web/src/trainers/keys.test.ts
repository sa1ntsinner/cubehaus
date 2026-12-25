import { expect, test } from "vitest";
import { exerciseKeys } from "./keys";

test("the lists of Time attack and Metronome name the key that starts the timer", () => {
  for (const of of ["attack", "slow"] as const) {
    expect(exerciseKeys(of, "en")[0]?.keys).toEqual(["Space"]);
    expect(
      exerciseKeys(of, "ru", undefined, ["ControlLeft", "ControlRight"])[0]
        ?.keys,
    ).toEqual(["ControlLeft", "ControlRight"]);
  }
  // Elsewhere Space is Space, whatever starts the timer.
  expect(exerciseKeys("cross", "en", undefined, ["KeyB"])[0]?.keys).toEqual([
    "Space",
  ]);
});
