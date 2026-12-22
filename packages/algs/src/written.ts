import { mirrorAlg } from "@cubehaus/scramble/f2l-state";
import lists from "./candidates/f2l-lists.json";
import survey from "./candidates/survey.json";
import { closeFrame } from "./family";
import { joins, layer, power, turn } from "./joins";
import { pairSets } from "./pair-state";
import { publisher } from "./publisher";
import { yFoldOf } from "./start";

/**
 * Whether a writing reads as one a person would write. What people write is what the
 * published lists print, so the rules for a pair are read from them: of the exact
 * writings two or more publishers print, none changes the grip twice on the way and
 * few use a slice or the back. Build time only: it reads the candidate lists.
 */

// The way each wide turn or slice carries the cube, as a rotation.
const CARRIES: Record<string, readonly [axis: string, sign: 1 | -1]> = {
  r: ["x", 1],
  l: ["x", -1],
  M: ["x", -1],
  u: ["y", 1],
  d: ["y", -1],
  E: ["y", -1],
  f: ["z", 1],
  b: ["z", -1],
  S: ["z", 1],
};
/** A wide turn beside the rotation that takes the cube straight back: `r x'` is `L`.
 * The rotations a writing ends in only restore the hold and are left out. */
export function cancelsGrip(moves: string): boolean {
  const tokens = moves.replace(/( [xyz][2']?)+$/, "").split(" ");
  const undoes = (wide: string, rotation: string) => {
    const carried = CARRIES[layer(wide)];
    return (
      !!carried &&
      carried[0] === layer(rotation) &&
      (carried[1] * power(wide) + power(rotation) + 4) % 4 === 0
    );
  };
  return tokens.some((t, i) => {
    const last = tokens[i - 1];
    return !!last && (undoes(last, t) || undoes(t, last));
  });
}

/**
 * The turns the hands make in a pair, whichever slot it is for. The opening grip and top
 * turn and the closing ones are left out, `d` is `U y'`, the left hand's mirror is the
 * same writing, and so is one without the front or the back held from behind.
 */
export function handTurns(moves: string): string[] {
  const out: string[] = [];
  const tokens = moves.replace(/\bd([2']?)/g, (_, p) =>
    p === "2" ? "U2 y2" : p ? "U' y" : "U y'",
  );
  let u = 0;
  let y = 0;
  let started = false;
  const flush = () => {
    if (started) out.push(...[turn("U", u), turn("y", y)].filter(Boolean));
    u = 0;
    y = 0;
  };
  for (const t of tokens.split(" ")) {
    if (layer(t) === "U") u += power(t);
    else if (layer(t) === "y") y += power(t);
    else {
      flush();
      started = true;
      const last = out.at(-1);
      if (last === t && power(t) !== 2) out.splice(-1, 1, turn(layer(t), 2));
      else out.push(t);
    }
  }
  while (/^[Uxyz]/.test(out.at(-1) ?? "")) out.pop();
  return out;
}

const BEHIND: Record<string, string> = { R: "L", L: "R", r: "l", l: "r" };
function handKey(moves: string): string {
  const word = handTurns(moves).join(" ");
  const held = [word];
  if (word && !/[FBfbSxz]/.test(word))
    held.push(
      word
        .split(" ")
        .map((t) => {
          const n = power(t);
          return layer(t) === "M"
            ? turn("M", 4 - n)
            : turn(BEHIND[layer(t)] ?? layer(t), n);
        })
        .join(" "),
    );
  return held.flatMap((w) => [w, mirrorAlg(w)]).sort()[0] as string;
}

/** Whether the cube is turned half round before the first turn of a pair. */
function turnsBack(moves: string): boolean {
  let y = 0;
  for (const t of moves.split(" "))
    if (layer(t) === "y") y += power(t);
    else if (layer(t) === "d") y -= power(t);
    else if (layer(t) !== "U") break;
  return (y + 8) % 4 === 2;
}

let known: Map<string, Set<string>> | undefined;
/** The pairs somebody prints with an opening half turn, for the slot they print it for. */
const back = new Set<string>();
/** How many independent publishers print these exact turns for a pair, in any slot. */
export function prints(moves: string): number {
  if (!known) {
    known = new Map();
    for (const set of Object.values(pairSets))
      for (const { moves: word, source } of [...lists[set], ...survey[set]]) {
        const key = handKey(word);
        const tags = known.get(key) ?? new Set<string>();
        tags.add(publisher(source));
        known.set(key, tags);
        if (turnsBack(word)) back.add(`${set}/${key}`);
      }
  }
  return known.get(handKey(moves))?.size ?? 0;
}

// Every writing two publishers print has at least two turns of the sides on either side
// of its one change of grip.
function strayGrip(hands: string[]): boolean {
  const first = hands.findIndex((t) => /^y/.test(t));
  if (first < 0) return false;
  const last = hands.findLastIndex((t) => /^y/.test(t));
  const sides = (part: string[]) => part.filter((t) => !/^U/.test(t)).length;
  return (
    first !== last ||
    sides(hands.slice(0, first)) < 2 ||
    sides(hands.slice(last + 1)) < 2
  );
}

export type Fault =
  /** S, E or M that fewer than two publishers print in these exact turns. */
  | "slice"
  /** Two changes of grip on the way, or one a single turn from an end, printed by fewer
   * than two. */
  | "grips"
  /** A turn of the back or a wide turn in a writing nobody prints. */
  | "reach"
  /** An opening half turn of the cube that nobody prints for this slot. */
  | "half"
  /** A wide turn beside the rotation that undoes it. */
  | "cancels"
  /** Two turns of one layer in a row that are one, or none. */
  | "joins";

/** Why a person would not write a pair this way, or undefined. */
export function pairFault(set: string, moves: string): Fault | undefined {
  if (joins(moves)) return "joins";
  if (cancelsGrip(moves)) return "cancels";
  const hands = handTurns(moves);
  const n = prints(moves);
  if (n < 2 && hands.some((t) => /^[MES]/.test(t))) return "slice";
  if (n < 2 && strayGrip(hands)) return "grips";
  if (!n && hands.some((t) => /^[Brlfbu]/.test(t))) return "reach";
  if (turnsBack(moves) && !back.has(`${set}/${handKey(moves)}`)) return "half";
  return undefined;
}

/**
 * Why a person would not write a last layer, a last slot or a second block this way. Of
 * the writings two publishers print, none uses three different wide turns: that is a
 * search's way to spell plain turns without a rotation.
 */
export function layerFault(moves: string): "joins" | "wide" | undefined {
  if (joins(moves)) return "joins";
  const wide = new Set(moves.match(/[rludfb]/g));
  return wide.size > 2 ? "wide" : undefined;
}

/**
 * A last-layer writing without the turn of the whole cube it opens with, where the picture
 * takes that turn and nothing after it needs it: `y2 R U R' y2` is `R U R'` met half a
 * turn on. Undefined when the writing has no such turn.
 */
export function plainWriting(
  set: string,
  moves: string,
  auf: number,
): { moves: string; auf: number } | undefined {
  if (yFoldOf(set) !== "as-u") return undefined;
  const head = /^(?:[Uy][2']? )*y[2']? (?:U[2']? )*/.exec(moves)?.[0];
  if (!head) return undefined;
  let y = 0;
  let u = 0;
  for (const t of head.trim().split(" "))
    if (layer(t) === "y") y += power(t);
    else u += power(t);
  const body = moves.slice(head.length).replace(/( [xyz][2']?)+$/, "");
  const plain = closeFrame([turn("U", u), body].filter(Boolean).join(" "));
  const rotations = (word: string) => word.match(/[xyz]/g)?.length ?? 0;
  if (rotations(plain) >= rotations(moves)) return undefined;
  return { moves: plain, auf: (auf + y) % 4 };
}
