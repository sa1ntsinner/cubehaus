import { loadBase, type Style } from "@cubehaus/algs/base";
import { loadTrainerSet } from "@cubehaus/algs/trainer";
import { analyseSolve, compareSplits } from "@cubehaus/coach";
import { worthAlternative } from "@cubehaus/coach/advice";
import { describe, expect, it } from "vitest";
import { ownAlgs } from "../paste/paste-work";
import { texts } from "../text";
import { type AlgChoices, chooseAlg, myAlg } from "../train-state";
import { withOwn } from "../trainers/algorithms";
import { heldAlg, inverse } from "../trainers/prediction";
import { adviceKey } from "./advice-client";
import { reviewRows, withLevel } from "./SolveAdvice";

async function fixture(set: "pll" | "oll" | "oh-pll-right", label: string) {
  const entry = (await loadBase(set)).cases.find((c) => c.label === label);
  const card = (await loadTrainerSet(set)).find((c) => c.id === entry?.id);
  if (!entry || !card) throw Error(label);
  const variants = entry.families.flatMap((f) => f.variants);
  const active = variants
    .filter((v) => !v.retired)
    .sort((a, b) => a.seconds - b.seconds);
  const quick = active[0];
  const slow = active.at(-1);
  if (!quick || !slow) throw Error(label);
  return { card, star: entry.preferred, quick, slow };
}

// Start with F2L solved. Leave a Ua after OLL so the split sees both steps.
function solve(moves: string, choices: AlgChoices = {}, style: Style = "fast") {
  return {
    scramble: inverse(heldAlg(moves)),
    solution: moves,
    holding: "UF",
    colours: ["D"] as const,
    choices,
    style,
  };
}

async function advice(
  step: "pll" | "oll",
  moves: string,
  choices?: AlgChoices,
  style?: Style,
) {
  const solution =
    step === "oll" ? `${heldAlg(moves)} M2 U M U2 M' U M2` : moves;
  const request = solve(solution, choices, style);
  // The record the worker makes for the solve window, not a part of its work.
  const { steps, advice } = await analyseSolve(request);
  expect(steps.filter((each) => each.kind === step)).toHaveLength(1);
  if (advice.kind !== "review") throw Error(advice.kind);
  return advice.steps.find((s) => s.step === step);
}

describe("last-layer advice", () => {
  it("uses the same favourite as the trainer even for a retained writing", async () => {
    const { card, slow } = await fixture("pll", "Na");
    const favourite = card.retiredAlgs?.[0];
    if (!favourite) throw Error(card.id);
    const choices = chooseAlg({}, "pll", card, favourite.moves);
    const moves = `R R' F F' ${slow.moves}`;
    const said = await advice("pll", moves, choices);
    expect(said?.better.moves).toBe(myAlg(card, choices, "pll").moves);
    expect(said?.alternative).toBeUndefined();
    expect(adviceKey("one", solve(moves, choices))).not.toBe(
      adviceKey("one", solve(moves)),
    );
  });

  it("measures a different execution against the exact pick, never the family's quickest grip", async () => {
    const { card, slow } = await fixture("pll", "Na");
    const choices = chooseAlg({}, "pll", card, slow.moves);
    const moves = "R U' R' U l U F U' R' F' R U' R U l' U R'";
    expect(await advice("pll", moves, choices)).toBeUndefined();
    const said = await advice("pll", `F F' B B' ${moves}`, choices);
    expect(said?.better).toMatchObject({
      moves: slow.moves,
      seconds: slow.seconds,
    });
    expect(said?.alternative).toBeUndefined();
  });

  it("leads with the star and reserves one note for the quicker option", async () => {
    for (const [set, label] of [
      ["pll", "Na"],
      ["oll", "OLL 3"],
      ["oll", "OLL 4"],
      ["oll", "OLL 41"],
    ] as const) {
      const { card, star, quick, slow } = await fixture(set, label);
      const moves = `R R' F F' ${slow.moves}`;
      const said = await advice(set, moves);
      expect(said?.better.moves, label).toContain(star);
      expect(said?.better.moves).toContain(myAlg(card, {}, set).moves);
      expect(said?.alternative?.moves).toContain(quick.moves);
    }
  });

  it("does not mention the small saving on Nb, even if the solve wasted many turns", async () => {
    const { star, slow } = await fixture("pll", "Nb");
    const said = await advice("pll", `B B' ${slow.moves}`);
    expect(said?.better.moves).toBe(star);
    expect(said?.alternative).toBeUndefined();
  });

  it("requires both savings, inclusive, on unrounded times", () => {
    expect(worthAlternative(2, 1.8)).toBe(true);
    expect(worthAlternative(1, 0.801)).toBe(false);
    expect(worthAlternative(2.1, 1.9)).toBe(false);
    expect(worthAlternative(3, 2.7)).toBe(true);
  });

  it("stays quiet for the star or the favourite across AUFs and rotations", async () => {
    const { star, card, slow } = await fixture("pll", "Na");
    const choices = chooseAlg({}, "pll", card, slow.moves);
    for (const moves of [star, slow.moves]) {
      const rotated = `U2 y ${moves.split(" ").join(" x x' ")} y' U'`;
      expect(await advice("pll", rotated, choices)).toBeUndefined();
    }
    expect(await advice("pll", star)).toBeUndefined();
    const oll = await fixture("oll", "OLL 3");
    expect(
      await advice("oll", `U ${oll.star.replaceAll("f", "Fw")}`),
    ).toBeUndefined();
  });

  it("uses the case and favourite of the selected hand", async () => {
    const { star, card, slow } = await fixture("oh-pll-right", "Na");
    const choices = chooseAlg({}, "oh-pll-right", card, slow.moves);
    const moves = `B B' B B' B B' ${(await fixture("pll", "Na")).star}`;
    expect((await advice("pll", moves, {}, "oh-right"))?.better.moves).toBe(
      star,
    );
    expect(
      (await advice("pll", moves, choices, "oh-right"))?.better.moves,
    ).toContain(slow.moves);
  });

  it("describes the option without correcting the solve in either language", () => {
    expect(texts.en.advice.option).toBe("Option");
    expect(texts.ru.advice.option).toBe("Вариант");
  });
});

