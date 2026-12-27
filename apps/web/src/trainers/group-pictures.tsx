import type { PllGroup } from "@cubehaus/algs/pll-tree";
import { CaseDiagram } from "../scramble/TrainingDiagrams";
import { ChoicePicture } from "../screens/Choice";
import { SideView } from "./SideView";

/**
 * What each PLL group shows on the front and the right: the stickers that are its sign in
 * colour, the rest grey (`x`); group-pictures.test.ts holds each against its own group.
 * The front's row left to right, then the right's.
 */
export const PLL_SIGNS: Record<PllGroup, string> = {
  epll: "BFBLRL",
  bars: "FFFxxx",
  "two-blocks": "BFFRRB",
  "diag-blocks": "FFxxRR",
  "diag-plain": "LFRBRF",
  "lights-block": "xFFRxR",
  "block-inside": "xBBxxx",
  "block-outside": "BBxxxx",
  "lights-opposite": "LRLxxx",
  "lights-adjacent": "LBLxxx",
  plain: "RLBLBR",
};
/** OLL's groups by the edges alone; `corners`, every corner up. */
const OLL_TOPS: Record<string, string> = {
  cross: "xUxUUUxUx",
  dot: "xxxxUxxxx",
  line: "xxxUUUxxx",
  L: "xUxUUxxxx",
  corners: "UxUxUxUxU",
};
type Faces = Record<string, string> | undefined;

/** The groups' pictures for a list of them, by the group's id. */
export const pllGroupMarks = (faces: Faces) =>
  Object.fromEntries(
    Object.entries(PLL_SIGNS).map(([id, sides]) => [
      id,
      <ChoicePicture key={id}>
        <SideView view={`UUUUUUUUU${sides}`} faces={faces} />
      </ChoicePicture>,
    ]),
  );
export const ollGroupMarks = (faces: Faces) =>
  Object.fromEntries(
    Object.entries(OLL_TOPS).map(([id, top]) => [
      id,
      <ChoicePicture key={id}>
        <CaseDiagram
          stickers={top.padEnd(21, "x")}
          faces={faces}
          orientationOnly
        />
      </ChoicePicture>,
    ]),
  );
