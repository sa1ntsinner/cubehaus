import {
  classify,
  continuations,
  loadBase,
  loadPairs,
  offsetOptions,
  type Style,
} from "@cubehaus/algs/base";
import { crossAnswers, crossSeconds, frontsOf } from "@cubehaus/algs/cross";
import {
  executionId,
  layerStep,
  pictureAngle,
  stepSeconds,
} from "@cubehaus/algs/steps";
import {
  type CubeState,
  cubeState,
  type Face,
  parseReconstruction,
} from "@cubehaus/cube";
import {
  type FaceLetter,
  holdingFaces,
  holdingWithBottom,
  renameTurns,
} from "@cubehaus/cube/holding";
import { crossSolved, type Slot, slotsSolved } from "@cubehaus/cube/pieces";
import {
  bestLength,
  planOf,
  slotsByLength,
  worthIt,
} from "@cubehaus/cube/plan";
import type { AlgChoices } from "../train-state";
import { handSet } from "../trainers/route";
import { crossOrder } from "./cross-order";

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
  /** Saved trainer.algs picks. A failed read must not suggest a replacement. */
  choices?: AlgChoices | null;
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
  /** The pair after the first, as the base continues it. */
  next: (Way & { slot: Slot; setup: "solved" | "joined" | "easy" }) | null;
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
  /** Only the steps worth a word; none is a clean solve. */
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

const FACES: readonly Face[] = ["U", "L", "F", "R", "B", "D"];
/** The whole-cube turn that brings a face to the bottom. */
const TO_BOTTOM: Record<Face, string> = {
  D: "",
  U: "x2",
  F: "x'",
  B: "x",
  R: "z",
  L: "z'",
};
const isRotation = (move: string) => /^[xyz]/.test(move);
const turnsOf = (moves: readonly string[]) =>
  moves.filter((move) => !isRotation(move)).length;

/** The official scramble written for a holding: its letters the faces as held. */
export function heldFor(scramble: string, holding: string): string {
  const faces = holdingFaces(holding);
  const back = Object.fromEntries(
    (Object.keys(faces) as FaceLetter[]).map((held) => [faces[held], held]),
  ) as Record<FaceLetter, FaceLetter>;
  return renameTurns(scramble, back);
}

/** The cube recoloured by its centres: each sticker named by the face its colour is on. */
function relabel(state: CubeState): CubeState {
  const face = {} as Record<Face, Face>;
  for (const each of FACES) face[state[each][4] as Face] = each;
  return Object.fromEntries(
    FACES.map((each) => [each, state[each].map((colour) => face[colour])]),
  ) as CubeState;
}

/** Where a colour's centre stands after `alg`. */
function centreOf(alg: string, colour: Face): Face {
  const state = cubeState(3, alg);
  return FACES.find((face) => state[face][4] === colour) as Face;
}

/** The cube after `alg`, turned whole by `turn` and named as it is held then. */
const heldState = (alg: string, turn: string) =>
  relabel(cubeState(3, `${alg} ${turn}`.trim()));

const undoRotations = (moves: readonly string[]) =>
  moves
    .filter(isRotation)
    .reverse()
    .map((move) =>
      move.endsWith("2")
        ? move
        : move.endsWith("'")
          ? move.slice(0, -1)
          : `${move}'`,
    );

export type Part = {
  step: StepKind;
  /** Moves `from` up to `to` (the last left out) of the reconstruction. */
  from: number;
  to: number;
  /** The slots this step solved, named as held at its start; for a pair or an xcross. */
  slots: Slot[];
  /** The cube at the step's start, cross at the bottom, named as held then. */
  start: CubeState;
  /** The whole-cube turns before the step's own moves, kept in its start. */
  lead: number;
};
export type Split = {
  colour: FaceLetter;
  parts: Part[];
  moves: string[];
};

/** A first cross found later than this many turns is no real one (a mistyped move). */
const LATEST_CROSS = 16;

/**
 * The reconstruction cut by what the cube shows: the first cross (an xcross with the
 * pairs it brought), each pair or pairs solved together, OLL, PLL. Null for a solve the
 * cube does not read as CFOP (no cross early, or not solved by the end).
 */
