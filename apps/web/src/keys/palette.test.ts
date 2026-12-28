import { expect, test } from "vitest";
import { actionsForEvent, bindActions } from "./actions";
import { matchActions } from "./Palette";

const timerActions = (event: "333" | "333fm" | "333mbf") =>
  bindActions(
    {},
    () => {},
    actionsForEvent(event).filter(
      (spec) => spec.when.includes("idle") && !spec.input,
    ),
  );
const actions = timerActions("333");

test("the palette finds actions by title in the current language", () => {
  expect(matchActions(actions, "undo", "en").map((a) => a.id)).toEqual([
    "undo",
  ]);
  expect(matchActions(actions, "сесси", "ru").map((a) => a.id)).toContain(
    "session.switch",
  );
  expect(matchActions(actions, "prev sess", "en").map((a) => a.id)).toEqual([
    "session.previous",
  ]);
  expect(matchActions(actions, "", "en")).toHaveLength(actions.length);
  expect(matchActions(actions, "zzz", "en")).toEqual([]);
});

test("the palette offers +2 for Multi-Blind and omits it for Fewest Moves", () => {
  const moves = timerActions("333fm");
  const multi = timerActions("333mbf");
  expect(matchActions(moves, "+2", "en")).toEqual([]);
  expect(matchActions(moves, "DNF", "en").map(({ id }) => id)).toEqual([
    "solve.dnf",
  ]);
  expect(matchActions(multi, "+2", "en").map(({ id }) => id)).toEqual([
    "solve.plus2",
  ]);
});

test("the palette finds a command under another ending or a slip at the end", () => {
  expect(matchActions(actions, "отмена", "ru").map((a) => a.id)).toContain(
    "undo",
  );
  expect(matchActions(actions, "undp", "en").map((a) => a.id)).toContain(
    "undo",
  );
  expect(matchActions(actions, "xyzw", "en")).toEqual([]);
});

test("palette translates penalty aliases only when the solve can take a penalty", () => {
  for (const word of ["плюс два", "штраф", "plus two", "penalty", "+ 2"]) {
    expect(matchActions(actions, word, "en").map((a) => a.id)).toEqual([
      "solve.plus2",
    ]);
    expect(matchActions(timerActions("333fm"), word, "ru")).toEqual([]);
  }
});
test("an algorithm opens once or goes to its switch without changing saved preferences", async () => {
  const { paletteMatches } = await import("./Palette");
  const routes: string[] = [];
  const open = (query: string, enabled = true) =>
    paletteMatches(actions, query, "ru", enabled, (h) => {
      routes.push(h);
    });
  const matches = open("OLL");
  expect(matches[0]?.id).toBe("library.oll");
  matches[0]?.run();
  matches.find((a) => a.id === "setting.menu-oll")?.run();
  open("точность")[0]?.run();
  expect(routes).toEqual([
    "#/train/oll/learn",
    "#/settings/find/menu-oll",
    "#/settings/find/precision",
  ]);
  expect(open("OLL", false).some((a) => a.id === "library.oll")).toBe(false);
  expect(open("скрыть OLL").some((a) => a.id === "library.oll")).toBe(false);
  expect(open("штраф").map((a) => a.id)).toEqual(["solve.plus2"]);
});
test("the palette keeps controls device-aware and resolves family shortcuts to real routes", async () => {
  const { paletteMatches } = await import("./Palette");
  const paths: string[] = [];
  const search = (q: string, timed = true) =>
    paletteMatches(
      actions,
      q,
      "en",
      true,
      (h) => {
        paths.push(h);
      },
      timed,
    );
  for (const q of [
    "LS",
    "WV",
    "VLS",
    "ZBLL",
    "SB",
    "OLLCP",
    "CMLL",
    "Bluetooth",
  ])
    search(q)[0]?.run();
  expect(paths).toEqual([
    "#/train/ls-right/learn",
    "#/train/ls-right/learn",
    "#/train/vls/learn",
    "#/train/zbll/learn",
    "#/train/sb/learn",
    "#/train/ollcp/learn",
    "#/train/cmll/learn",
    "#/settings/find/timerInput",
  ]);
  expect(search("Bluetooth", false)).toEqual([]);
});

test("what is typed finds first what begins with it", async () => {
  const { paletteMatches } = await import("./Palette");
  const first = (query: string, language: "en" | "ru") =>
    paletteMatches(actions, query, language, true, () => {}, true).map(
      ({ title }) => title[language],
    );
  expect(first("pra", "en")[0]).toBe("Practice");
  expect(first("тре", "ru")[0]).toBe("Тренировка");
  const sessions = first("ses", "en");
  const divide = sessions.findIndex((title) => /^Divide session/.test(title));
  expect(sessions[0]).toMatch(/^Session/);
  expect(divide).toBeGreaterThan(
    sessions.findLastIndex((title) => /^Session/.test(title)),
  );
});

test("Find opens the cube guide even outside timed sessions", async () => {
  const { paletteMatches } = await import("./Palette");
  for (const language of ["en", "ru"] as const)
    for (const query of [
      "cube",
      "lube",
      "gear",
      "setup",
      "куб",
      "смазка",
      "настройка",
    ]) {
      let route = "";
      const found = paletteMatches(actions, query, language, false, (to) => {
        route = to;
      });
      found.find(({ id }) => id === "setting.myCube")?.run();
      expect(route, query).toBe("#/gear");
    }
});