it("honours a pasted choice outside the list and skips an unreadable choice", async () => {
  const { card, star, slow } = await fixture("pll", "Na");
  const pasted = `L L' ${star}`;
  const choices = chooseAlg({}, "pll", card, pasted);
  const moves = `B B' B B' F F' ${slow.moves}`;
  const said = await advice("pll", moves, choices);
  expect(said?.better.moves).toBe(pasted);
  expect(said?.alternative).toBeUndefined();
  expect(
    await advice("pll", moves, chooseAlg({}, "pll", card, "bad")),
  ).toBeUndefined();
});

it("prediction and solve advice agree on a personal OLL absent from the shipped set", async () => {
  const { card, star } = await fixture("oll", "OLL 27");
  const moves = `L L' ${star}`;
  expect(card.algs.some((a) => a.moves === moves)).toBe(false);
  const choices = chooseAlg({}, "oll", card, moves);
  const own = await ownAlgs([{ set: "oll", caseId: card.id, moves }]);
  const [personal] = withOwn([card], own);
  if (!personal) throw Error(card.id);
  const hint = myAlg(personal, choices, "oll");
  expect(hint.moves).toBe(moves);
  expect(await advice("oll", moves, choices)).toBeUndefined();
  const said = await advice("oll", `F F' B B' R R' ${star}`, choices);
  expect(said?.better.moves).toBe(hint.moves);
});

it("combines the star's opening U with the adjustment for the solve's angle", async () => {
  const { star } = await fixture("pll", "Ja");
  const said = await advice("pll", `U F F' B B' R R' ${star}`);
  expect(said?.better.moves).toBe(star.replace(/^U' /, ""));
});

it("shows the final top turn with a measured PLL that includes it", async () => {
  const moves = "M2 U M U2 M' U M2 U";
  const record = await analyseSolve({
    ...solve(moves),
    splits: [{ name: "PLL", durationMs: 4000 }],
  });
  const report = compareSplits(record, Array<number>(50).fill(9000));
  const row = withLevel([], record, report, texts.en).find(
    (r) => r.step === "pll",
  );
  expect(row?.moves).toBe(moves);
  expect(row?.length).toBe(texts.en.advice.moves(8));
});

it.each([5000, 1000])(
  "keeps the final top turn in You beside a faster PLL for a %i ms split",
  async (durationMs) => {
    const moves = "R U' R U R U R U' R' U' R2 U";
    const record = await analyseSolve({
      ...solve(moves),
      splits: [{ name: "PLL", durationMs }],
    });
    const report = compareSplits(record, Array<number>(50).fill(9000));
    if (record.advice.kind !== "review") throw Error(record.advice.kind);
    const rows = reviewRows(record.advice, texts.en);
    const row = withLevel(rows, record, report, texts.en).find(
      (r) => r.step === "pll",
    );
    expect(row?.ways.find((w) => w.part === "mine")?.moves).toBe(moves);
    expect(row?.length).toBe(texts.en.advice.moves(7));
  },
);
