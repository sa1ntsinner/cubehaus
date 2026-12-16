import { lastLayerOf } from "@cubehaus/scramble/last-layer";
import {
  aufVariants,
  collKey,
  llKey,
  turnAfter,
} from "@cubehaus/scramble/last-layer-state";
import { lastSlotKey } from "@cubehaus/scramble/last-slot";
import { Alg } from "cubing/alg";
import type { KPattern } from "cubing/kpuzzle";
import type { BigSetId } from "./big-picture";
import type { LibrarySet } from "./execution";
import { fixedFrame } from "./family";
import { inverse, turns } from "./pair-state";
import type { TwoSet } from "./two-cases";
import { closed, keyIn, kpuzzle, memberState } from "./verify";

export const size = (set: LibrarySet) =>
  set.startsWith("two-")
    ? 2
    : set.startsWith("four-")
      ? 4
      : set.startsWith("five-")
        ? 5
        : 3;

// Use the very same forward goal on 2x2 as the builder. Some sets
// allow several end permutations, so solving backwards from one loses cases.
export async function twoMatches(
  set: TwoSet,
  states: readonly string[],
  moves: string,
  setups?: Map<string, number>,
) {
  const { applyTwo, SOLVED, sameTwo } = await import("./two");
  const { membersOf, composeTwo, stateFromKey, upright } = await import(
    "./two-cases"
  );
  const targets =
    set === "two-oll"
      ? membersOf("two-pbl")
      : turns.flatMap((u) => {
          const top = applyTwo(SOLVED, u);
          return set === "two-adj" || set === "two-diag"
            ? turns.map((d) =>
                upright(composeTwo(top, applyTwo(SOLVED, d.replace("U", "D")))),
              )
            : [top];
        });
  const word = fixedFrame(moves).join(" ");
  if (!word || !/^[URFDLB2' ]+$/.test(word)) return [];
  return states.filter((key) =>
    turns.some((u, i) => {
      const after = applyTwo(stateFromKey(key), `${u} ${word}`.trim());
      if (!targets.some((t) => sameTwo(t, after))) return false;
      setups?.set(key, i);
      return true;
    }),
  );
}

export async function readKey(
  set: LibrarySet,
  moves: string,
): Promise<string | null> {
  if (size(set) > 3) {
    const { closed, caseOfBig } = await import("./big");
    const big = set as BigSetId;
    const word = closed(big, moves);
    if (!word) return null;
    const result = caseOfBig(big, word);
    return result.ok ? result.key : null;
  }
  const puzzle = await kpuzzle();
  const pattern = puzzle
    .defaultPattern()
    .applyAlg(inverse(closed(puzzle, new Alg(moves)).toString()));
  return patternKey(set, pattern);
}

export function patternKey(set: LibrarySet, pattern: KPattern) {
  if (set === "ls-right" || set === "ls-front")
    return lastSlotKey(set, pattern);
  if (set === "cmll") {
    const { CORNERS: c, EDGES: e } = pattern.patternData;
    if (
      !c ||
      !e ||
      [4, 5, 6, 7].some((i) => c.pieces[i] !== i || c.orientation[i]) ||
      [5, 7, 8, 9, 10, 11].some((i) => e.pieces[i] !== i || e.orientation[i])
    )
      return null;
    return collKey({
      cp: c.pieces.slice(0, 4),
      co: c.orientation.slice(0, 4),
      ep: [0, 1, 2, 3],
      eo: [0, 0, 0, 0],
    });
  }
  try {
    const top = lastLayerOf(pattern);
    if (set === "ollcp")
      return (
        aufVariants(top)
          .map((v) => [...v.eo, ...v.cp, ...v.co].join(""))
          .sort()[0] ?? null
      );
    return keyIn(
      set.includes("pll")
        ? "pll"
        : set !== "coll" && set.includes("oll")
          ? "oll"
          : "coll",
      top,
    );
  } catch {
    return null;
  }
}

export async function pictureSetup(
  set: LibrarySet,
  c: import("./catalog").Entry,
  moves: string,
) {
  if (size(set) === 2) {
    const setups = new Map<string, number>();
    await twoMatches(set as TwoSet, [c.state], moves, setups);
    return setups.get(c.state) ?? -1;
  }
  if (size(set) > 3) {
    const { closed, aufFrom } = await import("./big");
    const big = set as BigSetId;
    const word = closed(big, moves),
      picture = closed(big, c.preferred);
    return word && picture ? aufFrom(big, c.key, inverse(picture), word) : -1;
  }
  const puzzle = await kpuzzle();
  if (set === "ls-right" || set === "ls-front") {
    const { verifyLastSlot } = await import("./last-slot");
    return (await verifyLastSlot(puzzle, set, c.key, moves)).ok ? 0 : -1;
  }
  const verdict =
    set === "cmll"
      ? (await import("./cmll")).verifyCmll(puzzle, c.key, moves)
      : set === "ollcp"
        ? (await import("./ollcp")).verifyOllcp(puzzle, c.key, moves)
        : await (await import("./verify")).verify(
            set.includes("pll") ? "pll" : set === "coll" ? "coll" : "oll",
            c.key,
            moves,
          );
  if (!verdict.ok) return -1;
  // Verification starts from the canonical member. Each hand can show
  // a different U angle, even for the same key.
  let member =
    set === "cmll"
      ? (await import("./cmll")).cmllState(c.key)
      : set === "ollcp"
        ? (await import("./ollcp")).ollcpState(c.key)
        : memberState(
            set.includes("pll") ? "pll" : set === "coll" ? "coll" : "oll",
            c.key,
          );
  for (let angle = 0; angle < 4; angle++) {
    if (llKey(member) === c.state) return (verdict.auf + 4 - angle) % 4;
    member = turnAfter(member);
  }
  throw Error(`Unknown picture ${c.id}`);
}
