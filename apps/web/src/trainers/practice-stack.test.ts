import { expect, test } from "vitest";
import {
  backInPractice,
  caseRoute,
  routeCase,
  standOnSteps,
  stepsTo,
} from "./practice-stack";

/** A window with a history of its own, as far as the stack needs one. */
function fake(hash: string, states: unknown[] = [null], hashes = [hash]) {
  let at = states.length - 1;
  const win = {
    location: {
      get hash() {
        return hashes[at] ?? "";
      },
    },
    history: {
      get state() {
        return states[at];
      },
      replaceState(state: unknown, _: string, to?: string) {
        states[at] = state;
        if (to !== undefined) hashes[at] = to;
      },
      pushState(state: unknown, _: string, to?: string) {
        const next = to ?? (hashes[at] as string);
        at += 1;
        states.length = at;
        hashes.length = at;
        states.push(state);
        hashes.push(next);
      },
      back() {
        at -= 1;
      },
    },
    dispatchEvent: () => true,
  };
  return { win: win as unknown as Window, hashes, here: () => hashes[at] };
}

test("an address names the steps it stands on", () => {
  const names = (route: string) => stepsTo(route)?.map((s) => s.level);
  expect(names("#/trainers")).toEqual(["home"]);
  expect(names("#/trainers/slow/practice")).toEqual(["home", "exercise"]);
  expect(names("#/train/pll/drill")).toEqual(["home", "list"]);
  expect(names("#/train/ollcp/learn/12")).toEqual(["home", "list", "group"]);
  expect(names(caseRoute("ollcp", "12", "a/b", "drill"))).toEqual([
    "home",
    "list",
    "group",
    "case",
    "drill",
  ]);
  expect(names("#/train/zbll/learn")).toEqual(["home", "list"]);
  expect(names("#/train/vls/learn/ub-ul")).toEqual(["home", "list", "group"]);
  expect(names(caseRoute("zbll", "pi", "zbll-1"))).toEqual([
    "home",
    "list",
    "group",
    "case",
  ]);
  expect(names("#/train/f2l/learn/scdb/3")).toEqual(["home", "list", "case"]);
  expect(names("#/train/paste/pll/pll-1")).toEqual([
    "home",
    "list",
    "case",
    "paste",
  ]);
  expect(names("#/settings")).toBeUndefined();
  expect(routeCase(caseRoute("oll", null, "a/b"))).toBe("a/b");
  expect(routeCase("#/train/oll/learn")).toBeNull();
});

test("a link to a drilled case goes back a step at a time, and a reload adds none", () => {
  const drill = caseRoute("pll", null, "pll-1", "drill");
  const { win, hashes, here } = fake(drill);
  expect(standOnSteps(null, drill, 0, win)).toBe(true);
  const stack = [
    "#/trainers",
    "#/train/pll/learn",
    caseRoute("pll", null, "pll-1"),
    drill,
  ];
  expect(hashes).toEqual(stack);
  expect(standOnSteps(null, drill, 0, win)).toBe(false);
  expect(hashes).toEqual(stack);
  for (const step of [2, 1, 0]) {
    backInPractice(win);
    expect(here()).toBe(stack[step]);
  }
});

test("a list opened from the timer stands on Practice, from Practice on itself", () => {
  const list = "#/train/pll/learn";
  const timer = fake(list, [null, null], ["#/", list]);
  expect(standOnSteps("#/", list, 0, timer.win)).toBe(true);
  expect(timer.hashes).toEqual(["#/", "#/trainers", list]);
  const home = fake(list, [{ cubehausDepth: 1 }, null], ["#/trainers", list]);
  expect(standOnSteps("#/trainers", list, 1, home.win)).toBe(false);
  expect(home.hashes).toEqual(["#/trainers", list]);
  backInPractice(home.win);
  expect(home.here()).toBe("#/trainers");
});
