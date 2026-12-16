import { frontsOf, turnsFor } from "@cubehaus/algs/cross";
import { HOLDINGS } from "@cubehaus/cube/holding";
import { SLOTS, type Slot } from "@cubehaus/cube/pieces";
import { type Checked, checkSolution } from "@cubehaus/cube/plan";

/**
 * The fronts a cross answer may start from (DESIGN.md section 14c): the four sides with the
 * cross colour at the bottom, the scramble's own first; one, when the person fixed their
 * front in the settings.
 */
export const frontsFor = (holding: string, front: "any" | "fixed") =>
  front === "fixed" ? [holding] : frontsOf(holding);

/** A slot named as held in `from`, named as held in `to` (the same two sides). */
export function slotIn(slot: Slot, from: string, to: string): Slot {
  if (from === to) return slot;
  const sides = turnsFor([slot[0] as string, slot[1] as string], from, to);
  return (
    SLOTS.find(
      (each) =>
        sides.includes(each[0] as string) && sides.includes(each[1] as string),
    ) ?? slot
  );
}

/** The scramble as held from another front: the same turns, the letters of that holding. */
export const heldFrom = (held: string, from: string, to: string) =>
  from === to ? held : turnsFor(held.split(" "), from, to).join(" ");

/**
 * The front a person says they start typed moves from (DESIGN.md section 14c, *From which
 * front*): `any` lets the moves find it, a colour (its scrambling letter) fixes it.
 */
export type FrontChoice = "any" | "U" | "D" | "F" | "B" | "R" | "L";
export const isFrontChoice = (value: string): value is FrontChoice =>
  value === "any" || /^[UDFBRL]$/.test(value);

/** The holding a fixed front names with `holding`'s bottom; null for `any`, or where that colour cannot be in front. */
export function choiceHolding(
  holding: string,
  choice: FrontChoice,
): string | null {
  if (choice === "any") return null;
  return frontsOf(holding).find((each) => each[1] === choice) ?? null;
}

/** Typed moves as read from one holding: that holding, and what they do there. */
export type ReadFrom = { holding: string; checked: Checked };

/**
 * Typed moves read from every holding the person may have started from, the best kept.
 * `held` is the scramble as held in `holding`. A fixed front reads them from that front
 * alone; otherwise from the four fronts with the cross colour at the bottom, and with
 * `anyColour` from all 24 holdings, so the cross that gets solved is the one counted.
 * Leading whole-cube turns typed are applied as moves like any other.
 *
 * The best is the highest `rank`; of equals: the fixed front, then the front of a listed
 * answer with the same moves, then `holding` itself, then the others in turn (the fronts
 * of `holding`'s bottom first).
 */
export function readTyped(
  held: string,
  holding: string,
  text: string,
  options: {
    rank: (checked: Checked) => number;
    choice?: FrontChoice;
    anyColour?: boolean;
    listed?: readonly { holding: string; moves: readonly string[] }[];
  },
): ReadFrom {
  const fixed = choiceHolding(holding, options.choice ?? "any");
  const fronts = frontsOf(holding);
  const from = fixed
    ? [fixed]
    : options.anyColour
      ? [...fronts, ...HOLDINGS.filter((each) => !fronts.includes(each))]
      : fronts;
  const reads = from.map((each) => ({
    holding: each,
    checked: checkSolution(heldFrom(held, holding, each), text),
  }));
  const first = reads[0] as ReadFrom;
  if (!first.checked.moves) return first;
  const top = Math.max(...reads.map((read) => options.rank(read.checked)));
  const best = reads.filter((read) => options.rank(read.checked) === top);
  const typed = first.checked.moves.join(" ");
  const listed = best.find((read) =>
    (options.listed ?? []).some(
      (answer) =>
        answer.holding === read.holding && answer.moves.join(" ") === typed,
    ),
  );
  return listed ?? (best[0] as ReadFrom);
}
