import {
  antiMoves,
  cllOf,
  type TrainerCaseData,
  trainerSet,
} from "@cubehaus/algs";
import { metricsOf } from "@cubehaus/algs/base";
import {
  LEAD_LIVE_AT,
  LIST_ORDER_LIVE_AT,
  LISTS_LIVE_AT,
  MAIN_BEFORE_LISTS,
  MAIN_BEFORE_REVIEW,
  REVIEW_LIVE_AT,
  SCORE_LIVE_AT,
} from "@cubehaus/algs/replaced";
import { describe, expect, it, test } from "vitest";
import { learntChoices } from "./learnt-choices";
import { texts } from "./text";
import {
  type AlgChoices,
  caseLabels,
  caseNickname,
  changedNow,
  chooseAlg,
  drillElapsed,
  drillStep,
  FAMILIES,
  familyOf,
  groupMember,
  HOLD_MS,
  learnGroups,
  memberOf,
  myAlg,
  myAlgUse,
  ollcpGroupOf,
  otherAlgs,
  parseChoices,
  sameClock,
  setOfSlot,
  setWord,
  showCase,
  storedMember,
  storedSlot,
  unmeasured,
} from "./train-state";
import { withOwn } from "./trainers/algorithms";

test("a picture drill records recognition and execution from input timestamps", () => {
  let s = showCase(true);
  s = drillStep(s, { type: "shown", at: 1000 });
  // A frame later is not a new showing.
  s = drillStep(s, { type: "shown", at: 1016 });
  // A short tap does not start; recognition is the first key down.
  s = drillStep(s, { type: "down", at: 1640 });
  s = drillStep(s, { type: "up", at: 1700 });
  expect(s.phase).toBe("shown");
  s = drillStep(s, { type: "down", at: 2000 });
  expect(s.phase).toBe("holding");
  s = drillStep(s, { type: "up", at: 2000 + HOLD_MS });
  expect(s.phase).toBe("running");
  s = drillStep(s, { type: "down", at: 2300 + 1830 });
  expect(s.phase).toBe("stopped");
  expect(s.result).toEqual({ recogMs: 640, execMs: 1830, split: false });
  // Further presses change nothing.
  expect(drillStep(s, { type: "down", at: 9000 })).toBe(s);

  // A scramble drill has no recognition.
  let m = showCase(false);
  m = drillStep(m, { type: "shown", at: 0 });
  m = drillStep(m, { type: "down", at: 10_000 });
  m = drillStep(m, { type: "up", at: 10_400 });
  m = drillStep(m, { type: "down", at: 12_400 });
  expect(m.result).toEqual({ recogMs: null, execMs: 2000, split: false });
});

test("a split drill marks recognition with the first press and runs on to the stop", () => {
  // A picture: the clock starts with the frame that shows the case.
  let s = showCase(true, true);
  // A press before that frame is not a recognition.
  expect(drillStep(s, { type: "down", at: 990 })).toBe(s);
  s = drillStep(s, { type: "shown", at: 1000 });
  expect(s.phase).toBe("recognising");
  // A key let go (from an earlier press) changes nothing.
  expect(drillStep(s, { type: "up", at: 1100 })).toBe(s);
  s = drillStep(s, { type: "down", at: 1620 });
  expect(s.phase).toBe("running");
  s = drillStep(s, { type: "up", at: 1700 });
  expect(s.phase).toBe("running");
  s = drillStep(s, { type: "down", at: 3420 });
  expect(s.phase).toBe("stopped");
  expect(s.result).toEqual({ recogMs: 620, execMs: 1800, split: true });

  // A scramble: hold and let go as usual (the case is on the cube), then the first press
  // is the recognition.
  let m = showCase(false, true);
  m = drillStep(m, { type: "shown", at: 0 });
  m = drillStep(m, { type: "down", at: 10_000 });
  m = drillStep(m, { type: "up", at: 10_400 });
  expect(m.phase).toBe("recognising");
  m = drillStep(m, { type: "down", at: 10_900 });
  m = drillStep(m, { type: "down", at: 12_900 });
  expect(m.result).toEqual({ recogMs: 500, execMs: 2000, split: true });
  // A short hold still does not start.
  let n = showCase(false, true);
  n = drillStep(n, { type: "down", at: 0 });
  n = drillStep(n, { type: "up", at: 100 });
  expect(n.phase).toBe("shown");
});

