import { mirrorAlg } from "@cubehaus/scramble/f2l-state";
import solves from "../sources/solves.json";
import { closeFrame, executionId, fixedFrame, inEveryFrame } from "./family";
import { simplify, turns } from "./pair-state";
import type { Use } from "./used";

/**
 * What strong solvers turned in recorded solves: for a case and an execution, how many
 * different solvers and in how many solves (sources/solves.json). Solves from before 2018
 * count half. Build time only.
 */
type Hands = "two" | "one";

/** The spelling the counts are kept under: no grip, no adjustment, no split turns. */
export const solveKey = (moves: string) =>
  executionId(simplify(fixedFrame(simplify(moves)).join(" ")));

/**
 * The counts of a case with a writing for each. A key has no grip, so one the case does
 * not know is held every way until it solves the case on the model.
 */
export async function usesOf(
  id: string,
  hands: Hands,
  known: readonly string[],
  solvesCase: (word: string) => boolean | Promise<boolean>,
): Promise<Use[]> {
  const counts = (
    solves as unknown as Record<
      string,
      Record<string, Partial<Record<Hands, [solvers: number, solves: number]>>>
    >
  )[id];
  if (!counts) return [];
  const spelt = new Map(known.map((moves) => [solveKey(moves), moves]));
  const out: Use[] = [];
  for (const [key, used] of Object.entries(counts)) {
    const solvers = used[hands]?.[0];
    if (!solvers) continue;
    let moves = spelt.get(key);
    // After a wide turn the last U is not the top layer. The key dropped it all the same.
    for (const end of turns) {
      if (moves) break;
      for (const held of inEveryFrame(key)) {
        const word = closeFrame([held, end].filter(Boolean).join(" "));
        if (!(await solvesCase(word))) continue;
        moves = word;
        break;
      }
    }
    if (!moves) throw Error(`${id}: ${key} does not solve the case`);
    out.push({ moves, solvers });
  }
  return out;
}

export const mirrorUses = (uses: readonly Use[]): Use[] =>
  uses.map((u) => ({ ...u, moves: mirrorAlg(u.moves) }));
