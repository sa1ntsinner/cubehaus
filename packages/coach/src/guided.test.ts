import {
  loadBase,
  loadLayer,
  pairSets,
  readLastLayer,
  readPair,
} from "@cubehaus/algs/base";
import { algRows } from "@cubehaus/algs/rows";
import { loadTrainerSet } from "@cubehaus/algs/trainer";
import { cubeState, inverseMove, isSolved, solveCross } from "@cubehaus/cube";
import {
  byCentres,
  crossSolved,
  SLOTS,
  slotsSolved,
} from "@cubehaus/cube/pieces";
import { randomTurns } from "@cubehaus/cube/plan";
import { expect, it } from "vitest";
import { fullTrace, seededRandom } from "./fixture";
import {
  analyseSolve,
  applyTyped,
  beginGuided,
  type Candidate,
  checkInspection,
  coachCross,
  proposeNext,
} from "./index";

const all = { colours: ["D", "U", "F", "B", "R", "L"], holding: "DF" } as const;
const yellow = { colours: ["D"], holding: "UF" } as const;
const inverse = (word: string) =>
  word.split(" ").reverse().map(inverseMove).join(" ");
const sune = "R U R' U R U2 R'";
const tPerm = "R U R' U' R' F R2 U' R' U' R U R' F'";
const turnCount = (c: Candidate) =>
  c.moves.split(" ").filter((t) => t && !/^[xyz]/.test(t)).length;

it("offers shortest crosses in all allowed colours and bounded X-crosses, replayable from UF", async () => {
  const state = beginGuided(fullTrace().scramble);
  const items = await proposeNext(state, all);
  expect(await proposeNext(structuredClone(state), all)).toEqual(items);
  expect(new Set(items.map((c) => c.colour))).toEqual(new Set(all.colours));
  expect(items.some((c) => c.step === "xcross")).toBe(true);
  for (const c of items) {
    const length = solveCross(state.scramble, c.colour).length;
    expect(c.after.cube).toEqual(cubeState(3, c.moves, state.cube));
    expect(c.after.cube.D[4]).toBe(c.colour);
    const held = byCentres(c.after.cube);
    expect(crossSolved(held)).toBe(true);
    if (c.step === "cross") expect(turnCount(c)).toBe(length);
    else {
      expect(turnCount(c)).toBeLessThanOrEqual(Math.max(length + 2, 9));
      expect(slotsSolved(held)).toContain(c.slot);
    }
  }
  expect(state.moves).toEqual([]);
});

it("offers every start the coach can name, in the same words, and folds the rest", async () => {
  const rng = seededRandom(21);
  for (let i = 0; i < 12; i++) {
    const context = { ...all, scramble: randomTurns(22, rng).join(" ") };
    const items = await proposeNext(beginGuided(context.scramble), all);
    const report = await coachCross(context, { moves: items[0]?.moves ?? "" });
    const { better } = await checkInspection(
      context,
      { colour: items.at(-1)?.colour ?? "D" },
      { colour: "D", moveCount: 8 },
    );
    for (const named of [report.xcross, better])
      if (named?.kind === "xcross")
        expect(
          items.find((c) => c.moves === named.moves)?.slot,
          named.moves,
        ).toBe(named.slots[0]);
    // A plain cross is named by its colour and length.
    const lengths = (colour: string) =>
      items.filter((c) => c.colour === colour).map(turnCount);
    expect(lengths(report.best.colour)).toContain(report.best.turns);
    for (const colour of all.colours) {
      const shown = items.filter((c) => c.colour === colour && !c.more);
      expect(
        shown.filter((c) => c.step === "xcross").length,
      ).toBeLessThanOrEqual(1);
    }
  }
});

it("orders the ways as the case's page does, with what each takes", async () => {
  // Taken up in the middle of a solve: the cross is there.
  const state = applyTyped(beginGuided(inverse("R' U2 F U F' U R")), "y y'");
  const items = await proposeNext(state, yellow);
  const pair = items.filter((c) => c.slot === "BR");
  const at = (moves: string) => pair.findIndex((c) => c.moves === moves);
  expect(at("R' U2 F U F' U R")).toBe(0);
  // The same case written with a turn of the cube nobody makes is folded away.
  expect(at("R' U2 y L U L' d R")).toBeGreaterThan(5);
  expect(pair.filter((c) => !c.more).length).toBeLessThanOrEqual(6);
  expect(pair.every((c) => c.seconds > 0.3 && c.seconds < 5)).toBe(true);

  // OLL and PLL stand as their pages list them, the star first.
  const oll = await proposeNext(
    applyTyped(beginGuided(inverse(`${sune} ${tPerm}`)), "y y'"),
    yellow,
  );
  const page = (await loadTrainerSet("oll")).find(
    (c) => c.id === oll[0]?.caseId,
  );
  const shown = algRows(
    page?.id ?? "",
    page?.algs ?? [],
    page?.algs[0] as { moves: string },
    () => false,
  ).folded.map((row) => row.alg.moves);
  expect(oll.filter((c) => !c.more).map((c) => c.algorithm)).toEqual(shown);
});