test("a press before the picture's first frame still gets its recognition", () => {
  let s = showCase(true);
  // The key comes down first; the frame's timestamp is a few ms earlier on the same clock.
  s = drillStep(s, { type: "down", at: 1010 });
  s = drillStep(s, { type: "shown", at: 1004 });
  s = drillStep(s, { type: "up", at: 1010 + HOLD_MS });
  s = drillStep(s, { type: "down", at: 1010 + HOLD_MS + 900 });
  expect(s.result).toEqual({ recogMs: 6, execMs: 900, split: false });
});

test("the algorithm chosen as mine is the one shown, the others are one tap away", () => {
  const c = {
    id: "pll-T",
    algs: [
      { moves: "A B", auf: 0 },
      { moves: "C D", auf: 1 },
      { moves: "E F", auf: 0 },
    ],
  };
  // Nothing chosen: the best first.
  expect(myAlg(c, {}).moves).toBe("A B");
  expect(otherAlgs(c, {}).map((a) => a.moves)).toEqual(["C D", "E F"]);
  // Chosen: it leads, the best moves among the others.
  const mine = chooseAlg({}, "pll", c, "C D");
  expect(mine).toEqual({ "pll/pll-T": "C D" });
  expect(myAlg(c, mine, "pll").moves).toBe("C D");
  expect(otherAlgs(c, mine, "pll").map((a) => a.moves)).toEqual(["A B", "E F"]);
  // Choosing the best again forgets the choice; one no longer shipped falls back.
  expect(chooseAlg(mine, "pll", c, "A B")).toEqual({});
  expect(myAlg(c, { "pll/pll-T": "X Y" }, "pll").moves).toBe("A B");
  // A writing the list left out still answers to its other spelling.
  const kept = { moves: "G H", auf: 0, aliases: ["y G H y'"] };
  expect(
    myAlg({ ...c, retiredAlgs: [kept] }, { "pll/pll-T": "y G H y'" }, "pll"),
  ).toBe(kept);
  expect(parseChoices('{"pll/pll-T":"C D","x":3}')).toEqual({
    "pll/pll-T": "C D",
  });
  expect(parseChoices("nonsense")).toEqual({});
});

test("which algorithm a case had, and when, is kept beside the choice", () => {
  const c = { id: "pll-T" };
  const key = "pll/pll-T";
  const choose = (was: AlgChoices, moves: string | null, at: number) => {
    const { [key]: _, ...none } = was;
    return changedNow(was, moves ? { ...none, [key]: moves } : none, key, at);
  };
  /** The times of these a try of which counts for the algorithm in use. */
  const counted = (choices: AlgChoices, ...times: number[]) => {
    const use = myAlgUse(c, choices, "pll");
    return use && times.filter(use.used);
  };
  // Choices from before this was kept.
  expect(counted({}, 1)).toBeUndefined();
  expect(counted({ [key]: "C D" }, 1)).toBeUndefined();
  const [day, hour] = [100_000, 10_000];
  const first = choose({}, "C D", day);
  expect(counted(first, 1, day, day + 1)).toEqual([day + 1]);
  // The same one chosen again changes nothing.
  expect(choose(first, "C D", day + hour)).toEqual(first);
  // Back to the best, which is no choice: its tries from before are its own again, and
  // those of the other one are not. The same through the text it is stored as.
  const back = parseChoices(JSON.stringify(choose(first, null, 2 * day)));
  expect(counted(back, 1, day + 1, 2 * day + 1)).toEqual([1, 2 * day + 1]);
  expect(myAlgUse(c, back, "pll")?.early).toBe(true);
  const again = choose(back, "C D", 3 * day);
  expect(counted(again, 1, day + 1, 2 * day + 1, 3 * day + 1)).toEqual([
    day + 1,
    3 * day + 1,
  ]);
  expect(myAlgUse(c, again, "pll")?.early).toBe(false);
  // A press taken back at once, over one more row or not, leaves no mark.
  const stray = choose(choose(first, "E F", 5 * day), "G H", 5 * day + 900);
  expect(choose(stray, "C D", 5 * day + 1800)).toEqual(first);
  // Another chosen in a build that keeps the last change alone, or none at all.
  const older = { ...again, [key]: "E F", [`since/${key}`]: `${4 * day} E F` };
  expect(counted(older, 1, 3 * day + 1, 4 * day + 1)).toEqual([4 * day + 1]);
  expect(counted({ ...first, [key]: "E F" }, 1)).toBeUndefined();
  // Chosen over and over, it stays short.
  let many: AlgChoices = {};
  for (let n = 1; n < 40; n++)
    many = choose(many, n % 2 ? "C D" : null, n * day);
  expect(many[`log/${key}`]?.split("\n")).toHaveLength(12);
  // Anti-CLL plays CLL's.
  const anti = trainerSet("two-anti")[0] as TrainerCaseData;
  const played = `two-cll/${cllOf(anti)}`;
  const cll = changedNow({}, { [played]: "R U" }, played, day);
  const use = myAlgUse(anti, cll, "two-anti");
  expect([use?.used(1), use?.used(day + 1)]).toEqual([false, true]);
});

