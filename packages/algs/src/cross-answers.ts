import {
  CROSS_MOVES,
  crossDistance,
  crossMove,
  crossStateOf,
} from "@cubehaus/cube/cross";
import {
  type FaceLetter,
  frontsFor,
  holdingFaces,
} from "@cubehaus/cube/holding";
import type { Style } from "./base";
import { executionFloor, type ScoreSet, scoreExecution } from "./execution";

/**
 * Cross answers by the way the cube is held (DESIGN.md section 14c, docs/algorithm-scoring.md
 * "The cross"). One answer is one set of turns of the cube's faces; the person can make it
 * with any of the four colours of the side in front, the cross colour at the bottom, and
 * the letters change with the front while the turns do not. Each answer is written for
 * the front it is quickest from, by the execution model, and the answers are ordered by
 * that time.
 *
 * `held` is the scramble written for `holding` (its letters are the faces as held), and
 * so are the moves given in; `fronts` are the holdings allowed (the same top), each
 * answer's own holding one of them.
 */
export type Fronted = {
  holding: string;
  moves: string[];
  /** The execution model's seconds, for the order; never shown. */
  seconds: number;
};

const FACES = "ULFRBD";
const OPPOSITE_OF = [5, 3, 4, 1, 2, 0];
const MOVE_FACE = CROSS_MOVES.map((move) => FACES.indexOf(move[0] as string));

/** The four holdings with `holding`'s top: its own first, then the others in turn. */
export function frontsOf(holding: string): string[] {
  const top = holding[0] as FaceLetter;
  const fronts = frontsFor(top);
  const at = fronts.indexOf(holding[1] as FaceLetter);
  return [0, 1, 2, 3].map((k) => `${top}${fronts[(at + k) % 4] as FaceLetter}`);
}

/** For each letter as held in `from`, the letter of the same face as held in `to`. */
const renamed = new Map<string, Record<string, string>>();
function letters(from: string, to: string): Record<string, string> {
  const key = `${from}>${to}`;
  const known = renamed.get(key);
  if (known) return known;
  const colour = holdingFaces(from);
  const back = holdingFaces(to);
  const letterOf = Object.fromEntries(
    (Object.keys(back) as FaceLetter[]).map((letter) => [back[letter], letter]),
  );
  const map = Object.fromEntries(
    (Object.keys(colour) as FaceLetter[]).map((letter) => [
      letter,
      letterOf[colour[letter]] as string,
    ]),
  );
  renamed.set(key, map);
  return map;
}

/** Turns written for `from`, written again for `to` (the same turns of the same faces). */
export function turnsFor(
  moves: readonly string[],
  from: string,
  to: string,
): string[] {
  if (from === to) return [...moves];
  const map = letters(from, to);
  return moves.map((move) => (map[move[0] as string] ?? "") + move.slice(1));
}

/** One hand turns a cross as it turns the pairs after it, so it is weighed as they are. */
const profileFor = (style: Style): ScoreSet =>
  style === "oh-left"
    ? "oh-oll"
    : style === "oh-right"
      ? "oh-oll-right"
      : "cross";

/** The time the model gives a cross's turns: no U turn before it, the first pair after it. */
export const crossSeconds = (
  moves: readonly string[],
  style: Style = "fast",
) =>
  moves.length === 0
    ? 0
    : scoreExecution(moves.join(" "), {
        set: profileFor(style),
        before: 0,
        after: 0,
      }).seconds;

/** The quickest front for one answer. */
export function bestFront(
  moves: readonly string[],
  holding: string,
  fronts: readonly string[],
  style: Style = "fast",
): Fronted {
  let best: Fronted | null = null;
  for (const front of fronts.length ? fronts : [holding]) {
    const written = turnsFor(moves, holding, front);
    const seconds = crossSeconds(written, style);
    if (!best || seconds < best.seconds - 1e-9)
      best = { holding: front, moves: written, seconds };
  }
  return best as Fronted;
}

/**
 * Every cross of `length` turns on the D face after `held`: never one face twice in a row,
 * of two opposite faces one after the other only one order (the other is the same turns),
 * and never through a solved cross on the way. `most` caps the count: past it, null.
 */
