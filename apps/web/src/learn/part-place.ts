import type { TrainSet } from "../train-state";
import { isPart, type PartId } from "./parts";
import { forgetAhead } from "./read";

/**
 * The part a person went to (DESIGN.md section 14c). What was tried or marked says where
 * they are; before there is anything of that, the part they opened does, so someone who
 * starts at F2L is led on there and not sent to the cross. Kept on the device; losing it
 * only leads the button back to what was tried last.
 */
export type Opened = {
  part: PartId;
  at: number;
  /** Its lesson or its set was begun, not only its page looked at. */
  begun: boolean;
};
const KEY = "cubehaus.part";

export function readOpened(): Opened | null {
  try {
    const kept = JSON.parse(
      localStorage.getItem(KEY) ?? "null",
    ) as Partial<Opened> | null;
    return typeof kept?.part === "string" &&
      isPart(kept.part) &&
      typeof kept.at === "number"
      ? { part: kept.part, at: kept.at, begun: kept.begun === true }
      : null;
  } catch {
    return null;
  }
}

/** A page looked at does not take the place of a lesson begun. */
export function noteOpened(part: PartId, begun: boolean, at = Date.now()) {
  if (!begun && readOpened()?.begun) return;
  forgetAhead();
  try {
    localStorage.setItem(KEY, JSON.stringify({ part, at, begun }));
  } catch {
    // Then the button goes by what was tried.
  }
}

/** Where the person is: what was tried last, or a lesson begun since, or the page opened. */
export const handNow = <T extends { part: PartId; at: number }>(
  tried: T | null,
  opened: Opened | null,
): T | Opened | null =>
  !tried || (opened?.begun && opened.at > tried.at) ? (opened ?? tried) : tried;

/** The part of the solve a set belongs to, if it is one of the four. */
export const partOf = (set: TrainSet): PartId | null =>
  set === "oll" || set === "pll"
    ? set
    : set === "f2l" || set.startsWith("f2l-")
      ? "f2l"
      : null;
