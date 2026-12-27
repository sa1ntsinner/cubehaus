import { CaseDiagram, SlotDiagram } from "../scramble/TrainingDiagrams";
import { StagePicture } from "../trainers/stage-pictures";

/** The cross from its own side, with the first pair's corner and edge at the front right. */
const CROSS_AND_PAIR = "xDDDDDxDxxFFRRxxBxxLx";
/** The first two layers: the top, the front and the right, each row by row. */
const F2L: Record<string, string> = {
  // The cross and one pair, made at once.
  "cross-xcross": "xxxxxxxxxxxxxFFxFFxxxRRxRRx",
  // Its slot is the grey place at the front right.
  "f2l-cases": "xxRxxxxFxxRxFFxFFxxxFxRRxRR",
  // Nothing is made beside it but the cross.
  "f2l-free": "xxRxxxxFxxRxxFxxFxxxFxRxxRx",
  // The corner is home, and its edge goes in under it.
  "f2l-keyhole": "xxxxxxxRxxFxFFxFFFxxxxRRRRR",
  // Three pairs wait: which one first?
  "f2l-first": "xBRLxxxFxxRxxFxxFxxxFxRxxRx",
  // The pair is joined, and is followed by eye.
  "f2l-track": "xxxxxxxFFxRRxFxxFxDxxxRxxRx",
};

/** The picture an exercise is known by: what it is about, no two of them alike. */
export function ExercisePicture({
  id,
  faces,
}: {
  id: string;
  faces: Record<string, string>;
}) {
  if (id === "cross-pair")
    return (
      <CaseDiagram
        stickers={CROSS_AND_PAIR}
        faces={faces}
        orientationOnly={false}
      />
    );
  const slot = F2L[id];
  return slot ? (
    <SlotDiagram stickers={slot} faces={faces} />
  ) : (
    <StagePicture stage={id === "slow" ? "slow" : "cross"} faces={faces} />
  );
}
