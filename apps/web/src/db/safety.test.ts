import { expect, test } from "vitest";
import {
  COPY_DAYS,
  COPY_SOLVES,
  DAY_MS,
  HOME_SOLVES,
  mayEmptyTrash,
  type SafetyFacts,
  safetyLines,
  wasWiped,
} from "./safety";

const now = 1_800_000_000_000;
const facts = (over: Partial<SafetyFacts> = {}): SafetyFacts => ({
  persisted: false,
  ios: false,
  safari: false,
  standalone: false,
  solves: COPY_SOLVES,
  now,
  savedAt: null,
  offeredAt: null,
  homeSaid: false,
  ...over,
});

test("a large history only this browser keeps is offered a copy", () => {
  expect(safetyLines(facts())).toEqual(["copy"]);
  expect(safetyLines(facts({ solves: COPY_SOLVES - 1 }))).toEqual([]);
  // Chrome or Firefox granted persistence: nothing to say.
  expect(safetyLines(facts({ persisted: true }))).toEqual([]);
});

test("the copy is offered again only after a quiet spell, and not after a saved one", () => {
  const recent = now - (COPY_DAYS * DAY_MS - 1);
  const old = now - COPY_DAYS * DAY_MS;
  expect(safetyLines(facts({ offeredAt: recent }))).toEqual([]);
  expect(safetyLines(facts({ offeredAt: old }))).toEqual(["copy"]);
  expect(safetyLines(facts({ savedAt: recent }))).toEqual([]);
  expect(safetyLines(facts({ savedAt: old, offeredAt: old }))).toEqual([
    "copy",
  ]);
});

test("Safari outside the Home Screen stays at risk even with persistence", () => {
  expect(safetyLines(facts({ persisted: true, safari: true }))).toEqual([
    "copy",
  ]);
  expect(
    safetyLines(facts({ persisted: true, safari: true, standalone: true })),
  ).toEqual([]);
});

test("an iPhone outside the Home Screen hears how to keep its solves, once", () => {
  const phone = { ios: true, safari: true, solves: HOME_SOLVES };
  expect(safetyLines(facts(phone))).toEqual(["home"]);
  // Where a screen has no room for it, the copy may be offered in its place.
  expect(safetyLines(facts({ ...phone, solves: COPY_SOLVES }))).toEqual([
    "home",
    "copy",
  ]);
  expect(safetyLines(facts({ ...phone, solves: HOME_SOLVES - 1 }))).toEqual([]);
  expect(safetyLines(facts({ ...phone, standalone: true }))).toEqual([]);
  // Said once; a large history is then offered the copy like anywhere else.
  expect(safetyLines(facts({ ...phone, homeSaid: true }))).toEqual([]);
  expect(
    safetyLines(facts({ ...phone, homeSaid: true, solves: COPY_SOLVES })),
  ).toEqual(["copy"]);
});

test("an empty history where this device counted solves was wiped", () => {
  expect(wasWiped(120, 0)).toBe(true);
  expect(wasWiped(null, 0)).toBe(false);
  expect(wasWiped(0, 0)).toBe(false);
  expect(wasWiped(120, 3)).toBe(false);
  // Deleted by the person: the solves wait in the trash.
  expect(wasWiped(120, 0, 2)).toBe(false);
});

test("a clock that jumped a month ahead empties no trash, at that start or the next ones", () => {
  const now = 1_800_000_000_000;
  const may = (last: number | null, doubt: number | null, at = now) =>
    mayEmptyTrash(last, doubt, at).may;
  expect(may(null, null)).toBe(true);
  expect(may(now - 29 * DAY_MS, null)).toBe(true);
  const jumped = mayEmptyTrash(now - 31 * DAY_MS, null, now);
  expect(jumped).toEqual({ may: false, doubt: now });
  // The clock is still wrong at the next starts: nothing goes for a week.
  expect(may(now, now, now + DAY_MS)).toBe(false);
  expect(may(now + 5 * DAY_MS, now, now + 6 * DAY_MS)).toBe(false);
  // A person who was away for a month: after a week it is an ordinary start again.
  expect(may(now + 6 * DAY_MS, now, now + 8 * DAY_MS)).toBe(true);
  // Set back, too.
  expect(mayEmptyTrash(now, now, now - 31 * DAY_MS)).toEqual({
    may: true,
    doubt: null,
  });
});
