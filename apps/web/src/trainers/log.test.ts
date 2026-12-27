import { describe, expect, it } from "vitest";
import {
  crossAttempt,
  f2lAttempt,
  f2lOrderOf,
  groupFigures,
  LOG,
  lookAttempt,
  lookGroup,
  lookPick,
  missedOrders,
  pairAttempt,
  predictAttempt,
  progressOf,
  shortestOf,
  typedTurns,
  WINDOW,
  xcrossAttempt,
} from "./log";
import { padPress } from "./MovePad";
import { createPlanClient } from "./plan-client";
import { handlePlan, type PlanMessage, seeded } from "./plan-work";

describe("what a trainer writes down", () => {
  it("keeps an xcross attempt: level, shortest answer, plan time, typed turns", () => {
    const typed = xcrossAttempt(
      {
        level: "plus1",
        scramble: "R U F",
        solution: ["x", "F'", "U'", "R'"],
        best: 3,
        planMs: 8123.6,
        solved: true,
        limit: "15",
      },
      1000,
    );
    expect(typed).toMatchObject({
      setId: LOG.xcross,
      caseId: "plus1",
      auf: 0,
      scramble: "R U F // x F' U' R' // 3 // 15",
      recogMs: 8124,
      missed: false,
      grade: "good",
    });
    expect(typedTurns(typed)).toBe(3);
    expect(shortestOf(typed)).toBe(3);
    const onCube = xcrossAttempt(
      {
        level: "any",
        scramble: "R U F",
        solution: null,
        best: 3,
        planMs: 5000,
        solved: false,
        limit: "0",
      },
      2000,
    );
    expect(onCube).toMatchObject({
      scramble: "R U F //  // 3 // 0",
      missed: true,
    });
    expect(typedTurns(onCube)).toBeNull();
    // The table takes a U turn in `auf` and nothing else (0 to 3).
    for (const row of [typed, onCube]) expect(row.auf).toBe(0);
  });

  it("keeps a cross attempt: plan and execution times, the cross and the pair", () => {
    const base = {
      caseId: "pair-seven",
      scramble: "R U F",
      cross: 7,
      best: 8,
      planMs: 9123.4,
      execMs: 2101.6,
      limit: "30",
    };
    const both = crossAttempt(
      { ...base, crossSolved: true, pairSolved: true },
      1,
    );
    expect(both).toMatchObject({
      setId: LOG.cross,
      caseId: "pair-seven",
      mode: "scramble",
      scramble: "R U F // 7 // 8 // 30",
      recogMs: 9123,
      execMs: 2102,
      missed: false,
      grade: "good",
    });
    expect(typedTurns(both)).toBeNull();
    expect(
      crossAttempt({ ...base, crossSolved: true, pairSolved: false }, 2),
    ).toMatchObject({ missed: false, grade: "hard" });
    expect(
      crossAttempt({ ...base, crossSolved: false, pairSolved: null }, 3),
    ).toMatchObject({ missed: true, grade: "again" });
    expect(
      crossAttempt({ ...base, crossSolved: true, pairSolved: null }, 4),
    ).toMatchObject({ grade: "good" });
    // The line under the trainer: the solved share, the median plan and execution.
    const { recent } = progressOf([
      crossAttempt({ ...base, crossSolved: true, pairSolved: null }, 5),
      crossAttempt(
        {
          ...base,
          planMs: 7000,
          execMs: 3000,
          crossSolved: true,
          pairSolved: null,
        },
        6,
      ),
      crossAttempt({ ...base, crossSolved: false, pairSolved: null }, 7),
    ]);
    expect(recent?.rate).toBeCloseTo(2 / 3);
    expect(recent?.ms).toBe((9123 + 7000) / 2);
    expect(recent?.execMs).toBe((2102 + 3000) / 2);
    expect(recent?.extra).toBeNull();
  });

  it("grades a pair by place and orientation, a look by right or wrong", () => {
    const base = { level: "pair", scramble: "R U", cross: ["F"], ms: 2000 };
    expect(pairAttempt({ ...base, placed: true, full: true }, 1)).toMatchObject(
      { setId: LOG.pair, grade: "good", missed: false },
    );
    expect(
      pairAttempt({ ...base, placed: true, full: false }, 1),
    ).toMatchObject({ grade: "hard", missed: false });
    expect(
      pairAttempt({ ...base, placed: false, full: false }, 1),
    ).toMatchObject({ grade: "again", missed: true, scramble: "R U // F" });
    expect(
      lookAttempt(
        "pll",
        { caseId: "pll-t", auf: 2, ms: 812.4, wrong: true },
        1,
      ),
    ).toMatchObject({
      setId: LOG.pll,
      caseId: "pll-t",
      auf: 2,
      recogMs: 812,
      missed: true,
      mode: "picture",
      scramble: null,
    });
    // The case picked is kept on a wrong answer, never on a right one.
    const wrong = lookAttempt(
      "oll",
      { caseId: "oll-a", auf: 0, ms: 900, wrong: true, chose: "oll-b" },
      1,
    );
    expect(wrong.scramble).toBe("oll-b");
    expect(lookPick(wrong)).toEqual({ caseId: "oll-a", chose: "oll-b" });
    const right = lookAttempt(
      "oll",
      { caseId: "oll-a", auf: 0, ms: 900, wrong: false, chose: "oll-a" },
      1,
    );
    expect(right.scramble).toBeNull();
    expect(lookPick(right)).toEqual({ caseId: "oll-a", chose: null });
  });

  it("keeps a PLL prediction with the PLL that followed and the answer given", () => {
    const entry = {
      caseId: "oll-00001212",
      pll: "pll-t",
      turns: 5,
      moves: "R U R' U R U2 R'",
      said: "none",
      wrong: true,
      ms: 1234.6,
    };
    expect(predictAttempt(entry, 7)).toMatchObject({
      setId: LOG.pllPredict,
      caseId: "oll-00001212",
      mode: "picture",
      auf: 1,
      scramble: "pll-t // none // R U R' U R U2 R'",
      recogMs: 1235,
      execMs: 0,
      missed: true,
      grade: "again",
      at: 7,
    });
    expect(
      predictAttempt({ ...entry, said: "lights", wrong: false }, 7),
    ).toMatchObject({ missed: false, grade: "good" });
  });

  it("keeps the PLL group an answer was given in, beside the case picked", () => {
    const wrong = lookAttempt(
      "pll",
      {
        caseId: "pll-ra",
        auf: 1,
        ms: 700,
        wrong: true,
        chose: "pll-rb",
        group: "lights-block",
      },
      1,
    );
    expect(wrong.scramble).toBe("pll-rb // lights-block");
    expect(lookPick(wrong)).toEqual({ caseId: "pll-ra", chose: "pll-rb" });
    expect(lookGroup(wrong)).toBe("lights-block");
    const right = lookAttempt(
      "pll",
      { caseId: "pll-ra", auf: 1, ms: 700, wrong: false, group: "epll" },
      1,
    );
    expect(right.scramble).toBe(" // epll");
    expect(lookPick(right)).toEqual({ caseId: "pll-ra", chose: null });
    expect(lookGroup(right)).toBe("epll");
    // Answers in All, and every row from before groups, have none.
    const plain = lookAttempt(
      "pll",
      { caseId: "pll-ra", auf: 1, ms: 700, wrong: true, chose: "pll-rb" },
      1,
    );
    expect(plain.scramble).toBe("pll-rb");
    expect(lookGroup(plain)).toBeNull();
    expect(lookGroup({ ...plain, scramble: null })).toBeNull();
  });

  it("figures a group over its own last twenty, learned at 18 right", () => {
    const answer = (index: number, group: string | undefined, wrong: boolean) =>
      lookAttempt(
        "pll",
        { caseId: "pll-t", auf: 0, ms: 1000 + index, wrong, group },
        index,
      );
    const attempts = [
      ...Array.from({ length: 30 }, (_, i) => answer(i, undefined, true)),
      ...Array.from({ length: 20 }, (_, i) => answer(100 + i, "epll", i < 2)),
      answer(200, "bars", true),
    ];
    const epll = groupFigures(attempts, "epll");
    expect(epll.recent).toMatchObject({ count: 20, rate: 0.9 });
    // The mean of the right ones: 1102 to 1119.
    expect(epll.recent?.mean).toBe(1110.5);
    expect(epll.learned).toBe(true);
    const all = groupFigures(attempts, null);
    expect(all.recent).toMatchObject({ count: 20, rate: 0 });
    expect(groupFigures(attempts, "bars").learned).toBe(false);
    // Nineteen answers are not yet twenty.
    expect(groupFigures(attempts.slice(30, 49), "epll").learned).toBe(false);
  });

  it("sums the last twenty attempts and the twenty before, for one level when asked", () => {
    const attempts = Array.from({ length: 50 }, (_, index) =>
      lookAttempt(
        "oll",
        {
          caseId: index % 2 ? "a" : "b",
          auf: 0,
          ms: 1000 + index,
          wrong: index < 30,
        },
        index,
      ),
    );
    const { recent, before } = progressOf(attempts);
    expect(recent).toMatchObject({ count: WINDOW, rate: 1, ms: 1039.5 });
    expect(before).toMatchObject({ count: WINDOW, rate: 0, ms: null });
    expect(progressOf(attempts, "a").recent?.count).toBe(WINDOW);
    expect(progressOf(attempts, "a").before?.count).toBe(5);
    expect(progressOf([], "a")).toEqual({ recent: null, before: null });
  });

  it("measures typed turns over the shortest answer", () => {
    const attempt = (turns: string[], best: number) =>
      xcrossAttempt(
        {
          level: "any",
          scramble: "R",
          solution: turns,
          best,
          planMs: 1,
          solved: true,
          limit: "15",
        },
        1,
      );
    const { recent } = progressOf([
      attempt(["R", "U", "F"], 3),
      attempt(["R", "U", "F", "D", "L"], 3),
    ]);
    expect(recent?.extra).toBe(1);
  });
});

