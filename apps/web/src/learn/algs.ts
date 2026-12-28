import type { SetupAsk } from "@cubehaus/algs/random-setup";
import {
  bigSize,
  pairFrame,
  recogniseAt,
  startOf,
  type TrainerCaseData,
  yFoldOf,
} from "@cubehaus/algs/trainer";
import { type CubeState, cubeState } from "@cubehaus/cube";
import { pairPreview } from "../f2l-cards";
import { isTwo, stickersAt } from "../screens/case-picture";
import {
  type AlgChoices,
  myAlg,
  plainSet,
  type TrainSet,
} from "../train-state";
import {
  addUp,
  keepsTurn,
  movesFrom,
  pictureStart,
  setupMoves,
} from "./case-moves";
import { back } from "./cross-steps";

/** A case as it stands on the screen: its picture, its setup and its moves, agreeing. */
export type CaseView = {
  alg: TrainerCaseData["algs"][number] | undefined;
  stickers: string;
  setup: string;
  moves: string[];
};

const SIDES = ["F", "R", "B", "L"] as const;
/**
 * The cube these moves make of a solved one, in the letters of a set's picture: the top
 * and the top rows of its four sides, or of a big cube's last centres its three faces.
 * What the picture leaves out (`x`) stays out. `on` is a cube that is not solved.
 */
export function lettersAfter(
  set: TrainSet,
  moves: string,
  like?: string,
  on?: CubeState,
): string {
  const size = bigSize(set) ?? 3;
  const cube = cubeState(size, moves, on);
  const all = /-l2c$/.test(set)
    ? [...cube.U, ...cube.F, ...cube.R]
    : [...cube.U, ...SIDES.flatMap((side) => cube[side].slice(0, size))];
  return like === undefined
    ? all.join("")
    : [...like].map((as, i) => (as === "x" ? as : all[i])).join("");
}

/** The case's picture where the person's own algorithm starts (F2L: as its list has it). */
export const pictureNow = (
  set: TrainSet,
  c: TrainerCaseData,
  choices: AlgChoices,
): string => {
  if (keepsTurn(set)) return pairPreview(c.id) ?? stickersAt(set, c);
  const alg = c.algs[0] ? myAlg(c, choices, set) : undefined;
  const from = alg ? startOf(alg, yFoldOf(set)) : undefined;
  const picture = stickersAt(set, c, from);
  // Two edges left: which of them is at the front is the set-up's to say.
  return alg && /-l2e$/.test(set)
    ? lettersAfter(set, setupMoves(set, c, alg, from), picture)
    : picture;
};

/**
 * An algorithm of F2L written without turning the cube: the same turns of the same sides,
 * each named as the cube is held in the picture. For a person still learning to put pairs
 * in, who has met neither `y` nor `d`; a fluent one has the hands' own spelling.
 */
export const plainMoves = (moves: string): string =>
  addUp(pairFrame(moves)).join(" ");
const UNTAUGHT = /[a-zMES]/;
/** Whether the moves after this set-up leave the cube solved, but for a turn of the top. */
const solves = (setup: string, moves: readonly string[], size = 3) =>
  ["", "U", "U2", "U'"].some((turn) =>
    Object.values(cubeState(size, [setup, ...moves, turn].join(" "))).every(
      (side) => side.every((colour) => colour === side[0]),
    ),
  );
/**
 * A last layer case's set-up for a person who learns, in the letters its algorithm has: a
 * `y` that stands in the set-up alone is explained nowhere, and "green in front" stops
 * being true with it. As it is, else without turning the cube, else the algorithm undone.
 * An OLL's gives a solved cube back when its algorithm is made, or it is that undone too:
 * otherwise every try would begin with solving the cube.
 */
function taughtSetup(
  set: TrainSet,
  setup: string,
  moves: readonly string[],
): string {
  const told = moves.join(" ");
  const known = (text: string) =>
    [...text].every(
      (letter) => !UNTAUGHT.test(letter) || told.includes(letter),
    );
  const undone = [...moves].reverse().map(back).join(" ");
  // Undone, an OLL is the same case; another set's must be the same cube.
  if (plainSet(set) === "oll")
    return known(setup) && solves(setup, moves) ? setup : undone;
  if (known(setup)) return setup;
  const plain = plainMoves(setup);
  if (known(plain)) return plain;
  return JSON.stringify(cubeState(3, undone)) ===
    JSON.stringify(cubeState(3, setup))
    ? undone
    : plain;
}

