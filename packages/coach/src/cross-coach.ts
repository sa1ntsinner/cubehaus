import { loadPairs } from "@cubehaus/algs/base";
import {
  bestFront,
  crossAnswers,
  crossSeconds,
  type Fronted,
  frontsOf,
  turnsFor,
} from "@cubehaus/algs/cross";
import {
  type CubeState,
  cubeState,
  type Face,
  solveXCross,
} from "@cubehaus/cube";
import { holdingWithBottom } from "@cubehaus/cube/holding";
import {
  byCentres,
  crossSolved,
  findPiece,
  SLOTS,
  type Slot,
  slotsSolved,
} from "@cubehaus/cube/pieces";
import type { Finding } from "./findings";
import {
  inOrder,
  join,
  outerTurns,
  putDown,
  rotateTo,
  seenTurns,
} from "./grip";
import { checkedMoves } from "./reconstruction";
import type { AdviceRequest, Way } from "./solve-advice";

export type CrossContext = Pick<
  AdviceRequest,
  "scramble" | "colours" | "holding" | "style"
>;
export type ActualCross =
  /** `seen` for turns a smart cube reported: how it was held is then not known. */
  | { colour?: Face; moves: string; seen?: boolean }
  | { colour: Face; moveCount: number };
export type PlannedCross = { colour: Face; moves?: string };
export type CrossRoute = Way & {
  colour: Face;
  kind: "cross" | "xcross";
  slots: Slot[];
  first: (Way & { slot: Slot; caseId: string }) | null;
};
type CountOnly = {
  colour: Face;
  turns: number;
  moves: null;
  seconds: null;
  first: null;
  slots: null;
};
export type CrossEvidence = {
  kind: "cross-choice";
  actual: CrossRoute | CountOnly;
  better: CrossRoute;
  lossMoves: number;
};
export type CrossReport = {
  actual: CrossRoute | CountOnly;
  same: CrossRoute;
  best: CrossRoute;
  xcross: CrossRoute | null;
  finding: Finding<CrossEvidence>;
};

// Inspection is a visibility estimate. Count outer turns with the chosen
// cross on D. An X also needs both pieces above D *before* any turn.
// Every plain cross is short enough to count as seen.
export const INSPECTION_VISIBILITY = { xcross: 9 } as const;
/** What another cross must save, first pair included, to be named after an inspection.
 * Less is within what the time model can tell apart. */
export const INSPECTION_GAIN_SECONDS = 0.3;
export type InspectionCheck = {
  followed: boolean | null;
  betterInSight: boolean;
  better: CrossRoute | null;
};

type Cost = Pick<Way, "turns" | "seconds">;
const byTime = (a: Cost, b: Cost) => a.seconds - b.seconds || a.turns - b.turns;
const count = (moves: string) =>
  moves.split(" ").filter((t) => t && !/^[xyz]/.test(t)).length;
const sides: Face[] = ["U", "D", "R", "L", "F", "B"];
function hasCross(cube: CubeState, colour: Face) {
  return crossSolved(byCentres(cubeState(3, putDown(cube, colour), cube)));
}

/** An X-cross this many turns over the shortest cross is still weighed against it. */
const X_EXTRA = 2;

/**
 * What of one colour the coach can name, `word` being the scramble as held: the shortest
 * crosses from a front of `crossFronts`, the X-crosses from one of `fronts`.
 */
export function crossRoutes(
  {
    word,
    held,
    fronts,
    crossFronts = fronts,
  }: { word: string; held: string; fronts: string[]; crossFronts?: string[] },
  most: number,
  style?: AdviceRequest["style"],
) {
  const crosses = crossAnswers(word, held, crossFronts, {
    ...{ most, extra: 0 },
    ...(style ? { style } : {}),
  });
  const shortest = crosses[0]?.moves.length ?? 0;
  const before = cubeState(3, word);
  const xcrosses = SLOTS.flatMap((name, slot) => {
    const x = solveXCross(word, "D", {
      maxDepth: Math.max(shortest + X_EXTRA, INSPECTION_VISIBILITY.xcross),
      slot,
    });
    if (!x) return [];
    return {
      answer: bestFront(x.moves, held, fronts, style),
      /** Weighed after a solve. */
      near: x.moves.length <= shortest + X_EXTRA,
      /** Seen in inspection: short, with both pieces of the pair above the cross. */
      seen:
        x.moves.length <= INSPECTION_VISIBILITY.xcross &&
        [name, `D${name}`].every(
          (piece) => !findPiece(before, piece).name.includes("D"),
        ),
    };
  }).sort(
    (a, b) =>
      a.answer.seconds - b.answer.seconds ||
      a.answer.moves.length - b.answer.moves.length,
  );
  return { crosses, xcrosses };
}

