import { beforeAll, expect, test } from "vitest";
import {
  backToTimer,
  backWithin,
  closeLevel,
  depthHere,
  leaveTour,
  levelHere,
  noteRoute,
  noteTour,
  openLevel,
  parentOf,
  replaceRoute,
  standOnParent,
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
      pushState(state: unknown, _: string, url?: string) {
        const hash = url ?? entries[index]?.hash ?? "";
        entries.splice(index + 1);
        entries.push({ hash, state });
        index = entries.length - 1;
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

/** The fake history with popstate listeners, each step back landing a moment later. */
function poppingWindow(start: string) {
  const f = fakeWindow(start);
  const listeners = new Set<() => void>();
  const pending: (() => void)[] = [];
  const history = f.win.history as unknown as { go(delta: number): void };
  const go = history.go.bind(history);
  history.go = (delta: number) => {
    pending.push(() => {
      go(delta);
      for (const listener of [...listeners]) listener();
    });
  };
  Object.assign(f.win, {
    addEventListener: (_: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) =>
      listeners.delete(listener),
    setTimeout: () => 0,
    clearTimeout: () => {},
  });
  const settle = () => {
    while (pending.length) pending.shift()?.();
  };
  return { ...f, settle };
}

test("the tour opened from the timer closes back to the timer's entry", () => {
  const f = poppingWindow("#/");
  f.push("#/tour");
  noteTour("#/", "#/tour", f.win);
  leaveTour(f.win);
  f.settle();
  expect(f.at()).toBe(0);
  expect(f.win.location.hash).toBe("#/");
  // The next Back leaves the page: no second timer entry is left in between.
  expect(f.entries.map((entry) => entry.hash)).toEqual(["#/", "#/tour"]);
});

test("a touch guard over the tour is taken off by its owner first, then the tour steps back", () => {
  const f = poppingWindow("#/");
  f.push("#/tour");
  noteTour("#/", "#/tour", f.win);
  // input/back-field.ts: the tour had the focus on a touch screen; the guard copies the
  // state of the entry under it.
  const under = f.win.history.state as object;
  f.push("#/tour");
  f.win.history.replaceState({ ...under, cubehausBack: true }, "");
  leaveTour(f.win);
  f.settle();
  expect(f.at()).toBe(2);
  f.win.history.back(); // the guard's owner
  f.settle();
  expect(f.at()).toBe(0);
  expect(f.win.location.hash).toBe("#/");
});

test("the tour opened by its address or from Settings is replaced by the timer", () => {
  const direct = poppingWindow("#/tour");
  noteTour("#/tour", "#/tour", direct.win);
  leaveTour(direct.win);
  expect(direct.entries.map((entry) => entry.hash)).toEqual(["#/"]);
  const settings = poppingWindow("#/settings/look");
  settings.push("#/tour");
  noteTour("#/settings/look", "#/tour", settings.win);
  leaveTour(settings.win);
  settings.settle();
  expect(settings.entries.map((entry) => entry.hash)).toEqual([
    "#/settings/look",
    "#/",
  ]);
});

test("a level inside a screen is an entry of its own, counted to the timer", () => {
  const f = fakeWindow("#/");
  noteRoute(null, "timer", 0, f.win);
  f.push("#/train/pll/learn");
  noteRoute("timer", "over", 0, f.win);
  openLevel("case", f.win);
  openLevel("case", f.win);
  expect(f.entries).toHaveLength(3);
  expect(f.win.location.hash).toBe("#/train/pll/learn");
  expect(levelHere(f.win)).toBe("case");
  expect(depthHere(f.win)).toBe(2);
  // Its way back is a step back in the history, to the list's entry.
  expect(closeLevel("case", f.win)).toBe(true);
  expect(f.at()).toBe(1);
  expect(levelHere(f.win)).toBe(null);
  expect(closeLevel("case", f.win)).toBe(false);
  // From the level, the timer's way back steps over both entries.
  openLevel("case", f.win);
  backToTimer(f.win);
  expect(f.at()).toBe(0);
});

test("a nested screen straight from the timer stands on its parent", () => {
  expect(parentOf("#/settings/account")).toBe("#/settings");
  expect(parentOf("#/settings/account/verify/x")).toBe("#/settings");
  expect(parentOf("#/settings/look")).toBe(null);
  expect(parentOf("#/u/someone")).toBe("#/people");
  expect(parentOf("#/people")).toBe("#/profile");
  expect(parentOf("#/weak")).toBe("#/today");
  expect(parentOf("#/progress")).toBe(null);
  const f = fakeWindow("#/");
  noteRoute(null, "timer", 0, f.win);
  f.push("#/settings/account");
  noteRoute("timer", "over", 0, f.win);
  expect(standOnParent("#/settings", f.win)).toBe(2);
  expect(f.entries.map((e) => e.hash)).toEqual([
    "#/",
    "#/settings",
    "#/settings/account",
  ]);
  // The way back and the system's Back both land on Settings, then the timer.
  backWithin("#/settings", f.win);
  expect(f.win.location.hash).toBe("#/settings");
  backToTimer(f.win);
  expect(f.at()).toBe(0);
});
