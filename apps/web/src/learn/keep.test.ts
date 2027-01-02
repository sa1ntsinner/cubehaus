import type { TrainerAttempt, TrainerCase } from "@cubehaus/storage";
import { beforeEach, expect, test, vi } from "vitest";
import type { AppView } from "../app-state";
import { loadPlainSet } from "../screens/grouped-sets";
import { holdWords } from "./Acts";
import { holdingFor } from "./held-for";
import { keepTry, mark, settled, takeBackTry, tryOf } from "./keep";
import { keepSet } from "./lesson-place";
import { leftOf, setPlan, wordLeft } from "./plan";
import { type App, readSets } from "./read";
import { learnWords } from "./words";

/** The two tables a try is kept in, and the settings, in memory. */
function kept(solves: { timeMs: number; plus2: number; dnf: boolean }[] = []) {
  const rows = new Map<string, TrainerCase>();
  const tries: TrainerAttempt[] = [];
  const said = new Map<string, string>();
  const trainer = {
    attempts: async (set: string) => tries.filter((each) => each.setId === set),
    cases: async (set: string) =>
      [...rows.values()].filter((row) => row.setId === set),
    addAttempt: async (each: TrainerAttempt) => void tries.push(each),
    putCase: async (row: TrainerCase) => void rows.set(row.caseId, row),
    removeCase: async (_set: string, id: string) => void rows.delete(id),
    setCaseMembership: async (
      set: string,
      added: TrainerCase[],
      removed: string[],
    ) => {
      for (const each of added)
        if (!rows.has(each.caseId))
          rows.set(each.caseId, { ...each, setId: set });
      for (const id of removed) rows.delete(id);
    },
  };
  const settings = {
    get: async (key: string) => said.get(key) ?? null,
    set: async (key: string, value: string) => void said.set(key, value),
    setAll: async (all: Record<string, string>) => {
      for (const [key, value] of Object.entries(all)) said.set(key, value);
    },
    entries: async (start: string) =>
      [...said]
        .filter(([key]) => key.startsWith(start))
        .map(([key, value]) => ({ key, value })),
  };
  const app = {
    trainer: () => trainer,
    storedSettings: () => settings,
    store: () => ({
      sessions: {
        switchRows: async () => [
          { id: "s", event: "333", last: { startedAt: 1 } },
        ],
      },
      solves: { page: async () => solves },
    }),
    activity: { note() {} },
  } as unknown as App;
  return { app, rows, tries };
}
const view = {
  settings: { language: "en", holding: "UF" },
  dbState: null,
} as unknown as AppView;
const tried = (caseId: string, worked: boolean) =>
  tryOf({ set: "pll", caseId, ms: 0, worked, setup: "", before: [] });

beforeEach(() => {
  const all = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => all.get(key) ?? null,
    setItem: (key: string, value: string) => void all.set(key, value),
    removeItem: (key: string) => void all.delete(key),
    key: (i: number) => [...all.keys()][i] ?? null,
    get length() {
      return all.size;
    },
  };
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal("window", { localStorage });
});

test("an answer taken back leaves the case as a word tapped after it has it", async () => {
  // Told to be known after its first try: it stays in turn.
  const known = kept();
  const first = tried("pll-x", true);
  await keepTry(known.app, first);
  mark(known.app, "pll", ["pll-x"], "known", new Map(), new Set(["pll-x"]));
  await settled();
  await takeBackTry(known.app, first);
  expect(known.rows.has("pll-x")).toBe(true);
  // Told to be new after a miss: it does not come back into turn.
  const fresh = kept();
  await keepTry(fresh.app, tried("pll-x", true));
  const miss = tried("pll-x", false);
  await keepTry(fresh.app, miss);
  mark(fresh.app, "pll", ["pll-x"], "new", new Map(), new Set(["pll-x"]));
  await settled();
  expect(fresh.rows.has("pll-x")).toBe(false);
  await takeBackTry(fresh.app, miss);
  expect(fresh.rows.has("pll-x")).toBe(false);
  // Without a word in between the case is as it was before the answer.
  const plain = kept();
  const only = tried("pll-x", true);
  await keepTry(plain.app, only);
  await takeBackTry(plain.app, only);
  expect(plain.rows.has("pll-x")).toBe(false);
});