export function crossesOfLength(
  held: string,
  length: number,
  most: number,
): string[][] | null {
  const found: string[][] = [];
  const path: number[] = [];
  let over = false;
  const walk = (state: number, left: number, lastFace: number) => {
    for (let move = 0; move < CROSS_MOVES.length; move++) {
      const face = MOVE_FACE[move] as number;
      if (face === lastFace) continue;
      // Two opposite faces in a row are one set of turns: only the later face goes second.
      if (OPPOSITE_OF[face] === lastFace && face < lastFace) continue;
      const next = crossMove(state, move);
      const distance = crossDistance(next);
      if (left === 1) {
        if (distance !== 0) continue;
        if (found.length >= most) {
          over = true;
          return;
        }
        path.push(move);
        found.push(path.map((turn) => CROSS_MOVES[turn] as string));
        path.pop();
        continue;
      }
      // Too far to reach in the turns left, or solved on the way.
      if (distance >= left || distance === 0) continue;
      path.push(move);
      walk(next, left - 1, face);
      path.pop();
      if (over) return;
    }
  };
  const start = crossStateOf(held, "D");
  if (length === 0) return crossDistance(start) === 0 ? [[]] : [];
  walk(start, length, -1);
  return over ? null : found;
}

export type CrossAnswerOptions = {
  /** How many answers to give. */
  most?: number;
  /** Up to how many turns over the shortest: 1, and 2 when that many stay few. */
  extra?: 0 | 1 | 2;
  /** The answers two turns over the shortest past which that length is left out. */
  cap?: number;
  /** The hands the times are for. */
  style?: Style;
};

/**
 * The `most` quickest of `answers` (each turns written for `holding`), each from its
 * quickest front. Every answer has a floor for each front (`executionFloor`); they are
 * played out cheapest floor first, and the search stops once a floor is above the
 * `most`-th time found, as no answer under it can come in any more.
 */
function quickest(
  answers: readonly (readonly string[])[],
  holding: string,
  fronts: readonly string[],
  most: number,
  played: Map<string, number>,
  style: Style,
): Fronted[] {
  const ways = answers.flatMap((moves, answer) =>
    fronts.map((front) => {
      const written = turnsFor(moves, holding, front);
      return {
        answer,
        front,
        written,
        floor: executionFloor(written, profileFor(style)),
      };
    }),
  );
  ways.sort((a, b) => a.floor - b.floor);
  const best = new Map<number, Fronted>();
  let top: number[] = [];
  const order = (a: Fronted, b: Fronted) =>
    a.seconds - b.seconds ||
    a.moves.length - b.moves.length ||
    fronts.indexOf(a.holding) - fronts.indexOf(b.holding);
  for (const way of ways) {
    const last = top[most - 1];
    const bar =
      last === undefined
        ? Number.POSITIVE_INFINITY
        : (best.get(last) as Fronted).seconds;
    if (way.floor > bar) break;
    const key = way.written.join(" ");
    let seconds = played.get(key);
    if (seconds === undefined) {
      seconds = crossSeconds(way.written, style);
      played.set(key, seconds);
    }
    const now: Fronted = {
      holding: way.front,
      moves: way.written,
      seconds,
    };
    const had = best.get(way.answer);
    if (had && order(had, now) <= 0) continue;
    best.set(way.answer, now);
    top = [...top.filter((answer) => answer !== way.answer), way.answer]
      .sort((a, b) => order(best.get(a) as Fronted, best.get(b) as Fronted))
      .slice(0, most);
  }
  return top.map((answer) => best.get(answer) as Fronted);
}

/**
 * The cross answers to show: every cross up to one turn over the shortest (two when the
 * count of those stays under `cap`), each from its quickest front, quickest first. A
 * shortest answer is always among them.
 */
export function crossAnswers(
  held: string,
  holding: string,
  fronts: readonly string[],
  { most = 5, extra = 2, cap = 6000, style = "fast" }: CrossAnswerOptions = {},
): Fronted[] {
  const shortest = crossDistance(crossStateOf(held, "D"));
  if (shortest === 0) return [{ holding, moves: [], seconds: 0 }];
  const allowed = fronts.length ? fronts : [holding];
  const short = crossesOfLength(held, shortest, Number.POSITIVE_INFINITY) ?? [];
  const all: string[][] = [...short];
  for (let length = shortest + 1; length <= shortest + extra; length++) {
    const found = crossesOfLength(
      held,
      length,
      length === shortest + 1 ? Number.POSITIVE_INFINITY : cap,
    );
    // Too many to weigh on a phone: the longer answers are left out whole.
    if (!found) break;
    all.push(...found);
  }
  const played = new Map<string, number>();
  const shown = quickest(all, holding, allowed, most, played, style);
  if (!shown.some((answer) => answer.moves.length === shortest)) {
    const [first] = quickest(short, holding, allowed, 1, played, style);
    if (first) shown.splice(most - 1, 1, first);
  }
  return shown;
}
