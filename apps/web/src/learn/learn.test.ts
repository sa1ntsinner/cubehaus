import { randomSetup } from "@cubehaus/algs/random-setup";
import { loadTrainerSet } from "@cubehaus/algs/trainer";
import { cubeState, isSolved } from "@cubehaus/cube";
import { SOLVED_CROSS } from "@cubehaus/cube/cross";
import type { Store } from "@cubehaus/storage";
import { afterEach, expect, test, vi } from "vitest";
import { loadGroupedSet, loadPlainSet } from "../screens/grouped-sets";
import { texts } from "../text";
import { practiceSet } from "../trainers/algorithms";
import { F2L_SETS, MORE_SETS } from "../trainers/cube-sets";
import { exercisesOf } from "../trainers/exercises";
import { PLL_BOOK } from "../trainers/pll-book";
import { SECTIONS } from "../trainers/practice-stack";
import { recentPractice, rememberPractice } from "../trainers/practice-start";
import { trainerWords } from "../trainers/words";
import {
  cubeAfter,
  cubeAsked,
  cubeLost,
  cubeMet,
  cubeNow,
  cubeStill,
  cubeUnder,
  cubeWas,
  kindOfSet,
  newLetters,
  setUpWords,
  toSolved,
} from "./Acts";
import { askFor, asScrambled, caseNote, caseView, lettersAfter } from "./algs";
import { atLeast, crossAfter, drawStep } from "./cross-steps";
import {
  everythingIn,
  exerciseOf,
  exerciseSections,
  findIn,
  learnSections,
  withAlso,
} from "./exercise-list";
import {
  casesNamed,
  inside,
  loadInside,
  loadNamed,
  lookOf,
} from "./find-cases";
import { parseFolds } from "./folds";
import { goOnWith, type LastSet, lastSet } from "./go-on";
import { KEY_PLACES } from "./KeysSheet";
import {
  type Know,
  type Knowledge,
  knowledge,
  rightToday,
  type Said,
  shortSet,
  type Try,
  wholeTime,
} from "./know";
import { readWords, writeWords } from "./know-store";
import { keepSet, readSet } from "./lesson-place";
import { handNow, noteOpened, readOpened } from "./part-place";
import {
  CROSS_STEPS,
  crossTries,
  ideaKnow,
  ideaMet,
  ideaTries,
  isExpert,
  nextStep,
  type PartId,
  type Standing,
  understood,
} from "./parts";
import { after, type Item } from "./plan";
import { aliasOf, findRoute, learnRoute, runRoute } from "./routes";
import { topMade } from "./Stage";
import { caseNameOf, groupNameOf, ROUTE_SETS } from "./sets";
import { learnWords } from "./words";

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 20, 12).getTime();
const tried = (
  caseId: string,
  at: number,
  missed = false,
  execMs = 2000,
): Try => ({ caseId, at, execMs, missed, grade: missed ? "again" : "good" });
const said = (as: Know, at: number) =>
  new Map<string, Said>([["a", { as, at }]]);
afterEach(() => vi.unstubAllGlobals());

test("the last thing that happened decides what is known", () => {
  expect(knowledge([]).of("a")).toBe("new");
  expect(knowledge([tried("a", NOW)]).of("a")).toBe("learning");
  // Remembered over days: known.
  const days = [0, 1, 3, 6].map((day) => tried("a", NOW - (8 - day) * DAY));
  expect(knowledge(days).of("a")).toBe("known");
  // A miss makes it Learning again.
  expect(knowledge([...days, tried("a", NOW, true)]).of("a")).toBe("learning");
  // A tapped word stands over what came before it,
  expect(knowledge(days, said("new", NOW)).of("a")).toBe("new");
  expect(knowledge([], said("known", NOW)).of("a")).toBe("known");
  // a right try does not take Known back, a miss after the word does.
  expect(knowledge([tried("a", NOW + 1)], said("known", NOW)).of("a")).toBe(
    "known",
  );
  expect(
    knowledge([tried("a", NOW + 1, true)], said("known", NOW)).of("a"),
  ).toBe("learning");
  // Ticked for the drill in an older build and never tried: it is being learnt.
  const ticked = knowledge([], new Map(), false, new Set(["a"]));
  expect([ticked.of("a"), ticked.of("b")]).toEqual(["learning", "new"]);
});

test("a fluent solver's cross and pairs are known until missed", () => {
  expect(knowledge([], new Map(), true).of("a")).toBe("known");
  expect(knowledge([tried("a", NOW)], new Map(), true).of("a")).toBe("known");
  expect(knowledge([tried("a", NOW, true)], new Map(), true).of("a")).toBe(
    "learning",
  );
});

test("a set asks for what was missed first, then two new ones, and rests the rest", () => {
  const ids = ["a", "b", "c", "d", "e", "f"];
  const tries = [
    tried("a", NOW - DAY),
    tried("b", NOW - DAY),
    tried("b", NOW - DAY + 1, true),
    tried("c", NOW - 2000),
  ];
  const know = knowledge(tries);
  const of = (today = new Map<string, number>()) =>
    shortSet({ ids, know, today, now: NOW });
  expect(of()).toEqual(["b", "a", "c", "d", "e"]);
  // Three right today: the case rests.
  expect(of(new Map([["c", 3]]))).toEqual(["b", "a", "d", "e"]);
  // Marked Learning: they come before anything new, and many of them leave no new ones.
  const marked = (inTurn: string[]) =>
    shortSet({
      ids,
      know: knowledge([], new Map(), false, new Set(inTurn)),
      today: new Map(),
      now: NOW,
    });
  expect(marked(["f"])).toEqual(["f", "a", "b"]);
  expect(marked(["c", "d", "e", "f"])).toEqual(["c", "d", "e"]);
  // Of one word: those cases and no others, rested or not.
  expect(
    shortSet({
      ids,
      know,
      today: new Map([["a", 3]]),
      now: NOW,
      only: "learning",
    }),
  ).toEqual(["b", "c"]);
});

test("a right case goes to the end; a missed one is shown again and asked again", () => {
  const items = ["a", "b", "c"].map(
    (key) =>
      ({ key, need: 2, right: 0, asked: 0, see: false }) as unknown as Item,
  );
  const keys = (list: readonly Item[]) => list.map((item) => item.key);
  expect(keys(after(items, true))).toEqual(["b", "c", "a"]);
  const missed = after(items, false);
  expect(keys(missed)).toEqual(["a", "b", "c"]);
  expect(missed[0]).toMatchObject({ see: true, missed: true, right: 0 });
  // However often it is missed, another case never comes of it.
  expect(keys(after(after(missed, false), false))).toEqual(["a", "b", "c"]);
  // Right after a miss it takes its turn like any other, with nothing to be shown.
  expect(after(missed, true).at(-1)).toMatchObject({
    key: "a",
    see: false,
    missed: false,
    right: 1,
  });
});

