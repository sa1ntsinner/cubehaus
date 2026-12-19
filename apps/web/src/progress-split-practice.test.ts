import { createStore, migrate } from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { expect, test } from "vitest";
import { practiceSession, splitPractice } from "./progress-split-practice";
import { parseTrainersRoute } from "./trainers/route";
import { trainersAfter, wayBack } from "./trainers/trainers-return";

function sample(index = 0, increase = 800) {
  return Array.from({ length: 24 }, (_, i) => {
    const splits = ["Cross", "F2L", "OLL", "PLL"].map((name, k) => ({
      name,
      durationMs:
        ([1800, 8000, 2500, 2200][k] ?? 0) +
        (k === index && i < 12 ? increase : 0),
    }));
    return {
      sessionId: "chosen",
      event: "333" as const,
      dnf: false,
      plus2: 0,
      splits,
      timeMs: splits.reduce((t, s) => t + s.durationMs, 0),
    };
  });
}
test("a larger median for a named phase, not the longest stage, selects exactly one practice route", () => {
  for (const [i, id] of ["cross", "f2l", "oll", "pll"].entries()) {
    const result = splitPractice(sample(i, 2000), "chosen");
    expect(result).toBeTruthy();
    const route = result?.route ?? "";
    expect(parseTrainersRoute(route)).toMatchObject({ id, mode: "practice" });
    if (id === "pll" || id === "oll")
      expect(parseTrainersRoute(route).way).toBe("cube");
    if (id === "f2l") expect(parseTrainersRoute(route).group).toBe("cases");
    const from = trainersAfter(null, "#/progress", route, 1);
    if (!from) throw Error("No way back");
    expect(from.route).toBe("#/progress");
    expect(wayBack(from, 2)).toEqual({ steps: 1 });
  }
  expect(splitPractice(sample(), "chosen")).toMatchObject({
    name: "Cross",
    previous: 1800,
    current: 2600,
  });
});
test("no advice from missing, inconsistent, sparse or weak evidence", () => {
  expect(splitPractice(sample().slice(1), "chosen")).toBeNull();
  expect(splitPractice(sample(), "other")).toBeNull();
  expect(splitPractice(sample(1, 800), "chosen")).toBeNull();
  expect(splitPractice(sample(0, 100), "chosen")).toBeNull();
  for (const change of [
    { dnf: true },
    { plus2: 1 },
    { splits: [] },
    { timeMs: 1 },
    { sessionId: "other" },
  ]) {
    const rows = sample();
    Object.assign(rows[0] ?? {}, change);
    expect(splitPractice(rows, "chosen")).toBeNull();
  }
  {
    const rows = sample();
    const recent = sample(0, 0);
    rows.splice(0, 4, ...recent.slice(0, 4));
    expect(splitPractice(rows, "chosen")).toBeNull();
  }
  const unnamed = sample();
  for (const row of unnamed) for (const part of row.splits) part.name = "1";
  expect(splitPractice(unnamed, "chosen")).toBeNull();
});
test("only the chosen 3x3 session with trainers enabled is eligible", () => {
  const scope = { kind: "session", id: "selected", event: "333" } as const;
  expect(practiceSession(scope, true)).toBe("selected");
  expect(practiceSession(scope, false)).toBeUndefined();
  expect(practiceSession({ ...scope, event: "333oh" }, true)).toBeUndefined();
  expect(practiceSession({ ...scope, kind: "folder" }, true)).toBeUndefined();
  expect(
    practiceSession(
      { kind: "selection", ids: ["one", "two"], event: "333" },
      true,
    ),
  ).toBeUndefined();
});

test("LL does not name OLL or PLL and a change of preset breaks the comparison", () => {
  const rows = sample(2);
  const three = rows.map((row) => {
    const splits = row.splits.slice(0, 2);
    splits.push({
      name: "LL",
      durationMs: row.splits.slice(2).reduce((t, p) => t + p.durationMs, 0),
    });
    return { ...row, splits };
  });
  expect(splitPractice(three, "chosen")).toBeNull();
  expect(
    splitPractice([...rows.slice(0, 12), ...three.slice(12)], "chosen"),
  ).toBeNull();
});

test("reads only the selected session in newest-first order, independent of the timer", async () => {
  const db = createNodeDb(":memory:");
  try {
    await migrate(db);
    const store = createStore(db);
    const timer = await store.sessions.create({ event: "333", name: "Timer" });
    const chosen = await store.sessions.create({ event: "333", name: "Other" });
    for (const [i, row] of sample(3, 700).entries()) {
      for (const sessionId of [timer.id, chosen.id]) {
        await store.solves.add({
          ...row,
          sessionId,
          id: `${sessionId}${i}`,
          startedAt: 1000 - i,
          inspectionMs: null,
          scramble: "R U",
          input: "touch",
          comment: null,
          dnf: sessionId === timer.id && i === 0,
        });
      }
    }
    const read = async (id: string) =>
      splitPractice(await store.solves.page(id, { limit: 24 }), id);
    expect(await read(timer.id)).toBeNull();
    expect(await read(chosen.id)).toMatchObject({
      name: "PLL",
      current: 2900,
      previous: 2200,
    });
  } finally {
    await db.close();
  }
});

test("a uniform slowdown across all parts does not single out a stage", () => {
  const rows = sample(0, 0);
  for (const row of rows.slice(0, 12)) {
    for (const part of row.splits) part.durationMs *= 2;
    row.timeMs *= 2;
  }
  expect(splitPractice(rows, "chosen")).toBeNull();
});