test("a case drilled before the review changed its main algorithm keeps the one learnt", () => {
  const e = trainerSet("pll").find((c) => c.label === "E");
  if (!e) throw new Error("no PLL E");
  const old = MAIN_BEFORE_REVIEW[e.id];
  const fresh = e.algs[0]?.moves;
  expect(old).toBeDefined();
  expect(fresh).not.toBe(old);
  const at = (minutes: number) => REVIEW_LIVE_AT + minutes * 60_000;
  const attempt = (caseId: string, when: number) => ({ caseId, at: when });

  // Drilled before the change, nothing chosen: the old one leads, the new one first after.
  const before = [attempt("pll-x", at(-500)), attempt(e.id, at(-60))];
  const learnt = learntChoices({}, "pll", before);
  expect(learnt).toEqual({ [`pll/${e.id}`]: old });
  expect(myAlg(e, learnt, "pll").moves).toBe(old);
  expect(otherAlgs(e, learnt, "pll")[0]?.moves).toBe(fresh);
  // The same from the same data every time, in any order of the attempts.
  expect(learntChoices({}, "pll", [...before].reverse())).toEqual(learnt);

  // First drilled between the review and the community lists: the review's find, which
  // was the main algorithm then. Its earliest attempt decides, whatever came later.
  const between = MAIN_BEFORE_LISTS[e.id];
  expect(between).toBeDefined();
  expect(between).not.toBe(old);
  expect(
    learntChoices({}, "pll", [
      attempt(e.id, LISTS_LIVE_AT + 60_000),
      attempt(e.id, at(5)),
    ]),
  ).toEqual({ [`pll/${e.id}`]: between });
  // First drilled after the last change, or never: the new one.
  expect(
    learntChoices({}, "pll", [attempt(e.id, SCORE_LIVE_AT + 60_000)]),
  ).toEqual({});
  expect(learntChoices({}, "pll", [])).toEqual({});
  // Another set's attempts on the same id say nothing about this one.
  expect(learntChoices({}, "oll", before)).toEqual({});
  // A choice of their own always wins.
  const third = e.algs[2]?.moves ?? "";
  const mine = { [`pll/${e.id}`]: third };
  expect(learntChoices(mine, "pll", before)).toEqual(mine);

  // Choosing the new one is kept as a choice (it is not what they would see otherwise);
  // choosing the old one again forgets the choice and still shows the old one.
  const implicit = learntChoices({}, "pll", before);
  const chose = chooseAlg({}, "pll", e, fresh ?? "", implicit);
  expect(chose).toEqual({ [`pll/${e.id}`]: fresh });
  expect(myAlg(e, learntChoices(chose, "pll", before), "pll").moves).toBe(
    fresh,
  );
  const back = chooseAlg(chose, "pll", e, old ?? "", implicit);
  expect(back).toEqual({});
  expect(myAlg(e, learntChoices(back, "pll", before), "pll").moves).toBe(old);
  // And its tries from before the new one are its own again.
  const key = `pll/${e.id}`;
  const went = changedNow({}, chose, key, 1_000_000);
  const { [key]: _, ...none } = went;
  const home = learntChoices(
    changedNow(went, none, key, 2_000_000),
    "pll",
    before,
  );
  const use = myAlgUse(e, home, "pll");
  expect([1, 1_500_000, 2_500_000].map((n) => use?.used(n))).toEqual([
    true,
    false,
    true,
  ]);
});

