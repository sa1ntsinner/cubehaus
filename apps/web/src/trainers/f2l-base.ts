import {
  continuations,
  type loadPairs,
  offsetOptions,
  type Style,
} from "@cubehaus/algs/base";
import { type CubeState, cubeState } from "@cubehaus/cube";
import {
  crossSolved,
  SLOTS,
  type Slot,
  slotsSolved,
} from "@cubehaus/cube/pieces";
import { plainMoves } from "../learn/algs";
import { addUp } from "../learn/case-moves";

/**
 * The F2L trainer's glue to the algorithm base (`@cubehaus/algs/base`, docs/algorithm-base.md):
 * real positions with the cross solved and some pairs open, the base's answers for them,
 * and how a person's choice compares. No React here.
 */
export type Pairs = Awaited<ReturnType<typeof loadPairs>>;
export type Option = ReturnType<Pairs["rankPairs"]>[number];
/** The hand styles the trainer offers: both hands, or one hand, left or right. */
export type Hand = "fast" | "oh-left" | "oh-right";
export const HANDS: readonly Hand[] = ["fast", "oh-left", "oh-right"];
export const isHand = (value: string): value is Hand =>
  (HANDS as readonly string[]).includes(value);
export const styleOf = (hand: Hand): Style => hand;

export const isSlot = (value: string): value is Slot =>
  (SLOTS as readonly string[]).includes(value);
/** The slots in the order a person reads them on the cube: front first, right first. */
export const SLOT_ORDER: readonly Slot[] = ["FR", "FL", "BR", "BL"];

/**
 * Moves that take a slot's pair out to the top layer and put the cross back: four per
 * slot (either side's face, either U direction), so a run of them mixes the open pairs
 * and the top layer the way a solve does.
 */
const TRIGGERS: Record<Slot, readonly string[]> = {
  FR: ["R U R'", "R U' R'", "F' U F", "F' U' F"],
  FL: ["L' U L", "L' U' L", "F U F'", "F U' F'"],
  BR: ["R' U R", "R' U' R", "B U B'", "B U' B'"],
  BL: ["L U L'", "L U' L'", "B' U B", "B' U' B"],
};
const U_TURNS = ["", "U", "U2", "U'"] as const;

const pick = <T>(list: readonly T[], random: () => number): T =>
  list[Math.floor(random() * list.length) % list.length] as T;

/** The moves reversed: what undoes them. */
export function inverse(moves: string): string {
  return moves
    .split(" ")
    .filter(Boolean)
    .reverse()
    .map((move) =>
      move.endsWith("2")
        ? move
        : move.endsWith("'")
          ? move.slice(0, -1)
          : `${move}'`,
    )
    .join(" ");
}

export type Position = {
  /** Moves from a solved cube, as the cube is held: white cross on D, green in front. */
  setup: string;
  state: CubeState;
  /** The slots left to solve. */
  open: readonly Slot[];
};

/**
 * A position after the cross with `count` pairs left: from a solved cube, a run of
 * slot triggers and top turns on those slots only, so their pieces mix among themselves
 * and the top layer as in a solve, and every other slot stays done. `among` limits which
 * slots may be open (the trainer's slot filter); with fewer than `count` there, the rest
 * come from the others.
 */
export function openPosition(
  count: number,
  random: () => number,
  among: readonly Slot[] = SLOTS,
): Position {
  const wanted = Math.max(1, Math.min(4, count));
  for (let tries = 0; tries < 50; tries++) {
    const first = shuffle([...among], random);
    const rest = shuffle(
      SLOTS.filter((slot) => !first.includes(slot)),
      random,
    );
    const open = [...first, ...rest].slice(0, wanted);
    const moves: string[] = [];
    for (let step = 0; step < 4 + 3 * wanted; step++) {
      moves.push(pick(U_TURNS, random));
      moves.push(pick(TRIGGERS[pick(open, random)], random));
    }
    moves.push(pick(U_TURNS, random));
    const setup = addUp(moves.join(" ").split(" ").filter(Boolean)).join(" ");
    const state = cubeState(3, setup);
    const done = slotsSolved(state);
    if (crossSolved(state) && open.every((slot) => !done.includes(slot)))
      return { setup, state, open: SLOTS.filter((s) => !done.includes(s)) };
  }
  // Every try left a pair solved by chance: one trigger per slot always opens it.
  const setup = wantedSlots(wanted, among)
    .map((slot) => TRIGGERS[slot][0])
    .join(" ");
  const state = cubeState(3, setup);
  const done = slotsSolved(state);
  return { setup, state, open: SLOTS.filter((s) => !done.includes(s)) };
}
const wantedSlots = (count: number, among: readonly Slot[]) =>
  [...among, ...SLOTS.filter((slot) => !among.includes(slot))].slice(0, count);

function shuffle<T>(list: T[], random: () => number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1)) % (i + 1);
    [list[i], list[j]] = [list[j] as T, list[i] as T];
  }
  return list;
}

