import { CaseDiagram } from "../scramble/TrainingDiagrams";
import type { Way } from "../trainers/cube-sets";
import type { Reviewed } from "../trainers/practice-stack";
import { SideView } from "../trainers/SideView";
import { StagePicture } from "../trainers/stage-pictures";

/** Four cases of a set, by name: a time attack is one after another of them. */
export const RUN_OF: Record<Reviewed, Record<string, string>> = {
  oll: {
    "OLL 45": "RRUUUULLUBULFFFRUBUBU",
    "OLL 21": "BUBUUUFUFLFRURURBLULU",
    "OLL 2": "FFFRULRBLUUUBUULURUUB",
    "OLL 27": "FULUUUUUBRRURBUBLULFF",
  },
  pll: {
    T: "UUUUUUUUUBBLFRBLFFRLR",
    Ub: "UUUUUUUUURFRBRBLLLFBF",
    H: "UUUUUUUUUBFBLRLFBFRLR",
    Y: "UUUUUUUUUFFBLRRBLFRBL",
  },
};

/**
 * What a drill shows when it asks: the two sides seen without turning the cube, the whole
 * case, many cases in a row, or the OLL a PLL comes after, in all its colours: they are
 * what is followed.
 */
export function DrillPicture({
  drill,
  set,
  faces,
}: {
  drill: Way;
  set: Reviewed;
  faces: Record<string, string>;
}) {
  const run = Object.values(RUN_OF[set]);
  return (
    <span data-part="drill-picture" data-drill={drill}>
      {drill === "recognise" ? (
        <SideView
          view={seenAt(run[set === "pll" ? 0 : 3] as string, set === "oll")}
          faces={faces}
        />
      ) : drill === "attack" ? (
        run.map((stickers) => (
          <CaseDiagram
            key={stickers}
            stickers={stickers}
            faces={faces}
            orientationOnly={set === "oll"}
          />
        ))
      ) : drill === "predict" ? (
        <CaseDiagram
          stickers={RUN_OF.oll["OLL 27"] as string}
          faces={faces}
          orientationOnly={false}
        />
      ) : (
        <StagePicture stage={set} faces={faces} />
      )}
    </span>
  );
}

/** The top with the front's and the right's row; of an OLL only what faces up says anything. */
const seenAt = (stickers: string, orientationOnly: boolean) =>
  orientationOnly
    ? stickers.slice(0, 15).replace(/[^U]/g, "x")
    : stickers.slice(0, 15);
