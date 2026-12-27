import { startOf, type TrainerCaseData, yFoldOf } from "@cubehaus/algs/trainer";
import type { TrainSet } from "../train-state";
import { keepsTurn } from "./case-moves";
import LEADS from "./leads.json";

type Row = Pick<TrainerCaseData["algs"][number], "moves" | "auf">;

/** F2L keeps one picture. Parity can flip a single edge or the whole row. */
export function leadKey(set: string, alg: Row): string {
  if (keepsTurn(set)) return "0";
  if (set === "four-parity") return alg.moves;
  const { turns, rotation } = startOf(alg, yFoldOf(set));
  return String(turns + 4 * rotation);
}

/** Personal rows select a picture, never supply its moves. */
export function leadingMoves(
  set: TrainSet,
  c: Pick<TrainerCaseData, "id" | "algs">,
  like: string,
  alg: Row | undefined = c.algs[0],
  own: (moves: string) => boolean = () => false,
): string {
  if (!like || !alg) return "";
  const table: Record<string, Record<string, Record<string, string>>> = LEADS;
  const key =
    set === "four-parity" && own(alg.moves)
      ? String(startOf(alg, yFoldOf(set)).turns)
      : leadKey(set, alg);
  return table[set]?.[c.id]?.[key] ?? "";
}