test("a step of the cross is that many moves away, and its moves make the cross", () => {
  let seed = 7;
  const rng = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (const moves of [3, 4, 5, 6])
    for (let i = 0; i < 4; i++) {
      const { setup, solution } = drawStep(moves, rng);
      expect(solution).toHaveLength(moves);
      expect(crossAfter([...setup, ...solution])).toBe(SOLVED_CROSS);
      expect(atLeast(crossAfter(setup), moves)).toBe(true);
      if (moves <= 4) expect(solution.join(" ")).not.toMatch(/B/);
    }
  // Every cross that far is as likely as any other, not every run of turns: one with two
  // ways back does not come twice as often. Three moves away without the back there are
  // few enough to meet each of them.
  const met = new Map<number, number>();
  for (let i = 0; i < 6000; i++) {
    const at = crossAfter(drawStep(3, rng).setup);
    met.set(at, (met.get(at) ?? 0) + 1);
  }
  const mean = 6000 / met.size;
  const spread = [...met.values()].reduce(
    (sum, n) => sum + (n - mean) ** 2 / mean,
    0,
  );
  // Chi-square on `met.size - 1` degrees: about the degrees themselves, six deviations up.
  expect(met.size).toBeGreaterThan(600);
  expect(spread).toBeLessThan(met.size + 6 * Math.sqrt(2 * met.size));
});

test("three tries in a row make a step understood, a word stands until a miss", () => {
  const right = [1, 2, 3].map((at) => tried("cross-4", at));
  expect(understood(right.slice(0, 2), null)).toBe("learning");
  expect(understood(right, null)).toBe("known");
  expect(understood([...right, tried("cross-4", 4, true)], null)).toBe(
    "learning",
  );
  expect(understood([], { as: "known", at: 1 })).toBe("known");
  // The cross trainer's own crosses count for the steps they are long enough for.
  const by = crossTries(
    [],
    right.map((each) => ({
      ...each,
      setId: "tr-cross",
      caseId: "five",
      detail: null,
    })) as unknown as Parameters<typeof crossTries>[1],
  );
  expect(by.get("cross-3")).toHaveLength(3);
});

test("an idea is known when its cases are, and met when three went right", () => {
  const cases = ideaTries("join");
  const tries = (n: number) =>
    cases.slice(0, n).map((id, i) => tried(id, NOW + i));
  const of = (list: readonly Try[], words = new Map<string, Said>()) => {
    const know = knowledge(list, words);
    return [ideaKnow("join", know), ideaMet("join", know)];
  };
  expect(of([])).toEqual(["new", false]);
  expect(of(tries(2))).toEqual(["learning", false]);
  // One sitting is not knowing it, and is enough for the next idea to come.
  expect(of(tries(4))).toEqual(["learning", true]);
  expect(
    of([], new Map(cases.map((id) => [id, { as: "known", at: NOW } as const]))),
  ).toEqual(["known", true]);
});

test("the path: the part in hand first, and without one from the ground up", () => {
  const all = (know: Know, n: number) => Array<Know>(n).fill(know);
  const at: { -readonly [Key in keyof Standing]: Standing[Key] } = {
    cross: all("new", 4),
    made: false,
    ideas: all("new", 3),
    met: false,
    pairs: all("new", 41),
    oll: { first: all("new", 10), all: all("new", 57) },
    pll: { first: all("new", 6), all: all("new", 21) },
    hand: null,
  };
  const known = { ...at };
  expect(nextStep(known)).toEqual({ part: "cross" });
  // She opened F2L with the cross still unknown: the button stays in F2L,
  known.hand = { part: "f2l", first: false };
  expect(nextStep(known)).toEqual({ part: "f2l" });
  // after the ideas too, while it has cases left,
  known.met = true;
  expect(nextStep(known)).toEqual({ part: "f2l" });
  // and only when it is done does it lead elsewhere.
  known.pairs = all("known", 41);
  expect(nextStep(known)).toEqual({ part: "cross" });
  // A pair put in is a cross made: nothing leads back to it, though its steps stay New,
  known.made = true;
  expect(nextStep(known)).toEqual({ part: "oll", first: true });
  // with its page the last one opened too.
  known.hand = { part: "cross", first: false };
  expect(nextStep(known)).toEqual({ part: "oll", first: true });
  known.made = false;
  known.hand = null;
  known.pairs = all("learning", 41);
  known.cross = all("known", 4);
  expect(nextStep(known)).toEqual({ part: "oll", first: true });
  known.oll = { first: all("known", 10), all: all("new", 57) };
  expect(nextStep(known)).toEqual({ part: "pll", first: true });
  expect(isExpert(known)).toBe(false);
  // The first six done, the hand on them: a part done, the path goes on from the pairs.
  known.pll = { first: all("known", 6), all: all("new", 21) };
  known.hand = { part: "pll", first: true };
  expect(isExpert(known)).toBe(true);
  expect(nextStep(known)).toEqual({ part: "f2l" });
  known.hand = { part: "oll", first: false };
  expect(nextStep(known)).toEqual({ part: "oll", first: false });
  expect(CROSS_STEPS).toHaveLength(5);
});

test("the part in hand is the one opened, until something is tried or a lesson begun", () => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  });
  const hand = (tried: { part: PartId; at: number } | null) =>
    handNow(tried, readOpened())?.part ?? null;
  expect(hand(null)).toBe(null);
  // Nothing tried yet: she is where she went, and where she went last.
  noteOpened("f2l", false, NOW);
  expect(hand(null)).toBe("f2l");
  noteOpened("oll", false, NOW + 1);
  expect(hand(null)).toBe("oll");
  // A lesson begun counts for more than a page looked at after it,
  noteOpened("f2l", true, NOW + 2);
  noteOpened("pll", false, NOW + 3);
  expect(hand(null)).toBe("f2l");
  // and for more than what was tried before it, but not after.
  expect(hand({ part: "cross", at: NOW + 1 })).toBe("f2l");
  expect(hand({ part: "cross", at: NOW + 4 })).toBe("cross");
  // Looking at a page takes nobody out of the part they are learning.
  kept.clear();
  noteOpened("pll", false, NOW + 9);
  expect(hand({ part: "f2l", at: NOW })).toBe("f2l");
  // Something else under the key is no place.
  for (const text of [
    "{",
    "null",
    '{"part":"zbll","at":1}',
    '{"part":"f2l"}',
  ]) {
    for (const key of kept.keys()) kept.set(key, text);
    expect(readOpened()).toBe(null);
  }
});