test("a set gone on with does not ask for a case that rests since", async () => {
  const { app, tries } = kept();
  const [a, b] = (await loadPlainSet("pll")).map(({ id }) => id) as [
    string,
    string,
  ];
  const now = Date.now();
  const add = (caseId: string, count: number) => {
    for (let i = 0; i < count; i++)
      tries.push({ ...tried(caseId, true), at: now - 100 + i });
  };
  // Three times right on its own page, while the set stood half done.
  add(a, 3);
  add(b, 1);
  keepSet("pll", {
    items: [
      { key: `pll/${a}`, right: 0 },
      { key: `pll/${b}`, right: 1 },
    ],
    left: [`pll/${a}`, `pll/${b}`],
    skipped: [],
    missed: false,
    at: now,
  });
  expect(
    leftOf(await setPlan(app, view, "pll")).map(({ key, right }) => [
      key,
      right,
    ]),
  ).toEqual([[`pll/${b}`, 1]]);
});

test("a set whose last cases went right on their own pages gives way to a new one", async () => {
  const { app, tries } = kept();
  const [a, b] = (await loadPlainSet("pll")).map(({ id }) => id) as [
    string,
    string,
  ];
  for (const id of [a, b])
    for (let i = 0; i < 3; i++) tries.push(tried(id, true));
  keepSet("pll", {
    items: [
      { key: `pll/${a}`, right: 0 },
      { key: `pll/${b}`, right: 3 },
    ],
    left: [`pll/${a}`],
    skipped: [],
    missed: false,
    at: Date.now(),
  });
  const left = leftOf(await setPlan(app, view, "pll")).map(({ key }) => key);
  expect(left.length).toBeGreaterThan(0);
  expect(left).not.toContain(`pll/${a}`);
});

test("an empty set of new cases has none left, one of learnt cases may rest", async () => {
  const { app, tries } = kept();
  const all = (await loadPlainSet("pll")).map(({ id }) => id);
  for (const id of all) tries.push(tried(id, true));
  const plan = await setPlan(app, view, "pll", { only: "new" });
  expect(plan.items).toEqual([]);
  expect(wordLeft(plan, "pll", "new")).toBe(false);
  expect(wordLeft(plan, "pll", "learning")).toBe(true);
  expect(wordLeft(plan, "pll", "known")).toBe(false);
});

test("F2L's words name the colours of the cross its pictures are drawn for", () => {
  // White on top, green in front: the cross is yellow.
  expect(holdWords("UF", learnWords.en, "f2l")).toBe(
    "White on top, green in front",
  );
  const white = holdingFor("UF", "f2l-left", "white");
  expect(holdWords(white, learnWords.en, "f2l-left")).toMatch(
    /^Yellow on top, /,
  );
  expect(holdingFor("UF", "oll", "white")).toBe("UF");
  expect(holdingFor("UF", "f2l", "yellow")).toBe("UF");
});

// The database is open a moment before the view says so. What was read in that moment took
// a fast solver for a beginner, and stood for as long as the exercise was open.
test("a fast solver is known by their solves before the view says the database is open", async () => {
  const read = async (timeMs: number) =>
    (
      await readSets(
        kept(Array(20).fill({ timeMs, plus2: 0, dnf: false })).app,
        view,
        ["f2l"],
      )
    ).get("f2l")?.fluent;
  expect(view.dbState).toBeNull();
  expect(await read(11_000)).toBe(true);
  expect(await read(45_000)).toBe(false);
});

test("Undo followed at once by a new mark keeps the later word and its case in turn", async () => {
  const { app, rows } = kept();
  const ids = ["pll-x"];
  const first = mark(app, "pll", ids, "known", new Map(), new Set());
  const undo = first.undo();
  mark(app, "pll", ids, "learning", new Map(), new Set());
  await undo;
  await settled();
  const set = (await readSets(app, view, ["pll"])).get("pll");
  expect(set?.know.of("pll-x")).toBe("learning");
  expect(rows.has("pll-x")).toBe(true);
});

test("a case tried while a part was marked stays in turn when the mark is taken back", async () => {
  const { app, rows } = kept();
  const first = mark(
    app,
    "pll",
    ["pll-x", "pll-y"],
    "known",
    new Map(),
    new Set(),
  );
  const attempt = tried("pll-x", true);
  void keepTry(app, attempt);
  await first.undo(new Set([attempt.caseId]));
  expect(rows.has("pll-x")).toBe(true);
  expect(rows.has("pll-y")).toBe(false);
});
