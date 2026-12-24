import { beforeAll, expect, test } from "vitest";
import {
  backToTimer,
  closeLevel,
  goBack,
  goTo,
  leaveTour,
  levelHere,
  nameHere,
  nameSteps,
  noteRoute,
  noteTour,
  noteWindows,
  onLeave,
  openLevel,
  openRoute,
  replaceRoute,
  stepBelow,
  trailHere,
} from "./navigation";
import { samePlace } from "./places";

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
      get length() {
        return entries.length;
      },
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

const TIMER = { route: "#/", at: 0 };
const routes = (win: Window) => trailHere(win).steps.map(({ route }) => route);
/** From the timer through these screens, one after another. */
function walk(...hashes: string[]) {
  const f = fakeWindow("#/");
  noteRoute(null, "timer", [], f.win);
  for (const [i, hash] of hashes.entries()) {
    f.push(hash);
    noteRoute(i === 0 ? "timer" : "over", "over", [], f.win);
  }
  return f;
}

test("back is the screen the person came from, one at a time", () => {
  const f = walk("#/trainers", "#/train/pll/learn", "#/progress");
  expect(routes(f.win)).toEqual(["#/", "#/trainers", "#/train/pll/learn"]);
  goBack(f.win);
  expect(f.win.location.hash).toBe("#/train/pll/learn");
  expect(noteRoute("over", "over", [], f.win)).toBe("returned");
  goBack(f.win);
  noteRoute("over", "over", [], f.win);
  expect(stepBelow(f.win)).toEqual(TIMER);
  goBack(f.win);
  expect(f.at()).toBe(0);
  // Nothing was added on the way: Forward still leads to all of them.
  expect(f.entries).toHaveLength(4);
});

test("Back asked for before a new address is noted still goes one screen back", () => {
  const f = walk("#/trainers");
  // The link is pressed, and the key comes before the browser says the address changed.
  f.push("#/train/pll/learn");
  goBack(f.win);
  expect(f.win.location.hash).toBe("#/trainers");
  noteRoute("over", "over", [], f.win);
  // Asked for twice on the way to the timer, it stops there.
  goBack(f.win);
  goBack(f.win);
  expect(f.at()).toBe(0);
});

test("Algorithms opened from the timer goes back to the timer", () => {
  const f = walk("#/train");
  replaceRoute("#/train/pll/learn", f.win);
  noteRoute("over", "over", [], f.win);
  expect(stepBelow(f.win)).toEqual(TIMER);
  goBack(f.win);
  expect(f.win.location.hash).toBe("#/");
  expect(f.entries).toHaveLength(2);
});

test("a deep screen opened from the timer goes back to the timer", () => {
  const f = walk("#/settings/account");
  goBack(f.win);
  expect(f.at()).toBe(0);
  expect(f.entries.map(({ hash }) => hash)).toEqual([
    "#/",
    "#/settings/account",
  ]);
});

test("one of the levels above, or the timer, is reached in one step", () => {
  const f = walk("#/today", "#/weak", "#/trainers/cross/practice");
  const [, today] = trailHere(f.win).steps;
  goTo(today ?? null, f.win);
  expect(f.win.location.hash).toBe("#/today");
  f.win.history.go(2);
  noteRoute("over", "over", [], f.win);
  backToTimer(f.win);
  expect(f.at()).toBe(0);
});

test("a screen opened by its address stands on its own levels", () => {
  const f = fakeWindow("#/train/pll/drill/c/x");
  const parents = ["#/train/pll/learn", "#/train/pll/learn/c/x"];
  expect(noteRoute(null, "over", parents, f.win)).toBe("opened");
  const stack = [...parents, "#/train/pll/drill/c/x"];
  expect(f.entries.map(({ hash }) => hash)).toEqual(stack);
  // A reload adds none.
  expect(noteRoute(null, "over", parents, f.win)).toBe("returned");
  expect(f.entries).toHaveLength(3);
  for (const step of [1, 0]) {
    goBack(f.win);
    noteRoute("over", "over", [], f.win);
    expect(f.win.location.hash).toBe(stack[step]);
  }
  // No timer lies under the first: it becomes the timer, and Back leaves the page.
  goBack(f.win);
  expect(f.win.location.hash).toBe("#/");
  expect(f.at()).toBe(0);
  expect(f.win.history.state).toBeNull();
});

test("from deep in an address opened cold the timer takes the first level's place", () => {
  const f = poppingWindow("#/settings/look/shown");
  noteRoute(null, "over", ["#/settings/look"], f.win);
  goTo(null, f.win);
  f.settle();
  expect(f.at()).toBe(0);
  expect(f.win.location.hash).toBe("#/");
});

