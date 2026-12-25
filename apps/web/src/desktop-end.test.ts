import { expect, test, vi } from "vitest";
import {
  createDesktopEnd,
  DESKTOP_END,
  END_REST,
  endShown,
  endStands,
  FOOT_AFTER,
  FOOT_READ,
  FOOT_STAY,
  footTurn,
  readEndMarks,
} from "./desktop-end";

const now = 1_800_000_000_000;

function memory() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
}

test("only the computer app says that it has ended", () => {
  const store = memory();
  expect(createDesktopEnd(true, () => store).due()).toBe(true);
  const web = createDesktopEnd(false, () => store);
  expect(web.due()).toBe(false);
  web.saved();
  expect(store.map.size).toBe(0);
});

test("it gives way while an attempt or anything else goes on, and is still due after", () => {
  const end = createDesktopEnd(true, memory);
  expect(endShown(end.due(), true)).toBe(false);
  expect(endShown(end.due(), false)).toBe(true);
});

test("the asks to sign in wait only while it stands on the screen", () => {
  expect(endStands(true, DESKTOP_END)).toBe(true);
  // Due, with no room for it.
  expect(endStands(true, null)).toBe(false);
  expect(endStands(true, "invite")).toBe(false);
  expect(endStands(false, DESKTOP_END)).toBe(false);
});

test("with no room it passes in the foot once a start, and is not lost to a solve", () => {
  expect(footTurn("waiting", true, FOOT_AFTER - 1)).toBe("waiting");
  expect(footTurn("waiting", false, FOOT_AFTER)).toBe("waiting");
  expect(footTurn("waiting", true, FOOT_AFTER)).toBe("shown");
  expect(footTurn("shown", true, FOOT_READ)).toBe("shown");
  expect(footTurn("shown", false, FOOT_READ - 1)).toBe("waiting");
  expect(footTurn("shown", false, FOOT_READ)).toBe("over");
  expect(footTurn("shown", true, FOOT_STAY)).toBe("over");
  expect(footTurn("over", true, FOOT_STAY)).toBe("over");
});

test("an attempt begun before its turn ends it for the start", () => {
  expect(footTurn("waiting", false, 300, true)).toBe("over");
  expect(footTurn("shown", false, 300, true)).toBe("over");
  // At rest again after the solve, it does not come over +2 and DNF.
  const after = footTurn("waiting", false, 300, true);
  expect(footTurn(after, true, FOOT_AFTER)).toBe("over");
});

test("closed, it stays away for the start and comes back after a week", () => {
  const store = memory();
  let time = now;
  const start = () =>
    createDesktopEnd(
      true,
      () => store,
      () => time,
    );
  const first = start();
  const told = vi.fn();
  first.subscribe(told);
  first.close();
  expect(told).toHaveBeenCalledOnce();
  time = now + END_REST - 1;
  expect(start().due()).toBe(false);
  time = now + END_REST;
  expect(first.due()).toBe(false);
  expect(start().due()).toBe(true);
});

test("after a backup it never comes back, closed before or not", () => {
  const store = memory();
  let time = now;
  const start = () =>
    createDesktopEnd(
      true,
      () => store,
      () => time,
    );
  start().close();
  time += END_REST;
  const next = start();
  next.saved();
  expect(next.due()).toBe(false);
  time += 100 * END_REST;
  expect(start().due()).toBe(false);
});

test("a store that cannot be read or written still ends it for the start", () => {
  const store = memory();
  store.map.set("cubehaus.desktop.end", "{");
  expect(readEndMarks(store)).toEqual({ closedAt: null, saved: false });
  const end = createDesktopEnd(true, () => {
    throw new Error("closed");
  });
  end.close();
  expect(end.due()).toBe(false);
});