test("a case drilled before the list's first place led keeps the default it learnt", () => {
  // PLL Ja: the scorer's default stood until the most-used algorithm of the list led.
  const ja = trainerSet("pll").find((c) => c.label === "Ja");
  if (!ja) throw new Error("no PLL Ja");
  const learnt = "R' U L' U2 R U' R' U2 R L";
  const fresh = ja.algs[0]?.moves;
  const previous = "x R2 F R F' R U2 r' U r U2 x'";
  expect(fresh).toBe(`U' ${learnt}`);
  const attempt = (at: number) => ({ caseId: ja.id, at });
  const kept = learntChoices({}, "pll", [attempt(LEAD_LIVE_AT - 60_000)]);
  expect(kept).toEqual({ [`pll/${ja.id}`]: learnt });
  // The earlier Ja differs only by its initial U. The same row now
  // carries both the current default and the learnt spelling.
  expect(myAlg(ja, kept, "pll")).toBe(ja.algs[0]);
  expect(otherAlgs(ja, kept, "pll")).not.toContain(ja.algs[0]);
  const between = learntChoices({}, "pll", [attempt(LEAD_LIVE_AT + 60_000)]);
  expect(myAlg(ja, between, "pll").moves).toBe(previous);
  expect(learntChoices({}, "pll", [attempt(LIST_ORDER_LIVE_AT)])).toEqual({});
  expect(learntChoices(kept, "pll", [attempt(LIST_ORDER_LIVE_AT - 1)])).toEqual(
    kept,
  );
  expect(myAlg(ja, {}, "pll").moves).toBe(fresh);
});

test("the clock on screen runs from the start, and from the recognising press in a split", () => {
  let s = showCase(false);
  expect(drillElapsed(s, 5000)).toBeNull();
  s = drillStep(s, { type: "down", at: 1000 });
  expect(drillElapsed(s, 1200)).toBeNull();
  s = drillStep(s, { type: "up", at: 1000 + HOLD_MS });
  expect(drillElapsed(s, 2550)).toBe(1250);
  // A frame stamped before the start never shows a negative time.
  expect(drillElapsed(s, 1200)).toBe(0);
  s = drillStep(s, { type: "down", at: 3000 });
  // Stopped: the result shows, not the clock.
  expect(drillElapsed(s, 4000)).toBeNull();

  let p = showCase(true, true);
  p = drillStep(p, { type: "shown", at: 100 });
  expect(drillElapsed(p, 700)).toBe(600);
  p = drillStep(p, { type: "down", at: 900 });
  // Recognised: the count starts again for the execution the result will give.
  expect(drillElapsed(p, 1400)).toBe(500);
});

test("F2L's four slots each open their own set, and the slot last chosen is read back", () => {
  expect(
    ["fr", "fl", "br", "bl"].map((slot) => setOfSlot(slot as never)),
  ).toEqual(["f2l", "f2l-left", "f2l-back", "f2l-back-left"]);
  expect(storedSlot("br")).toBe("br");
  expect(storedSlot("bl")).toBe("bl");
  // Kept from before the back slots: "left" and "right".
  expect(storedSlot("left")).toBe("fl");
  expect(storedSlot("right")).toBe("fr");
  expect(storedSlot(null)).toBe("fr");
  expect(storedSlot("nonsense")).toBe("fr");
});

test("the set row stays short: F2L, last slot and the 2×2's top in one go each stand for a family", () => {
  expect(familyOf("f2l-back")).toBe("f2l");
  expect(familyOf("ls-front")).toBe("ls");
  expect(familyOf("two-adj")).toBe("two-cll");
  expect(familyOf("two-cll")).toBe("two-cll");
  expect(familyOf("pll")).toBe("pll");
  expect(FAMILIES.ls.members).toEqual(["ls-right", "ls-front"]);
  expect(FAMILIES["two-cll"].members).toEqual([
    "two-cll",
    "two-adj",
    "two-diag",
    "two-anti",
  ]);
  // Each member is one word of the family's quiet choice, and reads back from storage.
  expect(memberOf("ls", "front")).toBe("ls-front");
  expect(memberOf("two-cll", "diag")).toBe("two-diag");
  expect(storedMember("ls", "front")).toBe("front");
  expect(storedMember("ls", "nonsense")).toBe("right");
  expect(storedMember("two-cll", null)).toBe("solved");
  expect(storedMember("f2l", "left")).toBe("fl");
});

