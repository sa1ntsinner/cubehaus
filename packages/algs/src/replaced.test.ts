import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import CURATED from "./candidates/curated.json";
import { loadTrainerSet, trainerSetIds } from "./load-set";
import { loadOllcp } from "./ollcp-set";
import {
  LEAD_LIVE_AT,
  LISTS_LIVE_AT,
  MAIN_BEFORE_LEAD,
  MAIN_BEFORE_LIST_ORDER,
  MAIN_BEFORE_LISTS,
  MAIN_BEFORE_PAIRS,
  MAIN_BEFORE_PICK,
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
        [...(c?.algs ?? []), ...(c?.retiredAlgs ?? [])].flatMap((a) => [
          a.moves,
          ...(a.aliases ?? []),
        ]),
        `${c?.label}: ${moves}`,
      ).toContain(moves);
    }
});

test("the lists' table names the cases whose main algorithm they changed, and no other", () => {
  for (const [id, moves] of Object.entries(MAIN_BEFORE_LISTS))
    expect(
      MAIN_BEFORE_SCORE[id] ??
        MAIN_BEFORE_LIST_ORDER[id] ??
        cases.get(id)?.algs[0]?.moves,
      id,
    ).not.toBe(moves);
  // PLL 15, OLL 24, COLL 30.
  const count = (set: string) =>
    Object.keys(MAIN_BEFORE_LISTS).filter((id) => id.startsWith(set)).length;
  expect(["pll-", "oll-", "coll-"].map(count)).toEqual([15, 24, 30]);
});

test("the list-lead table names the cases whose main algorithm it changed, and no other", () => {
  // A case picked by hand since may lead again with what led before the lists.
  for (const [id, moves] of Object.entries(MAIN_BEFORE_LEAD))
    if (!(id in MAIN_BEFORE_PICK))
      expect(
        MAIN_BEFORE_PAIRS[id] ??
          MAIN_BEFORE_LIST_ORDER[id] ??
          cases.get(id)?.algs[0]?.moves,
        id,
      ).not.toBe(moves);
  // The new default is the list's most used: for PLL, its first listed algorithm.
  const pll = CURATED.pll as Record<string, string[]>;
  for (const label of ["Ja", "Jb", "Na", "V"]) {
    const c = all.find((x) => x.id.startsWith("pll-") && x.label === label);
    expect(c && c.id in MAIN_BEFORE_LEAD, label).toBe(true);
    expect(
      MAIN_BEFORE_LIST_ORDER[c?.id ?? ""] ?? c?.algs[0]?.moves,
      label,
    ).toBe(pll[label]?.[0]);
  }
  // A set's cases are its id and a key that starts with a digit or a capital.
  const count = (set: string) =>
    Object.keys(MAIN_BEFORE_LEAD).filter((id) =>
      new RegExp(`^${set}-[0-9A-Z]`).test(id),
    ).length;
  expect(
    ["pll", "oll", "coll", "f2l", "f2l-back", "cmll", "ollcp"].map(count),
  ).toEqual([4, 15, 10, 4, 6, 8, 51]);
});

test("a case's main algorithm at a moment is the one before the next change that names it", () => {
  // PLL E: the rotation algorithm until the review, the review's find until the lists.
  const e = "pll-01231032";
  expect(mainAt(e, REVIEW_LIVE_AT - 1)).toBe(MAIN_BEFORE_REVIEW[e]);
  expect(mainAt(e, REVIEW_LIVE_AT)).toBe(MAIN_BEFORE_LISTS[e]);
  expect(mainAt(e, LISTS_LIVE_AT)).toBe(
    MAIN_BEFORE_SCORE[e] ?? MAIN_BEFORE_LIST_ORDER[e],
  );
  expect(mainAt(e, SCORE_LIVE_AT)).toBe(MAIN_BEFORE_LIST_ORDER[e]);
  // PLL Ja: what the scorer chose, until the list's first place led.
  const ja = "pll-01320213";
  expect(mainAt(ja, SCORE_LIVE_AT)).toBe(MAIN_BEFORE_LEAD[ja]);
  expect(mainAt(ja, LEAD_LIVE_AT)).toBe(MAIN_BEFORE_LIST_ORDER[ja]);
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
  expect(SCORE_LIVE_AT).toBeGreaterThan(LISTS_LIVE_AT);
  expect(LEAD_LIVE_AT).toBeGreaterThan(SCORE_LIVE_AT);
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

test("the 2×2 J perm leads with R' F R F' again, and who drilled it before keeps theirs", () => {
  const id = "two-pbl-0312456700000000";
  expect(cases.get(id)?.algs[0]?.moves).toBe("R' F R F' R U2 R' U R U2 R'");
  expect(MAIN_BEFORE_PICK[id]).toBe("R U R' F' R U R' U' R' F R2 U' R'");
  // Drilled between the list's lead and the pick: the list's first place was learnt.
  expect(mainAt(id, LEAD_LIVE_AT + 1)).toBe(MAIN_BEFORE_PICK[id]);
  // Drilled before the list's lead: R' F R F' was the default then, as now.
  expect(mainAt(id, LEAD_LIVE_AT - 1)).toBe(MAIN_BEFORE_LEAD[id]);
});
