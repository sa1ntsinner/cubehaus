import { expect, test } from "vitest";
import { originOf, trainersAfter, wayBack } from "./trainers-return";

test("the trainers remember a screen other than the timer they were opened from", () => {
  const today = trainersAfter(null, "#/today", "#/trainers/pll/practice", 1);
  expect(today).toEqual({ origin: "today", route: "#/today", depth: 1 });
  expect(trainersAfter(null, "#/", "#/trainers", 0)).toBeNull();
  expect(trainersAfter(null, "#/train/pll/drill", "#/trainers", 2)).toEqual({
    origin: "algorithms",
    route: "#/train/pll/drill",
    depth: 2,
  });
  expect(originOf("#/weak")).toBe("weak");
  expect(originOf("#/settings/look")).toBeNull();
});

test("it is kept across the trainers' own steps and forgotten once they are left", () => {
  const from = trainersAfter(null, "#/today", "#/trainers/cross/practice", 1);
  const kept = trainersAfter(
    from,
    "#/trainers/cross/practice",
    "#/trainers/pll/guide",
    2,
  );
  expect(kept).toBe(from);
  expect(trainersAfter(kept, "#/trainers/pll/guide", "#/today", 3)).toBeNull();
  expect(trainersAfter(kept, "#/trainers/pll/guide", "#/", 3)).toBeNull();
});

test("the way back steps over the trainers' entries, or replaces the address with no timer behind", () => {
  const from = { origin: "today" as const, route: "#/today", depth: 1 };
  expect(wayBack(from, 4)).toEqual({ steps: 3 });
  expect(wayBack({ ...from, depth: 0 }, 0)).toEqual({ replace: "#/today" });
  // Reached again some other way (Forward), the entry is not over its origin.
  expect(wayBack(from, 1)).toEqual({ replace: "#/today" });
});

test("a recognition detour restores the answer and original parent once", async () => {
  const nav = await import("./trainers-return");
  const route = "#/trainers/pll/practice/recognise";
  const learn = "#/train/pll/learn";
  nav.noteTrainersRoute("#/today", route, 1);
  const c = {
    id: "pll-test",
  } as import("@cubehaus/algs/trainer").TrainerCaseData;
  const resume = {
    shown: { c, auf: 2, colour: 1, view: "view", options: [c] },
    result: { right: false, ms: 810, chosen: { ...c, id: "other" } },
  };
  nav.visitAnswer(route, "pll", resume);
  nav.noteTrainersRoute(route, learn, 2);
  expect(nav.answerOrigin(learn)?.route).toBe(route);
  nav.noteTrainersRoute(learn, route, 3);
  expect(nav.trainersFrom()?.origin).toBe("today");
  expect(nav.takeAnswer("oll")).toBeNull();
  expect(nav.takeAnswer("pll")).toBe(resume);
  expect(nav.takeAnswer("pll")).toBeNull();
  nav.noteTrainersRoute(route, "#/", 2);
});

test("leaving the linked case for another set drops the detour", async () => {
  const nav = await import("./trainers-return");
  const route = "#/trainers/oll/practice/recognise";
  const c = {
    id: "oll-test",
  } as import("@cubehaus/algs/trainer").TrainerCaseData;
  nav.visitAnswer(route, "oll", {
    shown: { c, auf: 0, colour: 0, view: "view", options: [] },
    result: { right: false, ms: 320, chosen: c },
  });
  nav.noteTrainersRoute(route, "#/train/oll/learn", 1);
  nav.noteTrainersRoute("#/train/oll/learn", "#/train/pll/learn", 2);
  nav.noteTrainersRoute("#/train/pll/learn", route, 3);
  expect(nav.takeAnswer("oll")).toBeNull();
  expect(nav.trainersFrom()?.origin).toBe("algorithms");
  nav.noteTrainersRoute(route, "#/", 4);
});
test("an exercise launched in the practice menu keeps the menu as its parent", () => {
  const menu = "#/trainers";
  const from = trainersAfter(null, menu, "#/trainers/cross/practice", 1);
  expect(from).toEqual({ origin: "menu", route: menu, depth: 1 });
  expect(trainersAfter(from, "#/trainers/cross/practice", menu, 2)).toBeNull();
});
test("a cube drill's case opens in Learn and returns to the same set and parent", async () => {
  const nav = await import("./trainers-return");
  const route = "#/trainers/f2l-left/practice",
    learn = "#/train/f2l-left/learn";
  nav.noteTrainersRoute("#/trainers", route, 1);
  nav.visitCubeCase(route, "f2l-left", "F2L-5");
  nav.noteTrainersRoute(route, learn, 2);
  expect(nav.answerOrigin(learn)?.caseId).toBe("F2L-5");
  nav.noteTrainersRoute(learn, route, 3);
  expect(nav.trainersFrom()?.origin).toBe("menu");
  expect(nav.takeCubeCase("f2l-left")).toBe("F2L-5");
  expect(nav.takeCubeCase("f2l-left")).toBeNull();
  nav.noteTrainersRoute(route, "#/", 2);
});
test("Weak spots opened from Practice returns there even after a drill", async () => {
  const nav = await import("./trainers-return");
  nav.noteTrainersRoute("#/trainers", "#/weak", 1);
  nav.noteTrainersRoute("#/weak", "#/trainers/cross/practice", 2);
  nav.noteTrainersRoute("#/trainers/cross/practice", "#/weak", 3);
  expect(nav.weakFromPractice()).toBe(true);
  nav.noteTrainersRoute("#/weak", "#/today", 2);
  nav.noteTrainersRoute("#/today", "#/weak", 1);
  expect(nav.weakFromPractice()).toBe(false);
});
test("returning from a weak spot restores its time range and selected line once", async () => {
  const nav = await import("./trainers-return");
  nav.noteTrainersRoute("#/today", "#/weak", 1);
  nav.rememberWeak({ days: 30, key: "cross:8", scroll: 736 });
  nav.noteTrainersRoute("#/weak", "#/trainers/cross/practice", 2);
  nav.noteTrainersRoute("#/trainers/cross/practice", "#/weak", 3);
  expect(nav.takeWeak()).toEqual({ days: 30, key: "cross:8", scroll: 736 });
  expect(nav.takeWeak()).toBeNull();
});
test("returning to Practice from its own Weak spots link does not create a back loop", async () => {
  const nav = await import("./trainers-return");
  nav.noteTrainersRoute("#/trainers", "#/weak", 1);
  nav.noteTrainersRoute("#/weak", "#/trainers", 2);
  expect(nav.trainersFrom()).toBeNull();
});