/**
 * One case of a slot, as the trainer shows it: the slots in `free` opened first (their
 * pairs out in the top layer, as a solve leaves them), then the target pair set up by
 * undoing the case's own insertion, so the target is exactly that case and the others
 * stay done.
 */
export function casePosition(
  slot: Slot,
  insertion: string,
  free: readonly Slot[],
  random: () => number,
): Position {
  const opening = free
    .map((each) => `${pick(U_TURNS, random)} ${pick(TRIGGERS[each], random)}`)
    .join(" ");
  // Two turns of one side in a row are written as the one they are.
  const setup = addUp(
    [opening, inverse(insertion)].join(" ").split(" ").filter(Boolean),
  ).join(" ");
  const state = cubeState(3, setup);
  const done = slotsSolved(state);
  return {
    setup,
    state,
    open: SLOTS.filter((s) => !done.includes(s) || s === slot),
  };
}

export type Verdict = "best" | "near" | "worse";
/** Within this many estimated seconds of the best counts as near it. */
export const NEAR_SECONDS = 0.3;

/**
 * A way as this person reads it: one who still learns has met neither `y` nor `d`, and is
 * told once how to hold the cube, so neither a set-up nor a way turns it in the hands.
 */
export const waySaid = (moves: string, plain: boolean) =>
  plain && moves ? plainMoves(moves) : moves;

/** How a pick compares with the base's order: the best, near it, or worse. */
export function verdictOf(
  ranking: readonly Option[],
  picked: Slot,
): { verdict: Verdict; lost: number } {
  const best = ranking[0];
  const mine = ranking.find((option) => option.slot === picked);
  if (!best || !mine)
    return { verdict: "worse", lost: Number.POSITIVE_INFINITY };
  const lost = Math.max(0, mine.cost - best.cost);
  return {
    verdict: lost === 0 ? "best" : comparable(lost) ? "near" : "worse",
    lost,
  };
}

/**
 * What a first pair sets up next, if anything. Its slot's best route may begin with other
 * moves than the ones shown, and then says nothing of the cube they leave.
 */
export function nextAfter(
  pairs: Pairs,
  state: CubeState,
  first: Pick<Option, "slot" | "moves">,
) {
  return (
    continuations(pairs, state, first.slot).find(
      (route) => route.moves === first.moves,
    ) ?? null
  );
}

/** The plain answer (no slot borrowed) and the best with the free slots. */
export function freeAnswer(
  pairs: Pairs,
  state: CubeState,
  slot: Slot,
  free: readonly Slot[],
  style: Style,
) {
  const best = pairs.options(slot, state, free, style)[0] ?? null;
  const plain = pairs.options(slot, state, [], style)[0] ?? null;
  return {
    best,
    plain,
    saved: best && plain ? Math.max(0, plain.cost - best.cost) : 0,
    movesSaved: best && plain ? plain.reasons.stm - best.reasons.stm : 0,
  };
}

/** A keyhole (a D turn through an open slot) that beats the plain insertion. */
export function keyholeWin(
  pairs: Pairs,
  state: CubeState,
  slot: Slot,
  free: readonly Slot[],
  style: Style,
) {
  const plain = pairs.options(slot, state, [], style)[0] ?? null;
  const keyhole =
    pairs
      .options(slot, state, free, style)
      .find((option) => option.moves.includes("D")) ?? null;
  if (!plain || !keyhole) return null;
  return { plain, keyhole, saved: plain.cost - keyhole.cost };
}

/** A pseudo pair through a D offset that beats finishing both slots plainly. */
export function pseudoWin(pairs: Pairs, state: CubeState) {
  return offsetOptions(pairs, state).find((o) => o.savedSeconds > 0) ?? null;
}

/** Seconds as the trainer writes them, rounded as gapText rounds (toFixed puts 0.705 at 0.70, Math.round at 0.71). */
export const secondsText = (value: number, digits = 1) =>
  (Math.round(value * 10 ** digits) / 10 ** digits).toFixed(digits);
// These are model estimates, not measured splits.
export const ESTIMATE_DIGITS = 1;
export const comparable = (gap: number) => Math.abs(gap) <= NEAR_SECONDS + 1e-9;
/** What a pick lost, as its answer says it: the last twenty are the mean of these. */
export const lostShown = (
  ranking: readonly Option[],
  picked: Slot | "late",
): number => {
  const mine = ranking.find((option) => option.slot === picked);
  const best = ranking[0];
  return mine && best
    ? Math.max(0, Number(gapText(mine.cost, best.cost, ESTIMATE_DIGITS)))
    : 0;
};
/** A difference as the shown figures make it: each rounded first, then subtracted. */
export function gapText(slow: number, fast: number, digits: number) {
  const scale = 10 ** digits;
  return (
    (Math.round(slow * scale) - Math.round(fast * scale)) /
    scale
  ).toFixed(digits);
}
