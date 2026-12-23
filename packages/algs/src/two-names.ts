import { COLL } from "./data/coll";
import { fixedFrame } from "./family";
import { applyTwo, SOLVED } from "./two";
import {
  acrossOf,
  classesOf,
  inverseTwo,
  stateFromKey,
  stateKey,
  upright,
} from "./two-cases";

/**
 * Names of the cases that solve the 2×2's top in one go, as cubers name them: the shape the
 * top's colour makes, and a number in it (`S 3`, `AS 1`). CLL's corners are COLL's, so they
 * keep COLL's numbers; its two cases with nothing to orient are `O 1` (two swapped side by
 * side) and `O 2` (across), as in CMLL. An EG-2 case has the name of the CLL case it is one
 * swap of both layers away from, so EG-2, Anti-CLL and CLL say the same name for the same
 * thing; the swap alone is `O 3`. EG-1 has no such partner: its numbers follow the length of
 * the shortest algorithm. Build and test time only.
 */
export const SHAPES = ["T", "L", "S", "AS", "U", "Pi", "H", "O"] as const;
const TWISTS: Record<string, string> = {
  T: "0120",
  L: "0201",
  S: "0222",
  AS: "0111",
  U: "0210",
  Pi: "1122",
  H: "1212",
  O: "0000",
};
export function shapeOfKey(key: string): string {
  const twists = key.slice(8, 12);
  for (const [shape, t] of Object.entries(TWISTS))
    for (let n = 0; n < 4; n++)
      if (t.slice(n) + t.slice(0, n) === twists) return shape;
  throw new RangeError(`No shape ${key}`);
}

const index = (set: "two-cll" | "two-diag") => {
  const at = new Map<string, number>();
  classesOf(set).forEach((keys, i) => {
    for (const key of keys) at.set(key, i);
  });
  return at;
};

let cll: ((key: string) => string) | null = null;
/** A CLL state's name. */
export function cllName(key: string): string {
  if (!cll) {
    const at = index("two-cll");
    const names = new Map<number, string>();
    const name = (state: string, label: string) => {
      const i = at.get(state);
      if (i === undefined || names.has(i)) throw Error(`${label} ${state}`);
      names.set(i, label);
    };
    for (const c of COLL) {
      // The 2×2's model has no wide turn or slice: any algorithm without one will do.
      const flat = c.algs
        .map((a) => fixedFrame(a.moves).join(" "))
        .find((moves) => /^[URFDLB2' ]+$/.test(moves));
      if (!flat) throw Error(c.label);
      name(stateKey(upright(inverseTwo(applyTwo(SOLVED, flat)))), c.label);
    }
    name("0132456700000000", "O 1");
    name("0321456700000000", "O 2");
    cll = (k) => {
      const found = names.get(at.get(k) ?? -1);
      if (!found) throw Error(`CLL ${k}`);
      return found;
    };
  }
  return cll(key);
}

/** An EG-2 state's name: the CLL case's it is played as in Anti-CLL. */
export function diagName(key: string): string {
  const cllKey = stateKey(acrossOf(stateFromKey(key)));
  return classesOf("two-cll")[0]?.includes(cllKey) ? "O 3" : cllName(cllKey);
}

export const byName = (a: string, b: string) => {
  const [x = "", n] = a.split(" ");
  const [y = "", m] = b.split(" ");
  const place = (shape: string) => (SHAPES as readonly string[]).indexOf(shape);
  return place(x) - place(y) || Number(n) - Number(m);
};