test("the button goes on with the set tried last, and teaches nobody who solves already", () => {
  const standing = {
    cross: ["known"],
    made: true,
    ideas: ["known"],
    met: true,
    pairs: ["known"],
    oll: { first: ["new"], all: ["new"] },
    pll: { first: ["new"], all: ["new"] },
    hand: null,
    at: NOW,
    begun: { cross: true, f2l: true, oll: false, pll: false },
  } as Parameters<typeof goOnWith>[0]["standing"];
  const coll: LastSet = { set: "coll", id: "coll-1", at: NOW + 1 };
  const go = (
    expert: boolean,
    last: LastSet | null,
    more: Partial<Parameters<typeof goOnWith>[0]> = {},
  ) => goOnWith({ standing, expert, last, hidden: [], ...more });
  // A fast solver who has tried nothing here is not told to learn OLL.
  expect(go(true, null)).toEqual({ kind: "practise", part: "pll" });
  expect(go(true, null, { hidden: ["pll"] })).toEqual({
    kind: "practise",
    part: "oll",
  });
  // The last set, whichever it is, and of a big one the group.
  expect(go(true, coll)).toEqual({ kind: "goOn", set: "coll", group: null });
  expect(
    go(true, { set: "zbll", id: "x", at: 1 }, { group: "t", through: true }),
  ).toEqual({ kind: "goOn", set: "zbll", group: "t" });
  expect(go(true, { set: "f2l", id: "x", at: 1 })).toEqual({
    kind: "goOn",
    part: "f2l",
  });
  // Another slot of F2L goes on with its own cases, not with the first slot's.
  expect(go(true, { set: "f2l-back", id: "x", at: 1 })).toEqual({
    kind: "goOn",
    set: "f2l-back",
    group: null,
  });
  // All of it right as often as the day asks: the button does not lead to an empty page.
  expect(go(true, coll, { rested: true })).toEqual({
    kind: "practise",
    part: "pll",
  });
  expect(go(true, { set: "pll", id: "x", at: 1 }, { rested: true })).toEqual({
    kind: "practise",
    part: "oll",
  });
  // A learner is led along the path, but for a set of their own they are in.
  expect(go(false, null)).toEqual({ kind: "learn", part: "oll" });
  expect(go(false, coll)).toEqual({ kind: "goOn", set: "coll", group: null });
  expect(go(false, coll, { through: true }).kind).toBe("learn");
  expect(go(false, { ...coll, at: NOW - 1 }).kind).toBe("learn");
});

test("the set tried last is read from every set that is shown", () => {
  const of = (at: number, as?: Know) => ({
    tries: as ? [] : [{ ...tried("x", at, false, 1000) } as never],
    said: new Map(as ? [["x", { as, at }]] : []),
  });
  const read = new Map([
    ["pll", of(NOW)],
    ["coll", of(NOW + 1)],
    ["zbll", of(NOW + 9, "known")],
    ["oll", of(NOW + 5, "learning")],
    ["tr-pll", of(NOW + 7)],
  ]);
  // Known by a word is no work begun; doing PLL in another exercise is PLL.
  expect(lastSet(read, [])?.set).toBe("pll");
  expect(lastSet(read, ["pll"])?.set).toBe("oll");
  expect(lastSet(read, ["pll", "oll"])?.set).toBe("coll");
  expect(lastSet(new Map(), [])).toBeNull();
});

test("a set's place stands only while the day's results say the same", () => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
  const place = {
    items: [
      { key: "pll/a", right: 1 },
      { key: "pll/b", right: 0 },
      { key: "pll/c", right: 3 },
    ],
    left: ["pll/b", "pll/a"],
    skipped: ["pll/c"],
    missed: false,
    at: NOW,
  };
  keepSet("pll", place);
  const read = (right: Record<string, number>, from = NOW - 1, marked = 0) =>
    readSet(
      "pll",
      from,
      () => marked,
      (key) => right[key] ?? 0,
    );
  expect(read({ "pll/a": 1 })).toEqual(place);
  // Another account, or everything deleted: what went right is not there.
  expect(read({})).toBe(null);
  // Another day; a case marked by hand since.
  expect(read({ "pll/a": 1 }, NOW + 1)).toBe(null);
  expect(read({ "pll/a": 1 }, NOW - 1, NOW + 1)).toBe(null);
  keepSet("pll", null);
  expect(read({ "pll/a": 1 })).toBe(null);
});

test("every address of an older build opens the thing it named", () => {
  const home = "#/trainers";
  expect(aliasOf("#/train")).toEqual({ to: home });
  expect(aliasOf("#/train/pll")).toEqual({ to: "#/train/pll/learn" });
  expect(aliasOf("#/train/nothing/learn")).toEqual({ to: home });
  // A case of the old drill is the case itself, opened to be tried.
  expect(aliasOf("#/train/pll/drill/c/pll-03210132")).toEqual({
    to: "#/train/pll/learn/c/pll-03210132",
    tries: "pll-03210132",
  });
  expect(aliasOf("#/train/ollcp/drill/12/c/ollcp-1")).toEqual({
    to: "#/train/ollcp/learn/12/c/ollcp-1",
    tries: "ollcp-1",
  });
  // The old drill and the old review of a set are its short set.
  expect(aliasOf("#/train/pll/drill")).toBeNull();
  expect(learnRoute("#/train/pll/drill")).toEqual({
    screen: "run",
    of: { kind: "set", set: "pll", group: null, only: null },
  });
  expect(learnRoute("#/train/oll/review")).toEqual({
    screen: "run",
    of: { kind: "set", set: "oll", group: null, only: null },
  });
  expect(learnRoute("#/train/ollcp/drill/12")).toMatchObject({
    of: { set: "ollcp", group: "12" },
  });
  // The cases of one word, and of one group of them.
  expect(learnRoute(runRoute("pll", null, "learning"))).toMatchObject({
    of: { set: "pll", group: null, only: "learning" },
  });
  expect(learnRoute(runRoute("ollcp", "12", "new"))).toMatchObject({
    of: { set: "ollcp", group: "12", only: "new" },
  });
  expect(learnRoute(runRoute("pll", null, "slow"))).toMatchObject({
    of: { set: "pll", group: null, only: "slow" },
  });
  // The first screens there are no more: Practice itself.
  for (const old of ["worst", "mistakes", "review", "review/coll"])
    expect(aliasOf(`${home}/${old}`), old).toEqual({ to: home });
  expect(aliasOf("#/weak")).toEqual({ to: home });
  // PLL's book waits: until it is shown its addresses are PLL's list.
  for (const book of ["guide", "guide/lights"])
    expect(aliasOf(`${home}/pll/${book}`), book).toEqual(
      PLL_BOOK ? null : { to: "#/train/pll/learn" },
    );
  // One's own algorithm had a page until its field stood on the case itself.
  expect(aliasOf("#/train/paste/pll/pll-03210132")).toEqual({
    to: "#/train/pll/learn/c/pll-03210132",
  });
  // The page of the sets beside the solve's own went to the first screen.
  expect(aliasOf(`${home}/sets`)).toEqual({ to: `${home}/learn` });
  // Find knows the set it was opened in.
  expect(learnRoute(`${home}/all`)).toEqual({
    screen: "everything",
    set: null,
  });
  expect(learnRoute(findRoute("pll"))).toEqual({
    screen: "everything",
    set: "pll",
  });
  // Lists, cases, copied lessons and exercises keep their own addresses.
  for (const route of [
    "#/train/pll/learn",
    "#/train/pll/learn/c/pll-03210132",
    "#/train/ollcp/learn/12",
    "#/train/f2l/learn/v1/f2l-0120/90",
    "#/train/f2l/learn/scdb/3/fl",
    "#/train/paste",
    "#/trainers/f2l/practice/keyhole",
    "#/trainers/coll/practice",
    "#/trainers/oll/guide",
  ]) {
    expect(aliasOf(route), route).toBeNull();
    expect(learnRoute(route), route).toBeNull();
  }
  expect(learnRoute(home)).toEqual({ screen: "home", section: null });
  for (const section of SECTIONS)
    expect(learnRoute(`${home}/${section}`)).toEqual({
      screen: "home",
      section,
    });
  expect(learnRoute("#/trainers/review/oll")).toEqual({
    screen: "review",
    set: "oll",
  });
});