it("rereads typed fragments, even before cross, after breaking it and in a new grip", async () => {
  const start = beginGuided(fullTrace().scramble);
  const partial = applyTyped(start, "x y (M Rw' E)2 r F");
  for (const c of await proposeNext(partial, all)) {
    expect(crossSolved(byCentres(c.after.cube))).toBe(true);
    expect(c.after.cube.D[4]).toBe(c.colour);
  }
  const done = applyTyped(start, fullTrace().moves.slice(0, 10).join(" "));
  const pairs = await proposeNext(applyTyped(done, "y' x"), yellow);
  expect(new Set(pairs.map((c) => c.slot))).toEqual(new Set(SLOTS));
  expect(
    pairs.every((c) => c.step === "pair" && c.moves.startsWith("x' ")),
  ).toBe(true);
  expect((await proposeNext(applyTyped(done, "R"), yellow))[0]?.step).toMatch(
    /cross/,
  );
  expect(() => applyTyped(done, "R bad")).toThrow(RangeError);
});

it("leads each slot with its safe star, or the exact saved choice, without losing completed slots", async () => {
  const state = applyTyped(
    beginGuided(inverse(`${sune} ${tPerm}`)),
    "R U R' y U",
  );
  const items = await proposeNext(state, yellow);
  const first = items[0];
  if (!first?.slot) throw Error("missing slot");
  const pair = await readPair(state.cube, first.slot);
  if (!pair) throw Error();
  expect(first).toMatchObject({
    step: "pair",
    caseId: pair.id,
    starred: true,
    set: pair.set,
  });
  expect(first.algorithm).toBe(
    (await loadBase(pair.set)).byId(pair.id)?.preferred,
  );
  for (const c of items) {
    expect(slotsSolved(byCentres(c.after.cube))).toHaveLength(4);
    expect(c.after.cube).toEqual(cubeState(3, c.moves, state.cube));
  }
  const alt = items.find((c) => !c.starred);
  if (!alt?.algorithm) throw Error();
  const key = `${pair.set}/${pair.id}`;
  for (const choice of [alt.algorithm, `B B' ${alt.algorithm}`]) {
    const chosen = await proposeNext(state, {
      ...yellow,
      choices: { [key]: choice },
    });
    expect(chosen[0]).toMatchObject({ chosen: true, algorithm: choice });
    expect(chosen[1]?.starred).toBe(true);
  }
  expect(
    (await proposeNext(state, { ...yellow, choices: { [key]: "R" } }))[0]
      ?.starred,
  ).toBe(true);
});

it("offers one-look sets only on request, and finishes PLL with AUF in the actual grip", async () => {
  const start = beginGuided(inverse(`${sune} ${tPerm} U`));
  const state = applyTyped(start, "y U2");
  const plain = await proposeNext(state, yellow);
  expect(plain[0]).toMatchObject({
    step: "oll",
    starred: true,
    caseId: readLastLayer(state.cube)?.oll,
  });
  expect(plain.every((c) => c.step === "oll")).toBe(true);
  const enhanced = await proposeNext(state, {
    ...yellow,
    oneLook: ["zbll", "coll"],
  });
  expect(new Set(enhanced.map((c) => c.step))).toEqual(
    new Set(["oll", "coll", "zbll"]),
  );
  for (const c of enhanced) {
    expect(c.after.cube).toEqual(cubeState(3, c.moves, state.cube));
    if (c.step === "zbll") expect(isSolved(c.after.cube)).toBe(true);
    else expect(readLastLayer(c.after.cube)?.oll).toBeNull();
  }
  const pll = applyTyped(start, sune);
  for (const style of ["fast", "oh-left", "oh-right"] as const) {
    const items = await proposeNext(pll, { ...yellow, style });
    expect(items[0]).toMatchObject({
      step: "pll",
      caseId: readLastLayer(pll.cube, style)?.pll,
      starred: true,
    });
    expect(items.every((c) => isSolved(c.after.cube))).toBe(true);
    const alt = items.at(-1);
    if (!alt?.algorithm) throw Error();
    expect(
      (
        await proposeNext(pll, {
          ...yellow,
          style,
          choices: { [`${alt.set}/${alt.caseId}`]: alt.algorithm },
        })
      )[0]?.chosen,
    ).toBe(true);
  }
  const auf = applyTyped(pll, tPerm);
  expect((await proposeNext(auf, yellow))[0]).toMatchObject({
    step: "auf",
    moves: "U",
  });
  expect(await proposeNext(applyTyped(auf, "U"), yellow)).toEqual([]);
});

