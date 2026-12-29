import {
  continuations,
  handSet,
  loadBase,
  loadPairs,
  offsetWorth,
  readLastLayer,
  type Style,
} from "@cubehaus/algs/base";
import { crossAnswers, crossSeconds, frontsOf } from "@cubehaus/algs/cross";
import { layerStep, pictureAngle, stepSeconds } from "@cubehaus/algs/steps";
import type { SplitPart } from "@cubehaus/core";
import {
  type CubeState,
  cubeState,
  cubeTurn,
  type Part,
  type Split,
  solveXCross,
} from "@cubehaus/cube";
import {
  type FaceLetter,
  holdingFaces,
  holdingWithBottom,
  renameTurns,
} from "@cubehaus/cube/holding";
import {
  crossSolved,
  findPiece,
  SLOTS,
  type Slot,
  slotsSolved,
} from "@cubehaus/cube/pieces";
import type { AnalysisRecord, AnalysisStep } from "./analysis";
import type { Correction } from "./corrections";
import { crossOrder } from "./cross-order";
import { comparisonFinding, type Finding, planFinding } from "./findings";
import { rotateTo } from "./grip";
import { zbllBase } from "./guided";
import { type Reading, readingsOf } from "./held-ways";
import { isLoose, ownCross, ownLayer, ownPair } from "./own-turns";

type AlgChoices = Readonly<Record<string, string>>;

/**
 * Advice after an ordinary 3×3 solve (DESIGN.md section 8b): what the algorithm base
 * would have done from the solve's own positions. Without a reconstruction it plans the
 * start: the quickest cross on the person's colours, an xcross where one pays, the best
 * first pair and the one after it. With one, the moves are replayed on the model and cut
 * where the cube says a step ended. Compare the cross and pairs with the base's best
 * and the last layer with the person's choice or the starred algorithm. Keep steps
 * that save at least 0.2 s or two turns. This work runs in advice-worker.ts.
 */

export type AdviceRequest = {
  scramble: string;
  /** The typed reconstruction, or nothing. */
  solution: string | null;
  /** The person's holding (Settings) and the cross colours in play, main first. */
  holding: string;
  colours: readonly FaceLetter[];
  style?: Style;
  splits?: readonly SplitPart[];
  /** Saved trainer.algs picks. A failed read must not suggest a replacement. */
  choices?: AlgChoices | null;
  /** What the person said earlier steps like these were. */
  learned?: readonly Correction[];
};

export type Way = {
  moves: string;
  turns: number;
  seconds: number;
};
export type CrossPlan = Way & {
  /** The cross's colour, named by its face when scrambling (`D` is yellow). */
  colour: FaceLetter;
  /** The colour in front its moves are written for. */
  front: FaceLetter;
};
export type Plan = {
  kind: "plan";
  cross: CrossPlan | null;
  /** An xcross on one of the colours, where it costs at most two turns over the cross. */
  xcross: (CrossPlan & { slot: Slot; crossTurns: number }) | null;
  first: (Way & { slot: Slot; via: Slot[]; tie?: Tie }) | null;
  /** A null setup means the next pair was chosen without a known shortcut. */
  next:
    | (Way & { slot: Slot; setup: "solved" | "joined" | "easy" | null })
    | null;
};

/**
 * Two first pairs within `TIE_SECONDS` of each other, where the base sees one of them
 * leave a better pair after it (solved with it, joined, or easy). That one is the first
 * pair suggested, so the reason and the advice never disagree; fewer moves or regrips
 * are not said, as the numbers show them.
 */
export type Tie = {
  /** The other pair, as quick. */
  other: Slot;
  why: "solved" | "joined" | "easy";
  /** The pair it leaves after. */
  next: Slot;
};
/** Two first pairs this close in time count as the same. */
export const TIE_SECONDS = 0.1;

export type StepKind = "cross" | "xcross" | "pair" | "oll" | "pll";
export type StepAdvice = {
  step: StepKind;
  /** The pair's number in the solve (1 to 4), for a pair. */
  number?: number;
  /** The slot, named as the cube was held when the step began. */
  slot?: Slot;
  mine: Way;
  better: Way;
  /** An optional last-layer alternative to the star, never a second correction. */
  alternative?: Way;
  /** What the better way uses that the person's did not. */
  uses?: "keyhole" | "free-slot" | "xcross";
  via?: Slot[];
  /** For a cross: the colour in front the better way is written for. */
  front?: FaceLetter;
};
export type Review = {
  kind: "review";
  /** An unverified comparison rules out a clean verdict even when no rows remain. */
  withheld?: true;
  steps: StepAdvice[];
  /** A pseudo pair the base saw at a pair's start, that the person did not take. */
  pseudo: (Way & { number: number }) | null;
};
export type Advice = Plan | Review | { kind: "none" };