/** The browser's own store for one check. */
function storage(from: Record<string, string> = {}) {
  const kept = new Map(Object.entries(from));
  vi.stubGlobal("localStorage", {
    get length() {
      return kept.size;
    },
    key: (i: number) => [...kept.keys()][i] ?? null,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
  return kept;
}

test("the exercise an older build kept is the first of those used last", () => {
  const kept = storage({
    "cubehaus.practice.last": "#/trainers/f2l/practice/keyhole",
  });
  expect(recentPractice([])).toEqual(["#/trainers/f2l/practice/keyhole"]);
  rememberPractice("#/trainers/coll/practice", []);
  expect(recentPractice([])).toEqual([
    "#/trainers/coll/practice",
    "#/trainers/f2l/practice/keyhole",
  ]);
  expect(kept.has("cubehaus.practice.last")).toBe(false);
  // One exercise is one line, whichever of its addresses it was opened by.
  for (const route of ["pll/practice", "pll/practice/cube", "cross/practice"])
    rememberPractice(`#/trainers/${route}`, []);
  rememberPractice("#/trainers/cross/practice/cross", []);
  expect(recentPractice([]).slice(0, 3)).toEqual([
    "#/trainers/cross/practice/cross",
    "#/trainers/pll/practice/cube",
    "#/trainers/coll/practice",
  ]);
});

test("a tapped word survives a reload before the database had it", async () => {
  storage();
  await writeWords(null, "pll", new Map([["pll-1", { as: "known", at: 5 }]]));
  const rows = new Map<string, string>();
  const store = {
    entries: async (prefix: string) =>
      [...rows]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => ({ key, value })),
    setAll: async (all: Record<string, string>) => {
      for (const [key, value] of Object.entries(all)) rows.set(key, value);
    },
  } as unknown as Store["settings"];
  expect((await readWords(store)).get("pll")?.get("pll-1")).toEqual({
    as: "known",
    at: 5,
  });
  expect(rows.get("trainer.know.pll/pll-1")).toBe("known 5");
  // Taken back: as if it was never tapped.
  await writeWords(store, "pll", new Map([["pll-1", null]]));
  expect((await readWords(store)).get("pll")?.has("pll-1")).toBe(false);
});

test("a set is empty only when everything in it rests", () => {
  const ids = ["a", "b", "c", "d", "e"];
  const right = (caseId: string, at: number): Try => ({
    caseId,
    at,
    execMs: 1500,
    missed: false,
  });
  const draw = (tries: readonly Try[], slow: readonly string[] = []) =>
    shortSet({
      ids,
      know: knowledge(tries, new Map(), true),
      today: rightToday(tries, NOW),
      now: NOW,
      slow: {
        missed: new Map(),
        slow: new Map(slow.map((id) => [id, { ms: 2, pace: 1, of: 10 }])),
      },
    });
  // Known without a try, as a fast solver's pairs are: still something to do.
  expect(draw([])).toEqual(["a", "b", "c"]);
  expect(draw([], ["e", "b"])).toEqual(["e", "b", "a"]);
  // Three right today and a case rests; then the next ones.
  const three = (id: string) =>
    [3, 2, 1].map((back) => right(id, NOW - back * 60_000));
  expect(draw(three("a"), ["a"])).toEqual(["b", "c", "d"]);
  expect(draw(ids.flatMap(three))).toEqual([]);
});

test("every set the drill on the cube offers has its cases and their moves", async () => {
  for (const set of [...MORE_SETS, ...F2L_SETS, "pll", "oll"] as const) {
    const cases = await practiceSet(set, null);
    expect(cases.length, set).toBeGreaterThan(1);
    expect(
      cases.filter((c) => c.algs.length === 0).map((c) => c.id),
      set,
    ).toEqual([]);
  }
});

test("Practice's first screen lists every set once, the solve's own four first", () => {
  const sections = learnSections(learnWords.en, texts.en, []);
  expect(sections.map(({ id }) => id)).toEqual([
    "333",
    "333oh",
    "222",
    "444",
    "555",
  ]);
  expect(sections[0]?.entries.slice(0, 4).map(({ id }) => id)).toEqual([
    "cross",
    "f2l",
    "oll",
    "pll",
  ]);
  const listed = sections.flatMap(({ entries }) => entries.map(({ id }) => id));
  // The three other slots of F2L are chosen on its own page.
  const slots = ["f2l-left", "f2l-back", "f2l-back-left"];
  expect([...listed].sort()).toEqual(
    ["cross", ...ROUTE_SETS.filter((set) => !slots.includes(set))].sort(),
  );
  // A hidden one is nowhere; the cross always is somewhere.
  const few = learnSections(learnWords.en, texts.en, ["pll", "f2l"]);
  expect(few[0]?.entries.slice(0, 3).map(({ id }) => id)).toEqual([
    "cross",
    "oll",
    "ollcp",
  ]);
});

test("Exercises lists every exercise the app has, each once", () => {
  const routes = exerciseSections(
    learnWords.en,
    trainerWords.en,
    texts.en,
    [],
  ).flatMap(({ entries }) => entries.map(({ route }) => route));
  expect(new Set(routes).size).toBe(routes.length);
  const all = [
    ...(["cross", "f2l", "oll", "pll", "more", "slow"] as const).flatMap(
      (tab) => exercisesOf(tab, trainerWords.en).map(({ route }) => route),
    ),
    // Drilled on the cube from their own addresses: F2L, last slot, and one hand.
    ...["f2l", "ls-right", "ls-front"].map((s) => `#/trainers/${s}/practice`),
    ...["oh-pll", "oh-pll-right", "oh-oll", "oh-oll-right"].map(
      (s) => `#/trainers/${s}/practice`,
    ),
  ];
  expect([...routes].sort()).toEqual([...all].sort());
});

test("what is kept of the folded groups is only what reads as that", () => {
  expect(parseFolds('{"222":false,"333":true,"x":"y"}')).toEqual({
    "222": false,
    "333": true,
  });
  for (const text of [null, "", "[]", "3", "{"])
    expect(parseFolds(text)).toEqual({});
});

test("a person timing another puzzle has its sets first in Everything", () => {
  const order = (timed?: string) =>
    everythingIn(learnWords.en, trainerWords.en, texts.en, [], timed).map(
      (section) => section.id,
    );
  expect(order()[0]).toBe("cross");
  expect(order("333")).toEqual(order());
  expect(order("222")[0]).toBe("222");
  expect([...order("222")].sort()).toEqual([...order()].sort());
});

test("Find knows a case by every name it is typed by", async () => {
  const named = await loadNamed(texts.en);
  const names = (typed: string) => casesNamed(named, typed).map((c) => c.name);
  expect(names("jb")).toEqual(["Jb"]);
  expect(names("J perm")).toEqual(["Ja", "Jb"]);
  expect(names("т-перм")).toEqual(["T"]);
  expect(names("f2l 5")[0]).toBe("F2L 5");
  expect(names("oll 27")[0]).toBe("OLL 27");
  expect(names("суне")[0]).toBe("OLL 27");
  expect(names("рыбка")[0]).toBe("OLL 27");
  // The steps typed on a Russian keyboard, and COLL's shapes as the screens head them.
  expect(names("ф2л 8")[0]).toBe("F2L 8");
  expect(names("ОЛЛ 27")[0]).toBe("OLL 27");
  expect(names("COLL Pi")[0]).toBe("COLL Pi");
  expect(names("плл т")).toEqual(["T"]);
  expect(names("zbll t")[0]).toMatch(/^ZBLL T/);
  expect(names("ZBLL T 1-1")).toEqual(["ZBLL T 1-1"]);
  expect(names("zbll")).toEqual([]);
  expect(names("ollcp 27")[0]).toBe("OLLCP 27");
  const list = (of: "en" | "ru") =>
    everythingIn(learnWords[of], trainerWords[of], texts[of], []);
  const both = withAlso(list("ru"), list("en"));
  const found = (typed: string) =>
    findIn(both, typed).flatMap((section) => section.entries.map((e) => e.id));
  // A lesson of F2L is found by its name, and stands in no list until then.
  expect(found("вставить")).toContain("f2l-put");
  expect(found("")).not.toContain("f2l-put");
  // By the heading they stand under as well.
  expect(found("собрать")).toEqual(["f2l-put", "f2l-join", "f2l-out"]);
  expect(found("сначала")).toEqual(["oll-first", "pll-first"]);
  expect(found("ten first")).toEqual(["oll-first"]);
  // Every exercise of a part's page stands in the list.
  expect(found("по скрамблу")).toEqual(["f2l-cube", "oll-cube", "pll-cube"]);
  // A word in another case is the same word.
  expect(found("пара")).toEqual(found("пару"));
  expect(found("пара").length).toBeGreaterThan(found("крест пара").length);
  // So are the headings of the path's lists, in either language.
  expect(names("corner in")).toEqual(["F2L · Corner in the slot"]);
  expect(names("угол в слоте")).toEqual(["F2L · Corner in the slot"]);
  expect(found("xcross")).toEqual(found("x-cross"));
  expect(found("xcross").length).toBeGreaterThan(0);
  expect(found("keyhole")).toHaveLength(1);
  expect(found("eg1").length).toBeGreaterThan(0);
  // What cubers call a thing, where the app calls it something else.
  for (const [typed, id] of [
    ["oll parity", "four-parity"],
    ["паритет", "four-parity"],
    ["winter variation", "ls-right"],
    ["2 look oll", "oll-first"],
    ["2-look PLL", "pll-first"],
    ["вслепую", "cross-cross"],
    ["roux", "cmll"],
    ["узнавание", "pll-recognise"],
    ["recognition", "oll-recognise"],
    ["первые два слоя", "f2l"],
    ["first two layers", "f2l"],
  ] as const)
    expect(found(typed), typed).toContain(id);
  // "Follow a pair" has these letters in the middle of a word.
  for (const typed of ["oll", "ОЛЛ", "pll"])
    expect(found(typed)).not.toContain("f2l-follow");
  expect(found("oll")[0]).toMatch(/^oll/);
});

test("Find opened inside a set has its cases, and typing leaves those it begins", async () => {
  const found = async (set: Parameters<typeof loadInside>[0], typed: string) =>
    (await loadInside(set, texts.en))
      .flatMap((group) => inside(group.cases, typed))
      .map((c) => c.name);
  const groups = await loadInside("pll", texts.en);
  expect(groups.map(({ name }) => name)).toContain("G perms");
  expect(await found("pll", "")).toHaveLength(21);
  expect(await found("pll", "n")).toEqual(["Na", "Nb"]);
  expect(await found("pll", "н")).toEqual(["Na", "Nb"]);
  expect(await found("pll", "J perm")).toEqual(["Ja", "Jb"]);
  expect(await found("pll", "t")).toEqual(["T"]);
  expect(await found("pll", "oll")).toEqual([]);
  expect(await found("oll", "2")).toEqual(
    expect.arrayContaining(["OLL 2", "OLL 20", "OLL 29"]),
  );
  expect(await found("oll", "sune")).toEqual(["OLL 27"]);
  expect(await found("oll", "")).toHaveLength(57);
  // A set that comes in groups has them, and one with no names its numbers.
  expect(await found("zbll", "")).toContain("ZBLL Pi");
  expect(await found("ls-right", "12")).toEqual(["WV 12"]);
});

test("a group is named with its set where the set is not beside it", () => {
  const names = (of: "en" | "ru") =>
    (
      [
        ["zbll", "pi"],
        ["vls", "none"],
        ["vls", "ub-ul"],
        ["ollcp", "27"],
        ["ollcp", "0"],
      ] as const
    ).map(([set, id]) => groupNameOf(set, id, texts[of]));
  expect(names("en")).toEqual([
    "ZBLL Pi",
    "VLS no edges",
    "VLS UB UL",
    "OLLCP 27",
    "OLLCP Skip",
  ]);
  expect(names("ru")).toEqual([
    "ZBLL Pi",
    "VLS без рёбер",
    "VLS UB UL",
    "OLLCP 27",
    "OLLCP Скип",
  ]);
});

test("the moves of a PLL lesson end with the cube solved, the last turn of the top written", () => {
  const setup = "U2 F R U' R' U R U R2 F' R U R U' R'";
  const alg = "R U R' U' R' F R2 U' R' U' R U R' F'".split(" ");
  expect(toSolved("pll", setup, alg)).toEqual([...alg, "U2"]);
  // Solved as it is, it stays as it is; OLL leaves the top to PLL.
  expect(toSolved("pll", setup.replace("U2 ", ""), alg)).toEqual(alg);
  expect(toSolved("oll", setup, alg)).toEqual(alg);
  // A turn the moves end with already takes it in.
  expect(toSolved("pll", setup, [...alg, "U"])).toEqual([...alg, "U2"]);
});

test("a 2×2 set ends with the cube solved, and a set of corners with the corners home", async () => {
  for (const set of [
    "two-pbl",
    "two-cll",
    "two-adj",
    "two-diag",
    "two-anti",
    "coll",
    "cmll",
    "ollcp",
  ] as const) {
    const size = set.startsWith("two-") ? 2 : 3;
    const cases = [];
    if (set === "ollcp") {
      const groups = await loadGroupedSet(set);
      for (const { id } of groups.groups)
        cases.push(...(await groups.loadGroup(id)));
    } else cases.push(...(await loadPlainSet(set)));
    for (const c of cases) {
      const { setup, moves } = caseView(set, c, {}, undefined, true);
      const ended = toSolved(set, setup, moves);
      const end = cubeState(size, `${setup} ${ended.join(" ")}`);
      const off = (["F", "R", "B", "L"] as const).filter(
        (side) =>
          new Set(
            size === 2 ? end[side] : [0, 2, 6, 8].map((at) => end[side][at]),
          ).size > 1,
      );
      expect([set, c.label, off]).toEqual([set, c.label, []]);
      // The picture after a try is that cube's: its top one colour, its corners in pairs.
      const top = topMade(set, setup, ended) ?? "";
      expect(top).toHaveLength(caseView(set, c, {}).stickers.length);
      const sides = top.slice(size * size);
      expect(top.slice(0, size * size)).toMatch(/^[Ux]+$/);
      for (let at = 0; at < sides.length; at += size)
        expect([set, c.label, sides[at]]).toEqual([
          set,
          c.label,
          sides[at + size - 1],
        ]);
    }
  }
  // The top is one colour and its corners stay to be placed: no turn ends that.
  const moves = "R U R' U R U2 R'".split(" ");
  expect(toSolved("two-oll", "U R' U' R2 U R2 U' R'", moves)).toEqual(moves);
});

test("every PLL ends with the cube solved, however its moves leave it held", async () => {
  for (const set of [
    "pll",
    "oh-pll",
    "oh-pll-right",
    "two-anti",
    "four-parity",
  ] as const)
    for (const c of await loadPlainSet(set))
      for (const { moves: chosen } of c.algs) {
        const choices = { [`${set}/${c.id}`]: chosen };
        const { setup, moves } = caseView(set, c, choices, undefined, true);
        const ended = toSolved(set, setup, moves);
        const size = { "two-anti": 2, "four-parity": 4 }[set as string] ?? 3;
        const end = cubeState(size, `${setup} ${ended.join(" ")}`);
        expect([set, c.label, chosen, isSolved(end)]).toEqual([
          set,
          c.label,
          chosen,
          true,
        ]);
      }
});

test("a ZBLL is drawn in the colours the cube in the hands has", async () => {
  const sets = await loadGroupedSet("zbll");
  for (const { id } of sets.groups.slice(0, 2))
    for (const c of await sets.loadGroup(id)) {
      const { setup, stickers } = caseView("zbll", c, {}, undefined, true);
      const cube = cubeState(3, setup);
      expect([c.label, stickers]).toEqual([
        c.label,
        [
          ...cube.U,
          ...(["F", "R", "B", "L"] as const).flatMap((side) =>
            cube[side].slice(0, 3),
          ),
        ].join(""),
      ]);
    }
});

test("a big cube's case is drawn as its set-up makes it, and after a try as it is then", async () => {
  for (const set of ["four-l2c", "four-l2e", "five-l2c", "five-l2e"] as const)
    for (const c of await loadPlainSet(set)) {
      const { setup, moves, stickers } = caseView(set, c, {}, undefined, true);
      expect([set, c.label, lettersAfter(set, setup, stickers)]).toEqual([
        set,
        c.label,
        stickers,
      ]);
      const after = topMade(set, setup, moves, stickers) ?? "";
      expect(after).toHaveLength(stickers.length);
      // Each edge or centre is of one colour: the cube may be held another way by then.
      const size = set.startsWith("four") ? 4 : 5;
      const whole = set.endsWith("l2c") ? size * size : size;
      for (let from = 0; from < after.length; from += whole) {
        const shown = after.slice(from, from + whole).replaceAll("x", "");
        expect([set, c.label, new Set(shown).size < 2]).toEqual([
          set,
          c.label,
          true,
        ]);
      }
    }
  for (const c of await loadPlainSet("four-parity")) {
    const { setup, moves } = caseView("four-parity", c, {}, undefined, true);
    const ended = toSolved("four-parity", setup, moves);
    expect([c.label, topMade("four-parity", setup, ended)]).toEqual([
      c.label,
      lettersAfter("four-parity", ""),
    ]);
  }
});

test("what a cube is after a try says whether the next case needs it whole", () => {
  const says = (set: Parameters<typeof setUpWords>[1], id = "") =>
    setUpWords(learnWords.en, set, id, cubeNow());
  const after = (set: Parameters<typeof cubeAfter>[0], id = "") =>
    cubeAfter(set, id, "R U", ["U'", "R"]);
  const words = learnWords.en.setUp;
  cubeWas({ size: 3, stands: "solved" });
  for (const set of [null, "f2l", "oll", "pll", "cmll"] as const)
    expect(says(set)).toBe(words.solved);

  // A pair over two layers leaves the top as it was scrambled.
  after("f2l-back");
  expect(says("f2l")).toBe(words.f2l.made);
  expect(says(null)).toBe(words.cross.made);
  expect(says("oll")).toBe(words.whole);
  // A cross made is not two layers.
  after(null);
  expect(says(null)).toBe(words.cross.made);
  expect(says("f2l")).toBe(words.f2l.mixed);
  // After an OLL another one can be set up as the cube is, a COLL or a PLL cannot.
  after("oll");
  for (const set of ["oll", "oh-oll", "vls", "ls-right"] as const)
    expect(says(set)).toBe(words.asItIs);
  expect(says("f2l")).toBe(words.f2l.made);
  for (const set of ["coll", "cmll", "pll", "zbll"] as const)
    expect(says(set)).toBe(words.whole);
  after("coll");
  for (const set of ["coll", "ollcp", "oll", "cmll", "sb"] as const)
    expect(says(set)).toBe(words.asItIs);
  after("cmll");
  for (const set of ["coll", "oll", "pll"] as const)
    expect(says(set)).toBe(words.whole);
  expect(says("cmll")).toBe(words.asItIs);
  // A PLL solves it, and a miss loses it.
  after("pll");
  expect(says("oll")).toBe(words.solved);
  cubeLost("oll");
  expect(says("oll")).toBe(words.whole);
  expect(says("f2l")).toBe(words.f2l.mixed);
  // Another puzzle is another cube.
  expect(says("two-oll")).toBe(words.solved);
  after("four-l2e");
  expect(says("four-l2c")).toBe(words.asItIs);
  expect(says("four-parity", "four-parity-flip")).toBe(words.whole);
  after("four-parity", "four-parity-flip");
  expect(says("four-parity", "four-parity-flip")).toBe(words.asItIs);
  expect(says("four-parity", "four-parity-opp")).toBe(words.whole);
  cubeWas({ size: 3, stands: "solved" });
});

test("a big cube's next picture has the colours of the cube in the hands", async () => {
  let seed = 5;
  const rng = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  let others = 0;
  for (const set of ["four-l2e", "five-l2e"] as const) {
    cubeWas({ size: 3, stands: "solved" });
    const size = set === "four-l2e" ? 4 : 5;
    // Everything the person has turned since the cube was solved.
    let turned = "";
    for (const c of (await loadPlainSet(set)).slice(0, 6)) {
      const seen = caseView(set, c, {}, undefined, true);
      const ask = askFor(set, c, seen);
      if (!ask) throw new Error(`${c.label} has no scramble`);
      const scramble = await randomSetup(ask, rng);
      const on = cubeUnder(set, c.id, cubeNow());
      expect(on === undefined).toBe(turned === "");
      turned = `${turned} ${scramble}`;
      const real = lettersAfter(set, turned, seen.stickers);
      const shown = asScrambled(set, seen.stickers, scramble, on);
      expect([set, c.label, shown]).toEqual([set, c.label, real]);
      if (asScrambled(set, seen.stickers, scramble) !== real) others += 1;
      cubeAfter(set, c.id, scramble, seen.moves);
      // Answered, it is held as before: its centres say which way.
      const end = cubeState(size, `${turned} ${seen.moves.join(" ")}`);
      const over = ["", "x", "x2", "x'", "z", "z'"]
        .flatMap((a) => ["", "y", "y2", "y'"].map((b) => `${a} ${b}`.trim()))
        .find((way) => {
          const { U, F } = cubeState(size, way, end);
          return U[size + 1] === "U" && F[size + 1] === "F";
        });
      turned = `${turned} ${seen.moves.join(" ")} ${over}`;
      // And after the moves both edges are whole, in their own colours.
      expect(topMade(set, scramble, seen.moves, seen.stickers, on)).toBe(
        lettersAfter(
          set,
          `${turned.slice(0, turned.length - (over?.length ?? 0))}`,
          seen.stickers,
        ),
      );
    }
  }
  // On a solved cube they would have been other ones.
  expect(others).toBeGreaterThan(0);
  cubeWas({ size: 3, stands: "solved" });
});

test("a try left without an answer may have left its scramble on the cube", () => {
  const now = vi.spyOn(performance, "now").mockReturnValue(1000);
  const says = () => setUpWords(learnWords.en, "oll", "", cubeNow());
  const words = learnWords.en.setUp;
  cubeWas({ size: 3, stands: "solved" });
  cubeAsked("oll");
  // Too soon for anybody to have made it.
  now.mockReturnValue(3000);
  expect(says()).toBe(words.solved);
  cubeAsked("oll");
  now.mockReturnValue(9000);
  expect(says()).toBe(words.whole);
  // Answered, the answer says how the cube stands.
  cubeAsked("oll");
  now.mockReturnValue(20_000);
  cubeAfter("oll", "", "R U", ["U'", "R"]);
  expect(says()).toBe(words.asItIs);
  now.mockRestore();
  cubeWas({ size: 3, stands: "solved" });
});

test("the cube is taken as it was left only where nothing else can have been made on it", () => {
  const now = vi.spyOn(performance, "now").mockReturnValue(1000);
  const words = learnWords.en.setUp;
  const says = (cube = cubeNow()) => setUpWords(learnWords.en, "oll", "", cube);
  const right = () => cubeAfter("oll", "", "R U", ["U'", "R"]);
  cubeWas({ size: 3, stands: "solved" });
  // Another page came between, with scrambles of its own.
  right();
  expect(says()).toBe(words.asItIs);
  expect(says(cubeMet())).toBe(words.whole);
  // Shown and tried again, the scramble counts from the first time it was in sight.
  right();
  cubeAsked("oll");
  now.mockReturnValue(3000);
  expect(says(cubeStill())).toBe(words.asItIs);
  cubeAsked("oll");
  now.mockReturnValue(5500);
  expect(says()).toBe(words.whole);
  // The same case again, when its scramble may be on the cube already.
  right();
  cubeAsked("oll");
  now.mockReturnValue(30_000);
  expect(says(cubeStill())).toBe(words.whole);
  // An answer taken back and then left: its scramble was made.
  const was = right();
  right();
  cubeWas(was, "oll");
  cubeAsked("oll");
  expect(says()).toBe(words.whole);
  now.mockRestore();
  cubeWas({ size: 3, stands: "solved" });
});

test("a set-up asks for the case as the page shows it", async () => {
  for (const set of ["pll", "oll", "f2l", "coll", "two-pbl"] as const)
    for (const c of await loadPlainSet(set)) {
      const seen = caseView(set, c, {}, undefined, true);
      const ask = askFor(set, c, seen);
      expect(ask?.moves, c.id).toBe(seen.setup);
      expect(ask?.algs, c.id).toContain(seen.moves.join(" "));
    }
});

test("an algorithm that ends with the cube held another way has set-ups to its case too", async () => {
  const HOLDS = ["", "x", "x2", "x'", "z", "z'"].flatMap((a) =>
    ["", "y", "y2", "y'"].map((b) => `${a} ${b}`.trim()),
  );
  const holdAfter = (moves: string) =>
    HOLDS.find((hold) => {
      const { U, F } = cubeState(3, `${moves} ${hold}`);
      return U[4] === "U" && F[4] === "F";
    });
  const whole = (cells: readonly string[]) =>
    cells.every((cell) => cell === cells[0]);
  let seed = 5;
  const rng = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  let met = 0;
  for (const set of [
    "oll",
    "pll",
    "oh-oll",
    "oh-oll-right",
    "oh-pll",
    "two-anti",
  ] as const) {
    const n = set === "two-anti" ? 2 : 3;
    for (const c of await loadTrainerSet(set))
      for (const alg of c.algs)
        for (const learns of [false, true]) {
          const seen = caseView(
            set as "oll",
            c,
            { [`${set}/${c.id}`]: alg.moves },
            undefined,
            learns,
          );
          const ask = askFor(set as "oll", c, seen);
          if (!ask || holdAfter(ask.moves) === "") continue;
          met++;
          const moves = seen.moves.join(" ");
          for (let i = 0; i < 3; i++) {
            const scramble = await randomSetup(ask, rng);
            const end = cubeState(
              n,
              `${scramble} ${moves} ${holdAfter(moves)}`,
            );
            const said = `${set} ${c.label}: ${scramble}, then ${moves}`;
            for (const side of ["F", "R", "B", "L"] as const)
              if (n === 3) expect(whole(end[side].slice(3)), said).toBe(true);
            expect(whole(end.D) && whole(end.U), said).toBe(true);
          }
        }
  }
  expect(met).toBeGreaterThan(8);
}, 60_000);

test("a case's picture takes the colours its scramble leaves", async () => {
  // The same T, a quarter of the top further from solved.
  const t = (await loadPlainSet("pll")).find((c) => c.label === "T");
  if (!t) throw new Error("No T");
  const { setup, stickers } = caseView("pll", t, {});
  expect(asScrambled("pll", stickers, setup)).toBe(stickers);
  const turned = asScrambled("pll", stickers, `U ${setup}`);
  expect(turned).not.toBe(stickers);
  expect([...turned].sort()).toEqual([...stickers].sort());
  // An OLL says one colour of the top, whatever turn it ends with.
  expect(asScrambled("oll", "UxU", "U")).toBe("UxU");
});

test("every line of the key list says on which screens it is true", () => {
  expect(KEY_PLACES).toHaveLength(learnWords.en.keys.length);
  expect(learnWords.ru.keys.map(([keys]) => keys)).toEqual(
    learnWords.en.keys.map(([keys]) => keys),
  );
});

test("a case found is drawn as far as it is known", async () => {
  const named = await loadNamed(texts.en);
  const [jb] = casesNamed(named, "jb");
  const [zbll] = casesNamed(named, "zbll t");
  if (!jb || !zbll) throw new Error("not found");
  const all = (know: Know) => ({ of: () => know }) as unknown as Knowledge;
  const look = (know: Know) =>
    lookOf(
      jb,
      new Map([
        ["pll" as const, { know: all(know), choices: {}, cross: null }],
      ]),
    );
  expect(look("known").know).toBe("known");
  expect(look("learning").know).toBe("learning");
  expect(lookOf(jb, new Map()).know).toBe("new");
  expect(zbll.ids.length).toBeGreaterThan(1);
});

test("what an algorithm of F2L does is said of that algorithm only", async () => {
  const cases = await loadTrainerSet("f2l");
  const first = cases[0];
  const other = first?.algs[1];
  if (!first || !other) throw new Error("no case");
  const said = (choices: Record<string, string>) =>
    caseNote("f2l", first, cases, choices, false, "yellow");
  expect(said({})).not.toBe("");
  expect(said({ [`f2l/${first.id}`]: other.moves })).toBe("");
});

test("a learner's set-up has no letter its algorithm does not explain, and comes to the case", async () => {
  for (const set of ["oll", "pll"] as const)
    for (const c of await loadPlainSet(set)) {
      const { setup, moves } = caseView(set, c, {}, undefined, true);
      const told = moves.join(" ");
      const untold = [...setup].filter(
        (letter) => /[a-zMES]/.test(letter) && !told.includes(letter),
      );
      // The PLLs a learner starts with, and every OLL.
      if (set === "oll" || c.subsets.includes("2-look"))
        expect([c.label, untold]).toEqual([c.label, []]);
      expect([c.label, /[xyz]/.test(untold.join(""))]).toEqual([
        c.label,
        false,
      ]);
      const made = cubeState(
        3,
        `${setup} ${toSolved(set, setup, moves).join(" ")}`,
      );
      // Whole again, so the next try begins on a solved cube.
      expect([
        c.label,
        ["", "U", "U2", "U'"].some((turn) =>
          isSolved(cubeState(3, turn, made)),
        ),
      ]).toEqual([c.label, true]);
    }
});

test("a set's name inside a sentence is written as a word", () => {
  const { en, ru } = learnWords;
  expect(en.learnSet("Second block")).toBe("Learn the second block");
  expect(en.goOnSet("Parity")).toBe("Go on with parity");
  expect(en.practiseSet("PLL left hand")).toBe("Practise PLL left hand");
  expect(ru.practiseSet("Второй блок")).toBe("Тренировать второй блок");
  expect(en.practiseSet("Cross")).toBe("Practise the cross");
  expect(ru.practiseSet("Крест")).toBe("Тренировать крест");
});

test("why a case is slow reads as a sentence whatever the count", () => {
  const { en, ru } = learnWords;
  const say = (t: typeof en, n: number) =>
    t.slowBy("2.10", n, "1.20", "0.90").replaceAll("\u00a0", " ");
  expect([1, 2, 5, 12, 21].map((n) => say(en, n))).toEqual([
    "2.10 over 1 try, at your pace 1.20, +0.90",
    "2.10 over 2 tries, at your pace 1.20, +0.90",
    "2.10 over 5 tries, at your pace 1.20, +0.90",
    "2.10 over 12 tries, at your pace 1.20, +0.90",
    "2.10 over 21 tries, at your pace 1.20, +0.90",
  ]);
  expect([1, 2, 5, 12, 21].map((n) => say(ru, n))).toEqual([
    "2.10 по 1 попытке, при вашем темпе 1.20, +0.90",
    "2.10 по 2 попыткам, при вашем темпе 1.20, +0.90",
    "2.10 по 5 попыткам, при вашем темпе 1.20, +0.90",
    "2.10 по 12 попыткам, при вашем темпе 1.20, +0.90",
    "2.10 по 21 попытке, при вашем темпе 1.20, +0.90",
  ]);
});

test("the letters of a big cube are told, a side alone is not", () => {
  const { en } = learnWords;
  expect(newLetters(["Rw2", "U", "3R'", "Rw", "x", "3Lw", "2R2"], en)).toEqual([
    ["Rw", "is R together with the layer beside it"],
    ["3R", "is the third layer from R, alone"],
    ["x", "is the whole cube, turned the way R turns"],
    ["3Lw", "is L together with two layers beside it"],
    ["2R", "is the second layer from R, alone"],
  ]);
  expect(newLetters(["R", "U'", "F2"], en)).toEqual([]);
});

test("a case is called in a lesson as on its own page", () => {
  const none = { id: "a", label: "none 1" };
  expect(caseNameOf(null, none, texts.ru)).toBe("Без рёбер 1");
  expect(caseNameOf(null, none, texts.en)).toBe("No edges 1");
  expect(caseNameOf(null, { id: "b", label: "Jb" }, texts.en)).toBe("Jb");
});

test("a try says what the set comes to, for every set there is", () => {
  const vague = ROUTE_SETS.filter((set) => kindOfSet(set) === "rest");
  // The last centres, edges, pairs and blocks each have words of their own.
  expect(vague).toEqual([]);
  expect(kindOfSet("ls-right")).toBe("lastPair");
  expect(kindOfSet("vls")).toBe("lastPair");
  expect(kindOfSet("sb")).toBe("block");
  expect(kindOfSet("four-parity")).toBe("pll");
});

test("an exercise named by its set is not named by it twice", () => {
  const named = (language: "en" | "ru", id: string) => {
    const t = trainerWords[language];
    const route = exercisesOf("pll", t).find((each) => each.id === id)?.route;
    return exerciseOf(route ?? "", t, texts[language]);
  };
  expect(named("en", "predict")).toBe("Predict PLL");
  expect(named("ru", "predict")).toBe("Предсказать PLL");
  expect(named("en", "attack")).toBe("PLL: time attack");
});

test("the turning alone is no whole time of a case", () => {
  expect(wholeTime({ execMs: 1200, recogMs: 800, split: true })).toBe(2000);
  expect(wholeTime({ execMs: 1200, recogMs: null, split: true })).toBeNull();
  expect(wholeTime({ execMs: 2000, recogMs: null })).toBe(2000);
  expect(wholeTime({ execMs: 0, recogMs: 900 })).toBe(900);
});
