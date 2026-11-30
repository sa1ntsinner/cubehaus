import { beforeAll, expect, test } from "vitest";
import {
  backToTimer,
  backWithin,
  depthHere,
  noteRoute,
  replaceRoute,
} from "./navigation";

beforeAll(() => {
  (globalThis as { HashChangeEvent?: unknown }).HashChangeEvent ??= class {
    constructor(readonly type: string) {}
  };
});

/** A history of entries with the browser's rules: a push drops what lay ahead. */
function fakeWindow(start = "") {
  const entries: { hash: string; state: unknown }[] = [
    { hash: start, state: null },
  ];
  let index = 0;
  const events: string[] = [];
  const win = {
    location: {
      get hash() {
        return entries[index]?.hash ?? "";
      },
    },
    history: {
      get state() {
        return entries[index]?.state ?? null;
      },
      replaceState(state: unknown, _: string, url?: string) {
        entries[index] = { hash: url ?? entries[index]?.hash ?? "", state };
      },
      go(delta: number) {
        index = Math.max(0, Math.min(entries.length - 1, index + delta));
        events.push("hashchange");
      },
      back() {
        this.go(-1);
      },
    },
    dispatchEvent(event: { type: string }) {
      events.push(event.type);
      return true;
    },
  };
  const push = (hash: string) => {
    entries.splice(index + 1);
    entries.push({ hash, state: null });
    index = entries.length - 1;
  };
  return {
    win: win as unknown as Window,
    entries,
    push,
    events,
    at: () => index,
  };
}

test("a screen opened from the timer goes back to it in the history", () => {
  const f = fakeWindow("#/");
  noteRoute(null, "timer", 0, f.win);
  f.push("#/settings");
  const depth = noteRoute("timer", "over", 0, f.win);
  expect(depth).toBe(1);
  backToTimer(f.win);
  expect(f.at()).toBe(0);
  expect(f.entries).toHaveLength(2);
  expect(f.win.location.hash).toBe("#/");
});

test("entries pushed within a screen are all stepped over", () => {
  const f = fakeWindow("#/");
  noteRoute(null, "timer", 0, f.win);
  f.push("#/train");
  let depth = noteRoute("timer", "over", 0, f.win);
  f.push("#/train/oll/learn");
  depth = noteRoute("over", "over", depth, f.win);
  f.push("#/train/pll/learn");
  depth = noteRoute("over", "over", depth, f.win);
  expect(depth).toBe(3);
  backToTimer(f.win);
  expect(f.at()).toBe(0);
});

test("a marked entry keeps its mark when Back or Forward lands on it", () => {
  const f = fakeWindow("#/");
  noteRoute(null, "timer", 0, f.win);
  f.push("#/settings");
  noteRoute("timer", "over", 0, f.win);
  f.win.history.back();
  expect(noteRoute("over", "timer", 1, f.win)).toBe(0);
  f.win.history.go(1);
  expect(noteRoute("timer", "over", 0, f.win)).toBe(1);
});

test("a screen opened by its address replaces itself with the timer", () => {
  const f = fakeWindow("#/settings");
  expect(noteRoute(null, "over", 0, f.win)).toBe(0);
  backToTimer(f.win);
  expect(f.entries).toHaveLength(1);
  expect(f.win.location.hash).toBe("#/");
  expect(f.events).toEqual(["hashchange"]);
});

test("a section replaced in place keeps the way back", () => {
  const f = fakeWindow("#/");
  noteRoute(null, "timer", 0, f.win);
  f.push("#/settings");
  noteRoute("timer", "over", 0, f.win);
  replaceRoute("#/settings/data", f.win);
  expect(depthHere(f.win)).toBe(1);
  expect(f.entries).toHaveLength(2);
});

test("Account steps back to Settings in the history when it came from there", () => {
  const f = fakeWindow("#/");
  noteRoute(null, "timer", 0, f.win);
  f.push("#/settings");
  const depth = noteRoute("timer", "over", 0, f.win);
  f.push("#/settings/account");
  noteRoute("over", "over", depth, f.win);
  backWithin("#/settings", f.win);
  expect(f.at()).toBe(1);
  const g = fakeWindow("#/settings/account");
  noteRoute(null, "over", 0, g.win);
  backWithin("#/settings", g.win);
  expect(g.win.location.hash).toBe("#/settings");
  expect(g.entries).toHaveLength(1);
});