test("a link to a screen already gone through goes back to it", () => {
  const f = walk("#/weak", "#/trainers/cross/practice");
  openRoute("#/weak", f.win);
  expect(f.at()).toBe(1);
  expect(f.entries).toHaveLength(3);
  noteRoute("over", "over", [], f.win);
  openRoute("#/", f.win);
  expect(f.at()).toBe(0);
});

test("an open window's entries are stepped over", () => {
  const f = fakeWindow("#/");
  noteRoute(null, "timer", [], f.win);
  // The window stands on an entry of its own (input/window-levels.ts).
  f.win.history.pushState({ cubehausWindows: 1 }, "");
  noteWindows(1);
  f.push("#/trainers/cross/practice");
  noteRoute("timer", "over", [], f.win);
  goBack(f.win);
  expect(f.at()).toBe(0);
});

test("a level inside a screen is an entry of its own", () => {
  const f = walk("#/train/pll/learn");
  const left: string[] = [];
  const off = onLeave(({ route }) => left.push(route));
  openLevel("case", "#/train/pll/learn/c/x", f.win);
  openLevel("case", "#/train/pll/learn/c/x", f.win);
  off();
  // Said once, while the list was still drawn.
  expect(left).toEqual(["#/train/pll/learn"]);
  expect(f.entries).toHaveLength(3);
  expect(f.win.location.hash).toBe("#/train/pll/learn/c/x");
  expect(levelHere(f.win)).toBe("case");
  expect(routes(f.win)).toEqual(["#/", "#/train/pll/learn"]);
  expect(closeLevel("case", f.win)).toBe(true);
  expect(f.at()).toBe(1);
  expect(levelHere(f.win)).toBe(null);
  expect(closeLevel("case", f.win)).toBe(false);
});

test("a step keeps the name its screen gave, or the one the screen over it knows", () => {
  const f = walk("#/train/pll/learn");
  nameHere("PLL", f.win);
  openLevel("case", "#/train/pll/learn/c/x", f.win);
  expect(stepBelow(f.win)?.name).toBe("PLL");
  const cold = fakeWindow("#/train/pll/drill/c/x");
  noteRoute(null, "over", ["#/train/pll/learn/c/x"], cold.win);
  nameSteps((route) => (route.endsWith("/c/x") ? "Ga" : undefined), cold.win);
  expect(stepBelow(cold.win)?.name).toBe("Ga");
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

test("a tab of the screen in view, opened by its address, is no step of the way back", () => {
  const f = fakeWindow("#/");
  noteRoute(null, "timer", [], f.win);
  f.push("#/settings/timer");
  noteRoute("timer", "over", [], f.win, samePlace);
  f.push("#/settings/look");
  noteRoute("over", "over", [], f.win, samePlace);
  expect(stepBelow(f.win)?.route).toBe("#/");
  goBack(f.win);
  expect(f.win.location.hash).toBe("#/");
});

test("the same address opened again keeps the way back the entry had", () => {
  const f = fakeWindow("#/");
  noteRoute(null, "timer", [], f.win);
  f.push("#/settings/timer");
  noteRoute("timer", "over", [], f.win);
  // The browser puts a bare entry in the place of the one in view.
  f.win.history.replaceState(null, "");
  goBack(f.win);
  expect(f.win.location.hash).toBe("#/");
});

test("the same address laid over its own entry goes back over both", () => {
  const f = fakeWindow("#/");
  noteRoute(null, "timer", [], f.win);
  f.push("#/settings/timer");
  noteRoute("timer", "over", [], f.win);
  f.push("#/settings/timer");
  goBack(f.win);
  expect(f.win.location.hash).toBe("#/");
});

test("places: tabs are one, a case, a page, the account and Practice's list are their own", () => {
  expect(samePlace("#/settings", "#/settings/data")).toBe(true);
  expect(samePlace("#/settings/timer", "#/settings/timer/device")).toBe(false);
  expect(samePlace("#/settings", "#/settings/account")).toBe(false);
  expect(samePlace("#/train/pll/learn", "#/train/oll/learn")).toBe(true);
  // A short set stands over the list it was started from.
  expect(samePlace("#/train/pll/learn", "#/train/pll/drill")).toBe(false);
  expect(samePlace("#/train/pll/learn", "#/train/pll/learn/c/x")).toBe(false);
  expect(samePlace("#/train", "#/train/paste")).toBe(false);
  expect(samePlace("#/trainers", "#/trainers/pll/practice")).toBe(false);
  // What is opened from Find goes back to Find.
  expect(samePlace("#/trainers/all", "#/trainers/pll/practice")).toBe(false);
  expect(samePlace("#/trainers/pll/practice", "#/trainers/cross/guide")).toBe(
    true,
  );
});
