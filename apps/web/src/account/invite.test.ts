import { expect, test } from "vitest";
import {
  INVITE_MOST,
  INVITE_REST,
  inviteNow,
  readInviteMarks,
  writeInviteMarks,
} from "./invite";

const now = 1_800_000_000_000;

test("the plate is shown on a first visit and rests a day after each", () => {
  expect(inviteNow({ shown: [], closed: false }, now)).toBe(true);
  expect(inviteNow({ shown: [now - 1000], closed: false }, now)).toBe(false);
  expect(inviteNow({ shown: [now - INVITE_REST], closed: false }, now)).toBe(
    true,
  );
});

test("closing it, or five visits, ends it", () => {
  expect(inviteNow({ shown: [], closed: true }, now)).toBe(false);
  const shown = Array.from(
    { length: INVITE_MOST },
    (_, index) => now - (index + 2) * INVITE_REST,
  );
  expect(inviteNow({ shown, closed: false }, now)).toBe(false);
});

test("marks survive the store, and a broken value reads as none", () => {
  const map = new Map<string, string>();
  const store = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
  writeInviteMarks(store, { shown: [now], closed: true });
  expect(readInviteMarks(store)).toEqual({ shown: [now], closed: true });
  map.set("cubehaus.account.invite", "{");
  expect(readInviteMarks(store)).toEqual({ shown: [], closed: false });
});