export function splitSolve(scramble: string, solution: string): Split | null {
  const recon = parseReconstruction(solution, 3);
  const moves = recon.steps.map((step) => step.move);
  const prefix = (to: number) =>
    `${scramble} ${moves.slice(0, to).join(" ")}`.trim();
  let colour: Face | null = null;
  let crossAt = -1;
  for (let at = 0; at <= moves.length && colour === null; at++) {
    if (turnsOf(moves.slice(0, at)) > LATEST_CROSS) return null;
    const alg = prefix(at);
    const raw = cubeState(3, alg);
    // Two crosses at once (never in a real solve): the one with more pairs.
    const best = FACES.map((face) => heldState(alg, TO_BOTTOM[face]))
      .map((held, index) => ({
        own: raw[FACES[index] as Face][4] as Face,
        cross: crossSolved(held),
        pairs: slotsSolved(held).length,
      }))
      .filter((each) => each.cross)
      .sort((a, b) => b.pairs - a.pairs)[0];
    if (!best) continue;
    colour = best.own;
    crossAt = at;
  }
  if (colour === null) return null;
  const own = colour;
  /** The step from `from` to `to`, its start named as held after its leading rotations. */
  const part = (step: StepKind, from: number, to: number): Part => {
    let lead = from;
    while (lead < to && isRotation(moves[lead] as string)) lead++;
    const startAlg = prefix(lead);
    const turn = TO_BOTTOM[centreOf(startAlg, own)];
    const start = heldState(startAlg, turn);
    const end = relabel(
      cubeState(
        3,
        [prefix(to), ...undoRotations(moves.slice(lead, to)), turn]
          .join(" ")
          .trim(),
      ),
    );
    const before = slotsSolved(start);
    const slots =
      step === "pair" || step === "cross" || step === "xcross"
        ? slotsSolved(end).filter((slot) => !before.includes(slot))
        : [];
    return { step, from, to, slots, start, lead: lead - from };
  };
  const count = (at: number) => {
    const alg = prefix(at);
    const held = heldState(alg, TO_BOTTOM[centreOf(alg, own)]);
    return {
      cross: crossSolved(held),
      pairs: crossSolved(held) ? slotsSolved(held).length : -1,
      top: held.U.every((sticker) => sticker === "U"),
      solved: FACES.every((face) =>
        held[face].every((sticker) => sticker === face),
      ),
    };
  };
  const first = count(crossAt);
  const parts: Part[] = [
    part(first.pairs > 0 ? "xcross" : "cross", 0, crossAt),
  ];
  let pairs = first.pairs;
  let from = crossAt;
  let at = crossAt;
  while (pairs < 4 && at < moves.length) {
    at++;
    const now = count(at);
    if (now.pairs > pairs) {
      parts.push(part("pair", from, at));
      pairs = now.pairs;
      from = at;
    }
  }
  if (pairs < 4) return null;
  // The last layer: where the top first stands one colour, and where all is solved.
  let top = -1;
  let solved = -1;
  for (let next = from; next <= moves.length && solved < 0; next++) {
    const now = count(next);
    if (top < 0 && now.top) top = next;
    if (now.solved) solved = next;
  }
  if (solved < 0) return null;
  if (top > from && top < solved) {
    parts.push(part("oll", from, top));
    parts.push(part("pll", top, solved));
  } else if (top === from && solved > from)
    parts.push(part("pll", from, solved));
  // Oriented and permuted on one stretch (one look, or two written as one): not cut.
  return { colour: own, parts, moves };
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

/** The best cross (and xcross) for a colour, from the official scramble. */
function crossFor(scramble: string, holding: string, colour: FaceLetter) {
  const held = holdingWithBottom(holding, colour);
  const written = heldFor(scramble, held);
  const best = crossAnswers(written, held, frontsOf(held), { most: 1 })[0];
  if (!best) return null;
  const plan = planOf(written);
  const slot = slotsByLength(plan)[0] as Slot;
  return {
    cross: {
      colour,
      front: best.holding[1] as FaceLetter,
      ...way(best.moves.join(" "), best.seconds),
      holding: best.holding,
    },
    xcross: worthIt(plan)
      ? {
          colour,
          front: held[1] as FaceLetter,
          holding: held,
          slot,
          crossTurns: plan.cross.length,
          ...way(
            plan.slots[slot].join(" "),
            crossSeconds(plan.slots[slot] as string[]),
          ),
          length: bestLength(plan),
        }
      : null,
  };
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
      ? { setup, next: then.next as Slot, rank: SETUP_ORDER[setup] }
      : null;
  };
  const a = leaves(best.slot);
  const b = leaves(rival.slot);
  const rank = (each: typeof a) => each?.rank ?? 3;
  if (rank(a) === rank(b)) return { pick: best };
  const [pick, other, won] =
    rank(a) < rank(b) ? [best, rival, a] : [rival, best, b];
  if (!won) return { pick: best };
  return {
    pick,
    tie: { other: other.slot, why: won.setup, next: won.next },
  };
}

/** The start planned from the scramble alone. */
export async function planSolve(request: AdviceRequest): Promise<Plan> {
  const style = request.style ?? "fast";
  const found = request.colours
    .map((colour) => crossFor(request.scramble, request.holding, colour))
    .filter((each) => each !== null);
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
    ? tieOf(pairs, state, fastest, rival)
    : { pick: undefined, tie: undefined };
  // The pair after: as the base continues the first, else its best once the first is in.
  const then = best ? continuations(pairs, state, best.slot)[0] : undefined;
  const later =
    best && !then
      ? pairs.rankPairs(pairs.after(state, best), style)[0]
      : undefined;
  return {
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
            setup: "easy",
            ...way(later.moves, later.reasons.seconds),
          }
        : null,
  };
}

/** Both limits apply before the display rounds the times. */
export const worthAlternative = (star: number, other: number) =>
  star - other >= Math.max(WORTH_SECONDS, star * 0.1) - 1e-9;

