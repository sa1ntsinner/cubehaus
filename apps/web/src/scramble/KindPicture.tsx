import { cubeState } from "@cubehaus/cube";
import { Held } from "../screens/case-picture";
import { SetPicture } from "../screens/set-pictures";
import type { DrillKind } from "./Training";
import { CaseDiagram, SlotDiagram } from "./TrainingDiagrams";

/** The top, the front and the right of a cube after `moves`; what `keep` leaves out is grey. */
function corner(moves: string, keep: (at: number, face: string) => boolean) {
  const cube = cubeState(3, moves);
  return (["U", "F", "R"] as const)
    .flatMap((face) =>
      cube[face].map((letter, at) => (keep(at, face) ? letter : "x")),
    )
    .join("");
}
const all = () => true;
const EDGES_MOVED =
  "M2 U M U2 M' U M2 x M2 U M U2 M' U M2 x' y M' U M' U M' U2 M U M U M U2 y' M2 U M U2 M' U M2";
const CORNERS_MOVED =
  "x R' U R' D2 R U' R' D2 R2 x' R' D' R D R' D' R D U R' D' R D R' D' R D U' y x R' U R' D2 R U' R' D2 R2 x' y'";
/** Places on a face, row by row: the edges with the centre, the row next to the bottom. */
const PLUS = [1, 3, 4, 5, 7];
const CORNER = {
  official: corner("R2 F D2 L B' U R F2 L' D B U2 R' F", all),
  // The cross at the bottom, with the front right pair in and without it.
  "easy-xcross": corner("", (at, face) =>
    face === "F"
      ? [4, 5, 7, 8].includes(at)
      : face === "R" && [3, 4, 6, 7].includes(at),
  ),
  "cross-solved": corner(
    "",
    (at, face) => face !== "U" && (at === 4 || at === 7),
  ),
  // A cross on every side: which one to take.
  "cross-choice": corner("", (at) => PLUS.includes(at)),
  "edges-only": corner(EDGES_MOVED, all),
  "corners-only": corner(CORNERS_MOVED, all),
  "two-gen": corner("R U R2 U' R' U2 R U R U' R2 U R' U", all),
} as const;

/** What a kind of scramble leaves to solve, as the cube looks. */
export function KindPicture({
  kind,
  faces,
}: {
  kind: DrillKind;
  faces?: Record<string, string> | undefined;
}) {
  if (kind === "oll" || kind === "pll" || kind === "coll")
    return (
      <Held.Provider value={faces}>
        <SetPicture set={kind} />
      </Held.Provider>
    );
  // Two edges of the cross are in, two are still to come.
  if (kind === "easy-cross")
    return (
      <CaseDiagram
        stickers="xxxxDDxDxxFxxxxxxxxRx"
        faces={faces}
        orientationOnly={false}
      />
    );
  if (kind === "ll") return null;
  return <SlotDiagram stickers={CORNER[kind]} faces={faces} />;
}