test("F2L reads in its numbers' order, 1 to 41, in five groups", () => {
  for (const set of ["f2l", "f2l-left", "f2l-back", "f2l-back-left"] as const) {
    const labels = caseLabels(set, trainerSet(set));
    const groups = learnGroups(set);
    const ids = groups?.flatMap((g) => g.ids) ?? [];
    expect(ids.map((id) => labels.get(id))).toEqual(
      ids.map((_, i) => `F2L ${i + 1}`),
    );
    // Every case once, its id as stored.
    expect([...ids].sort()).toEqual(
      trainerSet(set)
        .map((c) => c.id)
        .sort(),
    );
    expect(groups?.map((g) => g.en)).toEqual([
      "Basic inserts",
      "Both on top",
      "Corner in the slot",
      "Edge in the slot",
      "Both in the slot",
    ]);
  }
  // Other sets keep their own names and one list.
  expect(learnGroups("pll")).toBeNull();
  expect(
    caseLabels("ls-right", trainerSet("ls-right")).get("ls-right-1011"),
  ).toBe("WV 2");
});

test("the 2×2's sets have the names cubers use, and one case one name in all of them", () => {
  expect(["two-cll", "two-adj", "two-diag", "two-anti"].map(setWord)).toEqual([
    "CLL",
    "EG-1",
    "EG-2",
    "Anti-CLL",
  ]);
  for (const set of ["two-cll", "two-adj", "two-diag", "two-anti"] as const) {
    const names = [...caseLabels(set, trainerSet(set)).values()];
    expect(new Set(names).size).toBe(trainerSet(set).length);
    for (const name of names) expect(name).toMatch(/^(T|L|S|AS|U|Pi|H|O) \d$/);
  }
  const sune = trainerSet("two-cll").find((c) => c.label === "AS 1");
  expect(sune && caseNickname("two-cll", sune)).toBe("Antisune");
});

test("Anti-CLL plays the CLL algorithm a person chose, until they choose another there", () => {
  const c = trainerSet("two-anti").find((c) => c.label === "S 5");
  const cll = trainerSet("two-cll").find((c) => c.label === "S 5");
  expect.assert(c && cll);
  expect(c.swap?.cll).toBe(cll.id);
  const second = cll.algs[1]?.moves as string;
  const followed = { [`two-cll/${cll.id}`]: second };
  expect(myAlg(c, {}, "two-anti")).toBe(c.algs[0]);
  expect(myAlg(c, followed, "two-anti").moves).toBe(antiMoves(second));
  // Choosing what it follows is no choice; the default then is one, and comes back off.
  const key = `two-anti/${c.id}`;
  const first = c.algs[0]?.moves as string;
  expect(chooseAlg(followed, "two-anti", c, antiMoves(second))).toEqual(
    followed,
  );
  const own = chooseAlg(followed, "two-anti", c, first);
  expect(own[key]).toBe(first);
  expect(myAlg(c, own, "two-anti")).toBe(c.algs[0]);
  // A person's own CLL algorithm, with a turn of the cube in it, is played too.
  const mine = {
    set: "two-cll" as const,
    caseId: cll.id,
    moves: "R U' R' F R' F' R U",
    auf: 0,
  };
  const [held] = withOwn([c], [{ ...mine, metrics: metricsOf(mine.moves) }]);
  expect(held?.algs.some((a) => a.moves === antiMoves(mine.moves))).toBe(true);
});

test("a choice saved for the 2×2 under an older build still finds its algorithm", () => {
  // The set's ids are as they were; a closing turn of the top is left out of the row now.
  const was = "R2 U R' U' R2 U' R' U R U' R U2 R'";
  expect(trainerSet("two-adj").every((c) => c.id.startsWith("two-adj-"))).toBe(
    true,
  );
  const pi = trainerSet("two-diag").find((c) =>
    c.algs[0]?.aliases?.some((a) => a.endsWith("F2 U2")),
  );
  const old = pi?.algs[0]?.aliases?.[0] ?? was;
  expect.assert(pi);
  expect(myAlg(pi, { [`two-diag/${pi.id}`]: old }, "two-diag")).toBe(
    pi.algs[0],
  );
  expect(storedMember("two-cll", "diag")).toBe("diag");
  expect(storedMember("two-cll", "anti")).toBe("anti");
});

