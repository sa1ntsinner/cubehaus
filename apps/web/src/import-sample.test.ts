import { expect, it } from "vitest";
import { importSample } from "./import";

it("ranks the file by final time, counting penalties and keeping the matching scramble", () => {
  const row = { timeMs: 8000, plus2: 1, dnf: false, scramble: "R" };
  expect(
    importSample([
      row,
      { ...row, plus2: 2, timeMs: 7000 },
      { ...row, dnf: true, timeMs: 3000, plus2: 0 },
      { ...row, scramble: "U", timeMs: 9800, plus2: 0 },
    ]),
  ).toEqual({ penalized: 2, dnf: 1, best: { ms: 9800, scramble: "U" } });
  expect(importSample([{ ...row, dnf: true, plus2: 0 }]).best).toBeNull();
});
