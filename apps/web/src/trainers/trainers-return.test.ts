import { expect, test } from "vitest";

test("a recognition detour restores the answer once", async () => {
  const nav = await import("./trainers-return");
  const route = "#/trainers/pll/practice/recognise";
  const learn = "#/train/pll/learn";
  nav.noteTrainersRoute("#/today", route, "opened");
  const c = {
    id: "pll-test",
  } as import("@cubehaus/algs/trainer").TrainerCaseData;
  const resume = {
    shown: { c, auf: 2, colour: 1, view: "view", options: [c] },
    result: { right: false, ms: 810, chosen: { ...c, id: "other" } },
  };
  nav.visitAnswer(route, "pll", resume);
  nav.noteTrainersRoute(route, learn, "opened");
  expect(nav.answerOrigin(learn)?.route).toBe(route);
  nav.noteTrainersRoute(learn, route, "opened");
  expect(nav.takeAnswer("oll")).toBeNull();
  expect(nav.takeAnswer("pll")).toBe(resume);
  expect(nav.takeAnswer("pll")).toBeNull();
  nav.noteTrainersRoute(route, "#/", "opened");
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
  nav.noteTrainersRoute(route, "#/train/oll/learn", "opened");
  nav.noteTrainersRoute("#/train/oll/learn", "#/train/pll/learn", "opened");
  nav.noteTrainersRoute("#/train/pll/learn", route, "opened");
  expect(nav.takeAnswer("oll")).toBeNull();
  nav.noteTrainersRoute(route, "#/", "opened");
});

test("a cube drill's case opens in Learn and returns to the same set", async () => {
  const nav = await import("./trainers-return");
  const route = "#/trainers/f2l-left/practice",
    learn = "#/train/f2l-left/learn";
  nav.noteTrainersRoute("#/trainers", route, "opened");
  nav.visitCubeCase(route, "f2l-left", "F2L-5");
  nav.noteTrainersRoute(route, learn, "opened");
  expect(nav.answerOrigin(learn)?.caseId).toBe("F2L-5");
  nav.noteTrainersRoute(learn, route, "opened");
  expect(nav.takeCubeCase("f2l-left")).toBe("F2L-5");
  expect(nav.takeCubeCase("f2l-left")).toBeNull();
  nav.noteTrainersRoute(route, "#/", "opened");
});

test("returning from a weak spot restores its time range and selected line once", async () => {
  const nav = await import("./trainers-return");
  nav.noteTrainersRoute("#/today", "#/weak", "opened");
  nav.rememberWeak({ days: 30, key: "cross:8", scroll: 736 });
  nav.noteTrainersRoute("#/weak", "#/trainers/cross/practice", "opened");
  nav.noteTrainersRoute("#/trainers/cross/practice", "#/weak", "returned");
  expect(nav.takeWeak()).toEqual({ days: 30, key: "cross:8", scroll: 736 });
  expect(nav.takeWeak()).toBeNull();
  // Opened anew from somewhere else, the page starts at its top.
  nav.rememberWeak({ days: 30, key: "cross:8", scroll: 736 });
  nav.noteTrainersRoute("#/trainers", "#/weak", "opened");
  expect(nav.takeWeak()).toBeNull();
});