test("a case whose main algorithm changed keeps the one chosen as mine, and lists the others", () => {
  // PLL E: the lists put the algorithm cubers use first and kept what shipped before.
  const e = trainerSet("pll").find((c) => c.label === "E");
  if (!e) throw new Error("no E");
  const before = "R2 U R' U' y R U R' U' R U R' U' R U R' y' R U' R2";
  expect(e.algs[0]?.moves).not.toBe(before);
  const stored = parseChoices(JSON.stringify({ [`pll/${e.id}`]: before }));
  expect(myAlg(e, stored, "pll").moves).toBe(before);
  const others = otherAlgs(e, stored, "pll");
  expect(others).toHaveLength(e.algs.length - 1);
  expect(others[0]?.moves).toBe(e.algs[0]?.moves);
  expect(texts.en.train.algorithm).toBe("Algorithm");
  expect(texts.ru.train.algorithm).toBe("Алгоритм");
  // Nothing chosen: the new main leads, the others after it.
  expect(otherAlgs(e, {}, "pll")).toHaveLength(e.algs.length - 1);
});

test("OLLCP stands under OLL, its cases named by their number in a group", () => {
  expect(familyOf("ollcp")).toBe("oll");
  expect(familyOf("oll")).toBe("oll");
  expect(memberOf("oll", "ollcp")).toBe("ollcp");
  expect(storedMember("oll", null)).toBe("oll");
  expect(groupMember("OLL 27-3")).toBe("3");
  expect(groupMember("Skip 2")).toBe("2");
  const cases = [
    { id: "ollcp-a", label: "OLL 27-3" },
    { id: "ollcp-b", label: "OLL skip-2" },
  ] as never;
  // The group with nothing to orient takes the interface's word.
  expect([...caseLabels("ollcp", cases, "Скип").values()]).toEqual([
    "OLL 27-3",
    "Скип 2",
  ]);
});

test("an OLLCP route names a group by its OLL case, 0 for the skip", () => {
  expect(ollcpGroupOf("27")).toBe(27);
  expect(ollcpGroupOf("0")).toBe(0);
  expect(ollcpGroupOf("58")).toBeNull();
  expect(ollcpGroupOf("x")).toBeNull();
  expect(ollcpGroupOf(undefined)).toBeNull();
});

test("L7: a case shown unasked, or left while the page was hidden, has no recognition", () => {
  // The first case of a sitting: 30 s on screen before the attempt is a wait.
  let s = showCase(true, false, false);
  s = drillStep(s, { type: "shown", at: 1000 });
  s = drillStep(s, { type: "down", at: 31_000 });
  s = drillStep(s, { type: "up", at: 31_000 + HOLD_MS });
  s = drillStep(s, { type: "down", at: 32_500 });
  expect(s.result).toEqual({ recogMs: null, execMs: 1200, split: false });

  // Hidden while shown: the same.
  let h = drillStep(showCase(true), { type: "shown", at: 0 });
  h = unmeasured(h);
  h = drillStep(h, { type: "down", at: 20_000 });
  h = drillStep(h, { type: "up", at: 20_000 + HOLD_MS });
  h = drillStep(h, { type: "down", at: 21_000 });
  expect(h.result?.recogMs).toBeNull();
});

test("the catalogue default is labelled only when another execution is in use", async () => {
  const { catalogueAlternative } = await import("./train-state");
  const c = { id: "example", algs: [{ moves: "R U R'" }, { moves: "F U F'" }] };
  expect(catalogueAlternative(c, {}, "f2l")).toBeUndefined();
  expect(catalogueAlternative(c, { "f2l/example": "F U F'" }, "f2l")).toBe(
    c.algs[0],
  );
  expect(
    catalogueAlternative(c, { "f2l/example": "missing" }, "f2l"),
  ).toBeUndefined();
});

test("an interrupted hold cannot start a clock on a late release", () => {
  const shown = drillStep(showCase(true), { type: "shown", at: 0 });
  const held = drillStep(shown, { type: "down", at: 20 });
  const reset = drillStep(held, { type: "cancel" });
  expect(reset).toMatchObject({
    phase: "shown",
    measured: false,
    firstDownAt: null,
    downAt: null,
  });
  expect(drillStep(reset, { type: "up", at: 500 })).toBe(reset);
  const running = drillStep(held, { type: "up", at: 500 });
  expect(drillStep(running, { type: "cancel" })).toBe(running);
});

