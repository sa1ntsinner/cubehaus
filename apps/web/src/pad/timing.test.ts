import { expect, it } from "vitest";
import { finishPhoneSolve } from "./timing";

it("records the phone's measured time even when the stop arrives much later", () => {
  const solve = finishPhoneSolve(
    {
      id: "test",
      sessionId: "current",
      event: "333",
      scramble: "R U",
      startedAt: 10000,
    },
    { type: "stop", seq: 2, attempt: 1, timeMs: 1234, inspectionMs: 15999 },
  );
  expect(solve).toMatchObject({
    sessionId: "current",
    scramble: "R U",
    timeMs: 1234,
    startedAt: 10000,
    input: "touch",
    inspectionMs: 15999,
    plus2: 1,
    dnf: false,
  });
});