describe("the move keys", () => {
  it("write a turn, change the last one, and take it back", () => {
    let text = "";
    for (const key of ["R", "U", "'", "F", "2", "2", "'"])
      text = padPress(text, key);
    expect(text).toBe("R U' F'");
    expect(padPress(text, "erase")).toBe("R U'");
    expect(padPress("", "'")).toBe("");
    expect(padPress("", "erase")).toBe("");
    expect(padPress("R'", "'")).toBe("R");
  });
});

describe("the solver's worker", () => {
  it("answers each message, and says what went wrong", () => {
    const drawn = handlePlan({ id: 1, type: "draw", level: "plus1", seed: 3 });
    const again = handlePlan({ id: 2, type: "draw", level: "plus1", seed: 3 });
    if (!drawn.ok || !again.ok) throw new Error("no scramble drawn");
    expect(again.value).toEqual(drawn.value);
    const plan = drawn.value as { held: string; cross: string[] };
    expect(handlePlan({ id: 3, type: "plan", held: plan.held })).toMatchObject({
      ok: true,
      value: { cross: plan.cross },
    });
    // A scramble for the cross trainer, the same for the same seed.
    const ask = { id: 9, type: "cross", level: "seven", seed: 4 } as const;
    const cross = handlePlan(ask);
    expect(cross).toEqual(handlePlan(ask));
    // Its answers from every front, asked apart, quickest first.
    const answered = handlePlan({
      id: 11,
      type: "answers",
      held: cross.ok ? (cross.value as { held: string }).held : "",
      holding: "DF",
      fronts: ["DF", "DR", "DB", "DL"],
    });
    const answers = answered.ok
      ? (answered.value as { seconds: number }[])
      : [];
    expect(answers.length).toBeGreaterThan(0);
    expect(answers.map((a) => a.seconds)).toEqual(
      answers.map((a) => a.seconds).sort((a, b) => a - b),
    );
    const fronted = handlePlan({
      id: 10,
      type: "fronts",
      answers: [["B", "R"]],
      holding: "DF",
      fronts: ["DF", "DR", "DB", "DL"],
    });
    // A B turn is not the quickest way: another front turns it as another face.
    const [best] = fronted.ok
      ? (fronted.value as { holding: string; moves: string[] }[])
      : [];
    expect(best?.holding).not.toBe("DF");
    expect(best?.moves.some((move) => move.startsWith("B"))).toBe(false);
    expect(cross.ok && (cross.value as { cross: string[] }).cross).toHaveLength(
      7,
    );
    const pairs = handlePlan({
      id: 4,
      type: "pairs",
      held: plan.held,
      cross: plan.cross,
    });
    expect(pairs.ok && Object.keys(pairs.value)).toEqual([
      "FR",
      "FL",
      "BL",
      "BR",
    ]);
    const withPairs = handlePlan({
      id: 5,
      type: "draw",
      level: "any",
      pairs: true,
      seed: 4,
    });
    expect(withPairs.ok && "pairs" in withPairs.value).toBe(true);
    expect(
      handlePlan({ id: 6, type: "plan", held: "not a scramble" }),
    ).toMatchObject({ id: 6, ok: false });
    expect(seeded(1)()).toBe(seeded(1)());
  });

  it("is started on the first question, answers by number, and rejects what waits when closed", async () => {
    let started = 0;
    const sent: PlanMessage[] = [];
    const worker = Object.assign(new EventTarget(), {
      postMessage(message: PlanMessage) {
        sent.push(message);
      },
      terminate() {},
    });
    const client = createPlanClient(() => {
      started++;
      return worker;
    });
    expect(started).toBe(0);
    const first = client.plan("R U");
    const second = client.draw("any", true, 7);
    expect(started).toBe(1);
    expect(sent.map((message) => message.id)).toEqual([1, 2]);
    expect(sent[1]).toMatchObject({ type: "draw", pairs: true, seed: 7 });
    worker.dispatchEvent(
      new MessageEvent("message", { data: handlePlan(sent[0] as PlanMessage) }),
    );
    await expect(first).resolves.toMatchObject({ held: "R U" });
    client.close();
    await expect(second).rejects.toThrow("closed");
  });
});