export function caseView(
  set: TrainSet,
  c: TrainerCaseData,
  choices: AlgChoices,
  own: (moves: string) => boolean = () => false,
  plain = false,
): CaseView {
  const alg = c.algs[0] ? myAlg(c, choices, set) : undefined;
  const from = pictureStart(set, c, alg);
  const stickers = pictureNow(set, c, choices);
  if (!alg) return { alg, stickers, setup: "", moves: [] };
  const written = movesFrom(set, alg, from);
  const setup = setupMoves(set, c, alg, from, (one) => own(one.moves));
  if (!plain || !keepsTurn(set) || own(alg.moves)) {
    const moves = written.split(" ");
    const made =
      plain && !bigSize(set) && !isTwo(set)
        ? taughtSetup(set, setup, moves)
        : // OLL parity's algorithms turn an edge over alone or the row it stands in: each
          // is set up as what it takes back.
          set === "four-parity" && !solves(setup, moves, 4)
          ? [...moves].reverse().map(back).join(" ")
          : setup;
    return {
      alg,
      // ZBLL's list colours a family alike; on its own a case is the cube in the hands.
      stickers: set === "zbll" && made ? lettersAfter(set, made) : stickers,
      setup: made,
      moves,
    };
  }
  const moves = plainMoves(written).split(" ");
  return {
    alg,
    stickers,
    // A setup of the letters taught so far: the moves themselves, taken back.
    setup:
      UNTAUGHT.test(setup) && !UNTAUGHT.test(moves.join(""))
        ? [...moves].reverse().map(back).join(" ")
        : setup,
    moves,
  };
}

/**
 * The sentence under a case's name: how to tell it, or what an F2L algorithm does. Words
 * that name a side follow the picture, which stands where the person's algorithm starts.
 * `top` is the colour of the top as the person holds the cube.
 */
export function caseNote(
  set: TrainSet,
  c: TrainerCaseData,
  cases: readonly TrainerCaseData[],
  choices: AlgChoices,
  ru: boolean,
  top: string,
  /** Said to a person who learns: a cuber's word is told in plain ones where it stands. */
  learns = false,
): string {
  const alg = c.algs[0] ? myAlg(c, choices, set) : undefined;
  // What F2L's algorithm does is said of the first one, and is not true of another.
  if (!c.recognise)
    return alg?.moves === c.algs[0]?.moves
      ? ((ru ? c.idea?.ru : c.idea?.en) ?? "")
      : "";
  const at = alg ? startOf(alg, yFoldOf(set)) : undefined;
  const note = recogniseAt(set, c, cases, at?.turns ?? 0, at?.rotation ?? 0);
  if (!note) return "";
  // «Цвет верха слева» is a colour she can see: «жёлтый слева».
  const said = ru ? note.ru.replaceAll("цвет верха", top) : note.en;
  const plain = plainSet(set);
  if (!learns || (plain !== "pll" && plain !== "oll")) return said;
  // An OLL's sentence names their colour itself.
  const colour = plain === "oll" ? "" : ru ? " одного цвета" : " of one colour";
  return said.replace(
    /фары|headlights/i,
    (word) => `${word} (${ru ? "два угла" : "two corners"}${colour})`,
  );
}

/** What the scrambles of a case are asked for with; null while it has no algorithm. */
export function askFor(
  set: TrainSet,
  c: TrainerCaseData,
  seen: CaseView,
): SetupAsk | null {
  if (!seen.alg || !seen.setup) return null;
  return {
    set,
    moves: seen.setup,
    algs: [seen.moves.join(" "), ...c.algs.map((alg) => alg.moves)],
  };
}

/** Sets whose pictures tell the sides' colours, which a scramble turns with the top. */
const COLOURED = /^((oh-)?pll|zbll|coll|ollcp|cmll|two-|four-parity|.*-l2e$)/;
/**
 * The case's picture in the colours the scramble leaves on the cube: on a solved one, or
 * on the one the last tries left (`on`).
 */
export function asScrambled(
  set: TrainSet,
  stickers: string,
  scramble: string,
  on?: CubeState,
): string {
  if (!COLOURED.test(set)) return stickers;
  if (!isTwo(set)) return lettersAfter(set, scramble, stickers, on);
  const cube = cubeState(2, scramble, on);
  const all = [
    ...cube.U,
    ...SIDES.flatMap((side) => cube[side].slice(0, 2)),
    ...SIDES.flatMap((side) => cube[side].slice(2)),
  ];
  return [...stickers].map((as, i) => (as === "x" ? as : all[i])).join("");
}