async function search(context: CrossContext) {
  const { holding, style } = context;
  const tokens = checkedMoves(context.scramble);
  const start = cubeState(3, tokens.join(" "));
  const outer = outerTurns(tokens);
  const pairs = await loadPairs();
  const allowed = [...new Set(context.colours)];

  function describe(
    colour: Face,
    moves: string,
    kind: CrossRoute["kind"],
    seconds: number,
    front?: string,
  ): CrossRoute {
    const cube = cubeState(3, moves, start);
    const rotation = front ? rotateTo(cube, front) : putDown(cube, colour);
    const held = byCentres(cubeState(3, rotation, cube));
    if (!crossSolved(held)) throw new RangeError("Incomplete cross");
    const best = pairs.rankPairs(held, style)[0];
    const first = best
      ? {
          slot: best.slot,
          caseId: best.caseId,
          seconds: best.reasons.seconds,
          moves: join(rotation, best.moves),
          turns: count(best.moves),
        }
      : null;
    return {
      colour,
      kind,
      moves,
      seconds,
      turns: count(moves),
      slots: slotsSolved(held),
      first,
    };
  }

  function actual(input: ActualCross): CrossRoute | CountOnly {
    if ("moveCount" in input) {
      if (!Number.isSafeInteger(input.moveCount) || input.moveCount < 0)
        throw new RangeError("Invalid move count");
      return {
        colour: input.colour,
        turns: input.moveCount,
        moves: null,
        seconds: null,
        first: null,
        slots: null,
      };
    }
    return played(input.moves, input.colour, input.seen);
  }

  function played(word: string, requested?: Face, seen = false): CrossRoute {
    const turns = checkedMoves(word);
    const moves = turns.join(" ");
    const cube = cubeState(3, moves, start);
    const colour =
      requested ??
      [cube.D[4] as Face, ...allowed, ...sides].find((c) => hasCross(cube, c));
    if (!colour) throw new RangeError("Incomplete cross");
    const own = turns.filter((t) => !/^[xyz]/.test(t));
    let route: CrossRoute;
    if (cube.D[4] === colour && !seen)
      route = describe(colour, moves, "cross", crossSeconds(own, style));
    else {
      // No grip was written that has this cross at the bottom, where it is made. Weigh
      // it from the front it is quickest from, as the answers beside it are.
      const { held, fronts } = heldFor(colour);
      const { holding, seconds } = bestFront(
        turnsFor(seenTurns(turns), "UF", held),
        held,
        fronts,
        style,
      );
      route = describe(colour, moves, "cross", seconds, holding);
    }
    if (route.slots.length) route.kind = "xcross";
    return route;
  }

  const routes = new Map<Face, ReturnType<typeof crossRoutes>>();
  function routesOf(colour: Face) {
    let known = routes.get(colour);
    if (!known) {
      known = crossRoutes(heldFor(colour), 1, style);
      routes.set(colour, known);
    }
    return known;
  }
  const shortest = new Map<Face, CrossRoute>();
  const heldFor = (colour: Face) => {
    const held = holdingWithBottom(holding, colour);
    return {
      held,
      word: turnsFor(outer, "UF", held).join(" "),
      fronts: frontsOf(held),
    };
  };
  function route(colour: Face, kind: CrossRoute["kind"], answer: Fronted) {
    const moves = join(rotateTo(start, answer.holding), answer.moves.join(" "));
    return describe(colour, moves, kind, answer.seconds);
  }
  function same(colour: Face) {
    const cached = shortest.get(colour);
    if (cached) return cached;
    const [best] = routesOf(colour).crosses;
    if (!best) throw new RangeError("No cross");
    const result = route(colour, "cross", best);
    shortest.set(colour, result);
    return result;
  }

  function bestX(inspection: boolean) {
    const [best] = allowed
      .flatMap((colour) =>
        routesOf(colour)
          .xcrosses.filter((x) => (inspection ? x.seen : x.near))
          .map(({ answer }) => ({ colour, answer })),
      )
      .sort(
        (a, b) =>
          a.answer.seconds - b.answer.seconds ||
          a.answer.moves.length - b.answer.moves.length,
      );
    return best ? route(best.colour, "xcross", best.answer) : null;
  }
  const crosses = allowed
    .map(same)
    .sort((a, b) => a.turns - b.turns || byTime(a, b));
  const best = crosses[0];
  if (!best) throw new RangeError("No allowed colours");
  return { actual, played, same, bestX, crosses, best };
}

