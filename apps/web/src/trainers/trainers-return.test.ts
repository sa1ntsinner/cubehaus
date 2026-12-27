import { expect, test } from "vitest";

test("a recognition detour restores the answer once", async () => {
  const nav = await import("./trainers-return");
  const route = "#/trainers/pll/practice/recognise";
  const learn = "#/train/pll/learn";
  nav.noteTrainersRoute("#/today", route);
  const c = {
    id: "pll-test",
  } as import("@cubehaus/algs/trainer").TrainerCaseData;
  const resume = {
    shown: { c, auf: 2, colour: 1, view: "view", options: [c] },
    result: { right: false, ms: 810, chosen: { ...c, id: "other" } },
  };
  nav.visitAnswer(route, "pll", resume);
  nav.noteTrainersRoute(route, learn);
  expect(nav.answerOrigin(learn)?.route).toBe(route);
  nav.noteTrainersRoute(learn, route);
  expect(nav.takeAnswer("oll")).toBeNull();
  expect(nav.takeAnswer("pll")).toBe(resume);
  expect(nav.takeAnswer("pll")).toBeNull();
  nav.noteTrainersRoute(route, "#/");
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
  nav.noteTrainersRoute(route, "#/train/oll/learn");
  nav.noteTrainersRoute("#/train/oll/learn", "#/train/pll/learn");
  nav.noteTrainersRoute("#/train/pll/learn", route);
  expect(nav.takeAnswer("oll")).toBeNull();
  nav.noteTrainersRoute(route, "#/");
});

test("a cube drill's case opens in Learn and returns to the same set", async () => {
  const nav = await import("./trainers-return");
  const route = "#/trainers/f2l-left/practice",
    learn = "#/train/f2l-left/learn";
  nav.noteTrainersRoute("#/trainers", route);
  nav.visitCubeCase(route, "f2l-left", "F2L-5");
  nav.noteTrainersRoute(route, learn);
  expect(nav.answerOrigin(learn)?.caseId).toBe("F2L-5");
  nav.noteTrainersRoute(learn, route);
  expect(nav.takeCubeCase("f2l-left")).toBe("F2L-5");
  expect(nav.takeCubeCase("f2l-left")).toBeNull();
  nav.noteTrainersRoute(route, "#/");
});
