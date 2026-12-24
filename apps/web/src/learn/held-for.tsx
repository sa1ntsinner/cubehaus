import { type SetId, slotOf } from "@cubehaus/algs/trainer";
import {
  type CrossColour,
  crossColourOfFace,
  faceOfCrossColour,
} from "@cubehaus/core";
import { holdingFaces, holdingWithBottom } from "@cubehaus/cube/holding";
import { type ReactNode, useMemo } from "react";
import { Held } from "../screens/case-picture";

/** The cross colour F2L's pictures are drawn for, as chosen on its page. */
export const f2lCrossKey = "trainer.f2lCross";

/**
 * The cube as it is held for a set: the person's own way, and F2L on the cross colour
 * chosen for it, by one turn of the whole cube, so every picture and every word about
 * its colours changes together.
 */
export function holdingFor(
  holding: string,
  set: string,
  cross: CrossColour | null,
): string {
  if (!cross || slotOf(set as SetId) === null) return holding;
  return cross === crossColourOfFace(holdingFaces(holding).D)
    ? holding
    : holdingWithBottom(holding, faceOfCrossColour(cross));
}

/** Pictures of one set among those of others: F2L's on its own cross. */
export function HeldFor({
  holding,
  set,
  cross,
  children,
}: {
  holding: string;
  set: string;
  cross: CrossColour | null;
  children: ReactNode;
}) {
  const held = holdingFor(holding, set, cross);
  const faces = useMemo(() => holdingFaces(held), [held]);
  return <Held.Provider value={faces}>{children}</Held.Provider>;
}
