import { expect, test } from "vitest";
import type { AppView } from "../app-state";
import { solvesOf333 } from "./read";

test("the 3x3 solves of every session are read, and no other puzzle's", async () => {
  const series: Record<string, { values: number[]; startedAt: number[] }> = {
    old: { values: [21_000, 22_000], startedAt: [1, 2] },
    open: { values: [18_000], startedAt: [3] },
    small: { values: [4_000], startedAt: [4] },
  };
  const store = {
    sessions: {
      switchRows: async () => [
        { id: "open", event: "333", last: { startedAt: 3 } },
        { id: "small", event: "222", last: { startedAt: 4 } },
        { id: "empty", event: "333", last: null },
        { id: "old", event: "333", last: { startedAt: 2 } },
      ],
    },
    solves: { series: async (id: string) => series[id] },
  };
  const view = { dbState: { store } } as unknown as AppView;
  expect(
    (await solvesOf333(view)).sort((one, other) => one.at - other.at),
  ).toEqual([
    { at: 1, ms: 21_000 },
    { at: 2, ms: 22_000 },
    { at: 3, ms: 18_000 },
  ]);
  expect(await solvesOf333({ dbState: null } as unknown as AppView)).toEqual(
    [],
  );
});
