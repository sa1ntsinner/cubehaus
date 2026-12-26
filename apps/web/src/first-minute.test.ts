import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { firstCue, LEARN_SOLVES } from "./first-minute";

const rest = {
  solvesTimed: 0,
  free: true,
  phase: "idle",
  inspecting: false,
  displayMs: 0,
  keys: true,
  hasSolves: false,
  inspectionOff: false,
} as const;

describe("the line of the first solves", () => {
  it("says to let go while the start is new", () => {
    expect(firstCue({ ...rest, phase: "ready" })).toBe("letGo");
    expect(
      firstCue({ ...rest, phase: "ready", keys: false, hasSolves: true }),
    ).toBe("letGo");
  });
  it("says nothing once the first solves are done, armed or not", () => {
    for (const phase of ["idle", "holding", "ready", "stopped"] as const)
      for (const inspecting of [false, true])
        expect(
          firstCue({
            ...rest,
            solvesTimed: LEARN_SOLVES,
            phase,
            inspecting,
            displayMs: 18_000,
          }),
        ).toBeUndefined();
  });
  it("walks the start with keys before the first solve only", () => {
    expect(firstCue(rest)).toBe("press");
    expect(firstCue({ ...rest, phase: "holding" })).toBe("hold");
    expect(firstCue({ ...rest, inspecting: true })).toBe("hold");
    expect(firstCue({ ...rest, inspectionOff: true })).toBe("hold");
    expect(firstCue({ ...rest, hasSolves: true })).toBeUndefined();
    expect(firstCue({ ...rest, keys: false })).toBeUndefined();
    expect(firstCue({ ...rest, phase: "running" })).toBeUndefined();
  });
  it("warns past 17 seconds and is silent under a sheet", () => {
    const late = { ...rest, inspecting: true, displayMs: 17_000 };
    expect(firstCue(late)).toBe("overTime");
    expect(firstCue({ ...late, free: false })).toBeUndefined();
  });
});

// The timer cannot be mounted here, so its source is read: the words of the first solves
// are said from firstCue's answer alone, which is told how many solves were timed.
it("is the only way the timer gets these words", () => {
  const app = readFileSync(join(import.meta.dirname, "App.tsx"), "utf8");
  const [, asked, answers] =
    app.match(
      /switch \(\s*firstCue\(\{([\s\S]*?)\}\)\s*\) \{([\s\S]*?)\n {4}\}/,
    ) ?? [];
  expect(asked).toMatch(/\bsolvesTimed,/);
  expect(asked).toContain("phase: state.phase,");
  for (const word of ["letGo", "overTime", "hold", "press"]) {
    expect(answers).toMatch(
      new RegExp(`case "${word}":\\s*return [^;]*words\\.cue\\.${word}\\b`),
    );
    expect(app.split(new RegExp(`words\\.cue\\.${word}\\b`))).toHaveLength(2);
  }
  expect(app).toContain("cue={cue}");
});
