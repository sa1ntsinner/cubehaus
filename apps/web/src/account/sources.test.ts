import type { SourcePlan } from "@cubehaus/sync/choice";
import { expect, it } from "vitest";
import { span } from "./source-words";
import {
  decision,
  earlierKey,
  initialTicks,
  kindOfName,
  outcome,
  sourceRows,
} from "./sources";

const me = "me";
const first: SourcePlan = {
  mode: "first",
  device: me,
  ask: true,
  sources: [
    { device: me, solves: 12, shared: 0, trashed: 0, first: 1, last: 2 },
    { device: "mac", solves: 1240, shared: 2, trashed: 0, first: 1, last: 9 },
    { device: "gone", solves: 5, shared: 1, trashed: 0, first: 0, last: 3 },
    { device: "", solves: 10, shared: 0, trashed: 0, first: 4, last: 5 },
  ],
};
const devices = [
  { id: "s1", name: "Mac", current: false, device: "mac" },
  { id: "s2", name: "iPhone", current: true, device: me },
];

it("lists this device first and folds devices the account no longer names into one line", () => {
  const rows = sourceRows(first, devices, "phone");
  expect(rows.map((row) => [row.key, row.kind, row.name, row.solves])).toEqual([
    [me, "phone", null, 12],
    ["mac", "computer", "Mac", 1240],
    [earlierKey, "earlier", null, 15],
  ]);
  expect(rows[2]).toMatchObject({
    devices: ["gone", ""],
    shared: 1,
    first: 0,
    last: 5,
  });
});

it("states the outcome of a first sign-in, a solve both sides had counted once", () => {
  const rows = sourceRows(first, devices, "phone");
  const all = new Set(rows.map((row) => row.key));
  expect(outcome("first", rows, all)).toMatchObject({ kept: 1264, trash: 0 });
  // The Mac unticked: its solves go but the two this device also had.
  const noMac = new Set([me, earlierKey]);
  expect(outcome("first", rows, noMac)).toMatchObject({
    kept: 26,
    trash: 1238,
  });
  expect(decision("first", rows, noMac)).toEqual({ drop: ["mac"] });
  // Only this device: everything the account had alone goes to the trash.
  expect(outcome("first", rows, new Set([me]))).toMatchObject({
    kept: 12,
    trash: 1252,
  });
  // This device unticked: its solves go, but not the three the account also had.
  const accountOnly = new Set(["mac", earlierKey]);
  expect(outcome("first", rows, accountOnly)).toMatchObject({
    kept: 1255,
    trash: 9,
  });
  expect(decision("first", rows, accountOnly)).toEqual({ drop: [me] });
  expect(outcome("first", rows, new Set())).toMatchObject({ ticked: 0 });
});

it("drops and brings back by device later", () => {
  const later: SourcePlan = {
    mode: "later",
    device: me,
    ask: false,
    sources: [
      { device: me, solves: 12, shared: 0, trashed: 0, first: 1, last: 2 },
      {
        device: "mac",
        solves: 0,
        shared: 0,
        trashed: 40,
        first: null,
        last: null,
      },
    ],
  };
  const rows = sourceRows(later, devices, "phone");
  expect([...initialTicks(rows)]).toEqual([me]);
  expect(outcome("later", rows, initialTicks(rows))).toMatchObject({
    changed: false,
    kept: 12,
  });
  const both = new Set([me, "mac"]);
  expect(outcome("later", rows, both)).toMatchObject({
    kept: 52,
    back: 40,
    changed: true,
  });
  expect(decision("later", rows, both)).toEqual({ drop: [], restore: ["mac"] });
  expect(decision("later", rows, new Set(["mac"]))).toEqual({
    drop: [me],
    restore: ["mac"],
  });
});

it("names a device's picture from its name", () => {
  expect(
    ["iPhone", "iPad", "Mac", "Windows", "Web", "Телефон"].map(kindOfName),
  ).toEqual(["phone", "tablet", "computer", "computer", "browser", "phone"]);
});

it("writes a date span as short as it allows", () => {
  const now = Date.UTC(2026, 10, 25, 12);
  const day = Date.UTC(2026, 10, 25, 9);
  expect(span(day, day, "en", now)).toBe("25 Nov");
  expect(span(Date.UTC(2026, 2, 12, 9), day, "en", now)).toBe(
    "12 Mar – 25 Nov",
  );
  expect(span(Date.UTC(2025, 2, 12, 9), day, "en", now)).toBe(
    "Mar 2025 – Nov 2026",
  );
  expect(span(Date.UTC(2025, 2, 12, 9), day, "ru", now)).toBe(
    "март 2025 – нояб. 2026",
  );
  expect(span(null, null, "en", now)).toBe("");
});