describe("order of the pairs: the positions that come back", () => {
  const row = (setup: string, grade: "good" | "hard" | "again", at: number) =>
    f2lOrderOf(
      f2lAttempt(
        {
          part: "first",
          asked: "2",
          setup,
          open: ["FR", "FL"],
          picked: "FR",
          lost: grade === "good" ? 0 : 0.6,
          ms: 2000,
          grade,
        },
        at,
      ),
    ) as NonNullable<ReturnType<typeof f2lOrderOf>>;
  const back = (...rows: ReturnType<typeof row>[]) =>
    missedOrders(rows).map((each) => each.setup);

  it("a miss comes back even when it was once answered right before", () => {
    expect(
      back(row("R U", "good", 1), row("R U", "again", 2), row("F", "good", 3)),
    ).toEqual(["R U"]);
  });
  it("answered right since, it is over; asked twice, it stands once", () => {
    expect(
      back(row("R U", "again", 1), row("R U", "good", 2), row("F", "good", 3)),
    ).toEqual([]);
    expect(
      back(row("R U", "again", 1), row("R U", "again", 2), row("F", "hard", 3)),
    ).toEqual(["R U"]);
  });
  it("the one just answered does not come straight back", () => {
    expect(back(row("R U", "again", 1))).toEqual([]);
  });
});