// Compare like progress. An X has already paid for the first pair, but
// its *next* unsolved case still belongs in the report.
function pairCost(route: CrossRoute) {
  return route.slots.length ? null : route.first;
}
function throughPair(route: CrossRoute) {
  const pair = pairCost(route);
  return {
    seconds: route.seconds + (pair?.seconds ?? 0),
    turns: route.turns + (pair?.turns ?? 0),
  };
}

/** One turn over the shortest is no mistake, unless it leaves a worse first pair. */
const wasteful = (route: CrossRoute | CountOnly, best: CrossRoute) =>
  route.turns > best.turns + 1 ||
  (route.moves !== null &&
    (pairCost(route)?.seconds ?? 0) > (pairCost(best)?.seconds ?? 0));

export async function coachCross(
  context: CrossContext,
  input: ActualCross,
): Promise<CrossReport> {
  const searcher = await search(context);
  const actual = searcher.actual(input);
  const same = searcher.same(actual.colour);
  const { best } = searcher;
  const xcross = searcher.bestX(false);
  const better =
    actual.moves !== null &&
    xcross &&
    byTime(throughPair(xcross), throughPair(best)) < 0
      ? xcross
      : best;
  let lossMoves = 0,
    lossSeconds = 0;
  if (!wasteful(actual, best)) {
    // Nothing to say of a cross as good as the best.
  } else if (actual.moves === null) {
    // No observed word or pair. Price only avoidable turns using the
    // same-colour model rate, falling back to one R if the cross is free.
    lossMoves = actual.turns - best.turns;
    lossSeconds =
      lossMoves *
      (same.turns
        ? same.seconds / same.turns
        : crossSeconds(["R"], context.style));
  } else {
    const mine = throughPair(actual);
    const target = throughPair(better);
    lossSeconds = Math.max(0, mine.seconds - target.seconds);
    lossMoves = Math.max(0, mine.turns - target.turns);
  }
  const finding: Finding<CrossEvidence> = {
    step: "cross",
    evidence: { kind: "cross-choice", actual, better, lossMoves },
    lossSeconds,
    confidence: actual.moves === null ? 0.35 : 0.7,
    exercise: `#/trainers/${better.kind}/practice`,
  };
  return { actual, same, best, xcross, finding };
}

function followedPlan(
  plan: PlannedCross,
  planned: CrossRoute,
  actual: CrossReport["actual"],
) {
  if (plan.colour !== actual.colour) return false;
  if (plan.moves === undefined) return true;
  if (actual.moves === null)
    return planned.turns === actual.turns ? null : false;
  const physical = (moves: string) =>
    inOrder(seenTurns(checkedMoves(moves))).join(" ");
  return physical(planned.moves) === physical(actual.moves);
}

export async function checkInspection(
  context: CrossContext,
  plan: PlannedCross,
  input: ActualCross,
): Promise<InspectionCheck> {
  const searcher = await search(context);
  const actual = searcher.actual(input);
  const planned =
    plan.moves === undefined
      ? searcher.same(plan.colour)
      : searcher.played(plan.moves, plan.colour);
  const followed = followedPlan(plan, planned, actual);
  // The cross coach has nothing against this plan, so neither has this check.
  if (!wasteful(planned, searcher.best))
    return { followed, betterInSight: false, better: null };
  const x = searcher.bestX(true);
  const options = x ? [...searcher.crosses, x] : searcher.crosses;
  const baseline = throughPair(planned);
  const better =
    options
      .filter(
        (c) =>
          throughPair(c).seconds <= baseline.seconds - INSPECTION_GAIN_SECONDS,
      )
      .sort((a, b) => byTime(throughPair(a), throughPair(b)))[0] ?? null;
  return { followed, betterInSight: !!better, better };
}
