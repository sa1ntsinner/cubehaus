import { loadBase, pairSets, type Style } from "@cubehaus/algs/base";
import { layerSeconds } from "@cubehaus/algs/steps";
import { cubeState, inverseMove, isSolved } from "@cubehaus/cube";
import { HOLDINGS, holdingFaces, renameTurns } from "@cubehaus/cube/holding";
import { byCentres, SLOTS, type Slot } from "@cubehaus/cube/pieces";
import { describe, expect, it } from "vitest";
import { AUF, combineAuf, grip, join, outerTurns, rotateTo } from "./grip";
import { analyseSolve } from "./index";

const inverse = (moves: string) =>
  moves.split(" ").reverse().map(inverseMove).join(" ");
const HANDS = [
  ["fast", "oll", "pll"],
  ["oh-left", "oh-oll", "oh-pll"],
  ["oh-right", "oh-oll-right", "oh-pll-right"],
] as const;
/** Puts a pair back into a slot that an algorithm needs open. */
const INSERT: Record<Slot, string> = {
  FR: "R U R'",
  FL: "L' U' L",
  BL: "L U L'",
  BR: "R' U' R",
};

type Star = {
  set: string;
  id: string;
  style: Style;
  step: "pair" | "oll" | "pll";
  moves: string;
  /** Turns of the top that start it, none dearer than another that starts it as well. */
  before: string[];
  /** The rest of the solve, from the grip the star began in. */
  rest: string;
};

/** A symmetric OLL or PLL starts from several angles: keep the cheapest turns. */
function starts(set: string, step: "oll" | "pll", moves: string) {
  const after = (from: string, before: string) =>
    byCentres(cubeState(3, join(from, before, moves)));
  const solves = (from: string, before: string) =>
    step === "oll"
      ? after(from, before).U.every((colour) => colour === "U")
      : AUF.some((end) => isSolved(cubeState(3, end, after(from, before))));
  const cost = (before: string) =>
    layerSeconds(set as "oll", join(before, moves));
  return AUF.filter((before) => {
    const from = inverse(join(before, moves));
    return AUF.every(
      (other) => !solves(from, other) || cost(before) <= cost(other) + 1e-9,
    );
  });
}

async function stars() {
  const all: Star[] = [];
  for (const [style, oll, pll] of HANDS) {
    for (const [step, set] of [
      ["oll", oll],
      ["pll", pll],
    ] as const)
      for (const { id, preferred: moves } of (await loadBase(set)).cases)
        all.push({
          ...{ set, id, style, step, moves, rest: "" },
          before: starts(set, step, moves),
        });
    for (const slot of SLOTS)
      for (const { id, preferred: moves, families } of (
        await loadBase(pairSets[slot])
      ).cases) {
        const open = families
          .flatMap((family) => family.variants)
          .find((v) => v.moves === moves)?.requires;
        all.push({
          ...{ set: pairSets[slot], id, style, step: "pair", moves },
          before: AUF,
          // A last layer still to do, as with it done another cross may stand too.
          rest: join(
            ...(open ?? []).map((s) => INSERT[s]),
            "F R U R' U' F' U R U R' U R U2 R'",
          ),
        });
      }
  }
  return all;
}

/** What the record says of the step the star was played for. */
async function lost(star: Star, holding: string, seen: boolean) {
  const { before, moves, rest, step: kind, style } = star;
  const word = combineAuf(
    join(before[HOLDINGS.indexOf(holding) % before.length] as string, moves),
  );
  const back = rotateTo(cubeState(3, word), grip(cubeState(3, "")));
  const whole = join(word, rest && join(back, rest));
  const turns = renameTurns(
    outerTurns(whole.split(" ")).join(" "),
    holdingFaces(holding),
  );
  const scramble = inverse(turns);
  const offsets = turns.split(" ").map((_, i) => i * 100);
  const record = await analyseSolve(
    seen
      ? { scramble, moves: turns.split(" "), offsets, ms: offsets.at(-1) ?? 0 }
      : {
          scramble,
          solution: join(rotateTo(cubeState(3, scramble), holding), whole),
          holding: "UF",
          colours: ["D"],
          style,
          choices: {},
        },
  );
  const step = record.steps.find((s) => s.kind === kind);
  const corrected = record.findings.some(
    (f) => f.evidence.kind === "comparison" && f.step === kind,
  );
  return { loss: step?.lossSeconds, corrected };
}

/** Every star in three of the 24 grips, another three each time: all of them take ten
 * minutes. `EVERY_GRIP=1` runs the lot, for a change to the time model or the splitter. */
const gripsFor = (index: number) =>
  process.env.EVERY_GRIP
    ? HOLDINGS
    : [0, 7, 14].map((step) => HOLDINGS[(index + step) % 24] as string);

describe("the starred algorithm, played as it is written, costs nothing", () => {
  it.each([
    ["with the grip written, two-handed and with either hand", false],
    ["with only the turned faces reported, in every grip", true],
  ])("%s", { timeout: 1_200_000 }, async (_, seen) => {
    const wrong: string[] = [];
    for (const [index, star] of (await stars()).entries()) {
      // A cube's report does not say how many hands held it.
      if (seen && star.style !== "fast") continue;
      for (const holding of gripsFor(index)) {
        const { loss, corrected } = await lost(star, holding, seen);
        // The review may still name a quicker pair for the slots that are open.
        if (loss !== 0 || (corrected && star.step !== "pair"))
          wrong.push(
            `${star.id} ${star.style} ${holding}: ${star.moves} loses ${loss}`,
          );
      }
    }
    expect(wrong).toEqual([]);
  });
});
