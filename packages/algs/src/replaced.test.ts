import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { loadTrainerSet, trainerSetIds } from "./load-set";
import { loadOllcp } from "./ollcp-set";
import {
  LISTS_LIVE_AT,
  MAIN_BEFORE_LISTS,
  MAIN_BEFORE_REVIEW,
  MAIN_BEFORE_SCORE,
  MAIN_CHANGES,
  mainAt,
  REVIEW_LIVE_AT,
  SCORE_LIVE_AT,
} from "./replaced";

const all = [
  ...(await Promise.all(trainerSetIds.map(loadTrainerSet))).flat(),
  ...(await loadOllcp()),
];
const cases = new Map(all.map((c) => [c.id, c]));

test("every replaced main algorithm is still among its case's algorithms", () => {
  for (const { before } of MAIN_CHANGES)
    for (const [id, moves] of Object.entries(before)) {
      const c = cases.get(id);
      expect(c, id).toBeDefined();
      expect(
        c?.algs.map((a) => a.moves),
        `${c?.label}: ${moves}`,
      ).toContain(moves);
    }
});

test("the lists' table names the cases whose main algorithm they changed, and no other", () => {
  for (const [id, moves] of Object.entries(MAIN_BEFORE_LISTS))
    expect(MAIN_BEFORE_SCORE[id] ?? cases.get(id)?.algs[0]?.moves, id).not.toBe(
      moves,
    );
  // PLL 15, OLL 24, COLL 30.
  const count = (set: string) =>
    Object.keys(MAIN_BEFORE_LISTS).filter((id) => id.startsWith(set)).length;
  expect(["pll-", "oll-", "coll-"].map(count)).toEqual([15, 24, 30]);
});

test("a case's main algorithm at a moment is the one before the next change that names it", () => {
  // PLL E: the rotation algorithm until the review, the review's find until the lists.
  const e = "pll-01231032";
  expect(mainAt(e, REVIEW_LIVE_AT - 1)).toBe(MAIN_BEFORE_REVIEW[e]);
  expect(mainAt(e, REVIEW_LIVE_AT)).toBe(MAIN_BEFORE_LISTS[e]);
  expect(mainAt(e, LISTS_LIVE_AT)).toBe(MAIN_BEFORE_SCORE[e]);
  expect(mainAt(e, SCORE_LIVE_AT)).toBeUndefined();
  // A case the review left alone: its first main stood until the lists.
  const other = Object.keys(MAIN_BEFORE_LISTS).find(
    (id) => !(id in MAIN_BEFORE_REVIEW),
  ) as string;
  expect(mainAt(other, 0)).toBe(MAIN_BEFORE_LISTS[other]);
  // A case never changed has no earlier main.
  expect(mainAt("pll-none", 0)).toBeUndefined();
});

test("the changes went live in order", () => {
  expect(new Date(REVIEW_LIVE_AT).toISOString()).toBe(
    "2026-11-23T13:32:44.000Z",
  );
  expect(LISTS_LIVE_AT).toBeGreaterThan(REVIEW_LIVE_AT);
});

test("every first attempt before scoring resolves to its exact catalog default at 3ddedc06", () => {
  const snapshot = all
    .map(
      (c) => `${c.id} ${mainAt(c.id, SCORE_LIVE_AT - 1) ?? c.algs[0]?.moves}`,
    )
    .sort()
    .join("\n");
  expect(createHash("sha256").update(snapshot).digest("hex")).toBe(
    "7acef7740f4ef7876e93783f8cef0c4e7054969f1cbc37ad309bd1dcb564a8d3",
  );
});