/** Compare the exact choice (even a retired or pasted writing), else the star. */
async function lastLayer(
  step: "oll" | "pll",
  mine: readonly string[],
  style: Style,
  choices: AlgChoices | null = {},
): Promise<StepAdvice | null> {
  if (!choices) return null;
  const set = handSet(
    step,
    style === "oh-left" || style === "oh-right" ? style : "two",
  );
  // A turn of the top after PLL is the AUF every way has: left out of both.
  const own = [...mine];
  if (step === "pll")
    while (own.length && /^U/.test(own[own.length - 1] as string)) own.pop();
  const words = own.join(" ");
  if (!words) return null;
  const [id] = await classify(set, words).catch(() => [] as string[]);
  if (!id) return null;
  const entry = (await loadBase(set)).byId(id);
  if (!entry) return null;
  const pick = choices[`${set}/${id}`];
  const moves = pick ?? entry.preferred;
  const played = executionId(words);
  const star = executionId(entry.preferred);
  if (played === star) return null;

  // A list of ranked families can omit the exact grip the person chose.
  const variants = entry.families.flatMap((f) => f.variants);
  const known = variants.find((v) => v.moves === moves);
  const angle = known?.auf ?? (await pictureAngle(set, entry, moves));
  if (angle < 0 || (pick !== undefined && played === executionId(pick)))
    return null;
  const from = await pictureAngle(set, entry, words);
  if (from < 0) return null;
  const at = (alg: string, auf: number) => {
    const option = layerStep(set, alg, auf, from);
    return way(option.moves, option.seconds);
  };
  const better = at(moves, angle);
  const executed = way(words, stepSeconds(words, set).seconds);
  if (!worth(executed, better)) return null;
  const result: StepAdvice = { step, mine: executed, better };
  if (pick !== undefined || !known) return result;

  const quick = variants
    .filter((v) => !v.retired)
    .sort((a, b) => a.seconds - b.seconds)[0];
  // The list's gap must still hold after the setup for this solve.
  if (!quick || !worthAlternative(known.seconds, quick.seconds)) return result;
  const other = executionId(quick.moves);
  if (other === played || other === star) return result;
  const alternative = at(quick.moves, quick.auf);
  if (worthAlternative(better.seconds, alternative.seconds))
    result.alternative = alternative;
  return result;
}

/** The steps of a typed solve beside the base's, kept where the base's saves. */
export async function reviewSolve(
  request: AdviceRequest,
  split: Split,
): Promise<Review> {
  const style = request.style ?? "fast";
  const pairs = await loadPairs();
  const steps: StepAdvice[] = [];
  let pseudo: Review["pseudo"] = null;
  let number = 0;
  for (const part of split.parts) {
    const own = split.moves.slice(part.from + part.lead, part.to);
    const words = own.join(" ");
    if (part.step === "cross" || part.step === "xcross") {
      const planned = crossFor(request.scramble, request.holding, split.colour);
      if (!planned) continue;
      const mine = way(words, crossSeconds(own.filter((m) => !isRotation(m))));
      number += part.slots.length;
      if (part.step === "cross") {
        const { holding: _, colour: __, front, ...better } = planned.cross;
        if (worth(mine, better))
          steps.push({ step: "cross", mine, better, front });
        else if (
          planned.xcross &&
          planned.xcross.turns <= mine.turns + XCROSS_OVER_MINE
        )
          // The cross was fine; an xcross was there for at most a turn more than the
          // person's own cross (more is no chance missed, and no solve could be clean).
          steps.push({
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
          steps.push({
            step: "xcross",
            mine,
            better,
            slot: planned.xcross.slot,
            front: planned.xcross.front,
          });
      }
      continue;
    }
    if (part.step === "pair") {
      const first = number + 1;
      number += part.slots.length;
      // Two pairs at once are the person's own trick: nothing to set beside it.
      if (part.slots.length !== 1) continue;
      const slot = part.slots[0] as Slot;
      const best = pairs.options(slot, part.start, undefined, style)[0];
      if (!best) continue;
      const mine = way(words, stepSeconds(words, "f2l", style).seconds);
      const better = way(best.moves, best.reasons.seconds);
      if (worth(mine, better))
        steps.push({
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
      if (!pseudo) {
        const offset = offsetOptions(pairs, part.start).find(
          (option) => option.savedSeconds >= WORTH_SECONDS,
        );
        if (offset)
          pseudo = { number: first, ...way(offset.moves, offset.seconds) };
      }
      continue;
    }
    const compared = await lastLayer(part.step, own, style, request.choices);
    if (compared) steps.push(compared);
  }
  return { kind: "review", steps, pseudo };
}

export async function adviseSolve(request: AdviceRequest): Promise<Advice> {
  const solution = request.solution?.trim() ?? "";
  if (!solution) return planSolve(request);
  const split = splitSolve(request.scramble, solution);
  if (!split) return { kind: "none" };
  return reviewSolve(request, split);
}
