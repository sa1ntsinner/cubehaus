import {
  acrossArrow,
  bigShape,
  bigSize,
  lastSlotPictures,
  lastSlotTop,
  pictureOf,
  pllArrows,
  recolour,
  type Start,
  slotMirrored,
  slotOf,
  type TrainerCaseData,
} from "@cubehaus/algs/trainer";
import { createContext, useContext } from "react";
import { caseColour, previewFace } from "../catalogue";
import {
  CaseDiagram,
  SlotDiagram,
  TopDiagram,
  TwoDiagram,
} from "../scramble/TrainingDiagrams";
import { plainSet, type TrainSet } from "../train-state";
import { ollcpStickers } from "./grouped-sets";

export const isTwo = (set: TrainSet) => set.startsWith("two-");
export const isF2l = (set: TrainSet) => slotOf(set) !== null;
export const isLastSlot = (set: TrainSet) =>
  set.startsWith("ls-") || set === "vls";

/** The colours of the faces as the person holds the cube, for every picture here. */
export const Held = createContext<Record<string, string> | undefined>(
  undefined,
);

/**
 * A case's picture: a last-slot case as its top is read (the pair in colour, the corners
 * up or not; seen from above the slot, 26 cases at 60 px looked alike), every other as
 * `pictureOf` draws it after `turns` U turns (and a 2×2's `rotation` turns y).
 */
export const stickersOf = (
  set: TrainSet,
  c: TrainerCaseData,
  turns = 0,
  rotation = 0,
) =>
  isLastSlot(set)
    ? lastSlotTop(c, turns)
    : set === "sb"
      ? // The two blocks and their last pair; the edge the view hides stays where it is.
        lastSlotPictures(c, turns).slot + (c.pictures?.slot[27] ?? "")
      : // OLLCP: the corners in colour, an edge says only whether it shows the top colour.
        ((set === "ollcp" ? ollcpStickers(c, turns) : undefined) ??
        pictureOf(c, turns, rotation));

/** A case's picture as the cube stands when `alg` (the person's, as a rule) starts. */
export const stickersAt = (set: TrainSet, c: TrainerCaseData, alg?: Start) =>
  recolour(
    stickersOf(set, c, alg?.turns ?? 0, alg?.rotation ?? 0),
    caseColour(set, c),
  );

export function Picture({
  set,
  stickers,
  arrows = false,
  held,
}: {
  set: TrainSet;
  stickers: string;
  /**
   * PLL: arrows on the top for which piece goes where. Anti-CLL: the two corners whose
   * swap makes it the CLL case it is played as.
   */
  arrows?: boolean;
  /** One-handed: the side in the hand, its layer hollow. */
  held?: "left" | "right" | undefined;
}) {
  const faces = useContext(Held);
  const big = bigSize(set);
  if (big)
    // The last two centres as the cube is held for them, the top and the front in view
    // (the right face says nothing); parity and the last two edges from above.
    return bigShape(set) === "fold" ? (
      <SlotDiagram stickers={stickers} faces={faces} size={big} />
    ) : (
      <TopDiagram stickers={stickers} faces={faces} size={big} />
    );
  if (isTwo(set))
    return (
      <TwoDiagram
        stickers={stickers}
        faces={faces}
        orientationOnly={set === "two-oll"}
        arrow={arrows && set === "two-anti" ? acrossArrow(stickers) : undefined}
      />
    );
  if (isF2l(set) || set === "sb" || (isLastSlot(set) && stickers.length === 27))
    return (
      <SlotDiagram
        stickers={stickers}
        faces={faces}
        mirrored={slotMirrored(slotOf(set) ?? "fr")}
      />
    );
  return (
    <CaseDiagram
      stickers={stickers}
      arrows={
        arrows && plainSet(set) === "pll" ? pllArrows(stickers) : undefined
      }
      held={held}
      faces={faces}
      orientationOnly={plainSet(set) === "oll"}
      edgesOnTop={set === "coll"}
    />
  );
}

/** A case's small picture as Algorithms' list draws it: the trainers' case picker. */
export function CaseThumb({ set, c }: { set: TrainSet; c: TrainerCaseData }) {
  return (
    <Picture set={set} stickers={previewFace(set, c) ?? stickersOf(set, c)} />
  );
}
