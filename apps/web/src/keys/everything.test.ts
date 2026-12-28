import { expect, test } from "vitest";
import { parentsOf, samePlace } from "../places";
import { textFor } from "../text";
import { everythingToFind } from "./everything";
import { paletteMatches } from "./Palette";

const sessions = [
  { id: "a", name: "Edges", archived: false },
  { id: "b", name: "Old edges", archived: true },
];
const settings = {
  id: "settings.open",
  title: { en: "Settings", ru: "Настройки" },
  when: [],
  keys: [],
  run: () => {},
};

test("the sections, the exercises and the open sessions are found by their names in both languages", () => {
  for (const [language, asked, address] of [
    ["en", "results", "#/competition/results"],
    ["ru", "результаты", "#/competition/results"],
    ["ru", "календарь", "#/progress/days"],
    ["en", "metronome", "#/trainers/slow/practice"],
  ] as const) {
    let went = "";
    const found = paletteMatches(
      [settings],
      asked,
      language,
      true,
      (hash) => {
        went = hash;
      },
      true,
      everythingToFind(textFor(language), [], sessions),
    );
    void found[0]?.run();
    expect([asked, went]).toEqual([asked, address]);
  }
  const names = everythingToFind(textFor("en"), [], sessions).map(
    ({ title }) => title,
  );
  expect(names).toContain("Sessions · Edges");
  expect(names.some((name) => name.includes("Old edges"))).toBe(false);
  // One thing, one line.
  expect(new Set(names).size).toBe(names.length);
});

test("a session found is opened, and a section is its place's first screen", () => {
  const opened: string[] = [];
  const [found] = paletteMatches(
    [settings],
    "edges",
    "en",
    true,
    () => {},
    true,
    everythingToFind(textFor("en"), [], sessions).filter(
      (each) => "session" in each,
    ),
    (id) => opened.push(id),
  );
  void found?.run();
  expect(opened).toEqual(["a"]);
  expect(samePlace("#/progress/days", "#/progress")).toBe(true);
  expect(samePlace("#/people", "#/competition")).toBe(true);
  expect(parentsOf("#/progress/days")).toEqual([]);
});
