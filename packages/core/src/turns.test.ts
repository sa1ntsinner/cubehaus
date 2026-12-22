import { expect, it } from "vitest";
import * as core from "./index";

const stream = {
  device: "gan-i4",
  clock: "cube-clock",
  recovered: 2,
  moves: Array.from(
    { length: 60 },
    (_, i) => ["U", "D2", "F'", "R", "L'", "B"][i % 6] ?? "U",
  ),
  offsets: Array.from({ length: 60 }, (_, i) => i * 137),
  rotations: [],
} as const;
it("packs 60 timed turns in under 300 ASCII bytes and round trips metadata", () => {
  const text = core.encodeTurns(stream);
  expect(text).toMatch(/^[\x21-\x7e]+$/);
  expect(text.length).toBeLessThan(300);
  expect(core.decodeTurns(text)).toEqual(stream);
});
it("keeps what the times are worth", () => {
  for (const quality of ["interrupted", "estimated"] as const)
    for (const clock of ["arrival", "cube-clock"] as const) {
      const marked = { ...stream, clock, quality };
      expect(core.decodeTurns(core.encodeTurns(marked))).toEqual(marked);
    }
});
it("separates rotations, long waits and simultaneous moves and rejects damaged streams", () => {
  const input = {
    ...stream,
    clock: "arrival" as const,
    moves: ["U", "F", "L2"],
    offsets: [0, 0, 180000],
    rotations: [
      { move: "x'", ms: 211 },
      { move: "z2", ms: 179999 },
    ],
  };
  const text = core.encodeTurns(input);
  expect(core.decodeTurns(text)).toEqual(input);
  for (const bad of ["", text.slice(0, -1), `${text}!`, `9${text.slice(1)}`])
    expect(core.decodeTurns(bad)).toBeNull();
  expect(() => core.encodeTurns({ ...input, offsets: [0, 20, 19] })).toThrow();
});