/** A step is said only when the base's way saves this much. */
export const WORTH_SECONDS = 0.2;
export const WORTH_TURNS = 2;
/** With a reconstruction, an xcross is a chance missed only this many turns over theirs. */
export const XCROSS_OVER_MINE = 1;

const isRotation = (move: string) => /^[xyz]/.test(move);

/** The official scramble written for a holding: its letters the faces as held. */
export function heldFor(scramble: string, holding: string): string {
  const faces = holdingFaces(holding);
  const back = Object.fromEntries(
    (Object.keys(faces) as FaceLetter[]).map((held) => [faces[held], held]),
  ) as Record<FaceLetter, FaceLetter>;
  return renameTurns(scramble, back);
}

const worth = (mine: Way, better: Way) =>
  mine.seconds - better.seconds >= WORTH_SECONDS - 1e-9 ||
  (mine.turns - better.turns >= WORTH_TURNS && better.seconds <= mine.seconds);

function way(moves: string, seconds: number): Way {
  return {
    moves,
    seconds,
    turns: moves.split(" ").filter((move) => move && !isRotation(move)).length,
  };
}

type Goal =
  | "cross"
  | Slot
  | "oll"
  | "pll"
  | { corner: Slot; edge: Slot }
  | { sameAs: string };

/** Replay the displayed spelling in its starting grip. A rotation costs no turn,
 * and cannot change which pieces the row promised to solve. */
function reaches(
  start: CubeState,
  way: Way,
  goal: Goal,
  recorded?: string,
): boolean {
  const tokens = way.moves.split(/\s+/).filter(Boolean);
  if (
    tokens.some((m) => !cubeTurn(m, 3)) ||
    tokens.filter((m) => !isRotation(m)).length !== way.turns
  )
    return false;
  const play = (moves: string) => {
    const cube = cubeState(3, moves, start);
    return cubeState(3, rotateTo(cube, "UF"), cube);
  };
  const end = play(way.moves);
  if (!crossSolved(end)) return false;
  if (goal === "cross") return true;
  if (goal === "oll" || goal === "pll") {
    const left = readLastLayer(end);
    return !!left && !left.oll && (goal === "oll" || !left.pll);
  }
  const solved = slotsSolved(end);
  if (!slotsSolved(start).every((slot) => solved.includes(slot))) return false;
  // A recorded quarter can finish two pairs even if the next turn
  // takes one out again and the split credits just one.
  if (
    recorded &&
    !slotsSolved(play(recorded)).every((slot) => solved.includes(slot))
  )
    return false;
  if (typeof goal === "string") return solved.includes(goal);
  if ("sameAs" in goal)
    return JSON.stringify(end) === JSON.stringify(play(goal.sameAs));
  return (
    findPiece(end, `D${goal.corner}`).home && findPiece(end, goal.edge).home
  );
}

/** The best cross (and xcross) for a colour, from the official scramble. */
function crossFor(
  { scramble, holding, style = "fast" }: AdviceRequest,
  colour: FaceLetter,
) {
  const held = holdingWithBottom(holding, colour);
  const written = heldFor(scramble, held);
  // With a single result crossAnswers always keeps a shortest cross.
  const best = crossAnswers(written, held, frontsOf(held), {
    most: 1,
    extra: 0,
    style,
  })[0];
  if (!best) return null;
  const x = solveXCross(written, "D", { maxDepth: best.moves.length + 2 });
  const plan = {
    cross: {
      colour,
      front: best.holding[1] as FaceLetter,
      ...way(best.moves.join(" "), best.seconds),
      holding: best.holding,
    },
    xcross: x
      ? {
          colour,
          front: held[1] as FaceLetter,
          holding: held,
          slot: SLOTS[x.slot] as Slot,
          crossTurns: best.moves.length,
          ...way(x.moves.join(" "), crossSeconds(x.moves, style)),
        }
      : null,
  };
  if (
    !reaches(cubeState(3, heldFor(scramble, best.holding)), plan.cross, "cross")
  )
    return null;
  if (
    plan.xcross &&
    !reaches(cubeState(3, written), plan.xcross, plan.xcross.slot)
  )
    plan.xcross = null;
  return plan;
}

