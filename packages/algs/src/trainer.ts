import type { SetId } from "./types";

/**
 * The trainer's sets at run time: verified algorithms, pictures and explanations, with no
 * cube library behind them.
 */
export type { Metrics } from "./metrics";
export {
  LEAD_LIVE_AT,
  LIST_ORDER_LIVE_AT,
  LISTS_LIVE_AT,
  MAIN_BEFORE_LISTS,
  MAIN_BEFORE_REVIEW,
  mainAt,
  REVIEW_LIVE_AT,
  SCORE_LIVE_AT,
} from "./replaced";
export type {
  LastSlotSetId,
  OneHandedSetId,
  SetId,
  TrainerCaseData,
  TwoSetId,
} from "./types";

/**
 * Names for the sets whose common names say little: the 2×2's top in one go with the
 * bottom's pieces swapped side by side or across. `short` fits the sets row.
 */
export const SET_NAMES: Partial<
  Record<SetId, { short: { en: string; ru: string }; en: string; ru: string }>
> = {
  "two-adj": {
    short: { en: "Adj", ru: "Сосед" },
    en: "Top in one go, bottom corners swapped side by side",
    ru: "Верх за один алгоритм, внизу переставлены соседние углы",
  },
  "ls-right": {
    short: { en: "LS-R", ru: "LS-R" },
    en: "Last slot: insert the joined pair with R U' R', orient the corners",
    ru: "Последний слот: вставка пары R U' R' с ориентацией углов",
  },
  "ls-front": {
    short: { en: "LS-F", ru: "LS-F" },
    en: "Last slot: insert the joined pair with F' U F, orient the corners",
    ru: "Последний слот: вставка пары F' U F с ориентацией углов",
  },
  "two-diag": {
    short: { en: "Diag", ru: "Диаг" },
    en: "Top in one go, bottom corners swapped across",
    ru: "Верх за один алгоритм, внизу переставлены углы по диагонали",
  },
};

/**
 * The puzzle a set is for, as the trainer groups them: the one-handed sets stand apart
 * from the 3×3's, as the event does.
 */
export type TrainPuzzle = "333" | "333oh" | "222" | "444" | "555";
export const puzzleOf = (set: SetId): TrainPuzzle =>
  set.startsWith("two-")
    ? "222"
    : set.startsWith("oh-")
      ? "333oh"
      : set.startsWith("four-")
        ? "444"
        : set.startsWith("five-")
          ? "555"
          : "333";

export {
  type F2lSlot,
  mirrorAlg,
  slotAlg,
  slotMirrored,
} from "@cubehaus/scramble/f2l-state";
export {
  type AngleKind,
  type AngleView,
  angleFromScramble,
  angleKind,
  angleViews,
  lookOf,
  looksOf,
  turnTop,
  viewItem,
} from "./angles";
export { type Arrow, pllArrows } from "./arrows";
export {
  BIG_SETS,
  type BigSetId,
  type BigShape,
  bigShape,
  bigSize,
  turnBig,
} from "./big-picture";
export {
  type F2lFacing,
  type F2lFacts,
  type F2lPlace,
  type F2lSection,
  type F2lSetId,
  type F2lWhere,
  f2lFacts,
  f2lGroups,
  f2lOrder,
  f2lSections,
} from "./f2l-order";
export { loadTrainerSet } from "./load-set";
export { lookalikesFor } from "./lookalike";
export {
  type Mastery,
  masteryOf,
  poolToday,
  type Reason,
  type Trend,
  type Verdict,
} from "./mastery";
export {
  type Level,
  levelOf,
  type Memory,
  needOf,
  pickNext,
  recallAt,
  remember,
  type Trace,
} from "./memory";
export {
  lastSlotPictures,
  lastSlotTop,
  pictureOf,
  slotOf,
  turnPicture,
} from "./pictures";
export { recogniseAt } from "./recognise-at";
export {
  type ReviewCounts,
  type ReviewQueue,
  reviewQueue,
  seededOrder,
} from "./review";
export {
  type AttemptLike,
  caseMedian,
  type Grade,
  gradeOf,
  median,
  newCard,
  recall,
  recogMedian,
  review,
} from "./schedule";
export { setupOf } from "./setup";
export {
  type AlgPiece,
  algGroups,
  algUnits,
  groupMoves,
  recolour,
  turnScramble,
} from "./show";
export { type Start, startOf, U_TURN, type YFold, yFoldOf } from "./start";
