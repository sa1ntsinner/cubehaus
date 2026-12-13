import { frontsOf, turnsFor } from "@cubehaus/algs/cross";
import { SLOTS, type Slot } from "@cubehaus/cube/pieces";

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