test("a merged favourite selects the kept row, including when learnt before the change", () => {
  const old = "U R U' R'";
  const kept = { moves: "R U' R'", aliases: [old] };
  const c = {
    id: "f2l-test",
    algs: [{ moves: "F U F'" }, kept],
    retiredAlgs: [{ moves: old }],
  };
  const saved = { "f2l/f2l-test": old };
  expect(myAlg(c, saved, "f2l")).toBe(kept);
  expect(otherAlgs(c, saved, "f2l")).toEqual([c.algs[0]]);
  expect(chooseAlg(saved, "f2l", c, kept.moves, saved)).toEqual({});
  const personal = { moves: old };
  expect(myAlg({ ...c, algs: [...c.algs, personal] }, saved, "f2l")).toBe(
    personal,
  );
});

test("every merged trainer spelling resolves to one live row in its own set", () => {
  for (const set of [
    "pll",
    "oll",
    "coll",
    "cmll",
    "f2l",
    "f2l-left",
    "f2l-back",
    "f2l-back-left",
  ] as const)
    for (const c of trainerSet(set)) {
      for (const a of c.algs)
        for (const moves of a.aliases ?? []) {
          const saved = { [`${set}/${c.id}`]: moves };
          expect(myAlg(c, saved, set), `${c.id} ${moves}`).toBe(a);
          expect(otherAlgs(c, saved, set)).not.toContain(a);
        }
    }
});

test("a drill's clock that ran through a locked phone's sleep has the sleep in it", () => {
  let drill = drillStep(showCase(false), { type: "start", down: 0, at: 100 });
  drill = drillStep(drill, { type: "slept", ms: 60_000 });
  drill = drillStep(drill, { type: "down", at: 5100 });
  expect(drill.result).toEqual({ recogMs: null, execMs: 65_000, split: false });
  // In a split the sleep is the part's it fell in.
  let split = drillStep(showCase(false, true), {
    type: "start",
    down: 0,
    at: 100,
  });
  split = drillStep(split, { type: "down", at: 1100 });
  split = drillStep(split, { type: "slept", ms: 60_000 });
  split = drillStep(split, { type: "down", at: 3100 });
  expect(split.result).toEqual({ recogMs: 1000, execMs: 62_000, split: true });
  const resting = showCase(true);
  expect(drillStep(resting, { type: "slept", ms: 60_000 })).toBe(resting);
  // A look the cube did not tell stays unknown.
  let cube = drillStep(showCase(false), {
    type: "cubeStart",
    at: 5000,
    look: null,
  });
  cube = drillStep(cube, { type: "slept", ms: 60_000 });
  cube = drillStep(cube, { type: "down", at: 6500 });
  expect(cube.result).toEqual({ recogMs: null, execMs: 61_500, split: true });
});

test("a time with the recognition apart is measured only against its like", () => {
  const by = (execMs: number, split?: boolean) => ({ execMs, split });
  const all = [by(1900), by(1400, true), by(2000, false)];
  expect(sameClock(all, true).map((each) => each.execMs)).toEqual([1400]);
  expect(sameClock(all, undefined).map((each) => each.execMs)).toEqual([
    1900, 2000,
  ]);
});

test("a smart cube's time is the turning alone, with the look when it is known", () => {
  const begun = (look: number | null) =>
    drillStep(drillStep(showCase(false), { type: "shown", at: 0 }), {
      type: "cubeStart",
      at: 5000,
      look,
    });
  expect(
    drillStep(begun(900), { type: "cubeStop", look: 900, exec: 1200 }).result,
  ).toEqual({ recogMs: 900, execMs: 1200, split: true });
  // After a rest nobody knows the look: the turning is not the whole time for that.
  expect(
    drillStep(begun(null), { type: "cubeStop", look: null, exec: 1200 }).result,
  ).toEqual({ recogMs: null, execMs: 1200, split: true });
  // The cube gone on the way, a hand stops the same clock.
  expect(drillStep(begun(900), { type: "down", at: 6500 }).result).toEqual({
    recogMs: 900,
    execMs: 1500,
    split: true,
  });
  expect(drillStep(begun(null), { type: "down", at: 6500 }).result).toEqual({
    recogMs: null,
    execMs: 1500,
    split: true,
  });
});
