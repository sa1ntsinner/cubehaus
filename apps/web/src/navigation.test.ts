import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  backToTimer,
  becomeTimer,
  closeLevel,
  followTrail,
  goBack,
  goTo,
  leaveTour,
  levelHere,
  nameHere,
  nameSteps,
  noteRoute,
  noteStepping,
  noteTour,
  noteWindows,
  onLeave,
  openLevel,
  openRoute,
  openStack,
  replaceRoute,
  routesHere,
  standLevels,
  stepBelow,
  trailHere,
  undoOpening,
  waitForScreens,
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
  const popped = new Set<() => void>();
  const win = {
    document: { querySelector: () => null },
    addEventListener(type: string, hear: () => void) {
      if (type === "popstate") popped.add(hear);
    },
    removeEventListener(_: string, hear: () => void) {
      popped.delete(hear);
    },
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
        for (const hear of [...popped]) hear();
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
  // The browser's own number of the entry in view, where it has one.
  const numbered = () => {
    Object.assign(win, {
      navigation: {
        get currentEntry() {
          return { index };
        },
      },
    });
  };
  return {
    win: win as unknown as Window,
    numbered,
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

test("a screen given up before it came leaves its place to the one it was opened from", () => {
  const f = walk("#/trainers", "#/trainers/cross/practice");
  undoOpening(f.win);
  noteRoute("over", "over", [], f.win);
  expect(f.win.location.hash).toBe("#/trainers");
  expect(routes(f.win)).toEqual(["#/"]);
  // What is opened next stands on the screen in view, not on the one nobody saw.
  f.push("#/progress");
  noteRoute("over", "over", [], f.win);
  expect(routes(f.win)).toEqual(["#/", "#/trainers"]);
  backToTimer(f.win);
  expect(f.at()).toBe(0);
});

test("a screen given up over the timer leaves the timer", () => {
  const f = walk("#/trainers");
  undoOpening(f.win);
  noteRoute("over", "timer", [], f.win);
  expect(f.win.location.hash).toBe("#/");
  f.push("#/settings");
  noteRoute("timer", "over", [], f.win);
  expect(stepBelow(f.win)).toEqual(TIMER);
});

describe("a place whose screen is on its way", () => {
  beforeAll(() => waitForScreens());
  afterAll(() => waitForScreens(false));
  const results = ["#/competition", "#/competition/results"];

  test("has its lower levels under it only once it is in view", () => {
    const f = walk();
    openStack(results, f.win);
    expect(f.win.location.hash).toBe("#/competition/results");
    expect(routes(f.win)).toEqual(["#/"]);
    expect(routesHere(f.win)).toEqual(["#/", ...results]);
    standLevels(f.win);
    expect(routes(f.win)).toEqual(["#/", "#/competition"]);
    // Said again, nothing more is put there.
    standLevels(f.win);
    expect(f.entries).toHaveLength(3);
  });

  test("given up over the timer, it leaves the timer alone", () => {
    const f = walk();
    openStack(results, f.win);
    undoOpening(f.win);
    noteRoute("over", "timer", [], f.win);
    expect(f.win.location.hash).toBe("#/");
    standLevels(f.win);
    expect(f.win.location.hash).toBe("#/");
    expect(f.entries).toHaveLength(2);
  });

  test("Back skips all the entries of places given up over the timer", () => {
    const f = fakeWindow("#/before");
    f.push("#/");
    noteRoute(null, "timer", [], f.win);
    const off = followTrail(f.win);
    for (let turn = 0; turn < 3; turn++) {
      openStack(results, f.win);
      noteRoute("timer", "over", [], f.win);
      undoOpening(f.win);
      noteRoute("over", "timer", [], f.win);
    }
    f.win.history.back();
    expect(f.win.location.hash).toBe("#/before");
    off();
  });

  test("given up over another place, it gives that one its levels back", () => {
    const f = walk("#/trainers", "#/train/pll/learn");
    openStack(results, f.win);
    expect(routes(f.win)).toEqual(["#/"]);
    undoOpening(f.win);
    expect(f.win.location.hash).toBe("#/train/pll/learn");
    expect(routes(f.win)).toEqual(["#/", "#/trainers"]);
    expect(f.entries).toHaveLength(3);
  });
});

test("Back after screens given up leads where it did before any of them", () => {
  const f = walk("#/trainers");
  const off = followTrail(f.win);
  for (let i = 0; i < 10; i++) {
    f.push("#/trainers/cross/practice");
    noteRoute("over", "over", [], f.win);
    undoOpening(f.win);
    noteRoute("over", "over", [], f.win);
    expect(f.win.location.hash).toBe("#/trainers");
    expect(routes(f.win)).toEqual(["#/"]);
  }
  f.win.history.back();
  expect(f.at()).toBe(0);
  off();
});

// The step to the new place landed on the first entry, was taken for a person's Back from a
// spare entry and went one further: off the site.
describe("a screen given up over an address opened from another site", () => {
  const given = () => {
    const f = fakeWindow("#/another-site");
    f.push("#/trainers");
    noteRoute(null, "over", [], f.win);
    const off = followTrail(f.win);
    f.push("#/trainers/cross/practice");
    noteRoute("over", "over", [], f.win);
    undoOpening(f.win);
    noteRoute("over", "over", [], f.win);
    return { f, off };
  };

  test("another place pressed next is opened", () => {
    const { f, off } = given();
    openStack(["#/settings"], f.win);
    expect(f.win.location.hash).toBe("#/settings");
    expect(f.at()).toBe(1);
    off();
  });

  test("the timer pressed next is opened", () => {
    const { f, off } = given();
    backToTimer(f.win);
    expect(f.win.location.hash).toBe("#/");
    expect(f.at()).toBe(1);
    off();
  });

  test("Back leads where it led before", () => {
    const { f, off } = given();
    f.win.history.back();
    expect(f.at()).toBe(0);
    off();
  });
});

test("the way back after a screen was given up counts its entry", () => {
  const f = walk("#/trainers", "#/trainers/cross/practice");
  const off = followTrail(f.win);
  undoOpening(f.win);
  noteRoute("over", "over", [], f.win);
  backToTimer(f.win);
  expect(f.at()).toBe(0);
  off();
});

test("a tab pressed after a screen was given up stays, and what opens from it comes back to it", () => {
  const f = walk("#/trainers/exercises", "#/trainers/cross/practice");
  const off = followTrail(f.win);
  undoOpening(f.win);
  noteRoute("over", "over", [], f.win);
  replaceRoute("#/trainers", f.win);
  noteRoute("over", "over", [], f.win);
  f.push("#/progress");
  noteRoute("over", "over", [], f.win);
  f.win.history.back();
  noteRoute("over", "over", [], f.win);
  expect(f.win.location.hash).toBe("#/trainers");
  expect(f.at()).toBe(2);
  f.win.history.back();
  expect(f.at()).toBe(0);
  off();
});

test("a window closed over the entry of a screen given up leaves the history alone", () => {
  const f = walk("#/trainers", "#/trainers/cross/practice");
  const off = followTrail(f.win);
  undoOpening(f.win);
  noteRoute("over", "over", [], f.win);
  const { state } = f.win.history;
  for (const level of [1, 2])
    f.win.history.pushState({ ...state, cubehausWindows: level }, "");
  f.win.history.back();
  expect(f.at()).toBe(3);
  f.win.history.back();
  expect(f.at()).toBe(2);
  off();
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

test("back to the timer and on to another screen, told as one change, is one step over the timer", () => {
  for (const next of ["#/progress/days", "#/people"]) {
    // Opened from a page of another site: a step too many would leave the app.
    const f = fakeWindow("about:blank");
    f.numbered();
    f.push("#/");
    noteRoute(null, "timer", [], f.win, samePlace);
    f.push("#/progress");
    noteRoute("timer", "over", [], f.win, samePlace);
    f.win.history.go(-1);
    f.push(next);
    noteRoute("over", "over", [], f.win, samePlace);
    expect(routes(f.win), next).toEqual(["#/"]);
    goBack(f.win);
    expect(f.win.location.hash, next).toBe("#/");
    expect(f.at(), next).toBe(1);
  }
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
  // The sections of Practice are one screen.
  expect(samePlace("#/trainers", "#/trainers/exercises")).toBe(true);
  expect(samePlace("#/trainers/exercises", "#/trainers/learn")).toBe(true);
  expect(samePlace("#/trainers/review", "#/trainers/review/pll")).toBe(false);
  // What is opened from Find goes back to Find.
  expect(samePlace("#/trainers/all", "#/trainers/pll/practice")).toBe(false);
  // A drill opens over its set's page of drills, and its guide over the drill.
  expect(samePlace("#/trainers/review/pll", "#/trainers/pll/practice")).toBe(
    false,
  );
  expect(samePlace("#/trainers/pll/practice", "#/trainers/pll/guide")).toBe(
    false,
  );
  expect(
    samePlace("#/trainers/pll/practice", "#/trainers/oh-pll/practice"),
  ).toBe(true);
});

test("the commands opened over a screen keep the way back to it, and a choice there starts from the timer", () => {
  const { win, push } = fakeWindow("");
  noteRoute(null, "timer", [], win);
  push("#/settings");
  noteRoute("timer", "over", [], win, samePlace);
  push("#/commands");
  expect(noteRoute("over", "timer", [], win, samePlace)).toBe("timer");
  expect(stepBelow(win)?.route).toBe("#/settings");
  goBack(win);
  expect(win.location.hash).toBe("#/settings");
  noteRoute("timer", "over", [], win, samePlace);

  push("#/commands");
  noteRoute("over", "timer", [], win, samePlace);
  becomeTimer(win);
  noteRoute("timer", "timer", [], win, samePlace);
  expect(trailHere(win).steps).toEqual([]);
  push("#/competition/results");
  noteRoute("timer", "over", [], win, samePlace);
  expect(trailHere(win).steps.map((step) => step.route)).toEqual(["#/"]);
});

test("loaded again there, the commands still know the screen under them", () => {
  const { win, push } = fakeWindow("");
  noteRoute(null, "timer", [], win);
  push("#/settings");
  noteRoute("timer", "over", [], win, samePlace);
  push("#/commands");
  noteRoute("over", "timer", [], win, samePlace);
  noteRoute(null, "timer", [], win, samePlace);
  expect(stepBelow(win)?.route).toBe("#/settings");
});

test("the commands opened over the timer lead back to it", () => {
  const { win, push } = fakeWindow("");
  noteRoute(null, "timer", [], win);
  push("#/commands");
  noteRoute("timer", "timer", [], win, samePlace);
  expect(stepBelow(win)).toBeNull();
});

test("the timer asked for while a window's own step back is landing is where one ends", () => {
  const f = walk("#/stats");
  // A window over it has just closed: its step has not landed.
  noteStepping(true, f.win);
  openStack(["#/practice"], f.win);
  backToTimer(f.win);
  noteStepping(false, f.win);
  // The step lands on the screen the window stood over.
  f.win.history.go(0);
  expect(f.win.location.hash).toBe("#/");
});

test("the way back pressed while a window's own step back is landing waits for it, and the two never add up", () => {
  const f = walk("#/stats");
  noteStepping(true, f.win);
  goBack(f.win);
  // Nothing yet: the window's step lands first.
  expect(f.win.location.hash).toBe("#/stats");
  noteStepping(false, f.win);
  f.win.history.go(0);
  expect(f.win.location.hash).toBe("#/");
});

test("a place opened from the timer leaves it as a screen does; from place to place the entry left is not under the new one", () => {
  const f = walk();
  const left: [string, number][] = [];
  const off = onLeave(({ route, at }) => left.push([route, at]));
  openStack(["#/stats", "#/stats/days"], f.win);
  expect(left).toEqual([["#/", 0]]);
  openStack(["#/settings"], f.win);
  off();
  expect(routes(f.win)).toEqual(["#/"]);
  expect(left).toEqual([
    ["#/", 0],
    ["#/stats/days", -1],
  ]);
});

test("a tour opened by its address stays closed when the touch guard comes off", () => {
  const f = poppingWindow("#/tour");
  f.win.history.pushState({ cubehausBack: true }, "");
  leaveTour(f.win);
  f.win.history.back();
  f.settle();
  expect(f.win.location.hash).toBe("#/");
});

test("after a reload the older touch guard does not bring the tour back either", () => {
  const f = poppingWindow("#/tour");
  f.win.history.pushState({ cubehausBack: true }, "");
  f.win.history.pushState({ cubehausBack: true }, "");
  leaveTour(f.win);
  f.win.history.back();
  f.settle();
  expect(f.at()).toBe(0);
  expect(f.win.location.hash).toBe("#/");
});