type Pairs = Awaited<ReturnType<typeof loadPairs>>;
type Ranked = ReturnType<Pairs["rankPairs"]>[number];
const SETUP_ORDER = { solved: 0, joined: 1, easy: 2 } as const;

/**
 * Of the base's two quickest first pairs, the one to take and why, when they are as
 * quick and only one leaves a better pair after it; otherwise the quickest, no reason.
 */
export function tieOf(
  pairs: Pairs,
  state: CubeState,
  best: Ranked,
  rival: Ranked | undefined,
  style: Style = "fast",
): { pick: Ranked; tie?: Tie } {
  if (
    !rival ||
    rival.slot === best.slot ||
    Math.abs(rival.reasons.seconds - best.reasons.seconds) > TIE_SECONDS + 1e-9
  )
    return { pick: best };
  const leaves = (slot: Slot) => {
    const then = continuations(pairs, state, slot)[0];
    const setup = then?.setup as keyof typeof SETUP_ORDER | undefined;
    return setup && setup in SETUP_ORDER && then
      ? {
          setup,
          next: then.next as Slot,
          rank: SETUP_ORDER[setup],
          moves: then.moves,
        }
      : null;
  };
  const a = leaves(best.slot);
  const b = leaves(rival.slot);
  const rank = (each: typeof a) => each?.rank ?? 3;
  if (rank(a) === rank(b)) return { pick: best };
  const [first, other, won] =
    rank(a) < rank(b) ? [best, rival, a] : [rival, best, b];
  if (!won) return { pick: best };
  // The insertion that sets up the next pair must itself be close in time.
  const pick = pairs
    .options(first.slot, state, undefined, style)
    .find((option) => option.moves === won.moves);
  if (
    !pick ||
    Math.abs(pick.reasons.seconds - other.reasons.seconds) > TIE_SECONDS + 1e-9
  )
    return { pick: best };
  return {
    pick,
    tie: { other: other.slot, why: won.setup, next: won.next },
  };
}

/** The start planned from the scramble alone. */
export async function planSolve(
  request: AdviceRequest,
  findings: Finding[] = [],
): Promise<Plan> {
  const style = request.style ?? "fast";
  const found = request.colours
    .map((colour) => crossFor(request, colour))
    .filter((each) => each !== null);
  for (const { cross, xcross } of found) {
    findings.push(planFinding("cross", cross));
    if (xcross) findings.push(planFinding("xcross", xcross));
  }
  const quickest = [...found].sort(
    (a, b) => a.cross.seconds - b.cross.seconds,
  )[0];
  const xcross =
    found
      .map((each) => each.xcross)
      .filter((each) => each !== null)
      .sort((a, b) => a.seconds - b.seconds)[0] ?? null;
  if (!quickest)
    return { kind: "plan", cross: null, xcross, first: null, next: null };
  const { holding, ...cross } = quickest.cross;
  // The pairs follow what the plan leads with: an xcross that leads has its pair in already.
  const start =
    xcross && crossOrder({ cross, xcross }) !== "cross"
      ? { holding: xcross.holding, moves: xcross.moves }
      : { holding, moves: cross.moves };
  const state = cubeState(
    3,
    `${heldFor(request.scramble, start.holding)} ${start.moves}`.trim(),
  );
  const pairs = await loadPairs();
  // Of two as quick, the one that leaves the better pair after it.
  const [fastest, rival] = pairs.rankPairs(state, style);
  const { pick: best, tie } = fastest
    ? tieOf(pairs, state, fastest, rival, style)
    : { pick: undefined, tie: undefined };
  // The pair after: as the base continues the first, else its best once the first is in.
  // Two ways into the same slot can leave different pieces on top.
  const then =
    best &&
    continuations(pairs, state, best.slot).find(
      (way) => way.moves === best.moves,
    );
  const later =
    best && !then
      ? pairs.rankPairs(pairs.after(state, best), style)[0]
      : undefined;
  const plan: Plan = {
    kind: "plan",
    cross,
    xcross: xcross && {
      colour: xcross.colour,
      front: xcross.front,
      slot: xcross.slot,
      crossTurns: xcross.crossTurns,
      moves: xcross.moves,
      turns: xcross.turns,
      seconds: xcross.seconds,
    },
    first: best
      ? {
          slot: best.slot,
          via: [...best.requires],
          ...way(best.moves, best.reasons.seconds),
          ...(tie ? { tie } : {}),
        }
      : null,
    next: then
      ? {
          slot: then.next,
          setup: then.setup as "solved" | "joined" | "easy",
          ...way(
            then.follow,
            then.follow ? stepSeconds(then.follow, "f2l", style).seconds : 0,
          ),
        }
      : later
        ? {
            slot: later.slot,
            setup: null,
            ...way(later.moves, later.reasons.seconds),
          }
        : null,
  };
  if (plan.first) {
    if (!reaches(state, plan.first, plan.first.slot))
      return { ...plan, first: null, next: null };
    if (
      plan.next &&
      !reaches(cubeState(3, plan.first.moves, state), plan.next, plan.next.slot)
    ) {
      delete plan.first.tie;
      plan.next = null;
    }
  }
  return plan;
}