it("confirms generated solves with the same full analysis as independent typed replay", {
  timeout: 120_000,
}, async () => {
  const rng = seededRandom(73);
  for (let i = 0; i < 18; i++) {
    const scramble = randomTurns(22, rng).join(" ");
    let state = beginGuided(scramble);
    const lines: string[] = [];
    const context = {
      ...all,
      colours: [all.colours[i % 6] as (typeof all.colours)[number]],
    };
    for (let n = 0; n < 8 && !isSolved(state.cube); n++) {
      const items = await proposeNext(state, context);
      const pick = items[Math.floor(rng() * items.length)];
      if (!pick) throw Error(`dead end: ${scramble} / ${lines.join(" ")}`);
      lines.push(pick.moves);
      state = pick.after;
    }
    expect(isSolved(state.cube)).toBe(true);
    expect(state.cube).toEqual(
      applyTyped(beginGuided(scramble), lines.join("\n")).cube,
    );
    const guided = await analyseSolve({
      ...context,
      scramble: state.scramble,
      solution: state.moves.join(" "),
    });
    expect(guided.steps.length).toBeGreaterThan(0);
    expect(guided).toEqual(
      await analyseSolve({ ...context, scramble, solution: lines.join("\n") }),
    );
  }
});

it("replays all active last-layer choices from shifted case pictures without doubled AUFs", {
  timeout: 120_000,
}, async () => {
  for (const set of [
    "oll",
    "pll",
    "coll",
    "zbll",
    "oh-oll",
    "oh-oll-right",
    "oh-pll",
    "oh-pll-right",
  ] as const) {
    const base = set === "zbll" ? await loadLayer(set) : await loadBase(set);
    const style = set.endsWith("-right")
      ? "oh-right"
      : set.startsWith("oh-")
        ? "oh-left"
        : "fast";
    for (const entry of base.cases) {
      const state = applyTyped(beginGuided(inverse(entry.preferred)), "U y");
      const items = (
        await proposeNext(state, {
          holding: "UF",
          colours: [state.cube.D[4] ?? "D"],
          style,
          oneLook: ["zbll", "coll"],
        })
      ).filter((c) => c.set === set);
      const active = entry.families.flatMap((f) =>
        f.variants.filter((v) => !v.retired).map((v) => v.moves),
      );
      expect(items[0], entry.id).toMatchObject({
        starred: true,
        caseId: entry.id,
      });
      expect(new Set(items.map((c) => c.algorithm)), entry.id).toEqual(
        new Set(active),
      );
      for (const c of items) {
        expect(c.moves).not.toMatch(/\bU[2']* U(?:[2']| |$)/);
        expect(c.after.cube).toEqual(cubeState(3, c.moves, state.cube));
        if (c.step === "zbll" || c.step === "pll")
          expect(isSolved(c.after.cube)).toBe(true);
      }
    }
  }
});

it("keeps the safe preferred writing at each of the four slots at an offset angle", {
  timeout: 120_000,
}, async () => {
  for (const slot of SLOTS) {
    for (const entry of (await loadBase(pairSets[slot])).cases) {
      const state = applyTyped(beginGuided(inverse(entry.preferred)), "U");
      const pair = await readPair(state.cube, slot);
      const items = (
        await proposeNext(state, {
          holding: "UF",
          colours: [state.cube.D[4] ?? "D"],
        })
      ).filter((c) => c.slot === slot);
      expect(items[0]?.caseId).toBe(entry.id);
      if (pair?.preferred)
        expect(items[0]?.moves, entry.id).toBe(pair.preferred);
    }
  }
});

it("keeps the person's inspection grip for shortest suggestions, including after typed setup", async () => {
  const state = beginGuided(fullTrace().scramble);
  const items = await proposeNext(state, yellow);
  expect(items.length).toBeGreaterThan(1);
  const crosses = items.filter((c) => c.step === "cross");
  expect(crosses.every((c) => c.after.cube.F[4] === "F")).toBe(true);
  const turned = applyTyped(state, "y");
  const inGrip = await proposeNext(turned, yellow);
  expect(
    inGrip.every(
      (c) => !c.moves.match(/^[xyz]/) && c.after.cube.F[4] === turned.cube.F[4],
    ),
  ).toBe(true);
});

it("protects the cross and every finished pair in all slot suggestions along a solve", async () => {
  let state = applyTyped(
    beginGuided(fullTrace().scramble),
    fullTrace().moves.slice(0, 10).join(" "),
  );
  for (let n = 0; n < 4; n++) {
    const items = await proposeNext(state, yellow);
    const before = slotsSolved(byCentres(state.cube));
    expect(new Set(items.map((c) => c.slot))).toEqual(
      new Set(SLOTS.filter((s) => !before.includes(s))),
    );
    for (const c of items) {
      const held = byCentres(c.after.cube);
      expect(crossSolved(held)).toBe(true);
      expect(slotsSolved(held)).toEqual(
        expect.arrayContaining([...before, c.slot]),
      );
    }
    const first = items[0];
    if (!first) throw Error();
    state = first.after;
    if (slotsSolved(byCentres(state.cube)).length === 4) break;
  }
});