/** Both limits apply before the display rounds the times. */
export const worthAlternative = (star: number, other: number) =>
  star - other >= Math.max(WORTH_SECONDS, star * 0.1) - 1e-9;

/** Compare the exact choice (even a retired or pasted writing), else the star. */
async function lastLayer(
  step: "oll" | "pll",
  readings: readonly Reading[],
  row: AnalysisStep,
  style: Style,
  front: string | null,
  choices: AlgChoices | null = {},
  finish = false,
) {
  const set = handSet(step, style);
  const id = row.caseId;
  const entry = id && (await loadBase(set)).byId(id);
  if (!entry || !row.moveCount) return null;
  const { reading, own, from, plays, loss } = ownLayer(
    step,
    set,
    entry,
    readings,
    front,
  );
  row.modelSeconds = own.seconds;
  row.lossSeconds = loss;
  const said = (advice: StepAdvice | null, withheld = false) => ({
    reading,
    advice,
    withheld,
  });
  if (!choices || !from.length) return said(null, true);
  const pick = choices?.[`${set}/${id}`];
  if (plays(entry.preferred) || (pick !== undefined && plays(pick)))
    return said(null);

  const at = (alg: string, auf: number) => {
    const option = layerStep(set, alg, auf, from);
    return way(option.moves, option.seconds);
  };
  const moves = pick ?? entry.preferred;
  // A list of ranked families can omit the exact grip the person chose.
  const variants = entry.families.flatMap((f) => f.variants);
  const known = variants.find((v) => v.moves === moves);
  const angle = known?.auf ?? (await pictureAngle(set, entry, moves));
  if (angle < 0) return said(null, true);
  const better = at(moves, angle);
  // If only the final adjustment follows, orientation alone is not a replacement.
  const goal = finish ? { sameAs: reading.moves.join(" ") } : step;
  if (!reaches(reading.start, better, goal)) return said(null, true);
  const mine = way(own.words, own.seconds);
  if (!worth(mine, better)) return said(null);
  const result: StepAdvice = { step, mine, better };
  if (pick !== undefined || !known) return said(result);

  const quick = variants
    .filter((v) => !v.retired)
    .sort((a, b) => a.seconds - b.seconds)[0];
  // The list's gap must still hold after the setup for this solve.
  if (
    !quick ||
    !worthAlternative(known.seconds, quick.seconds) ||
    plays(quick.moves)
  )
    return said(result);
  const alternative = at(quick.moves, quick.auf);
  if (
    worthAlternative(better.seconds, alternative.seconds) &&
    reaches(reading.start, alternative, goal)
  )
    result.alternative = alternative;
  return said(result);
}

/** Compare a cancelled finish as one interval only if the same final adjustment works. */
async function wholeFinish(
  request: AdviceRequest,
  row: AnalysisStep,
  part: Part,
  moves: string[],
) {
  const style = request.style ?? "fast";
  const turns = moves.slice(part.lead);
  const whole = {
    ...row,
    moves,
    moveCount: turns.filter((m) => !isRotation(m)).length,
    caseId: readLastLayer(part.start, style)?.oll ?? null,
  };
  const result = await lastLayer(
    "oll",
    [{ start: part.start, moves: turns, spin: "", slots: [], seen: false }],
    whole,
    style,
    null,
    request.choices,
    true,
  );
  return result?.advice ? { whole, advice: result.advice } : null;
}

/** The steps of a typed solve beside the base's, kept where the base's saves. */
export async function reviewSolve(
  request: AdviceRequest,
  split: Split,
  analysis: Pick<AnalysisRecord, "steps" | "findings" | "input">,
  /** Each step of a smart cube's solve as its turns were read (`held-ways.ts`). */
  hands: readonly (readonly string[] | undefined)[] = [],
  uncertainSteps?: ReadonlySet<number>,
): Promise<Review> {
  const style = request.style ?? "fast";
  const pairs = await loadPairs();
  const seen = analysis.input.source === "smart-cube";
  const steps: StepAdvice[] = [];
  let withheld = false;
  let pseudo: Review["pseudo"] = null;
  let number = 0;
  let front: string | null = null;
  for (let index = 0; index < split.parts.length; index++) {
    const part = split.parts[index];
    if (!part) continue;
    const own = part.turns.slice(part.lead);
    const kind = part.step;
    const moves = split.moves.slice(part.from, part.to);
    const row: AnalysisStep = {
      kind,
      slot: null,
      slots: part.slots,
      caseId: null,
      moves,
      ...(part.turns.join() === moves.join() ? {} : { turns: part.turns }),
      moveCount: moves.filter((m) => !isRotation(m)).length,
      measuredMs: null,
      modelSeconds: 0,
      lossSeconds: null,
    };
    analysis.steps.push(row);
    const loose = isLoose(split.parts, part, seen);
    // A typed half turn has no recorded midpoint. A trace can supply one.
    const uncertain =
      (uncertainSteps?.has(index) ?? !!row.turns) ||
      !!part.open ||
      (loose && !seen && !/cross/.test(kind));
    if (uncertain) withheld = true;
    const reject = () => {
      withheld = true;
      if (row.lossSeconds) row.lossSeconds = null;
    };
    // A leading rotation can belong to the algorithm, but an inferred
    // rotation cannot stand in for anything the person wrote.
    const recorded = (reading: Reading) =>
      seen ||
      moves.slice(-reading.moves.length).join(" ") === reading.moves.join(" ");
    const suggest = (step: StepAdvice) => {
      analysis.findings.push(comparisonFinding(step, row.caseId, style));
      steps.push(step);
    };
    if (kind === "cross" || kind === "xcross") {
      const { words, seconds } = ownCross(own, loose ? part.tilt : null, style);
      row.modelSeconds = seconds;
      row.slot = part.slots.length === 1 ? (part.slots[0] ?? null) : null;
      number += part.slots.length;
      if (!own.length || uncertain) continue;
      if (
        part.slots.length > 1 ||
        !request.scramble
          .trim()
          .split(/\s+/)
          .every((t) => /^[ULFRBD]2?'?$/.test(t))
      ) {
        reject();
        continue;
      }
      const planned = crossFor(request, split.colour);
      if (!planned) {
        reject();
        continue;
      }
      const mine = way(seen ? words : own.join(" "), seconds);
      const baseline = kind === "cross" ? planned.cross : planned.xcross;
      if (baseline) row.lossSeconds = Math.max(0, seconds - baseline.seconds);
      if (kind === "cross") {
        const { holding: _, colour: __, front, ...better } = planned.cross;
        if (worth(mine, better))
          suggest({ step: "cross", mine, better, front });
        else if (
          planned.xcross &&
          planned.xcross.turns <= mine.turns + XCROSS_OVER_MINE
        )
          // The cross was fine; an xcross was there for at most a turn more than the
          // person's own cross (more is no chance missed, and no solve could be clean).
          suggest({
            step: "cross",
            mine,
            better: way(planned.xcross.moves, planned.xcross.seconds),
            uses: "xcross",
            slot: planned.xcross.slot,
            front: planned.xcross.front,
          });
      } else if (planned.xcross) {
        const better = way(planned.xcross.moves, planned.xcross.seconds);
        if (worth(mine, better))
          suggest({
            step: "xcross",
            mine,
            better,
            slot: planned.xcross.slot,
            front: planned.xcross.front,
          });
      }
      continue;
    }
    // Neither side of a cancelled boundary can be replaced on its own.
    if (part.open && (kind === "oll" || kind === "pll")) {
      const next = split.parts[index + 1];
      if (
        kind === "oll" &&
        next?.open &&
        next.step === "pll" &&
        !loose &&
        !row.turns
      ) {
        const finish = await wholeFinish(
          request,
          row,
          part,
          split.moves.slice(part.from, next.to),
        );
        if (finish) {
          Object.assign(row, finish.whole);
          suggest(finish.advice);
          index++;
          continue;
        }
      }
      row.modelSeconds = stepSeconds(
        own.join(" "),
        handSet(kind, style),
      ).seconds;
      continue;
    }
    const readings = readingsOf(part, loose, seen, hands[index]);
    if (kind === "auf") {
      row.modelSeconds = stepSeconds(
        (readings[0]?.moves ?? own).join(" "),
        handSet("pll", style),
      ).seconds;
      continue;
    }
    if (kind === "pair") {
      const first = number + 1;
      number += part.slots.length;
      const found = await ownPair(readings, loose, style, front);
      const { start, slots, spin, moves } = found.reading;
      if (loose) front = spin;
      const [slot] = slots;
      row.slots = slots;
      row.modelSeconds = found.own.seconds;
      row.lossSeconds = uncertain && found.loss ? null : found.loss;
      row.pairs = found.cases.map(({ slot, id, free }) => ({
        slot,
        caseId: id,
        free,
      }));
      if (moves.some((m) => m.startsWith("D"))) {
        const words = moves.join(" ");
        const used = pairs
          .pseudoOptions(start, style)
          .find(
            (option) =>
              words === option.moves || words.startsWith(`${option.moves} `),
          );
        if (used) row.pseudo = { corner: used.corner, edge: used.edge };
      }
      // Never compare a multi-slot insertion to the cost of just one pair.
      if (!slot || slots.length > 1) {
        reject();
        continue;
      }
      row.slot = slot;
      row.caseId = row.pairs[0]?.caseId ?? null;
      if (uncertain) continue;
      const best = pairs.options(slot, start, undefined, style)[0];
      if (!best) {
        reject();
        continue;
      }
      const mine = way(found.own.words, found.own.seconds);
      const better = way(best.moves, best.reasons.seconds);
      if (worth(mine, better)) {
        const shared = seen && row.turns ? moves.join(" ") : undefined;
        if (!recorded(found.reading) || !reaches(start, better, slot, shared))
          reject();
        else
          suggest({
            step: "pair",
            number: first,
            slot,
            mine,
            better,
            ...(best.moves.includes("D")
              ? { uses: "keyhole" as const }
              : best.requires.length > 0
                ? { uses: "free-slot" as const, via: [...best.requires] }
                : {}),
          });
      }
      // The solve window asks for a counterfactual two-pair search. Live
      // traces record the executed insertion without searching unused routes.
      if (!pseudo && !seen) {
        const offset = offsetWorth(pairs, part.start, WORTH_SECONDS);
        if (offset) {
          const option = way(offset.moves, offset.seconds);
          if (!reaches(part.start, option, offset)) {
            withheld = true;
            continue;
          }
          pseudo = { number: first, ...option };
          analysis.findings.push({
            step: "pair",
            evidence: { kind: "pseudo", option: pseudo },
            confidence: 0.7,
            lossSeconds: offset.savedSeconds,
            exercise: "#/trainers/f2l/practice/free",
          });
        }
      }
      continue;
    }
    row.modelSeconds = stepSeconds(own.join(" "), handSet(kind, style)).seconds;
    row.caseId = readLastLayer(part.start, style)?.[kind] ?? null;
    const finish = kind === "oll" && split.parts[index + 1]?.step !== "pll";
    const compared = await lastLayer(
      kind,
      readings,
      row,
      style,
      front,
      request.choices,
      finish,
    );
    if (loose && compared) front = compared.reading.spin;
    if (uncertain) {
      if (row.lossSeconds) row.lossSeconds = null;
      continue;
    }
    if (
      !compared ||
      compared.withheld ||
      (compared.advice && !recorded(compared.reading))
    ) {
      reject();
      continue;
    }
    if (!compared.advice) continue;
    // Keep the existing omission of standalone OLL advice on a one-look solve.
    if (finish && part === split.parts.at(-1)) withheld = true;
    else suggest(compared.advice);
  }
  return {
    kind: "review",
    steps,
    pseudo,
    ...(withheld ? { withheld: true } : {}),
  };
}

/** One-time table and catalogue setup for live practice, on the worker. */
export async function prepareCoach() {
  solveXCross("", "D");
  await Promise.all([
    loadPairs(),
    loadBase("oll"),
    loadBase("pll"),
    loadBase("coll"),
    zbllBase(),
    loadBase("oh-oll"),
    loadBase("oh-pll"),
    loadBase("oh-oll-right"),
    loadBase("oh-pll-right"),
  ]);
}
