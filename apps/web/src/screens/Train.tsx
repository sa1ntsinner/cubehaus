import {
  type AlgPiece,
  algUnits,
  angleFromScramble,
  angleKind,
  bigShape,
  bigSize,
  caseMedian,
  type Grade,
  gradeOf,
  lastSlotPictures,
  lastSlotTop,
  loadTrainerSet,
  lookalikesFor,
  lookOf,
  masteryOf,
  median,
  newCard,
  pictureOf,
  pllArrows,
  poolToday,
  puzzleOf,
  recogniseAt,
  recolour,
  review,
  reviewQueue,
  type SetId,
  type Start,
  slotAlg,
  slotMirrored,
  slotOf,
  startOf,
  type TrainerCaseData,
  type TrainPuzzle,
  turnScramble,
  turnTop,
  U_TURN,
  yFoldOf,
} from "@cubehaus/algs/trainer";
import {
  CROSS_COLOURS,
  type CrossColour,
  crossColourOfFace,
  faceOfCrossColour,
  formatTime,
  isCrossColour,
  newId,
} from "@cubehaus/core";
import { holdingFaces, holdingWithBottom } from "@cubehaus/cube/holding";
import type { TrainerAttempt, TrainerCase } from "@cubehaus/storage";
import {
  createContext,
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { useAlgCells } from "../alg-cells";
import { algRows } from "../alg-list";
import { caseSetup } from "../alg-setup";
import { type AlgTable, algParts, algTable } from "../alg-table";
import type { AppView, createAppState } from "../app-state";
import {
  caseColour,
  catalogueGroups,
  groupName,
  previewFace,
} from "../catalogue";
import { readAlgChoices, writeAlgChoice } from "../db/alg-choices";
import {
  drillChangeWritten,
  noteDrillChange,
  replayDrillChanges,
} from "../db/drill-journal";
import { inMacDesktopApp } from "../desktop-widgets";
import { aimAngle, drillMemory, nextDrillCase } from "../drill-angles";
import {
  type DrillWalk,
  pickOther,
  type SessionEntry,
  sessionSummary,
  walkBack,
  walkForward,
  walkPush,
} from "../drill-session";
import { pairAngle } from "../f2l-cards";
import { haptic } from "../feel/haptics";
import { usePageTurn } from "../feel/page-turn";
import { HINT_GAP } from "../gesture-hints";
import { strayControl } from "../input/focus-intent";
import { learnGesture, nudge, takeHint } from "../input/hint-store";
import { isTouchScreen } from "../input/touch-screen";
import { DEFAULT_SWIPE, useSwipe } from "../input/use-swipe";
import type { Action } from "../keys/engine";
import { Help } from "../keys/Help";
import { standardSets, visibleMenus } from "../menu-visibility";
import {
  backToTimer,
  closeLevel,
  depthHere,
  levelHere,
  openLevel,
  replaceRoute,
} from "../navigation";
import { lessonOf, pairInfo } from "../pair-lesson";
import { matchPair, querySlot } from "../pair-search";
import { inPhoneApp } from "../phone-app";
import { formatRunning, nextDigit } from "../running";
import {
  CaseDiagram,
  SlotDiagram,
  TopDiagram,
  TwoDiagram,
} from "../scramble/TrainingDiagrams";
import {
  createTrainingClient,
  type TrainingClient,
  type WorkerLike,
} from "../scramble/training-client";
import type { Settings } from "../settings";
import type { Text } from "../text";
import {
  type AlgChoices,
  caseFigures,
  caseLabels,
  caseNickname,
  choiceOf,
  chooseAlg,
  type Drill,
  type DrillEvent,
  drillElapsed,
  drillStep,
  FAMILIES,
  type Family,
  familyOf,
  groupIn,
  groupMember,
  learntChoices,
  memberOf,
  myAlg,
  plainCaseId,
  plainSet,
  setWord,
  showCase,
  storedMember,
  type TrainSet,
  takeFirstCase,
  unmeasured,
} from "../train-state";
import { withOwn } from "../trainers/algorithms";
import {
  decodeDrill,
  delayCase,
  drawDelayed,
  type Later,
  leadFor,
  type Position,
} from "../trainers/drill-resume";
import { isExercise } from "../trainers/exercise";
import { LookCells } from "../trainers/LookBoard";
import { lookFigures } from "../trainers/look-memory";
import { lookWords } from "../trainers/look-words";
import {
  backInPractice,
  caseRoute,
  listRoute,
  PRACTICE,
  routeCase,
} from "../trainers/practice-stack";
import {
  Foot,
  Room,
  StartPlate,
  Tools,
  ToolsPlace,
  usePhone,
} from "../trainers/Round";
import { Setup, SetupRow } from "../trainers/Setup";
import {
  answerOrigin,
  takeCubeCase,
  visitCubeCase,
} from "../trainers/trainers-return";
import { WIDGET_SET_KEY, widgetsChanged } from "../widget-snapshot";
import { Choice } from "./Choice";
import { DrillResults } from "./DrillResults";
import { resultsWords } from "./drill-results-words";
import {
  type GroupedSet,
  isGrouped,
  loadGroupedSet,
  loadPlainSet,
  ollcpStickers,
  type SetGroup,
} from "./grouped-sets";
import { PairCards } from "./PairCards";
import { PairLesson } from "./PairLesson";
import { Segmented } from "./Segmented";
import { Switch } from "./Switch";
import { Tabs } from "./Tabs";
import "../design/safe-area.css";
import "../design/sheet.css";
import "../design/train.css";
import "../input/train-behavior.css";
import type { PersonalSet } from "@cubehaus/algs/base";
import {
  ownEntries,
  removePersonal,
  restorePersonal,
} from "../db/personal-algs";
import { readOwn } from "../paste/paste-client";
import type { OwnAlg } from "../paste/paste-work";
import { Back } from "./Back";
import { Chevron } from "./Chevron";

/**
 * The algorithm trainer: a set (PLL,
 * OLL, COLL) and a mode. Learn shows every case with its picture, how to recognise it and
 * its algorithms, and puts cases into drills. Drill shows the cases due first, as a
 * picture turned and recoloured at random or as a scramble; Review shows only the slow
 * and often missed ones. Attempts are stored apart from solves.
 */
/**
 * The set row: one word per set, or per family of sets (F2L's slots, last slot's two
 * inserts, the 2×2's top in one go over three bottoms), whose member is chosen at the far
 * end of Learn's `All` line.
 */
type Tab = TrainSet | Family;
/**
 * The puzzles in the order of the puzzle choice, each with the sets its row holds: the
 * 3×3, the 3×3 with one hand (its own algorithms for the same cases), the 2×2, and the
 * 4×4's and 5×5's parity, last two centres and last two edges.
 */
const PUZZLES: readonly TrainPuzzle[] = ["333", "333oh", "222", "444", "555"];
const PUZZLE_SETS: Record<TrainPuzzle, readonly Tab[]> = {
  "333": [...standardSets, "vls", "zbll", "sb"],
  "333oh": ["oh-pll", "oh-oll"],
  "222": ["two-oll", "two-pbl", "two-cll"],
  "444": ["four-parity", "four-l2c", "four-l2e"],
  "555": ["five-l2c", "five-l2e"],
};
/**
 * The 3×3's sets as their menu parts them: what most people learn stands first and short,
 * the long and special ones after it, and Roux's own two together.
 */
const FURTHER: readonly TrainSet[] = [
  "ls-right",
  "ls-front",
  "vls",
  "ollcp",
  "zbll",
];
const ROUX: readonly TrainSet[] = ["cmll", "sb"];
const isTwo = (set: TrainSet) => set.startsWith("two-");
const isBig = (set: TrainSet) => bigSize(set) !== null;
const isFamily = (tab: Tab): tab is Family => tab in FAMILIES;
/** Every set a route can open: the rows' own and each family's members. */
export const ROUTE_SETS: readonly TrainSet[] = PUZZLES.flatMap(
  (puzzle) => PUZZLE_SETS[puzzle],
).flatMap((tab) => (isFamily(tab) ? [...FAMILIES[tab].members] : [tab]));
/** The set a puzzle opens on: its row's first word. */
const firstSet = (
  puzzle: TrainPuzzle,
  hidden: AppView["settings"]["hiddenMenus"],
): TrainSet => {
  const tab = visibleMenus(PUZZLE_SETS[puzzle], hidden)[0] as Tab;
  return isFamily(tab) ? FAMILIES[tab].members[0] : tab;
};
/** The puzzle whose sets the trainer opens on for a timer session of an event. */
const puzzleOfEvent = (event: string | undefined): TrainPuzzle =>
  (PUZZLES as readonly string[]).includes(event ?? "")
    ? (event as TrainPuzzle)
    : "333";
const FAMILY_IDS = Object.keys(FAMILIES) as Family[];
const isF2l = (set: TrainSet) => slotOf(set) !== null;
const isLastSlot = (set: TrainSet) => set.startsWith("ls-") || set === "vls";
/** Sets whose drill scrambles come with their data. */
const shipsScrambles = (set: TrainSet) =>
  isTwo(set) || isBig(set) || set === "cmll" || set === "sb" || isGrouped(set);
/** The puzzle a set is for (OLLCP is the 3×3's). */
const puzzleFor = (set: TrainSet) => puzzleOf(set as SetId);

const showKey = "trainer.show";
const poolKey = (set: TrainSet) => `trainer.pool.${set}`;
const splitKey = "trainer.split";
/** F2L's pictures and scrambles on another cross colour (`trainer.f2lCross`). */
const f2lCrossKey = "trainer.f2lCross";
type Mode = "learn" | "drill" | "review";
/**
 * The tabs: the cases and their drill. Review is the drill on the cases that need it, one of
 * the drill's choices of cases, with an address of its own (`#/train/<set>/review`).
 */
const MODES = ["learn", "drill"] as const;
type App = ReturnType<typeof createAppState>;

export function parseTrainRoute(hash: string): {
  set: TrainSet;
  mode: Mode;
  /** A set of groups: the group in view, or null for its first list. */
  group: string | null;
} {
  const [, , set, mode, group] = hash.split("/");
  const known = ROUTE_SETS.includes(set as TrainSet)
    ? (set as TrainSet)
    : "pll";
  return {
    set: known,
    mode: mode === "drill" || mode === "review" ? mode : "learn",
    group: groupIn(known, group),
  };
}

const kindOf = (move: string) =>
  /^[xyz]/.test(move)
    ? "rotation"
    : // A big cube's inner layer (`2R`, `3R`) is a slice, as M is.
      /w|^[MES]|^[rludfb]|^\d/.test(move)
      ? "wide"
      : /2'?$/.test(move)
        ? "double"
        : move.endsWith("'")
          ? "prime"
          : "plain";

/**
 * An algorithm as code: its triggers grouped, each move in its hue. It breaks only
 * between units (`algUnits`), so a trigger is never cut and no move stands alone on a
 * line. Real spaces sit between the moves, so a copied algorithm reads as one.
 */
function Alg({ moves }: { moves: string }) {
  const units = algUnits(moves);
  const gap = (piece: AlgPiece) =>
    piece.cont ? " " : <span data-part="train-gap"> </span>;
  return (
    <>
      {/* Read as one line, not move by move. */}
      <span data-heard>{moves}</span>
      <span data-part="train-moves" aria-hidden="true">
        {units.map((unit, u) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: units are positional.
          <Fragment key={u}>
            {u > 0 && gap(unit[0] as AlgPiece)}
            <span data-part="train-unit">
              {unit.map((piece, g) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: pieces are positional.
                <Fragment key={g}>
                  {g > 0 && gap(piece)}
                  <span
                    data-part="train-group"
                    data-trigger={piece.trigger ? "" : undefined}
                  >
                    {piece.moves.map((move, m) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: moves are positional.
                      <Fragment key={m}>
                        {m > 0 && " "}
                        <span data-move={kindOf(move)}>{move}</span>
                      </Fragment>
                    ))}
                  </span>
                </Fragment>
              ))}
            </span>
          </Fragment>
        ))}
      </span>
    </>
  );
}

/**
 * The setup and the algorithms of a case as one table (alg-table.ts). How many moves stand
 * on a line follows from the width there is, so it is measured before the first paint and
 * again as the width or the size of the text changes.
 */
function CaseTable({
  table,
  children,
}: {
  table: AlgTable;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const cells = useAlgCells(box, table);
  return (
    <div
      ref={box}
      data-part="train-table"
      data-held={table.held ? "" : undefined}
      style={cells}
    >
      {children}
    </div>
  );
}

/** The moves of a row, each in its cell (alg-table.ts). One ink: a turn of the whole cube
    is quieter, for the hands turn no side there. */
function AlgCells({ moves }: { moves: string[] }) {
  return (
    <span data-part="train-moves" data-cells aria-hidden="true">
      {moves.map((move, m) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: moves are positional.
        <Fragment key={m}>
          {m > 0 && " "}
          <span data-turn={/^[xyz]/.test(move) ? "cube" : undefined}>
            {move}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/**
 * Where an algorithm starts on a set's picture (start.ts): the turn of the top before it
 * and a leading y are the picture's, not the hands'.
 */
const startIn = (set: string, alg: { moves: string; auf: number }) =>
  startOf(alg, yFoldOf(set));

/**
 * One algorithm in the case view: the moves from the picture as it stands. The person's own
 * algorithm starts where the picture stands; another one, listed under it, keeps the turn
 * of the top it needs from there (`from`, the picture's start), in a column of its own.
 */
function AlgLine({
  set,
  alg,
  words,
  from,
  held: apart = false,
  as: Tag = "li",
}: {
  set: string;
  alg: TrainerCaseData["algs"][number];
  words: Text;
  from?: Start | undefined;
  /** The table has a column for a turn of the whole cube before the moves. */
  held?: boolean;
  /** `span` inside a control (the algorithm's choice). */
  as?: "li" | "span";
}) {
  const own = startIn(set, alg);
  const before = from ? (own.turns - from.turns + 4) % 4 : 0;
  // A 2×2 algorithm held another way than the picture: the y stays written.
  const turned = from ? (own.rotation - from.rotation + 4) % 4 : 0;
  const moves = [["", "y", "y2", "y'"][turned], own.moves]
    .filter(Boolean)
    .join(" ");
  const { held, body } = algParts(moves);
  return (
    <Tag data-part="train-alg">
      {/* Read as one line, not move by move. */}
      <span data-heard>
        {[U_TURN[before], moves].filter(Boolean).join(" ")}
      </span>
      {before > 0 && (
        <span data-part="train-auf" aria-hidden="true">
          {U_TURN[before]}
        </span>
      )}
      {held && apart && (
        <span data-part="train-held" data-turn="cube" aria-hidden="true">
          {held}
        </span>
      )}
      <AlgCells moves={held && !apart ? [held, ...body] : body} />
      <span data-part="train-count" data-heard>
        {words.train.moves(alg.metrics.moves - own.dropped)}
      </span>
    </Tag>
  );
}

/**
 * The setup: the moves that bring a solved cube to the case at the angle the chosen
 * algorithm starts from (alg-setup.ts). A press copies them.
 */
function SetupLine({
  setup,
  words,
  tabIndex,
}: {
  setup: string;
  words: Text;
  tabIndex: number | undefined;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (copied === null) return;
    const gone = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(gone);
  }, [copied]);
  if (!setup) return null;
  const done = copied === setup;
  return (
    <button
      type="button"
      data-part="train-setup"
      data-action="train-setup"
      data-value={setup}
      tabIndex={tabIndex}
      onClick={() =>
        void navigator.clipboard.writeText(setup).then(
          () => setCopied(setup),
          () => undefined,
        )
      }
    >
      <span data-part="train-setup-name">{words.train.setup}</span>
      <span data-part="train-alg">
        <span data-heard>{setup}</span>
        <AlgCells moves={setup.split(" ")} />
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {done ? (
            <path d="M5.5 12.5l4.25 4.25L18.5 8" />
          ) : (
            <path d="M9 9h9.25v10.25H9zM6 15.25H5.25V4.75H14.5v.75" />
          )}
        </svg>
      </span>
      <span data-heard role="status">
        {done ? words.history.copied : ""}
      </span>
    </button>
  );
}
/** A finger that moves 12 px this early is a drag; later it may waver as far as `DRAG_PX`. */
const DRAG_WITHIN_MS = 250;
const DRAG_PX = 28;
/** How long the setup's tick stands after a copy. */
const COPIED_MS = 1600;

/**
 * The case's algorithms, all of them on the page (owner, 2026-12-16 and 2026-12-22) in the
 * order the data gives. The one it starts with carries a star; the person's own choice is
 * the lit row and is shown and drilled everywhere from then on. A press on the starred one
 * gives the choice back. Each of the person's own (aw-51) carries Remove, with Undo after
 * it; adding one's own opens the paste screen for the case. A long list shows its first
 * rows (alg-list.ts) and opens in place; the next case, and this one opened again, stand
 * folded.
 */
function AlgChoice({
  set,
  c,
  held,
  choices,
  words,
  from,
  tabIndex,
  onChoose,
  own,
  onRemove,
  undo,
}: {
  set: TrainSet;
  c: TrainerCaseData;
  held: boolean;
  choices: AlgChoices;
  words: Text;
  from: Start | undefined;
  tabIndex: number | undefined;
  onChoose(moves: string): void;
  /** The person's own algorithms among the case's (aw-51), by their moves. */
  own: ReadonlySet<string>;
  onRemove(moves: string): void;
  /** An own algorithm just taken from this case: a few seconds to put it back. */
  undo: (() => void) | null;
}) {
  const t = words.train;
  const mine = myAlg(c, choices, set);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The rows stand still under the finger: what was in use as the case opened decides
  // which are in sight, not each press.
  const [entered, setEntered] = useState(mine);
  const { folded, all } = useMemo(
    () => algRows(c.id, c.algs, entered, (alg) => own.has(alg.moves)),
    [c, entered, own],
  );
  const rows = open ? all : folded;
  if (!rows.some((row) => row.alg === mine)) setEntered(mine);
  const more = all.length - folded.length;
  return (
    <div data-part="train-algs">
      <div
        ref={list}
        role="radiogroup"
        aria-label={t.algorithm}
        data-part="train-alg-list"
      >
        {rows.map(({ alg }, index) => (
          <div
            key={alg.moves}
            data-part="train-alg-row"
            data-on={alg === mine ? "" : undefined}
          >
            {/* biome-ignore lint/a11y/useSemanticElements: a line of moves, pressed as a whole. */}
            <button
              type="button"
              role="radio"
              data-action="train-alg"
              data-value={alg.moves}
              aria-checked={alg === mine}
              tabIndex={tabIndex ?? (alg === mine ? 0 : -1)}
              onClick={() => {
                if (alg !== mine) onChoose(alg.moves);
              }}
              onKeyDown={(key) => {
                const by =
                  key.key === "ArrowDown" ? 1 : key.key === "ArrowUp" ? -1 : 0;
                const next = by && rows[index + by]?.alg;
                if (!next) return;
                key.preventDefault();
                onChoose(next.moves);
                requestAnimationFrame(() =>
                  list.current
                    ?.querySelector<HTMLElement>('[aria-checked="true"]')
                    ?.focus(),
                );
              }}
            >
              <span data-part="train-star">
                {alg === c.algs[0] && (
                  <>
                    <svg viewBox="0 0 12 12" aria-hidden="true">
                      <path d="M6 .9l1.55 3.2 3.5.48-2.55 2.44.63 3.48L6 8.8l-3.13 1.7.63-3.48L.95 4.58l3.5-.48z" />
                    </svg>
                    <span data-heard>{t.defaultAlg}</span>
                  </>
                )}
              </span>
              <AlgLine
                as="span"
                set={set}
                alg={alg}
                words={words}
                from={alg === mine ? undefined : from}
                held={held}
              />
            </button>
            {own.has(alg.moves) && (
              <button
                type="button"
                data-look="icon"
                data-action="train-own-remove"
                aria-label={t.removeOwn}
                title={t.removeOwn}
                tabIndex={tabIndex}
                onClick={() => onRemove(alg.moves)}
              >
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                >
                  <path d="M7 7l10 10M17 7L7 17" />
                </svg>
              </button>
            )}
          </div>
        ))}
      </div>
      {!open && more > 0 && (
        <button
          type="button"
          data-action="train-alg-more"
          tabIndex={tabIndex}
          onClick={(event) => {
            setOpen(true);
            // From the keys: on to the list the row has opened into.
            if (event.detail === 0)
              list.current
                ?.querySelector<HTMLElement>('[aria-checked="true"]')
                ?.focus({ preventScroll: true });
          }}
        >
          {t.moreAlgs(more)}
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d="M3 4.75L6 7.75L9 4.75" />
          </svg>
        </button>
      )}
      {undo && (
        <p data-part="train-own-undo" role="status">
          <span>{t.ownRemoved}</span>
          <button
            type="button"
            data-look="plate"
            data-size="compact"
            data-action="train-own-undo"
            tabIndex={tabIndex}
            onClick={undo}
          >
            {words.undo}
          </button>
        </p>
      )}
      {/* The paste screen does not read the second block's last pair. */}
      {set !== "sb" && (
        <a
          href={`#/train/paste/${set}/${c.id}`}
          data-look="plate"
          data-size="compact"
          data-action="train-own-add"
          tabIndex={tabIndex}
        >
          {t.addOwn}
        </a>
      )}
    </div>
  );
}

/** How long Undo stands after an own algorithm is removed. */
const UNDO_MS = 8000;

/** Escape with an open choice or sheet over the case closes that alone. */
const listOpen = (event: KeyboardEvent) =>
  document.querySelector("dialog[open]") !== null ||
  (event.target instanceof Element &&
    event.target.closest('[role="combobox"][aria-expanded="true"]') !== null);

/** The colours of the faces as the person holds the cube, for every picture here. */
export const Held = createContext<Record<string, string> | undefined>(
  undefined,
);

/**
 * A case's picture: a last-slot case as its top is read (the pair in colour, the corners
 * up or not; seen from above the slot, 26 cases at 60 px looked alike), every other as
 * `pictureOf` draws it after `turns` U turns (and a 2×2's `rotation` turns y).
 */
const stickersOf = (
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
const stickersAt = (set: TrainSet, c: TrainerCaseData, alg?: Start) =>
  recolour(
    stickersOf(set, c, alg?.turns ?? 0, alg?.rotation ?? 0),
    caseColour(set, c),
  );

function Picture({
  set,
  stickers,
  arrows = false,
}: {
  set: TrainSet;
  stickers: string;
  /** PLL: arrows on the top for which piece goes where. */
  arrows?: boolean;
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

export function Train({
  app,
  view,
  words,
  route,
}: {
  app: App;
  view: AppView;
  words: Text;
  route: string;
}) {
  const t = words.train;
  const lesson = lessonOf(route);
  const parsed = parseTrainRoute(route);
  const { mode, group } = parsed;
  const set = lesson?.set ?? parsed.set;
  const review = answerOrigin(route);
  const hidden = view.settings.hiddenMenus;
  // The way in from the timer (`#/train`, no set named) opens on the timer's puzzle where
  // it has sets: a 2×2 session opens the 2×2's. A set chosen here names itself in the
  // address, so the choice holds for the rest of the visit.
  const timerEvent = view.current?.event;
  const sessionOpening = view.dbState === null;
  // Back from anywhere, the set and the mode left are kept (for the visit), unless the
  // timer is on another puzzle that has sets of its own.
  useLayoutEffect(() => {
    if ((route !== "#/train" && route !== "#/train/") || sessionOpening) return;
    const timerPuzzle = puzzleOfEvent(timerEvent);
    const kept = keptRoute();
    replaceRoute(
      kept &&
        !hidden.some((id) => id === familyOf(parseTrainRoute(kept).set)) &&
        (timerPuzzle === "333" ||
          puzzleFor(parseTrainRoute(kept).set) === timerPuzzle)
        ? kept
        : `#/train/${firstSet(timerPuzzle, hidden)}/learn`,
    );
  }, [route, timerEvent, sessionOpening, hidden]);
  useEffect(() => {
    if (
      route.startsWith("#/train/") &&
      !lessonOf(route) &&
      routeCase(route) === null
    )
      keepRoute(route);
  }, [route]);
  // A case drilled on its own, from its page: the drill runs it alone until the way on.
  const drillOnly = mode === "drill" ? routeCase(route) : null;
  const [loaded, setLoaded] = useState<{
    set: TrainSet;
    cases: readonly TrainerCaseData[];
  }>();
  // Slot ids are storage keys, not separate lists to navigate. Keep the
  // open number, scroll position and keyboard across a change of slot.
  const [pairSwitch, setPairSwitch] = useState<PairSwitch | null>(null);
  const inPairs = isF2l(set) && mode === "learn";
  useEffect(() => {
    if (pairSwitch && !inPairs) setPairSwitch(null);
  }, [inPairs, pairSwitch]);
  // A set of groups: its index (the first list), then a group's algorithms as asked for.
  const [index, setIndex] = useState<GroupedSet | null>(null);
  const [groupData, setGroupData] = useState<
    ReadonlyMap<string, readonly TrainerCaseData[]>
  >(new Map());
  useEffect(() => {
    let stale = false;
    if (isGrouped(set))
      void loadGroupedSet(set).then((found) => {
        if (stale) return;
        setGroupData(new Map());
        setIndex(found);
      });
    else
      void loadPlainSet(set).then((cases) => {
        if (!stale) setLoaded({ set, cases });
      });
    return () => {
      stale = true;
    };
  }, [set]);
  const store = app.trainer();
  const stored = app.storedSettings();
  const [rows, setRows] = useState<TrainerCase[] | null>(null);
  const membershipWrites = useRef<Promise<unknown>>(Promise.resolve());
  const [pendingWrites, setPendingWrites] = useState(0);
  const active = useRef({ set, store });
  active.current = { set, store };
  const [attempts, setAttempts] = useState<TrainerAttempt[]>([]);
  // How the drill shows a case: remembered, changed at the drill's foot.
  const [byPicture, setByPicture] = useState<boolean | null>(null);
  // The algorithm each case is learnt with, when not the best one (setting `trainer.algs`).
  const [choices, setChoices] = useState<AlgChoices>({});
  // The person's own algorithms for the set (aw-51), stored apart and read for their
  // cases in the paste worker; `ownRead` reads them again after one is taken away.
  const [own, setOwn] = useState<{
    set: TrainSet;
    algs: readonly OwnAlg[];
  } | null>(null);
  const [ownRead, setOwnRead] = useState(0);
  // An own algorithm just taken away: Undo stands under its case's list for a while.
  const [removed, setRemoved] = useState<{
    set: TrainSet;
    caseId: string;
    moves: string;
    was: Record<string, string>;
    main: boolean;
  } | null>(null);
  useEffect(() => {
    if (!removed) return;
    const gone = setTimeout(() => setRemoved(null), UNDO_MS);
    return () => clearTimeout(gone);
  }, [removed]);
  useEffect(() => {
    if (!stored || ownRead < 0) return;
    let stale = false;
    void ownEntries(stored)
      .then((all) => readOwn(all.filter((r) => r.set === set)))
      .then((algs) => {
        if (!stale) setOwn({ set, algs });
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [stored, set, ownRead]);
  // Drill the person's own cases, or the whole set: remembered per set.
  const [whole, setWhole] = useState<boolean | null>(null);
  // Split: the first press marks the case recognised (off unless chosen; remembered).
  const [split, setSplit] = useState(false);
  // The trainer's keys, listed on `?`.
  const [keysOpen, setKeysOpen] = useState(false);
  // Each family's member last chosen (F2L's slot, last slot's insert, the 2×2's bottom):
  // its word in the set row opens that one.
  const [members, setMembers] = useState<Partial<Record<Family, string>>>({});
  const ru = view.settings.language === "ru";
  // F2L on a chosen cross colour: the whole cube turned so that colour is at the bottom,
  // so every picture recolours by one rotation and each case keeps its slot. The person's
  // own colour (the one held at the bottom) unless another is chosen.
  const [f2lCross, setF2lCross] = useState<CrossColour | null>(null);
  const ownCross = crossColourOfFace(holdingFaces(view.settings.holding).D);
  const cross = f2lCross ?? ownCross;
  const holding =
    isF2l(set) && cross !== ownCross
      ? holdingWithBottom(view.settings.holding, faceOfCrossColour(cross))
      : view.settings.holding;
  const faces = useMemo(() => holdingFaces(holding), [holding]);

  // While the database opens there is no store yet: wait for it rather than draw the
  // cases without it and again with it, which would drop a case opened in between.
  const opening = view.dbState === null;
  useEffect(() => {
    let stale = false;
    setRows(null);
    if (!store && opening) return;
    if (!store) {
      setRows([]);
      setByPicture(true);
      setWhole(false);
      return;
    }
    void Promise.all([
      membershipWrites.current
        .then(() => replayDrillChanges(store))
        .then(() => store.cases(set)),
      store.attempts(set),
      stored?.get(showKey) ?? null,
      stored?.get(poolKey(set)) ?? null,
      stored ? readAlgChoices(stored) : {},
      stored?.get(splitKey) ?? null,
      Promise.all(FAMILY_IDS.map((f) => stored?.get(FAMILIES[f].key) ?? null)),
      stored?.get(f2lCrossKey) ?? null,
    ]).then(([c, a, show, pool, algs, splitOn, chosen, crossWas]) => {
      if (stale) return;
      setRows(c);
      setAttempts(a);
      setByPicture(show !== "scramble");
      setWhole(pool === "all");
      setChoices(algs);
      setSplit(splitOn === "on");
      setMembers(
        Object.fromEntries(
          FAMILY_IDS.map((f, i) => [f, storedMember(f, chosen[i] ?? null)]),
        ),
      );
      setF2lCross(isCrossColour(crossWas) ? crossWas : null);
    });
    return () => {
      stale = true;
    };
  }, [store, stored, set, opening]);

  // One step back: to the drill whose answer was looked up, from a drilled case to the
  // case, from the list to Practice, or to the timer where Practice is hidden.
  const homeless = hidden.includes("trainers");
  // The drill stands on a case, even once it has gone on to the other cases.
  const overCase =
    drillOnly ??
    (mode === "drill" && levelHere() === "drill"
      ? readSession(caseKey(set))
      : null);
  // A group's cases stand on the set's first list.
  const overGroups = mode === "learn" && group !== null && isGrouped(set);
  const leave = () => {
    if (review) history.back();
    else if (homeless && !overCase && !overGroups) backToTimer();
    else backInPractice();
  };
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    function close(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (event.key === "?" && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        setKeysOpen((open) => !open);
        return;
      }
      if (event.key !== "Escape") return;
      leaveRef.current();
    }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);

  // The set a word in the row opens: a family's member last chosen, or the set itself.
  const setOfTab = (id: Tab): TrainSet =>
    isFamily(id) ? memberOf(id, storedMember(id, members[id] ?? null)) : id;
  // The trainer widget (phone, Mac desktop) shows one set (setting `trainer.widget`),
  // chosen by a long press on the set's word. OLLCP is listed a group at a time, so its
  // word gives OLL.
  const phone = inPhoneApp() || inMacDesktopApp();
  const widgetSetOf = (id: TrainSet): string => (id === "ollcp" ? "oll" : id);
  // The widget reads the sets that load whole.
  const hasWidget = (id: TrainSet) => !["vls", "zbll", "sb"].includes(id);
  const [widgetSet, setWidgetSet] = useState<string | null>(null);
  const [setMenu, setSetMenu] = useState<TrainSet | null>(null);
  // The sets' sheet (the narrowest phone), opened from the open set's word.
  const [setSheet, setSetSheet] = useState(false);
  const [filterPlace, setFilterPlace] = useState<HTMLElement | null>(null);
  const setOpener = useRef<HTMLButtonElement>(null);
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const setSheetBox = useRef<HTMLDialogElement>(null);
  const closeSetSheet = () => {
    setSetSheet(false);
    setSetMenu(null);
    requestAnimationFrame(() =>
      setOpener.current?.focus({ preventScroll: true }),
    );
  };
  useEffect(() => {
    const sheet = setSheetBox.current;
    if (!setSheet || !sheet || sheet.open) return;
    // With a pointer the sets are a table under their plate (design/train.css).
    const plate = setOpener.current?.getBoundingClientRect();
    if (plate) {
      sheet.style.setProperty("--at-left", `${plate.left}px`);
      sheet.style.setProperty("--at-top", `${plate.bottom + 8}px`);
    }
    sheet.showModal();
  }, [setSheet]);
  const swallowSetClick = useRef(false);
  useEffect(() => {
    if (!phone || !stored) return;
    let stale = false;
    void stored.get(WIDGET_SET_KEY).then((value) => {
      if (!stale) setWidgetSet(value || null);
    });
    return () => {
      stale = true;
    };
  }, [phone, stored]);
  // The cases as stored changed (put in drills, taken out, rescheduled by an attempt).
  useEffect(() => {
    if (phone && rows) widgetsChanged();
  }, [phone, rows]);
  const chooseWidgetSet = (next: string | null) => {
    setWidgetSet(next);
    void stored?.set(WIDGET_SET_KEY, next ?? "").then(widgetsChanged);
  };
  function pressSet(id: TrainSet, down: ReactPointerEvent) {
    const { clientX, clientY, pointerId } = down;
    const stop = () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    const move = (event: PointerEvent) => {
      if (
        event.pointerId === pointerId &&
        Math.hypot(event.clientX - clientX, event.clientY - clientY) > 8
      )
        stop();
    };
    // As long as a session tile's press.
    const timer = setTimeout(() => {
      stop();
      swallowSetClick.current = true;
      haptic("lift");
      setSetMenu(id);
    }, 450);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }
  // The menu stays on screen (moved in from a side), and a press elsewhere closes it.
  const setMenuBox = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    const box = element.getBoundingClientRect();
    const margin = 8;
    const shift =
      box.left < margin
        ? margin - box.left
        : box.right > innerWidth - margin
          ? innerWidth - margin - box.right
          : 0;
    if (shift) element.style.setProperty("--shift", `${shift}px`);
  }, []);
  useEffect(() => {
    if (setMenu === null) return;
    const close = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest('[data-part="switch-menu"]')
      )
        return;
      setSetMenu(null);
      swallowSetClick.current = false;
    };
    // After the press that opened it has ended.
    const armed = setTimeout(
      () => window.addEventListener("pointerdown", close),
      0,
    );
    return () => {
      clearTimeout(armed);
      window.removeEventListener("pointerdown", close);
    };
  }, [setMenu]);

  // A mode keeps the open group; another set, or the way back to the first list, leaves it.
  const go = (next: { set?: TrainSet; mode?: Mode; group?: string | null }) => {
    const to = next.set ?? set;
    const at =
      next.group !== undefined ? next.group : to === set ? group : null;
    const hash = `#/train/${to}/${next.mode ?? mode}${
      isGrouped(to) && at !== null ? `/${at}` : ""
    }`;
    // A group is a level over its first list: an entry of its own. A set or a mode
    // is a tab of the one screen: the address is replaced, so Back leaves Algorithms in
    // one step, as its way back does.
    if (next.group !== undefined && next.group !== null && next.group !== group)
      location.hash = hash;
    else replaceRoute(hash);
  };

  // An open group loads as a unit. At the first level, the practice order needs only
  // the index, and the chosen case's algorithms arrive before the other groups.
  const grouped = index?.set === set ? index : null;
  useEffect(() => {
    if (!grouped || group === null || groupData.has(group)) return;
    let stale = false;
    void grouped.loadGroup(group).then((found) => {
      if (!stale) setGroupData((was) => new Map(was).set(group, found));
    });
    return () => {
      stale = true;
    };
  }, [group, grouped, groupData]);
  // A link that names a case and not its group: the case stands in its group all the same.
  useLayoutEffect(() => {
    const id = routeCase(route);
    const from = id && group === null ? grouped?.groupOf.get(id) : undefined;
    if (id && from)
      replaceRoute(
        caseRoute(set, from, id, mode === "learn" ? "learn" : "drill"),
      );
  }, [route, group, grouped, set, mode]);
  const openGroup = grouped?.groups.find((g) => g.id === group) ?? null;
  const groupLoaded = group === null || groupData.has(group);
  const shipped = useMemo(() => {
    if (!isGrouped(set)) return loaded?.set === set ? loaded.cases : null;
    if (!grouped) return null;
    return openGroup
      ? (groupData.get(openGroup.id) ?? openGroup.cases)
      : grouped.listed;
  }, [set, loaded, grouped, openGroup, groupData]);
  // The person's own algorithms join their cases' lists after the shipped ones.
  const ownAlgs = own?.set === set ? own.algs : null;
  const cases = useMemo(
    () => (shipped && ownAlgs ? withOwn(shipped, ownAlgs) : shipped),
    [shipped, ownAlgs],
  );
  const ownKeys = useMemo(
    () => new Set(ownAlgs?.map((a) => `${a.caseId}/${a.moves}`)),
    [ownAlgs],
  );
  const loadPracticeCase = useMemo(() => {
    if (group !== null || !grouped || mode === "learn") return undefined;
    const groups = whole
      ? grouped.groups.map((g) => g.id)
      : [...new Set(rows?.map((row) => grouped.groupOf.get(row.caseId)))];
    let prefetching = false;
    return async (id: string) => {
      const from = grouped.groupOf.get(id);
      if (from === undefined) return undefined;
      const found = await grouped.loadGroup(from);
      if (!prefetching) {
        prefetching = true;
        for (const other of groups)
          if (other !== undefined && other !== from)
            void grouped.loadGroup(other).catch(() => {
              // The case can try again when drawn.
            });
      }
      const c = found.find((each) => each.id === id);
      return c && ownAlgs ? withOwn([c], ownAlgs)[0] : c;
    };
  }, [group, mode, grouped, whole, rows, ownAlgs]);
  // A drill of one group holds that group's cards alone.
  const scoped = useMemo(() => {
    if (!openGroup || rows === null) return rows;
    const ids = new Set(openGroup.cases.map((c) => c.id));
    return rows.filter((r) => ids.has(r.caseId));
  }, [openGroup, rows]);
  const learning = useMemo(() => new Set(rows?.map((r) => r.caseId)), [rows]);
  const bottoms = words.train.memberWords["two-cll"];
  // OLLCP's group with nothing to orient, and its cases (`Skip 1`).
  const skipWord = words.train.skip;
  const labels = useMemo(
    () => caseLabels(set, cases ?? [], bottoms, skipWord, t.noEdges),
    [set, cases, bottoms, skipWord, t.noEdges],
  );
  // What each case shows: the person's own choice, else the algorithm they learnt it with.
  const learnt = useMemo(
    () => learntChoices({}, set, attempts),
    [set, attempts],
  );
  const shownChoices = useMemo(
    () => learntChoices(choices, set, attempts),
    [choices, set, attempts],
  );
  const family = familyOf(set);

  const puzzle = puzzleFor(set);
  // A set's name: the interface's own where it is a word (`Parity`), a member of a family
  // by its own (`OLLCP`, `LS F' U F`, `CLL Adj`), else its letters.
  const setName = (id: TrainSet) => {
    const tab = familyOf(id);
    const word =
      (t.setWords as Partial<Record<string, string>>)[tab] ?? setWord(tab);
    if (!isFamily(tab) || tab === "f2l") return word;
    if (tab === "oll" || tab === "coll") return setWord(id);
    const member = choiceOf(tab, id);
    // Winter Variation is the R U' R' insert's own name.
    return member === "solved" || (tab === "ls" && member === "right")
      ? word
      : `${word} ${t.memberWords[tab][member as never]}`;
  };
  // The sets a word of the menus stands for: each member of a family by itself, but F2L's
  // four slots, which are one list with the slot chosen on a case's page.
  const membersOf = (tab: Tab): readonly TrainSet[] =>
    tab === "f2l"
      ? [setOfTab(tab)]
      : isFamily(tab)
        ? FAMILIES[tab].members
        : [tab];
  // A family's member chosen is kept under its setting, so every way into the family
  // opens it. One setting may stand for two families (the hand, for one-handed PLL and OLL).
  const keepMember = (f: Family, next: string) => {
    setMembers((was) => ({
      ...was,
      ...Object.fromEntries(
        FAMILY_IDS.filter(
          (other) => FAMILIES[other].key === FAMILIES[f].key,
        ).map((other) => [other, next]),
      ),
    }));
    void stored?.set(FAMILIES[f].key, next);
  };
  const groupTitle = (of: TrainSet, id: string): string =>
    of === "ollcp"
      ? id === "0"
        ? skipWord
        : `OLL ${id}`
      : of === "vls"
        ? id === "none"
          ? t.noEdges
          : id.toUpperCase().replace("-", " ")
        : groupName({ pi: "Pi" }[id] ?? id.toUpperCase(), ru);
  const chooseSet = (id: TrainSet) => {
    const tab = familyOf(id);
    if (isFamily(tab)) keepMember(tab, choiceOf(tab, id));
    go({ set: id });
  };
  // The sheet's parts: a puzzle each, the 3×3's in three.
  const setSections = PUZZLES.flatMap((id) => {
    const sets = visibleMenus(PUZZLE_SETS[id], hidden, family).flatMap(
      membersOf,
    );
    if (id !== "333") return [{ id: id as string, name: t.puzzles[id], sets }];
    return [
      {
        id: "333",
        name: t.puzzles["333"],
        sets: sets.filter((x) => !FURTHER.includes(x) && !ROUX.includes(x)),
      },
      {
        id: "further",
        name: t.further,
        sets: FURTHER.filter((x) => sets.includes(x)),
      },
      { id: "roux", name: "Roux", sets: ROUX.filter((x) => sets.includes(x)) },
    ];
  });
  // A set in the sheet.
  const setItem = (id: TrainSet) => {
    const word = (
      <button
        type="button"
        data-action="train-set"
        data-set={id}
        aria-pressed={familyOf(id) === "f2l" ? isF2l(set) : id === set}
        // The same word stands under two puzzles (`OLL`): said with its own.
        aria-label={
          puzzleFor(id) !== "333"
            ? `${t.puzzles[puzzleFor(id)]} ${setName(id)}`
            : undefined
        }
        onPointerDown={
          phone && hasWidget(id) ? (event) => pressSet(id, event) : undefined
        }
        onClick={() => {
          if (swallowSetClick.current) {
            swallowSetClick.current = false;
            return;
          }
          closeSetSheet();
          if (id !== set) chooseSet(id);
        }}
      >
        {setName(id)}
      </button>
    );
    // The phone app only: a long press on the word opens its one action, the session
    // tiles' menu.
    if (!phone || !hasWidget(id)) return word;
    const chosen = widgetSet === widgetSetOf(id);
    return (
      <span data-part="train-set-item">
        {word}
        {setMenu === id && (
          <span data-part="switch-menu" role="menu" ref={setMenuBox}>
            <button
              type="button"
              role="menuitem"
              data-action="train-widget"
              onClick={() => {
                setSetMenu(null);
                chooseWidgetSet(chosen ? null : widgetSetOf(id));
              }}
            >
              {chosen ? t.widgetRemove : t.widgetShow}
            </button>
          </span>
        )}
      </span>
    );
  };
  return (
    <Held.Provider value={faces}>
      <ToolsPlace.Provider value={tools}>
        <main data-no-timer data-look="page" data-part="train" data-mode={mode}>
          <header data-part="train-top">
            <Back
              href={
                review?.route ??
                (overCase
                  ? caseRoute(set, group, overCase)
                  : overGroups
                    ? listRoute(set)
                    : homeless
                      ? "#/"
                      : PRACTICE)
              }
              data-action="train-close"
              onClick={
                homeless && !review && !overCase && !overGroups
                  ? undefined
                  : (event) => {
                      event.preventDefault();
                      leave();
                    }
              }
            >
              {review
                ? review.set.toUpperCase()
                : overCase
                  ? (labels.get(overCase) ?? overCase)
                  : overGroups
                    ? setWord(set)
                    : homeless
                      ? words.timer
                      : ru
                        ? "Практика"
                        : "Practice"}
            </Back>
            <h1>{t.title}</h1>
            {/* The set in view names the page; its plate opens every puzzle's sets. */}
            <button
              ref={setOpener}
              type="button"
              data-action="train-set-open"
              data-look="plate"
              data-size="compact"
              data-set={set}
              aria-haspopup="dialog"
              aria-expanded={setSheet}
              onClick={() => setSetSheet(true)}
            >
              {puzzle !== "333" && (
                <span data-part="train-set-of">{t.puzzles[puzzle]}</span>
              )}
              {setName(set)}
            </button>
            {mode !== "learn" && <Tools at={setTools} />}
          </header>
          <div data-part="train-bar">
            <Tabs
              part="train-mode-tabs"
              ids={MODES}
              selected={mode === "learn" ? "learn" : "drill"}
              label={t.title}
              name={(id) => t.modes[id]}
              choose={(id) => go({ mode: id })}
              item={(id) => ({ "data-action": "train-mode", "data-mode": id })}
            />
            {/* Learn's own choices stand on the same line (it draws them here). */}
            <div data-part="train-filter" ref={setFilterPlace} />
          </div>
          {cases === null ||
          rows === null ||
          scoped === null ||
          byPicture === null ||
          whole === null ? null : mode === "learn" ? (
            <Learn
              filterPlace={filterPlace}
              pairSwitch={pairSwitch?.set === set ? pairSwitch : null}
              onPairSwitch={setPairSwitch}
              key={lesson ? route : set}
              set={set}
              cases={cases}
              index={
                grouped && {
                  groups: grouped.groups,
                  open: openGroup,
                  loading: !groupLoaded,
                  nameOf: (id) => groupTitle(set, id),
                  onGroup: (id) => go({ group: id }),
                }
              }
              learning={learning}
              onView={() => app.activity.note("algorithmsViewed")}
              onDrillCase={(id) => {
                writeSession(caseKey(set), id);
                // The drill stands on the case, and the way back leads to it.
                openLevel("drill");
                replaceRoute(caseRoute(set, group, id, "drill"));
              }}
              attempts={attempts}
              words={words}
              ru={ru}
              precision={view.settings.precision}
              labels={labels}
              choices={shownChoices}
              onChoose={(c, moves) => {
                setChoices((was) => chooseAlg(was, set, c, moves, learnt));
                if (!stored) return;
                const key = `${set}/${c.id}`;
                const mine = chooseAlg({}, set, c, moves, learnt)[key];
                writeAlgChoice(stored, key, mine ?? null);
                app.activity.note("algorithmsMarked");
              }}
              own={ownKeys}
              undoOwn={
                removed?.set === set && stored
                  ? {
                      caseId: removed.caseId,
                      run: () => {
                        const { caseId, moves, was, main } = removed;
                        setRemoved(null);
                        void restorePersonal(stored, was)
                          .then(() => {
                            setOwnRead((n) => n + 1);
                            if (!main) return;
                            const key = `${set}/${caseId}`;
                            setChoices((all) => ({ ...all, [key]: moves }));
                            writeAlgChoice(stored, key, moves);
                          })
                          .catch(() => undefined);
                      },
                    }
                  : null
              }
              onRemoveOwn={(c, moves) => {
                if (!stored) return;
                const key = `${set}/${c.id}`;
                const main = shownChoices[key] === moves;
                if (main) {
                  setChoices((was) => {
                    const next = { ...was };
                    delete next[key];
                    return next;
                  });
                  writeAlgChoice(stored, key, null);
                }
                void removePersonal(stored, {
                  set: set as PersonalSet,
                  caseId: c.id,
                  moves,
                })
                  .then((was) => {
                    setOwnRead((n) => n + 1);
                    setRemoved({ set, caseId: c.id, moves, was, main });
                  })
                  .catch(() => undefined);
              }}
              cross={isF2l(set) ? cross : null}
              crossOrder={crossOrder(ownCross)}
              onCross={(next) => {
                setF2lCross(next);
                void stored?.set(f2lCrossKey, next);
              }}
              onMember={(f, next) => {
                keepMember(f, next);
                go({ set: memberOf(f, next as never) });
              }}
              onDrill={(added, removed) => {
                if (!store)
                  return Promise.reject(new Error("Database unavailable"));
                setPendingWrites((count) => count + 1);
                // Kept outside the database until it is in: a page that leaves now does
                // not take the tick with it (db/drill-journal.ts).
                const noted = noteDrillChange({
                  set,
                  added: [...added],
                  removed: [...removed],
                });
                const write = membershipWrites.current.then(async () => {
                  const now = Date.now();
                  const cards = await Promise.all(
                    added.map(async (caseId) => ({
                      caseId,
                      ...(await newCard(caseId, now)),
                    })),
                  );
                  await store.setCaseMembership(set, cards, removed);
                  drillChangeWritten(noted);
                  app.activity.note(
                    "algorithmsMarked",
                    added.length + removed.length,
                  );
                  const next = await store.cases(set);
                  if (
                    active.current.set === set &&
                    active.current.store === store
                  )
                    setRows(next);
                });
                // A refused write is shown as failed and the tick taken back: not replayed.
                membershipWrites.current = write.catch(() =>
                  drillChangeWritten(noted),
                );
                return write.finally(() =>
                  setPendingWrites((count) => count - 1),
                );
              }}
            />
          ) : pendingWrites > 0 || !groupLoaded ? null : (
            <Practice
              key={`${set}/${group}/${mode}/${whole}/${drillOnly}`}
              set={set}
              review={mode === "review"}
              only={
                drillOnly
                  ? {
                      id: drillOnly,
                      name:
                        labels.get(drillOnly) ??
                        cases.find((c) => c.id === drillOnly)?.label ??
                        drillOnly,
                    }
                  : null
              }
              onPool={() => go({ mode: "drill" })}
              onReview={(on) => go({ mode: on ? "review" : "drill" })}
              cases={cases}
              loadCase={loadPracticeCase}
              rows={scoped}
              attempts={attempts}
              words={words}
              ru={ru}
              onOpenCase={(caseId) => {
                visitCubeCase(location.hash, set, caseId);
                location.hash = listRoute(
                  set,
                  grouped?.groupOf.get(caseId) ?? null,
                );
              }}
              precision={view.settings.precision}
              labels={labels}
              running={view.settings.running}
              byPicture={byPicture}
              choices={shownChoices}
              whole={whole}
              split={split}
              paused={keysOpen}
              onSplit={(next) => {
                setSplit(next);
                void stored?.set(splitKey, next ? "on" : "off");
              }}
              onWhole={(next) => {
                setWhole(next);
                void stored?.set(poolKey(set), next ? "all" : "mine");
              }}
              onShow={(picture) => {
                setByPicture(picture);
                void stored?.set(showKey, picture ? "picture" : "scramble");
              }}
              onSaved={(nextRows, nextAttempts) => {
                setRows(nextRows);
                setAttempts(nextAttempts);
              }}
              app={app}
            />
          )}
        </main>
      </ToolsPlace.Provider>
      {setSheet && (
        <dialog
          ref={setSheetBox}
          data-part="train-set-sheet"
          aria-label={t.sets}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            // Before the screen's own Escape, which leaves Algorithms.
            event.preventDefault();
            closeSetSheet();
          }}
          onCancel={(event) => {
            event.preventDefault();
            closeSetSheet();
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeSetSheet();
          }}
        >
          <Back data-action="dialog-close" onClick={closeSetSheet}>
            {t.title}
          </Back>
          {/* Every puzzle's sets in one list, the puzzle named over its own. */}
          {setSections.map(({ id, name, sets }) => (
            <section key={id} data-part="train-set-group" data-sets={id}>
              <h2 data-part="train-set-puzzle">{name}</h2>
              <ul data-part="train-set-list">
                {sets.map((each) => (
                  <li key={each}>{setItem(each)}</li>
                ))}
              </ul>
            </section>
          ))}
        </dialog>
      )}
      {keysOpen && (
        <TrainKeys words={words} ru={ru} onClose={() => setKeysOpen(false)} />
      )}
    </Held.Provider>
  );
}

/**
 * The trainer's keys, as the timer's Keys sheet lists its own. They are fixed (Space, M),
 * so they are listed as they are rather than taken from the keymap.
 */
export function TrainKeys({
  words,
  ru,
  onClose,
  back,
}: {
  words: Text;
  ru: boolean;
  onClose(): void;
  /** Where the way back leads: Algorithms unless named (Trainers). */
  back?: string;
}) {
  useEffect(() => {
    // Esc and ? close the list first, before the trainer hears them.
    function key(event: KeyboardEvent) {
      if (event.key !== "Escape" && event.key !== "?") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    }
    window.addEventListener("keydown", key, { capture: true });
    return () => window.removeEventListener("keydown", key, { capture: true });
  }, [onClose]);
  const bindings = words.train.keys.map(([keys, title], i) => ({
    action: {
      id: `train.${i}`,
      title: { en: title, ru: title },
      keys: keys.split(" "),
      when: [],
      run() {},
    } satisfies Action,
    keys: keys.split(" "),
  }));
  return (
    <Help
      bindings={bindings}
      language={ru ? "ru" : "en"}
      title={words.keysTitle}
      closeLabel={back ?? words.train.title}
      onClose={onClose}
    />
  );
}

const wideLearn = () => matchMedia("(min-width: 900px)");
const isWideLearn = () => wideLearn().matches;
/** The visit's last Algorithms address, and each set's case left open (sessionStorage). */
const ROUTE_KEY = "cubehaus.train.route";
const caseKey = (set: TrainSet) => `cubehaus.train.case.${set}`;
function readSession(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeSession(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // Then it is not kept past this screen.
  }
}
const keptRoute = () => readSession(ROUTE_KEY);
const keepRoute = (route: string) => writeSession(ROUTE_KEY, route);

function watchWideLearn(change: () => void) {
  const media = wideLearn();
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

type PairSwitch = {
  set: TrainSet;
  id: string;
  listY: number;
  panelY: number;
  focus: boolean;
};
function Learn({
  filterPlace,
  pairSwitch,
  onPairSwitch,
  set,
  cases,
  learning,
  attempts,
  words,
  ru,
  precision,
  labels,
  onDrill,
  onView,
  onDrillCase,
  choices,
  onChoose,
  onMember,
  cross,
  crossOrder: order,
  onCross,
  index,
  own,
  onRemoveOwn,
  undoOwn,
}: {
  /** The bar over the list, where the choices of what is drilled stand. */
  filterPlace: HTMLElement | null;
  pairSwitch: PairSwitch | null;
  onPairSwitch: (value: PairSwitch | null) => void;
  /** An own algorithm just removed, and the way to put it back. */
  undoOwn: { caseId: string; run(): void } | null;
  /** The person's own algorithms (aw-51), `caseId/moves`. */
  own: ReadonlySet<string>;
  onRemoveOwn(c: TrainerCaseData, moves: string): void;
  /** F2L: the cross colour the pictures are drawn for, and the order a press steps in. */
  cross: CrossColour | null;
  crossOrder: readonly CrossColour[];
  onCross(next: CrossColour): void;
  /**
   * A set of groups has two levels: its groups as tiles, then the open group's cases
   * (`cases`) in the list's place. Null for every other set.
   */
  index: {
    groups: readonly SetGroup[];
    open: SetGroup | null;
    /** The open group's algorithms are on their way. */
    loading: boolean;
    nameOf(id: string): string;
    onGroup(id: string | null): void;
  } | null;
  onView(): void;
  /** The case drilled on its own, in Drill. */
  onDrillCase(id: string): void;
  set: TrainSet;
  cases: readonly TrainerCaseData[];
  learning: ReadonlySet<string>;
  attempts: readonly TrainerAttempt[];
  words: Text;
  ru: boolean;
  precision: 2 | 3;
  /** Each case's name (F2L numbered in the learner's order). */
  labels: ReadonlyMap<string, string>;
  /** Puts the cases into the drills, or takes them out. */
  onDrill(added: readonly string[], removed: readonly string[]): Promise<void>;
  choices: AlgChoices;
  onChoose(c: TrainerCaseData, moves: string): void;
  /** A family's member: F2L's slot, last slot's insert, the 2×2's bottom. */
  onMember(family: Family, choice: string): void;
}) {
  const t = words.train;
  const labelOf = (c: TrainerCaseData) => labels.get(c.id) ?? c.label;
  // Under its group's heading a case's tile is named by its number alone.
  const tileLabel = (c: TrainerCaseData) =>
    index ? groupMember(labelOf(c)) : labelOf(c);
  const family = familyOf(set);
  // The first list of a set of groups: no cases yet.
  const levelOne = index !== null && index.open === null;
  const openGroup = index?.open ?? null;
  const groupAt = openGroup?.id ?? null;
  const [query, setQuery] = useState("");
  const lesson = lessonOf(location.hash);
  const [showLesson, setShowLesson] = useState(true);
  const slotQuery = querySlot(query);
  const switchSlot = slotQuery && slotQuery.toLowerCase() !== slotOf(set);
  const groups = useMemo(
    () => catalogueGroups(set, cases, ru),
    [set, cases, ru],
  );
  // A trainer's link to a case (`cubehaus.train.open`) opens it here, once; otherwise
  // the case left open in this set (its drill and back, or Algorithms left and back).
  const [open, setOpen] = useState<string | null>(() => {
    const asked = readSession("cubehaus.train.open");
    if (asked) writeSession("cubehaus.train.open", null);
    const wanted =
      routeCase(location.hash) ??
      lesson?.id ??
      answerOrigin(location.hash)?.caseId ??
      asked ??
      pairSwitch?.id ??
      // Beside the list the case last open is open again; on a phone the list's address
      // is the list.
      (isWideLearn() ? readSession(caseKey(set)) : null);
    return wanted && cases.some((c) => c.id === wanted) ? wanted : null;
  });
  // The other algorithms of the open case, one tap away.
  // Layer each pending edit over the last committed rows, including during a quick
  // second tap. Dropping a failed edit restores the affected rings.
  const [pending, setPending] = useState<
    readonly ReadonlyMap<string, boolean>[]
  >([]);
  const [writeFailed, setWriteFailed] = useState(false);
  const selected = useMemo(() => {
    const selected = new Set(learning);
    for (const edit of pending)
      for (const [id, on] of edit)
        if (on) selected.add(id);
        else selected.delete(id);
    return selected;
  }, [learning, pending]);
  const changeDrill = async (
    added: readonly string[],
    removed: readonly string[],
  ) => {
    const edit = new Map<string, boolean>();
    for (const id of removed) edit.set(id, false);
    for (const id of added) edit.set(id, true);
    setPending((was) => [...was, edit]);
    setWriteFailed(false);
    try {
      await onDrill(added, removed);
    } catch {
      setWriteFailed(true);
    } finally {
      setPending((was) => was.filter((item) => item !== edit));
    }
  };
  const twoLook = cases
    .filter((c) => c.subsets.includes("2-look"))
    .map((c) => c.id);
  const all = cases.map((c) => c.id);
  const inDrills = (ids: readonly string[]) =>
    ids.length > 0 && ids.every((id) => selected.has(id));
  const current = cases.find((c) => c.id === open) ?? null;
  const pairFaces = useContext(Held);
  // Where the person's own algorithm for a case starts: its picture stands so.
  const mineAt = (c: TrainerCaseData): Start | undefined =>
    c.algs[0] ? startIn(set, myAlg(c, choices, set)) : undefined;
  const twoLookOnly = inDrills(twoLook) && selected.size === twoLook.length;

  // A case swiped sideways goes into the drills, or out of them.
  const caseList = useRef<HTMLElement>(null);
  const toggleDrill = (id: string) =>
    selected.has(id) ? changeDrill([], [id]) : changeDrill([id], []);
  useSwipe(caseList, {
    config: { ...DEFAULT_SWIPE, directions: ["left", "right"], commitPx: 56 },
    // A tile has a neighbour 12 px away: it shows the way, it does not travel far.
    travel: 0.4,
    wordAt: "above",
    subject: (element) =>
      element.closest<HTMLElement>("[data-part='train-case-list'] > li"),
    // Groups are not cases: nothing to put in the drills there.
    enabled: () => !levelOne,
    word: (_direction, line) =>
      selected.has(line.dataset.caseId ?? "") ? t.remove : t.add,
    onCommit: (_direction, line) => {
      const id = line.dataset.caseId;
      if (!id) return;
      void toggleDrill(id);
      learnGesture("learn");
    },
  });
  // On a touch screen the first tile gives way to the side now and then: it can be swiped.
  const [learnHint] = useState(() =>
    isTouchScreen() && !index ? takeHint(["learn"], HINT_GAP) : null,
  );
  useEffect(() => {
    if (!learnHint) return;
    return nudge(
      caseList.current?.querySelector("[data-part='train-case-list'] > li"),
      "right",
    );
  }, [learnHint]);

  // Narrow, the case takes the list's place: show it from its top, and on the way back
  // the list where it was left.
  const listScroll = useRef(pairSwitch?.listY ?? 0);
  const caseTitle = useRef<HTMLHeadingElement>(null);
  const wide = useSyncExternalStore(watchWideLearn, isWideLearn);
  const casePanel = useRef<HTMLElement>(null);
  /** On a phone what scrolls of the case, between the way back and the next step. */
  const caseRoom = useRef<HTMLDivElement>(null);
  const pages = useRef<HTMLDivElement>(null);
  const openTile = useRef<HTMLButtonElement>(null);
  const openPick = useRef<HTMLInputElement>(null);
  const caseTabIndex = wide ? -1 : undefined;

  // Insert the side panel between the open tile's picture and its checkbox.
  const tabThroughCase = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (!wide || event.key !== "Tab" || event.defaultPrevented) return;
    const controls = Array.from(
      // Of the algorithms the marked one alone is a stop; the arrows go through the rest.
      casePanel.current?.querySelectorAll<HTMLElement>(
        "button:enabled:not([aria-checked='false']), a[href]",
      ) ?? [],
    ).filter((stop) => stop.getClientRects().length > 0);
    const stops: (EventTarget | null)[] = [
      openTile.current,
      ...controls,
      openPick.current,
    ];
    const at = stops.indexOf(event.target);
    const next = stops[at + (event.shiftKey ? -1 : 1)];
    if (at < 0 || !(next instanceof HTMLElement)) return;
    event.preventDefault();
    next.focus();
  };
  // On a phone an open case is a level of its own over the list: an entry in the history,
  // so Back, the browser's swipe, the way back and Escape all come to the list
  // (navigation.ts `openLevel`).
  // Opened from a drill's answer: the way back is the drill's, whatever is seen meanwhile.
  const fromAnswer = useRef(
    open !== null && answerOrigin(location.hash)?.caseId === open,
  );
  const leveled = useRef(!!open && levelHere() === "case");
  // The address names the open case. On a phone a case opened with the list (a link from
  // another screen) stands over it as one opened by hand does.
  const named = lesson?.id ?? routeCase(location.hash);
  useLayoutEffect(() => {
    // A link to another case of the list while one is open.
    if (named && cases.some((c) => c.id === named)) setOpen(named);
  }, [named, cases]);
  useLayoutEffect(() => {
    if (!open || fromAnswer.current || !cases.some((c) => c.id === open))
      return;
    if (!isWideLearn() && levelHere() !== "case") {
      openLevel("case");
      leveled.current = true;
    }
    if (lessonOf(location.hash)?.id !== open)
      replaceRoute(caseRoute(set, groupAt, open));
  }, [open, set, groupAt, cases]);
  useLayoutEffect(() => {
    if (!pairSwitch) return;
    (isWideLearn() ? window : caseRoom.current)?.scrollTo({
      top: pairSwitch.panelY,
    });
    if (pairSwitch.focus)
      casePanel.current
        ?.querySelector<HTMLButtonElement>(
          '[data-action="train-slot"][aria-pressed="true"]',
        )
        ?.focus({ preventScroll: true });
    onPairSwitch(null);
  }, [pairSwitch, onPairSwitch]);
  const arrived = useRef<(() => void) | null>(null);
  const choose = (id: string | null, byKey = false) => {
    if (!id && open && fromAnswer.current && !leveled.current) {
      history.back();
      return;
    }
    if (!id && open && leveled.current && closeLevel("case")) return;
    if (id && id !== open) onView();
    const narrow = matchMedia("(max-width: 899px)").matches;
    if (id && !open) listScroll.current = window.scrollY;
    if (id && !open && narrow) {
      openLevel("case");
      leveled.current = true;
    }
    if (id) replaceRoute(caseRoute(set, groupAt, id));
    else if (routeCase(location.hash)) replaceRoute(listRoute(set, groupAt));
    if (!id) leveled.current = false;
    setShowLesson(false);
    setOpen(id);
    writeSession(caseKey(set), id);
    const was = open;
    // As soon as the other is on the page, and once more after the browser has put back
    // the entry's own scroll.
    arrived.current = () => {
      if (narrow) window.scrollTo({ top: id ? 0 : listScroll.current });
      // Narrow, the list and the tile that had the keyboard have gone: the keyboard goes
      // into the case with it. Escape comes back to the tile.
      if (id && byKey && narrow)
        caseTitle.current?.focus({ preventScroll: true });
      // Back on the list, the keyboard is on the case it came from (beside the list too:
      // the case's column it was in has gone).
      if (!id && was) {
        const tile = document.querySelector<HTMLElement>(
          `[data-part="train-case-list"] [data-case-id="${was}"] button`,
        );
        tile?.focus({ preventScroll: true });
        // Pages may have been turned since: the list shows the case last seen.
        // (While a screen slides off to the side the window reports itself taller.)
        const tall = Math.min(window.innerHeight, window.screen.height);
        const box = tile?.getBoundingClientRect();
        if (box && (box.top < 0 || box.bottom > tall))
          window.scrollBy({ top: box.top - (tall - box.height) / 2 });
      }
    };
    if (id !== open) requestAnimationFrame(() => arrived.current?.());
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: the page has just changed.
  useLayoutEffect(() => {
    arrived.current?.();
  }, [open]);

  /** The group in view, and a case being turned to in another of its groups. */
  const groupNow = useRef<string | null>(null);
  const turnedTo = useRef<string | null>(null);
  const chooseRef = useRef(choose);
  chooseRef.current = choose;
  useEffect(() => {
    const popped = () => {
      const named = routeCase(location.hash);
      if (levelHere() === "case") {
        // Forward again onto the case.
        if (named && named !== open && cases.some((c) => c.id === named)) {
          leveled.current = true;
          setOpen(named);
        }
        return;
      }
      if (!open || !leveled.current) return;
      leveled.current = false;
      // A link to another case, opened over this one: the address opens it.
      if (named && named !== open) return;
      // Turned past the group it was opened from: the list is the group last seen.
      const group = groupNow.current;
      chooseRef.current(null);
      if (group !== null && levelHere() === "group")
        replaceRoute(listRoute(set, group));
    };
    window.addEventListener("popstate", popped);
    return () => window.removeEventListener("popstate", popped);
  }, [open, cases, set]);
  useEffect(() => {
    if (!open) return;
    function back(event: KeyboardEvent) {
      if (event.key !== "Escape" || listOpen(event)) return;
      event.preventDefault();
      chooseRef.current(null);
    }
    // Captured, so it comes before the screen's own Escape, which leaves Algorithms.
    window.addEventListener("keydown", back, true);
    return () => window.removeEventListener("keydown", back, true);
  }, [open]);

  // A group takes the list's place, shown from its top; on the way back the first
  // list stands where it was left and the keyboard is on the group it came from.
  const groupId = useId();
  const groupWas = useRef(groupAt);
  groupNow.current = groupAt;
  const groupsScroll = useRef(0);
  const groupByKey = useRef(false);
  const groupTitle = useRef<HTMLHeadingElement>(null);
  // A group opened from the list stands on an entry over the list's: its way back goes
  // back to that entry, so the history keeps no copy of the list over the group.
  const groupFromList = useRef(false);
  const toGroup = (id: string, byKey: boolean) => {
    groupsScroll.current = window.scrollY;
    groupByKey.current = byKey;
    groupFromList.current = true;
    index?.onGroup(id);
  };
  useLayoutEffect(() => {
    const was = groupWas.current;
    groupWas.current = groupAt;
    if (was === groupAt || turnedTo.current) {
      turnedTo.current = null;
      return;
    }
    setOpen(null);
    if (groupAt !== null) {
      window.scrollTo({ top: 0 });
      // The tile that had the keyboard has gone: the keyboard goes into the group.
      if (groupByKey.current)
        groupTitle.current?.focus({ preventScroll: true });
      groupByKey.current = false;
      return;
    }
    window.scrollTo({ top: groupsScroll.current });
    document
      .querySelector<HTMLElement>(
        `[data-part="train-case-list"] [data-group="${was}"] button`,
      )
      ?.focus({ preventScroll: true });
  }, [groupAt]);
  const leaveGroup = (none: null) => {
    if (levelHere() === "group" || (groupFromList.current && depthHere() > 1)) {
      groupFromList.current = false;
      history.back();
    } else index?.onGroup(none);
  };
  const leaveRef = useRef(leaveGroup);
  leaveRef.current = leaveGroup;
  useEffect(() => {
    // With a case open, Escape closes the case first (above).
    if (groupAt === null || open) return;
    function back(event: KeyboardEvent) {
      if (event.key !== "Escape" || listOpen(event)) return;
      event.preventDefault();
      leaveRef.current?.(null);
    }
    window.addEventListener("keydown", back, true);
    return () => window.removeEventListener("keydown", back, true);
  }, [groupAt, open]);

  const visibleGroups =
    family !== "f2l" || !query.trim()
      ? groups
      : groups
          .map((g) => ({
            ...g,
            cases: g.cases.filter(
              (c) =>
                matchPair(pairInfo(c.id)?.local ?? 0, query) ||
                g.name?.toLowerCase().includes(query.trim().toLowerCase()),
            ),
          }))
          .filter((g) => g.cases.length > 0);
  // What the drills hold, as one choice: a preset, or what the person ticked by hand.
  const held =
    selected.size === 0
      ? "none"
      : inDrills(all)
        ? "all"
        : twoLookOnly
          ? "two"
          : "own";
  const holdPreset = (next: string) => {
    const want = next === "all" ? all : next === "two" ? twoLook : [];
    if (next === "own") return;
    void changeDrill(
      want.filter((id) => !selected.has(id)),
      all.filter((id) => selected.has(id) && !want.includes(id)),
    );
  };
  const filter = (
    <>
      {all.length > 0 && (
        <Choice
          value={held}
          data-look="menu"
          data-size="compact"
          data-action="train-held"
          aria-label={t.inDrills}
          onChange={holdPreset}
        >
          {held === "own" && (
            <option value="own" label={t.held.own}>
              {t.heldLong.own}
            </option>
          )}
          <option value="all" label={t.held.all}>
            {t.heldLong.all}
          </option>
          {twoLook.length > 0 && (
            <option value="two" label={t.held.two}>
              {t.heldLong.two}
            </option>
          )}
          <option value="none" label={t.held.none}>
            {t.heldLong.none}
          </option>
        </Choice>
      )}
    </>
  );
  // The pages: the cases in the order of the list the person came from, group after
  // group (a set of groups: each group a list of its own).
  const listed = visibleGroups.flatMap((g) => g.cases);
  const neighbour = (
    step: -1 | 1,
  ): { c: TrainerCaseData; group: string | null } | null => {
    if (!current) return null;
    // A search that leaves the open case out has no order for it: the whole list has.
    const list = listed.some((c) => c.id === current.id)
      ? listed
      : groups.flatMap((g) => g.cases);
    const at = list.findIndex((c) => c.id === current.id);
    const next = list[at + step];
    if (next) return { c: next, group: groupAt };
    if (!index || groupAt === null) return null;
    const from = index.groups.findIndex((g) => g.id === groupAt);
    const group = index.groups[from + step];
    const entry = group?.cases.at(step === 1 ? 0 : -1);
    return group && entry ? { c: entry, group: group.id } : null;
  };
  const [beside, setBeside] = useState(false);
  const turnPage = (step: -1 | 1) => {
    const page = neighbour(step);
    if (!page) return;
    onView();
    setShowLesson(false);
    setOpen(page.c.id);
    writeSession(caseKey(set), page.c.id);
    arrived.current = null;
    if (page.group !== groupAt) turnedTo.current = page.c.id;
    replaceRoute(caseRoute(set, page.group, page.c.id));
    caseRoom.current?.scrollTo({ top: 0 });
  };
  usePageTurn(
    pages,
    {
      enabled: () => !wide,
      has: (step) => neighbour(step) !== null,
      onLive: setBeside,
      onTurn: turnPage,
    },
    current !== null,
  );
  const turnRef = useRef(turnPage);
  turnRef.current = turnPage;
  useEffect(() => {
    if (!open) return;
    function key(event: KeyboardEvent) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      // The algorithms go up and down, so these two still turn the case from a row of them.
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        listOpen(event) ||
        (event.target instanceof Element &&
          event.target.closest(
            "input:not([type='checkbox']), textarea, dialog, [role='radiogroup']:not([data-part='train-alg-list']), [role='tablist'], [role='combobox']",
          ))
      )
        return;
      event.preventDefault();
      const onTile = event.target === openTile.current;
      turnRef.current(event.key === "ArrowLeft" ? -1 : 1);
      requestAnimationFrame(() => {
        // The tile keeps the keyboard, and the list keeps the open case in sight.
        if (onTile) openTile.current?.focus({ preventScroll: true });
        openTile.current?.scrollIntoView({ block: "nearest" });
      });
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);

  /** All of one case; `live` is the one in view, the others stand beside it. */
  const pageOf = (c: TrainerCaseData, live: boolean) => {
    // One line: how to recognise it, or for F2L what the algorithm does. Words that name a
    // side follow the picture's turn (recognise-at.ts).
    const shownAt = mineAt(c);
    const angle = family === "f2l" ? pairAngle(c, shownAt?.turns) : 0;
    const sharedAngle = lesson && lesson.id === c.id ? lesson.angle : null;
    const alternate = sharedAngle !== null && sharedAngle !== angle;
    const note = c.recognise
      ? recogniseAt(set, c, cases, shownAt?.turns ?? 0, shownAt?.rotation ?? 0)
      : c.idea;
    // F2L's own two: the cross colour every picture is drawn for, and the case's link.
    const pairFoot = family === "f2l" && (
      <div data-part="train-pair-foot">
        {cross && (
          <Choice
            value={cross}
            data-look="menu"
            data-size="compact"
            data-action="train-cross"
            data-colour={cross}
            tabIndex={caseTabIndex}
            aria-label={t.crossOn(words.cross.name[cross])}
            marks={Object.fromEntries(
              order.map((colour) => [
                colour,
                <CrossMark key={colour} of={colour} />,
              ]),
            )}
            face={
              <span data-part="choice-value">
                <CrossMark of={cross} />
                {words.cross.mark(words.cross.name[cross])}
              </span>
            }
            onChange={(next) => {
              const found = order.find((colour) => colour === next);
              if (found) onCross(found);
            }}
          >
            {order.map((colour) => (
              <option key={colour} value={colour}>
                {words.cross.name[colour]}
              </option>
            ))}
          </Choice>
        )}
        <PairLesson
          key={c.id}
          id={c.id}
          angle={alternate && showLesson ? sharedAngle : angle}
          ru={ru}
        />
      </div>
    );
    const table = algTable(set, c, (moves) => own.has(`${c.id}/${moves}`));
    const recognise = note && (
      <p data-part="train-recognise">{ru ? note.ru : note.en}</p>
    );

    return (
      <>
        {family === "f2l" ? (
          <PairCards
            previewAngle={alternate && showLesson ? sharedAngle : undefined}
            current={c}
            words={words}
            faces={pairFaces}
            tabIndex={caseTabIndex}
            turns={mineAt(c)?.turns}
            onSelect={(card, slot, focus) => {
              writeSession(caseKey(set), null);
              writeSession(caseKey(card.set), card.id);
              onPairSwitch({
                set: card.set,
                id: card.id,
                listY: listScroll.current,
                panelY: wide
                  ? window.scrollY
                  : (caseRoom.current?.scrollTop ?? 0),
                focus,
              });
              onMember("f2l", slot);
            }}
          />
        ) : (
          <div data-part="train-case-head">
            <Picture
              set={set}
              stickers={stickersAt(set, c, mineAt(c))}
              arrows
            />
            {/* Last slot: beside its top, the cube from above the slot, the pair ready. */}
            {isLastSlot(set) && c.pictures && (
              <Picture
                set={set}
                stickers={lastSlotPictures(c, mineAt(c)?.turns ?? 0).slot}
              />
            )}
          </div>
        )}
        <div data-part="train-case-title">
          <h2 ref={live ? caseTitle : undefined} tabIndex={-1}>
            {labelOf(c)}
            {caseNickname(set, c) && (
              <span data-part="train-case-nickname">
                {" "}
                {caseNickname(set, c)}
              </span>
            )}
          </h2>
          <CaseTime
            attempts={attempts}
            caseId={c.id}
            words={words}
            precision={precision}
          />
        </div>
        {recognise}
        {family === "f2l" && lesson?.legacy && (
          <p role="status">
            {ru
              ? "Другая версия ссылки. Открыт ваш ракурс."
              : "Different link version. Showing your view."}
          </p>
        )}
        {family === "f2l" && alternate && (
          <button
            type="button"
            data-look="plate"
            data-size="compact"
            aria-pressed={showLesson}
            onClick={() => setShowLesson((v) => !v)}
          >
            {showLesson
              ? ru
                ? "Ракурс урока · мой вариант"
                : "Lesson view · show mine"
              : ru
                ? "Мой вариант · ракурс урока"
                : "My view · show lesson"}
          </button>
        )}
        {c.algs.length === 0 && index ? (
          // The group's algorithms are on their way: their room is kept, so nothing
          // under them moves when they come.
          <div data-part="train-algs-wait" aria-hidden="true">
            <ol data-part="train-algs">
              <AlgLine set={set} alg={WAITING_ALG} words={words} />
            </ol>
          </div>
        ) : c.algs.length === 0 ? (
          <>
            <p data-part="train-recognise">{t.noAlg}</p>
            {pairFoot}
          </>
        ) : (
          <CaseTable table={table}>
            <SetupLine
              setup={caseSetup(set, c, myAlg(c, choices, set), (alg) =>
                own.has(`${c.id}/${alg.moves}`),
              )}
              words={words}
              tabIndex={caseTabIndex}
            />
            <AlgChoice
              key={`${set}/${c.id}`}
              set={set}
              c={c}
              held={table.held}
              choices={choices}
              words={words}
              from={mineAt(c)}
              tabIndex={caseTabIndex}
              onChoose={(moves) => onChoose(c, moves)}
              own={
                new Set(
                  c.algs
                    .filter((a) => own.has(`${c.id}/${a.moves}`))
                    .map((a) => a.moves),
                )
              }
              onRemove={(moves) => onRemoveOwn(c, moves)}
              undo={undoOwn?.caseId === c.id ? undoOwn.run : null}
            />
            {pairFoot}
          </CaseTable>
        )}
      </>
    );
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Tab is delegated from the tile and case controls.
    <div
      data-part="train-learn"
      data-open={current ? "" : undefined}
      data-ollcp={set === "ollcp" ? "" : undefined}
      onKeyDown={tabThroughCase}
    >
      <section data-part="train-cases" ref={caseList}>
        {filterPlace && createPortal(filter, filterPlace)}
        {family === "f2l" && (
          <>
            {location.hash.startsWith("#/train/f2l/learn/") &&
              !lesson &&
              !routeCase(location.hash) && (
                <p role="status">
                  {ru
                    ? "Случай не найден. Выберите его в списке."
                    : "Case not found. Choose one below."}
                </p>
              )}
            <input
              type="search"
              data-part="pair-search"
              aria-label={ru ? "Поиск F2L" : "Search F2L"}
              placeholder={ru ? "Найти случай" : "Find a case"}
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
            />
            {switchSlot && (
              <button
                type="button"
                data-look="plate"
                data-size="compact"
                onClick={() => {
                  setQuery("");
                  onMember("f2l", slotQuery.toLowerCase());
                }}
              >
                {ru ? "Открыть слот" : "Open slot"} {slotQuery}
              </button>
            )}
            {visibleGroups.length === 0 && (
              <p role="status">{ru ? "Нет совпадений" : "No matches"}</p>
            )}
          </>
        )}
        {writeFailed && (
          <p data-part="db-state" data-kind="failed" role="alert">
            {words.dbFailed}
          </p>
        )}
        {levelOne && (
          // The groups, each a tile; a group opens in the list's place.
          <ul data-part="train-case-list" data-level="groups">
            {index.groups.map((g) => (
              <li key={g.id} data-group={g.id}>
                <button
                  type="button"
                  id={`${groupId}-${g.id}`}
                  aria-label={index.nameOf(g.id)}
                  onClick={(click) => toGroup(g.id, click.detail === 0)}
                >
                  <Picture
                    set={set === "vls" ? set : "oll"}
                    stickers={g.stickers}
                  />
                </button>
                {/* The name belongs to the picture: a press on it opens the group too. */}
                <label data-part="train-pick" htmlFor={`${groupId}-${g.id}`}>
                  {index.nameOf(g.id)}
                </label>
              </li>
            ))}
          </ul>
        )}
        {openGroup && (
          // Where the group's own sections carry its name (ZBLL's T 1, T 2 ...), it is said
          // once, to those who hear the page.
          <h2
            data-part="train-group-name"
            data-heard={visibleGroups.some((g) => g.name) ? "" : undefined}
            ref={groupTitle}
            tabIndex={-1}
          >
            {index?.nameOf(openGroup.id)}
          </h2>
        )}
        {(levelOne || switchSlot ? [] : visibleGroups).map((group) => (
          <section
            key={group.id}
            data-part="train-group"
            data-named={group.name ? "" : undefined}
          >
            {group.name && <h2 data-part="train-group-name">{group.name}</h2>}
            <ul data-part="train-case-list">
              {group.cases.map((c) => (
                <li
                  key={c.id}
                  data-case-id={c.id}
                  data-learning={selected.has(c.id) ? "" : undefined}
                >
                  <button
                    type="button"
                    ref={c.id === open ? openTile : undefined}
                    aria-label={labelOf(c)}
                    aria-current={c.id === open ? "true" : undefined}
                    data-learning={selected.has(c.id) ? "" : undefined}
                    onClick={(click) => choose(c.id, click.detail === 0)}
                  >
                    <Picture
                      set={set}
                      stickers={
                        previewFace(set, c) ?? stickersAt(set, c, mineAt(c))
                      }
                    />
                  </button>
                  <label data-part="train-pick">
                    <input
                      type="checkbox"
                      ref={c.id === open ? openPick : undefined}
                      data-action="train-pick"
                      aria-label={index ? labelOf(c) : undefined}
                      // What a press does, for a pointer's tip and a screen reader.
                      title={selected.has(c.id) ? t.remove : t.add}
                      checked={selected.has(c.id)}
                      onChange={() => void toggleDrill(c.id)}
                    />
                    <span>{tileLabel(c)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p data-part="train-paste">
          <a
            href="#/train/paste"
            data-look="plate"
            data-size="compact"
            data-action="train-paste"
          >
            {words.paste.open}
          </a>
        </p>
      </section>
      {current && (
        <article
          ref={casePanel}
          data-part="train-case"
          data-case-id={current.id}
        >
          <Back data-action="train-case-close" onClick={() => choose(null)}>
            {fromAnswer.current && !leveled.current
              ? set.toUpperCase()
              : t.back}
          </Back>
          <div ref={caseRoom} data-part="train-case-room">
            <div ref={pages} data-part="train-case-pages">
              {beside &&
                ([-1, 1] as const).map((step) => {
                  const page = neighbour(step);
                  return (
                    page && (
                      <div
                        key={step}
                        data-part="page-beside"
                        data-step={step}
                        style={{ top: caseRoom.current?.scrollTop }}
                        aria-hidden="true"
                        inert
                      >
                        {pageOf(page.c, false)}
                      </div>
                    )
                  );
                })}
              {pageOf(current, true)}
            </div>
          </div>
          {/* The one next step, at the foot whichever page is in view. */}
          <p data-part="train-case-actions">
            <button
              type="button"
              data-action="train-drill-case"
              data-look="plate"
              data-weight="primary"
              onClick={() => onDrillCase(current.id)}
            >
              {t.drillCase}
            </button>
            <button
              type="button"
              data-action="train-add"
              data-look="toggle"
              data-label={t.inDrills}
              aria-pressed={selected.has(current.id)}
              onClick={() => void toggleDrill(current.id)}
            >
              {selected.has(current.id) ? t.inDrills : t.add}
            </button>
          </p>
        </article>
      )}
    </div>
  );
}

/** Stands in an algorithm's place, unseen, while a group loads: two lines' worth. */
const WAITING_ALG = {
  moves: "R U R' U' R U R' U' R U R' U' R U",
  auf: 0,
  metrics: { moves: 14 },
} as TrainerCaseData["algs"][number];

/** The case's usual time, beside its name once it has one: the mean of its clean attempts. */
function CaseTime({
  attempts,
  caseId,
  words,
  precision,
}: {
  attempts: readonly TrainerAttempt[];
  caseId: string;
  words: Text;
  precision: 2 | 3;
}) {
  const mean = caseFigures(attempts, caseId)?.mean ?? null;
  if (mean === null) return null;
  return (
    <span data-part="train-case-time" title={words.train.figures.mean}>
      {formatTime(mean, { precision })}
    </span>
  );
}

const CrossMark = ({ of }: { of: CrossColour }) => (
  <span
    data-part="cross-swatch"
    aria-hidden="true"
    style={{ background: `var(--pz-${faceOfCrossColour(of)})` }}
  />
);

type Shown = {
  caseId: string;
  data?: TrainerCaseData;
  /** U turns before the picture or the scramble, and the colour turn (y). */
  auf: number;
  colour: number;
  scramble: string | null;
};
type Saved = {
  attempt: TrainerAttempt;
  before: TrainerAttempt[];
  /** The card before this attempt, so marking it missed reviews it again; none for a
   * case drilled with the whole set but not added. */
  card: string | null;
};

// Test hooks only: `?test-turn=0` shows every case unturned and in its own colours.
const pinnedTurn =
  import.meta.env.VITE_TEST_HOOKS === "1"
    ? new URLSearchParams(location.search).get("test-turn")
    : null;

/** The drill's chance: fixed in test builds with `?test-turn`, so a draw is known. */
const drillChance = (): number => {
  if (pinnedTurn !== null) return 0;
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return (value[0] as number) / 2 ** 32;
};

const random4 = () => {
  if (pinnedTurn !== null) return Number(pinnedTurn) % 4;
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return (value[0] as number) % 4;
};

// Keep clock updates local: the picture, menus and statistics stay mounted and still.
function DrillDigits({
  drill,
  running,
}: {
  drill: Drill;
  running: Settings["running"];
}) {
  const [digits, setDigits] = useState(() => formatRunning(0, running));
  useLayoutEffect(() => {
    let frame = 0;
    let timeout: number | undefined;
    const tick = () => {
      const elapsed = drillElapsed(drill, performance.now());
      if (elapsed === null) return;
      setDigits(formatRunning(elapsed, running));
      const delay = nextDigit(elapsed, running);
      if (delay === null) return;
      if (delay <= 16) frame = requestAnimationFrame(tick);
      else timeout = window.setTimeout(tick, delay);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
    };
  }, [drill, running]);
  return digits;
}

export function Practice({
  app,
  set,
  review: onlyWeak,
  cases,
  loadCase,
  rows,
  attempts,
  words,
  ru,
  onOpenCase,
  precision,
  labels,
  running,
  byPicture,
  choices,
  onShow,
  whole,
  onWhole,
  split,
  onSplit,
  paused,
  onSaved,
  head,
  setup,
  onReview,
  only = null,
  onPool,
  within = null,
}: {
  /**
   * A group of the set (PLL's groups by what is seen, trainers/pll-groups.tsx): only its
   * cases are drawn, Mine or All aside, and each only at the angles that show the group.
   * The day's pool does not end it: a group is drilled for as long as it is chosen. A
   * case without angles (null: the trainers' case picker) is met at any of its angles.
   */
  within?: ReadonlyMap<string, readonly number[] | null> | null;
  /** One case drilled on its own (from its page): drawn every time, named at the top. */
  only?: { id: string; name: string; limit?: number; finish?: string } | null;
  /** From one case on to the pool. */
  onPool?: () => void;
  app: App;
  set: TrainSet;
  review: boolean;
  cases: readonly TrainerCaseData[];
  loadCase?: ((id: string) => Promise<TrainerCaseData | undefined>) | undefined;
  rows: readonly TrainerCase[];
  attempts: readonly TrainerAttempt[];
  words: Text;
  ru: boolean;
  /** A line of the results opens its case in Learn. */
  onOpenCase(caseId: string): void;
  precision: 2 | 3;
  labels: ReadonlyMap<string, string>;
  running: Settings["running"];
  byPicture: boolean;
  choices: AlgChoices;
  onShow(picture: boolean): void;
  whole: boolean;
  onWhole(whole: boolean): void;
  split: boolean;
  onSplit(split: boolean): void;
  /** The key list is open: the drill hears no keys. */
  paused: boolean;
  onSaved(rows: TrainerCase[], attempts: TrainerAttempt[]): void;
  /** The plate that chooses the cases, at the drill's foot. */
  head?: ReactNode;
  /** What this drill's own owner sets once, first in the panel (the hand). */
  setup?: ReactNode;
  /** Algorithms: the drill on the cases that need it, and back from it. */
  onReview?: ((on: boolean) => void) | undefined;
}) {
  const t = words.train;
  const store = app.trainer();
  const heldFaces = useContext(Held);
  // A last-layer set's cases have angles (drill-angles.ts); null for any other set.
  const kind = angleKind(set);
  const caseById = useMemo(
    () => new Map(cases.map((each) => [each.id, each])),
    [cases],
  );
  const [shown, setShown] = useState<Shown | null>(null);
  const [drill, setDrill] = useState<Drill>(() => showCase(true, split));
  // The attempt as the input sees it, ahead of the next render: two events can arrive
  // before React draws the first.
  const drillNow = useRef(drill);
  const moveDrill = useCallback((next: Drill) => {
    drillNow.current = next;
    setDrill(next);
  }, []);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [missed, setMissed] = useState(false);
  const counting = drill.phase === "running" || drill.phase === "recognising";
  const [pictureScramble, setPictureScramble] = useState<{
    picture: Shown;
    text: string;
  } | null>(null);
  const client = useRef<TrainingClient | null>(null);
  const sequence = useRef(0);
  const drawing = useRef(false);
  const live = useRef({ rows, attempts, choices });
  live.current = { rows, attempts, choices };

  const onlyId = only?.id ?? null;
  const limit = only?.limit;
  const submitted = useRef(0);
  const ids = useMemo(
    () =>
      onlyId
        ? [onlyId]
        : // A group's cases: its count, results and draw are the group's own.
          within
          ? cases.filter((c) => within.has(c.id)).map((c) => c.id)
          : whole
            ? cases.map((c) => c.id)
            : rows.map((r) => r.caseId),
    [onlyId, within, whole, cases, rows],
  );
  // Review: what today holds (due, slow, missed, each with its look-alike), worked
  // through in order and drawn again once done; the counts are said before the first case.
  const todayQueue = useCallback(() => {
    const now = Date.now();
    return reviewQueue({
      caseIds: whole
        ? cases.map((c) => c.id)
        : live.current.rows.map((r) => r.caseId),
      cards: live.current.rows,
      attempts: live.current.attempts,
      now,
      // The further sets have no look-alikes of their own.
      lookalikes:
        isGrouped(set) || set === "sb"
          ? new Map()
          : lookalikesFor(set as SetId, cases),
      // One order per local day.
      seed: Math.floor(
        (now - new Date(now).getTimezoneOffset() * 60_000) / 86_400_000,
      ),
    });
  }, [whole, cases, set]);
  const queue = useRef<string[]>([]);
  const reviewed = useRef(new Set<string>());
  // When each case drilled in this sitting is due next, as written after its attempt.
  const rescheduled = useRef(new Map<string, number>());
  // Review worked through all it held and nothing new came due.
  const [done, setDone] = useState(false);
  const [started, setStarted] = useState(false);
  // Follows the stored cases until the first attempt (a case added a moment ago may
  // still be on its way), then holds.
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when they change.
  const fresh = useMemo(
    () => (onlyWeak ? todayQueue() : null),
    [onlyWeak, todayQueue, rows, attempts],
  );
  const held = useRef(fresh);
  if (!started) held.current = fresh;
  const today = held.current;
  const pool = onlyWeak ? (done ? [] : (today?.order ?? [])) : ids;
  // What was shown, for ← and →: the scramble walk, as Slow turning's (drill-session.ts).
  const walk = useRef<DrillWalk<Shown>>({ items: [], at: -1 });
  // Each case's scramble shown last: the next one for it is another.
  const lastScramble = useRef(new Map<string, string>());
  // This sitting's attempts, for its summary; the slow ones asked for again come first.
  const [session, setSession] = useState<(SessionEntry & { id: string })[]>([]);
  // A case asked for from elsewhere (weak spots) is drawn first, once, then the drill goes
  // on as it would.
  const [askedFirst] = useState(() => {
    const retry = takeCubeCase(set);
    return retry && caseById.has(retry)
      ? retry
      : takeFirstCase(set, (id) => caseById.has(id));
  });
  const repeat = useRef<string[]>(askedFirst ? [askedFirst] : []);
  const [repeating, setRepeating] = useState(0);
  const later = useRef<Later[]>([]);
  const [queued, setQueued] = useState(false);
  const recovery = useRef<Position | null>(null);
  const [source] = useState(() =>
    location.hash.startsWith("#/trainers/") ? "cube" : "algs",
  );
  const [temporary] = useState(isExercise);
  const resumeKey = `cubehaus.practice.v1.${source}.${set}.${onlyWeak ? "review" : "drill"}`;
  const scope = useMemo(
    () =>
      JSON.stringify([
        whole,
        byPicture,
        split,
        onlyId,
        within ? [...within] : [...ids].sort(),
        // Drilling changes which cards are due even if membership is unchanged.
        ...(onlyWeak
          ? [rows.map(({ caseId, dueAt }) => [caseId, dueAt]).sort()]
          : []),
      ]),
    [whole, byPicture, split, onlyId, within, ids, onlyWeak, rows],
  );
  const [resume] = useState(() =>
    temporary || onlyId
      ? null
      : decodeDrill(
          readSession(resumeKey) ?? "",
          scope,
          new Date().setHours(0, 0, 0, 0),
          new Set(ids),
        ),
  );
  const loadedResume = useRef(false);

  const [dayStart, setDayStart] = useState(() =>
    new Date().setHours(0, 0, 0, 0),
  );
  useEffect(() => {
    if (onlyWeak) return;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      const now = new Date();
      const at = now.getTime();
      setDayStart(now.setHours(0, 0, 0, 0));
      timer = setTimeout(refresh, now.setHours(24, 0, 0, 0) - at);
    };
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    refresh();
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [onlyWeak]);

  // Enough for today (DESIGN.md section 14a): each case of the pool judged from its
  // attempts, so the drill offers what still wants drilling and says when none does.
  const judge = useCallback(
    (
      list: readonly TrainerAttempt[],
      cards: readonly TrainerCase[],
      today?: number,
    ) => {
      const now = Date.now();
      const byCase = new Map<string, TrainerAttempt[]>();
      for (const attempt of list) {
        const group = byCase.get(attempt.caseId);
        if (group) group.push(attempt);
        else byCase.set(attempt.caseId, [attempt]);
      }
      const medians = ids
        .map((id) => caseMedian(byCase.get(id) ?? [], id))
        .filter((ms): ms is number => ms !== null);
      const setMedian = medians.length >= 3 ? median(medians) : null;
      return ids.map((id) => {
        const c = cases.find((each) => each.id === id);
        return masteryOf({
          caseId: id,
          attempts: byCase.get(id) ?? [],
          turns: c?.algs[0]
            ? myAlg(c, choices, set).metrics.moves -
              startIn(set, myAlg(c, choices, set)).dropped
            : 10,
          setMedian,
          dueAt: cards.find((card) => card.caseId === id)?.dueAt ?? null,
          now,
          dayStart: today ?? new Date(now).setHours(0, 0, 0, 0),
        });
      });
    },
    [ids, cases, choices, set],
  );
  const judgeNow = useRef(judge);
  judgeNow.current = judge;
  const masteries = useMemo(
    () => (onlyWeak ? [] : judge(attempts, rows, dayStart)),
    [onlyWeak, judge, attempts, rows, dayStart],
  );
  const tally = poolToday(masteries);
  const rt = resultsWords[ru ? "ru" : "en"];
  const [resultsOpen, setResultsOpen] = useState(false);
  // Every case is done for today; `over`: the person drills on all the same.
  const [poolDone, setPoolDone] = useState(false);
  // One case on its own is drilled for as long as asked, done for today or not.
  const over = useRef(only !== null);

  useEffect(
    () => () => {
      sequence.current++;
      client.current?.close();
    },
    [],
  );

  const next = useCallback(
    async (last: string | null, skip = false) => {
      // The stop stays on screen while the previous attempt and the draw settle. A case
      // skipped unattempted (→, or the slow ones asked for) need not wait for a stop.
      if (
        last !== null &&
        (drawing.current || (!skip && drillNow.current.phase !== "stopped"))
      )
        return;
      if (limit && submitted.current >= limit) {
        if (!skip && last !== null && (await writes.current)) onPool?.();
        return;
      }
      const draw = ++sequence.current;
      drawing.current = true;
      const { rows: current } = live.current;
      const now = Date.now();
      const restore = last === null ? recovery.current : null;
      recovery.current = null;
      setQueued(false);
      let id: string | null;
      // What still wants drilling today, read after the last attempt is written.
      let left: Set<string> | null = null;
      if (
        !onlyWeak &&
        !within &&
        !over.current &&
        repeat.current.length === 0 &&
        !restore
      ) {
        const written = await writes.current;
        if (draw !== sequence.current) return;
        left = new Set(
          poolToday(
            judgeNow.current(
              written
                ? [
                    ...written.before,
                    { ...written.attempt, missed: missedNow.current },
                  ]
                : live.current.attempts,
              current,
            ),
          ).left,
        );
        if (left.size === 0 && !later.current.length) {
          drawing.current = false;
          setSaved(null);
          setMissed(false);
          missedNow.current = false;
          writes.current = Promise.resolve(null);
          setShown(null);
          setPoolDone(true);
          return;
        }
        // A case added or a pool widened since: there is something to ask for again.
        setPoolDone(false);
      }
      const wanted = (caseId: string) => left === null || left.has(caseId);
      if (restore) {
        id = restore.caseId;
      } else if (onlyId) {
        id = onlyId;
      } else if (repeat.current.length > 0) {
        // The sitting's slow ones, asked for again, each once.
        id = repeat.current.shift() as string;
        setRepeating(repeat.current.length);
      } else if (onlyWeak) {
        if (queue.current.length === 0) {
          // Drawn again: what came due since (a miss comes back within minutes), and
          // what this sitting has not shown yet; a slow case shown once waits for tomorrow.
          // The last attempt's new schedule first: a quick Space after the stop must not
          // find the case due as it was before it.
          await writes.current;
          if (draw !== sequence.current) return;
          const dueNow = new Set(
            current
              .filter(
                (r) => (rescheduled.current.get(r.caseId) ?? r.dueAt) <= now,
              )
              .map((r) => r.caseId),
          );
          queue.current = todayQueue().order.filter(
            (id) => dueNow.has(id) || !reviewed.current.has(id),
          );
          // Never the same case twice running.
          if (queue.current.length > 1 && queue.current[0] === last)
            queue.current.push(queue.current.shift() as string);
        }
        id = queue.current.shift() ?? null;
        if (!id) setDone(true);
        else reviewed.current.add(id);
      } else {
        // The memory model's choice among the cases wanted today (drill-angles.ts): a
        // missed case soon again, every case in turn, new ones steadily, the rest by need.
        // With Mine, the cases added; with All, the whole set.
        const candidates =
          within || whole ? pool : current.map((r) => r.caseId);
        const scheduled = new Set(later.current.map((x) => x.id));
        const delayed = drawDelayed(
          later.current,
          candidates.filter((x) => wanted(x) || scheduled.has(x)),
        );
        later.current = delayed.pending;
        id =
          delayed.next ??
          nextDrillCase({
            ids: delayed.allowed,
            memory: drillMemory(live.current.attempts, caseById, kind),
            last,
            now,
            rng: drillChance,
            newEvery: whole ? 1 : 3,
          });
      }
      let data: TrainerCaseData | undefined;
      if (loadCase) {
        try {
          if (id) data = await loadCase(id);
        } catch {
          // Keep the draw, so a later press can retry this group.
          if (id && draw === sequence.current && onlyWeak)
            queue.current.unshift(id);
          return;
        } finally {
          if (draw === sequence.current) drawing.current = false;
        }
        if (draw !== sequence.current) return;
      }
      drawing.current = false;
      setSaved(null);
      setMissed(false);
      missedNow.current = false;
      writes.current = Promise.resolve(null);
      if (!id) {
        setShown(null);
        return;
      }
      const caseId = id;
      if (restore && !byPicture && restore.scramble) {
        const resumed = { ...restore, ...(data ? { data } : {}) };
        walk.current = walkPush(walk.current, resumed);
        setShown(resumed);
        moveDrill(showCase(byPicture, split, false));
        return;
      }
      // A last-slot case's pair stands where its insert wants it: no U turn before. The
      // last two centres and edges of a big cube are held as their algorithm starts too.
      const held = isLastSlot(set) || (isBig(set) && set !== "four-parity");
      // A last-layer case: the angle it is met at, from the memory of each of its looks.
      const known = data ?? caseById.get(id ?? "");
      const aim =
        kind && known && id
          ? aimAngle({
              c: known,
              kind,
              memory: drillMemory(live.current.attempts, caseById, kind),
              attempts: live.current.attempts,
              now,
              rng: drillChance,
              ...(within?.get(id) ? { angles: within.get(id) ?? [] } : {}),
            })
          : null;
      // A held case stands where the person's own algorithm starts (start.ts).
      const heldAt =
        known?.algs[0] && held
          ? startIn(set, myAlg(known, live.current.choices, set)).turns
          : 0;
      const auf =
        restore?.auf ?? (held && byPicture ? heldAt : (aim ?? random4()));
      // A last-layer case comes up with any side in front; an F2L or last-slot case is
      // its slot's, so its colours stay.
      // A CMLL scramble keeps its sides too: the blocks are the left and the right.
      // A big cube's case keeps its colours as well: its scrambles are written for them.
      const colour =
        restore?.colour ??
        (isF2l(set) ||
        isLastSlot(set) ||
        isBig(set) ||
        // Between two blocks held one way: its picture says which way that is.
        set === "sb" ||
        (set === "cmll" && !byPicture)
          ? 0
          : random4());
      const picture: Shown = {
        caseId: id,
        ...(data ? { data } : {}),
        auf,
        colour,
        scramble: null,
      };
      setShown(picture);
      if (byPicture) walk.current = walkPush(walk.current, picture);
      // The first case of a sitting comes up on arrival, unasked: its wait is not reading.
      moveDrill(showCase(byPicture, split, last !== null));
      const showScramble = (written: string) => {
        // On the real cube the top is turned at the end so the case stands at the angle
        // chosen; the angle kept is the one the scramble makes.
        let text = written;
        let met = picture.auf;
        if (!byPicture && kind && known) {
          const from = angleFromScramble(known, written, kind);
          if (from !== null && aim !== null) {
            text = turnTop(written, aim - from);
            met = angleFromScramble(known, text, kind) ?? aim;
          } else if (from !== null) met = from;
        }
        if (byPicture) setPictureScramble({ picture, text });
        else {
          const entry = { ...picture, auf: met, scramble: text };
          setShown(entry);
          walk.current = walkPush(walk.current, entry);
        }
      };
      if (shipsScrambles(set)) {
        // The 2×2's and CMLL's scrambles come with the data, each one leading to its case;
        // never the one this case had last, while it has another.
        const list = (data ?? cases.find((c) => c.id === id))?.scrambles ?? [];
        const picked = byPicture
          ? list[auf % list.length]
          : pickOther(list, lastScramble.current.get(caseId), Math.random);
        if (picked !== undefined) {
          lastScramble.current.set(caseId, picked);
          showScramble(turnScramble(picked, colour));
        }
        return;
      }
      client.current ??= createTrainingClient(
        () =>
          new Worker(
            new URL("../scramble/training-worker.ts", import.meta.url),
            {
              type: "module",
            },
          ) as unknown as WorkerLike,
      );
      // Another slot's scramble is its front right case's, renamed for the slot (seen
      // after a y turn, or in the mirror).
      const at = slotOf(set);
      const other = at !== null && at !== "fr";
      // A one-handed set's cases are PLL's or OLL's own: their scrambles.
      const request = {
        kind:
          at !== null
            ? ("f2l" as const)
            : (plainSet(set) as
                | "pll"
                | "oll"
                | "coll"
                | "ls-right"
                | "ls-front"),
        caseIds: [other ? `f2l-${id.slice(-4)}` : plainCaseId(set, id)],
      } as const;
      const ask = () =>
        (client.current as TrainingClient)
          .requestTraining({ request }, draw)
          .catch(() => null);
      let result = await ask();
      // Never the scramble this case had last.
      if (
        result &&
        draw === sequence.current &&
        result.scramble === lastScramble.current.get(caseId)
      )
        result = await ask();
      if (!result || draw !== sequence.current) return;
      lastScramble.current.set(caseId, result.scramble);
      // Written for the cube as it is held while solving: the case comes up on the top
      // layer in the hand that scrambles it, with no turning over afterwards.
      showScramble(
        turnScramble(
          other ? slotAlg(result.scramble, at) : result.scramble,
          colour,
        ),
      );
    },
    [
      byPicture,
      split,
      onlyWeak,
      whole,
      pool,
      set,
      cases,
      loadCase,
      moveDrill,
      todayQueue,
      kind,
      caseById,
      onlyId,
      limit,
      onPool,
      within,
    ],
  );

  // A new sitting, or the way of showing changed: the first case.
  const nextRef = useRef(next);
  nextRef.current = next;

  // ← and →: a case shown before comes back as it was, scramble and all, ready for a new
  // attempt; past the newest, → draws the next (the case on screen skipped unattempted).
  const walkTo = useCallback(
    (direction: -1 | 1) => {
      const phase = drillNow.current.phase;
      if ((phase !== "shown" && phase !== "stopped") || drawing.current) return;
      const moved =
        direction < 0 ? walkBack(walk.current) : walkForward(walk.current);
      if (!moved) {
        if (direction > 0)
          void nextRef.current(shownRef.current?.caseId ?? null, true);
        return;
      }
      setQueued(false);
      walk.current = moved;
      sequence.current++;
      setSaved(null);
      setMissed(false);
      missedNow.current = false;
      writes.current = Promise.resolve(null);
      setShown(moved.items[moved.at] as Shown);
      moveDrill(showCase(byPicture, split, true));
    },
    [byPicture, split, moveDrill],
  );
  // S: the sitting's slowest cases again, each once, from the next case on.
  const summary = useMemo(() => sessionSummary(session), [session]);
  const repeatSlow = useCallback(() => {
    const phase = drillNow.current.phase;
    if (summary.slowest.length === 0) return;
    if (phase !== "shown" && phase !== "stopped") return;
    repeat.current = [...summary.slowest];
    setRepeating(repeat.current.length);
    void nextRef.current(shownRef.current?.caseId ?? null, true);
  }, [summary]);
  const empty = pool.length === 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new way of showing starts over.
  useEffect(() => {
    if (!loadedResume.current && !empty) {
      loadedResume.current = true;
      if (resume) {
        queue.current = resume.queue.slice();
        reviewed.current = new Set(resume.reviewed);
        later.current = resume.pending.slice();
        repeat.current = [...repeat.current, ...resume.repeat];
        setRepeating(repeat.current.length);
        if (!askedFirst) recovery.current = resume.current;
      }
    }
    if (empty) setShown(null);
    else void nextRef.current(null);
  }, [empty, byPicture, split]);

  const finished = drill.phase === "stopped";
  // Only a task and the remaining work survive. A running clock is never restored.
  // biome-ignore lint/correctness/useExhaustiveDependencies: queued stamps a change to the delayed queue ref.
  useEffect(() => {
    if (temporary || onlyId) return;
    if (done || poolDone) {
      writeSession(resumeKey, null);
      return;
    }
    if (!shown || (!byPicture && shown.scramble === null)) return;
    const { caseId, auf, colour, scramble } = shown;
    const current = finished ? null : { caseId, auf, colour, scramble };
    writeSession(
      resumeKey,
      JSON.stringify({
        scope,
        day: dayStart,
        queue: queue.current,
        reviewed: [...reviewed.current],
        repeat: repeat.current,
        pending: later.current,
        current,
      }),
    );
  }, [
    temporary,
    onlyId,
    resumeKey,
    scope,
    dayStart,
    done,
    poolDone,
    shown,
    byPicture,
    finished,
    queued,
  ]);
  const previousDay = useRef(dayStart);
  useEffect(() => {
    if (previousDay.current === dayStart) return;
    previousDay.current = dayStart;
    over.current = false;
    if (poolDone && tally.done < tally.of) void nextRef.current(null);
  }, [dayStart, poolDone, tally.done, tally.of]);

  const cancelHold = useCallback(() => {
    const current = drillNow.current;
    if (current.phase === "holding")
      moveDrill(drillStep(current, { type: "cancel" }));
  }, [moveDrill]);
  // A case left standing while the page is hidden: the time it stood is not recognition.
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") {
        cancelHold();
        moveDrill(unmeasured(drillNow.current));
      }
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("blur", cancelHold);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("blur", cancelHold);
    };
  }, [moveDrill, cancelHold]);

  // The picture's first frame starts recognition. Keyed on the case shown only: a key
  // pressed before that frame must not cancel it.
  const shownRef = useRef(shown);
  shownRef.current = shown;
  useLayoutEffect(() => {
    if (!shown || !byPicture) return;
    const frame = requestAnimationFrame((at) => {
      if (shownRef.current !== shown) return;
      moveDrill(drillStep(drillNow.current, { type: "shown", at }));
    });
    return () => cancelAnimationFrame(frame);
  }, [shown, byPicture, moveDrill]);

  // Writes for the attempt on screen run one after another: a quick M right after the
  // stop waits for the attempt to be stored, then marks it.
  const writes = useRef<Promise<Saved | null>>(Promise.resolve(null));
  const missedNow = useRef(false);

  const save = useCallback(
    (result: NonNullable<Drill["result"]>, at: number) => {
      if (!shown || !store) return;
      const row = live.current.rows.find((r) => r.caseId === shown.caseId);
      // A case not added is drilled with the whole set: its attempt is kept, no card.
      if (!row && !whole) return;
      submitted.current++;
      const before = [...live.current.attempts];
      const grade = gradeOf(
        result.execMs,
        false,
        before,
        shown.caseId,
        result.recogMs,
      );
      const attempt: TrainerAttempt = {
        id: newId(),
        setId: set,
        caseId: shown.caseId,
        mode: byPicture ? "picture" : "scramble",
        auf: shown.auf,
        scramble: shown.scramble,
        recogMs: result.recogMs,
        execMs: result.execMs,
        split: result.split,
        missed: false,
        grade,
        at,
      };
      writes.current = (async () => {
        await store.addAttempt(attempt);
        if (row) {
          const scheduled = await review(row.card, grade, at);
          await store.putCase({ setId: set, caseId: row.caseId, ...scheduled });
          rescheduled.current.set(row.caseId, scheduled.dueAt);
        }
        const saved = { attempt, before, card: row?.card ?? null };
        setSession((was) => [
          ...was,
          {
            id: attempt.id,
            caseId: attempt.caseId,
            execMs: attempt.execMs,
            missed: false,
          },
        ]);
        setSaved(saved);
        setStarted(true);
        onSaved(await store.cases(set), [...before, attempt]);
        return saved;
      })();
    },
    [shown, store, set, byPicture, whole, onSaved],
  );

  const toggleMissed = useCallback(() => {
    if (!store || drill.phase !== "stopped") return;
    const now = !missedNow.current;
    missedNow.current = now;
    setMissed(now);
    writes.current = writes.current.then(async (done) => {
      if (!done) return done;
      const grade: Grade = now
        ? "again"
        : gradeOf(
            done.attempt.execMs,
            false,
            done.before,
            done.attempt.caseId,
            done.attempt.recogMs,
          );
      await store.markAttempt(done.attempt.id, { missed: now, grade });
      setSession((was) =>
        was.map((entry) =>
          entry.id === done.attempt.id ? { ...entry, missed: now } : entry,
        ),
      );
      if (done.card !== null) {
        const scheduled = await review(done.card, grade, done.attempt.at);
        await store.putCase({
          setId: set,
          caseId: done.attempt.caseId,
          ...scheduled,
        });
        rescheduled.current.set(done.attempt.caseId, scheduled.dueAt);
      }
      onSaved(await store.cases(set), await store.attempts(set));
      return done;
    });
  }, [store, drill.phase, set, onSaved]);

  // Stopped on a short screen: bring the answer and its buttons into view.
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (drill.phase !== "stopped") return;
    const el = resultRef.current;
    if (!el) return;
    // Where it rests, from layout: its landing shift is a transform and must not count.
    let top = 0;
    for (
      let e: HTMLElement | null = el;
      e;
      e = e.offsetParent as HTMLElement | null
    )
      top += e.offsetTop;
    const bottom = top + el.offsetHeight;
    if (bottom > window.scrollY + window.innerHeight)
      window.scrollTo({ top: bottom - window.innerHeight });
  }, [drill.phase]);

  const ready = shown !== null && (byPicture || shown.scramble !== null);
  const step = useCallback(
    (event: Exclude<DrillEvent, { type: "cancel" | "shown" }>) => {
      if (!ready) return;
      const d = drillNow.current;
      const after = drillStep(d, event);
      if (after === d) return;
      moveDrill(after);
      if (after.phase === "stopped" && after.result)
        save(after.result, Date.now());
    },
    [ready, save, moveDrill],
  );

  useEffect(() => {
    function keepsActivation(target: EventTarget | null) {
      return (
        target instanceof Element &&
        !strayControl(target) &&
        target.closest("button, a[href], input, select, textarea, summary")
      );
    }

    function down(event: KeyboardEvent) {
      if (paused || resultsOpen || event.defaultPrevented) return;
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey)
        return;
      // R: the results, whenever no clock runs.
      if (
        event.code === "KeyR" &&
        !onlyWeak &&
        drill.phase !== "running" &&
        drill.phase !== "recognising" &&
        drill.phase !== "holding"
      ) {
        event.preventDefault();
        setResultsOpen(true);
        return;
      }
      // A word a pointer pressed (Picture, Mine) does not take Space or Enter: the drill
      // does, as the timer does (input/focus-intent.ts).
      const stray =
        event.code === "Space" || event.key === "Enter"
          ? strayControl(event.target)
          : null;
      if (stray) {
        if (event.key === "Enter") event.preventDefault();
        stray.blur();
      }
      if (
        drill.phase === "recognising" &&
        byPicture &&
        (event.key === "Tab" || keepsActivation(event.target))
      )
        return;
      // Any fresh key marks the case recognised or stops the clock, as on the timer.
      if (
        (drill.phase === "running" || drill.phase === "recognising") &&
        event.key !== "?" &&
        event.key !== "Shift"
      ) {
        event.preventDefault();
        step({ type: "down", at: event.timeStamp });
        return;
      }
      // ← →: the scramble walk; a field, a choice's list and a row of plates keep theirs.
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        if (
          event.shiftKey ||
          (event.target instanceof Element &&
            event.target.closest(
              'input, textarea, [contenteditable], [role="radiogroup"], [role="tablist"], [data-look="segmented"], [data-part="choice"], [data-part="choice-list"]',
            ))
        )
          return;
        if (drill.phase === "shown" || drill.phase === "stopped") {
          event.preventDefault();
          walkTo(event.key === "ArrowLeft" ? -1 : 1);
        }
        return;
      }
      if (
        event.code === "KeyS" &&
        !event.shiftKey &&
        (drill.phase === "shown" || drill.phase === "stopped")
      ) {
        event.preventDefault();
        repeatSlow();
        return;
      }
      if (
        (event.code === "Space" || event.key === "Enter") &&
        keepsActivation(event.target)
      )
        return;
      if (drill.phase === "stopped") {
        if (event.code === "Space" || event.key === "Enter") {
          event.preventDefault();
          void next(shown?.caseId ?? null);
        } else if (event.code === "KeyM") {
          event.preventDefault();
          toggleMissed();
        }
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        step({ type: "down", at: event.timeStamp });
      }
    }
    function up(event: KeyboardEvent) {
      if (paused || resultsOpen || event.code !== "Space") return;
      // The focused button activates on release unless the drill is already holding.
      if (drillNow.current.phase !== "holding" && keepsActivation(event.target))
        return;
      event.preventDefault();
      step({ type: "up", at: event.timeStamp });
    }
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [
    drill.phase,
    byPicture,
    step,
    next,
    toggleMissed,
    shown,
    paused,
    resultsOpen,
    onlyWeak,
    walkTo,
    repeatSlow,
  ]);

  // After a case: swipe left for the next, right for missed. Not in the moments after the
  // stop, when the other hand may still be coming down.
  const surface = useRef<HTMLElement>(null);
  const stoppedAt = useRef(Number.NEGATIVE_INFINITY);
  const [drillHint, setDrillHint] = useState(false);
  useEffect(() => {
    if (drill.phase !== "stopped") {
      setDrillHint(false);
      return;
    }
    stoppedAt.current = performance.now();
    if (isTouchScreen() && takeHint(["drill"], HINT_GAP) === "drill")
      setDrillHint(true);
  }, [drill.phase]);
  useEffect(() => {
    if (!drillHint) return;
    return nudge(
      surface.current?.querySelector("[data-part='train-stage']"),
      "left",
    );
  }, [drillHint]);
  useSwipe(
    surface,
    {
      config: { ...DEFAULT_SWIPE, directions: ["left", "right"] },
      subject: (element) =>
        element
          .closest("[data-part='train-drill']")
          ?.querySelector<HTMLElement>("[data-part='train-stage']") ?? null,
      enabled: () =>
        !paused &&
        drillNow.current.phase === "stopped" &&
        performance.now() - stoppedAt.current > 700,
      word: (direction) => (direction === "left" ? t.next : t.missed),
      tone: (direction) => (direction === "right" ? "error" : undefined),
      onCommit: (direction) => {
        if (direction === "left") void next(shown?.caseId ?? null);
        else toggleMissed();
        learnGesture("drill");
      },
    },
    pool.length > 0,
  );

  /** The control a finger or a pointer went down on, if any. */
  const pressedOn = useRef<Element | null>(null);
  // Only a finger that stays put holds: one that sets off is a drag, and starts nothing
  // (input/touch.ts has the same rule for the timer's surfaces).
  const heldAt = useRef<{ x: number; y: number; t: number } | null>(null);
  const pointer = (type: "down" | "up") => (event: ReactPointerEvent) => {
    if (drill.phase === "stopped" || !event.isPrimary || event.button !== 0)
      return;
    // The plates at the foot and an open list of choices keep their own presses. The
    // list stands in the top layer but is still inside the drill: its presses come up
    // here, and a tap on a line held and started the clock (the iPhone app, 2026-12-08).
    if (
      event.target instanceof Element &&
      event.target.closest(
        '[data-no-drill], [data-part="choice"], [data-part="choice-layer"]',
      )
    )
      return;
    if (type === "down") {
      event.currentTarget.setPointerCapture?.(event.pointerId);
      heldAt.current = {
        x: event.clientX,
        y: event.clientY,
        t: event.timeStamp,
      };
    } else heldAt.current = null;
    step({ type, at: event.timeStamp });
  };

  // The choices at the foot change nothing once an attempt is under way; a split picture
  // runs from the moment it shows, so there they stay open until the first press.
  const choosable =
    drill.phase === "shown" ||
    (drill.phase === "recognising" && byPicture && drill.recognisedAt === null);

  // Which cases: those that need it, the person's own, the whole set. Mine stands only
  // while some of the set's cases, not all of them, are the person's.
  const drawn = onlyWeak ? "weak" : whole ? "all" : "mine";
  const pools = (["weak", "mine", "all"] as const).filter((each) =>
    each === "weak"
      ? onReview !== undefined
      : each === "all" ||
        drawn === "mine" ||
        (rows.length > 0 && rows.length < cases.length),
  );
  const poolChoice = pools.length > 1 && (
    <Segmented
      part="train-pool"
      options={pools}
      value={drawn}
      label={t.pool}
      name={(each) =>
        each === "weak" ? t.modes.review : each === "all" ? t.everyCase : t.mine
      }
      onChange={(next) => {
        if (next !== "weak") onWhole(next === "all");
        if (onlyWeak || next === "weak") onReview?.(next === "weak");
      }}
      item={(each) => ({ "data-action": "train-pool", "data-pool": each })}
    />
  );
  // The foot, the same whatever the drill shows: the cases, and what is set once.
  const toggleLater = (id: string) => {
    later.current = queued
      ? later.current.filter((item) => item.id !== id)
      : delayCase(later.current, id);
    setQueued(!queued);
  };
  const phone = usePhone();
  const later1 =
    phone &&
    drill.phase === "stopped" &&
    !onlyWeak &&
    !onlyId &&
    ids.length > 1 &&
    shown !== null &&
    ids.includes(shown.caseId);
  const rows1 = (
    <>
      <SetupRow label={t.shownBy}>
        <Segmented
          part="train-view"
          size="compact"
          options={["picture", "scramble"] as const}
          value={byPicture ? "picture" : "scramble"}
          label={t.shownBy}
          name={(each) => t[each]}
          onChange={(next) => onShow(next === "picture")}
          item={(each) => ({
            "data-action": "train-view",
            "data-view": each,
          })}
        />
      </SetupRow>
      <SetupRow label={t.splitLong}>
        <Switch
          data-action="train-split"
          aria-label={t.splitLong}
          checked={split}
          onChange={onSplit}
        />
      </SetupRow>
      {!only && tally.of > 0 && (
        <SetupRow label={rt.results}>
          <button
            type="button"
            data-action="train-results"
            data-look="plate"
            data-size="compact"
            onClick={() => setResultsOpen(true)}
          >
            {t.open}
          </button>
        </SetupRow>
      )}
    </>
  );
  const foot = phone ? (
    <Foot
      label={t.setUp}
      lead={[
        head ? { label: t.pool, control: head } : null,
        !only && !within && poolChoice
          ? { label: head ? t.drawn : t.pool, control: poolChoice }
          : null,
      ]}
    >
      {setup}
      {later1 && shown && (
        <SetupRow label={ru ? "Повторить случай" : "Repeat this case"}>
          <Switch
            data-action="train-later"
            aria-label={ru ? "Повторить случай" : "Repeat this case"}
            checked={queued}
            onChange={() => toggleLater(shown.caseId)}
          />
        </SetupRow>
      )}
      {rows1}
    </Foot>
  ) : (
    <div data-part="train-show" data-no-drill inert={!choosable || undefined}>
      {head ?? (!only && !within && poolChoice)}
      <Setup label={t.setUp}>
        {setup}
        {head && !only && !within && poolChoice && (
          <SetupRow label={t.pool}>{poolChoice}</SetupRow>
        )}
        {rows1}
      </Setup>
    </div>
  );

  const emptyContent = (
    <div data-part="train-empty">
      <p role="status">{onlyWeak ? t.noWeak : t.nothing}</p>
      {(!whole || onlyWeak) && (
        <p>
          <button
            type="button"
            data-action="train-drill-all"
            data-look="plate"
            data-weight="primary"
            onClick={() => {
              if (!whole) onWhole(true);
              // Nothing to review is no dead end: the drill of every case is.
              if (onlyWeak) onReview?.(false);
            }}
          >
            {t.drillAll}
          </button>
        </p>
      )}
      {phone ? foot : <div data-part="train-show">{head ?? poolChoice}</div>}
    </div>
  );

  const c = shown?.data ?? cases.find((x) => x.id === shown?.caseId);
  const result = drill.result;
  const answerStart =
    result && c?.algs[0] ? startIn(set, myAlg(c, choices, set)) : null;
  const setupTurn =
    byPicture && shown && answerStart ? leadFor(answerStart, shown.auf) : "";
  const before = saved?.before ?? attempts;
  const typical = result && c ? caseMedian(before, c.id) : null;
  const format = (ms: number) => formatTime(ms, { precision });
  const faster = result && typical !== null && result.execMs < typical;

  const doneContent = (
    <div data-part="train-empty" data-done>
      <p>{rt.allDone}</p>
      <p data-part="train-done-actions">
        <button
          type="button"
          data-action="train-results"
          data-look="plate"
          onClick={() => setResultsOpen(true)}
        >
          {rt.results}
        </button>
        <button
          type="button"
          data-action="train-keep"
          data-look="plate"
          data-weight="primary"
          onClick={() => {
            over.current = true;
            setPoolDone(false);
            void next(null);
          }}
        >
          {rt.keep}
        </button>
      </p>
    </div>
  );
  // In the set's own order, so equal lines stand the same way every time.
  const place = (caseId: string) =>
    cases.findIndex((each) => each.id === caseId);
  // A last-layer set: each case's figures from each angle it was met at.
  const angleMemory =
    resultsOpen && kind ? drillMemory(attempts, caseById, kind) : null;
  const resultRows = resultsOpen
    ? [...masteries]
        .sort((a, b) => place(a.caseId) - place(b.caseId))
        .map((mastery) => {
          const data = cases.find((each) => each.id === mastery.caseId);
          return {
            mastery,
            label: labels.get(mastery.caseId) ?? data?.label ?? mastery.caseId,
            alg: data?.algs[0]
              ? startIn(set, myAlg(data, choices, set)).moves
              : "",
            picture: data ? (
              <Picture
                set={set}
                stickers={stickersAt(
                  set,
                  data,
                  data.algs[0]
                    ? startIn(set, myAlg(data, choices, set))
                    : undefined,
                )}
              />
            ) : null,
            angles:
              data && kind && angleMemory ? (
                <LookCells
                  looks={lookFigures(
                    data,
                    [0, 1, 2, 3].map((a) => lookOf(data, a, kind)),
                    angleMemory.looks,
                    angleMemory.typical,
                    Date.now(),
                    kind,
                  )}
                  faces={heldFaces ?? {}}
                  words={lookWords[ru ? "ru" : "en"]}
                  time={format}
                />
              ) : undefined,
          };
        })
    : [];

  const nextPlate = (id: string) => (
    <button
      type="button"
      data-action="train-next"
      aria-keyshortcuts="Space"
      data-look="plate"
      data-weight="primary"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => {
        // The button goes with the result: the keyboard and a screen reader
        // move on to the next case's picture, not to the top of the page.
        surface.current
          ?.querySelector<HTMLElement>('[data-part="train-stage"]')
          ?.focus({ preventScroll: true });
        void next(id);
      }}
    >
      {limit && session.length >= limit ? only?.finish : t.next}
    </button>
  );
  const missedPlate = (
    <button
      type="button"
      data-action="train-missed"
      aria-keyshortcuts="M"
      data-look="toggle"
      data-label={t.missed}
      aria-pressed={missed}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={toggleMissed}
    >
      {t.missed}
    </button>
  );
  // A phone: what comes next, always the same plate at the foot. While the clock runs it
  // is a part of the surface, which stops wherever it is touched.
  const hand = (
    <div data-part="tr-actions" data-look="plates">
      {drill.phase === "stopped" ? (
        c && (
          <>
            {missedPlate}
            {nextPlate(c.id)}
          </>
        )
      ) : counting || (split && byPicture) ? (
        <span data-part="tr-press" data-look="plate" data-weight="primary">
          {drill.phase === "running" ? t.stop : t.recognised}
        </span>
      ) : (
        <div data-no-drill="" data-part="tr-start-place">
          <StartPlate
            label={ready ? t.start : t.preparing}
            onStart={(at, down) => step({ type: "start", down, at })}
          />
        </div>
      )}
    </div>
  );

  const activeContent = (
    <section
      ref={surface}
      data-part="train-drill"
      data-phase={drill.phase}
      data-show={byPicture ? "picture" : "scramble"}
      data-case-id={shown?.caseId}
      onPointerDown={pointer("down")}
      onPointerMove={(event) => {
        const from = heldAt.current;
        if (!from || !event.isPrimary) return;
        const far = Math.hypot(event.clientX - from.x, event.clientY - from.y);
        if (far > (event.timeStamp - from.t < DRAG_WITHIN_MS ? 12 : DRAG_PX)) {
          heldAt.current = null;
          cancelHold();
        }
      }}
      onPointerUp={pointer("up")}
      onPointerCancel={(event) => {
        if (event.isPrimary) cancelHold();
      }}
      onPointerDownCapture={(event) => {
        pressedOn.current =
          event.target instanceof Element
            ? event.target.closest("button")
            : null;
      }}
      onClickCapture={(event) => {
        // A touch screen sends the tap's click where the finger is at its end: the tap
        // that stopped the clock must not press a control the stop has just put there.
        if (event.detail === 0 || !(event.target instanceof Element)) return;
        const button = event.target.closest("button");
        if (button && button !== pressedOn.current) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <Room>
        <div
          data-part="train-stage"
          tabIndex={-1}
          data-split={split || undefined}
        >
          {c && shown && byPicture && (
            <div
              data-part="train-picture"
              role="img"
              aria-label={
                pictureScramble?.picture === shown
                  ? pictureScramble.text
                  : t.preparing
              }
            >
              <Picture
                set={set}
                stickers={recolour(stickersOf(set, c, shown.auf), shown.colour)}
                arrows={drill.phase === "stopped"}
              />
            </div>
          )}
          {c && shown && !byPicture && !result && (
            <p data-part="train-scramble" data-ready={shown.scramble !== null}>
              {shown.scramble === null
                ? t.preparing
                : shown.scramble.split(" ").map((move, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: positional moves.
                    <span key={i}>
                      {i > 0 && " "}
                      <span data-move={kindOf(move)}>{move}</span>
                    </span>
                  ))}
            </p>
          )}
          <output
            data-part="train-time"
            aria-live="off"
            data-missed={missed ? "" : undefined}
            data-faster={faster && !missed ? "" : undefined}
            data-hidden={counting && running === "hidden" ? "" : undefined}
          >
            {result ? (
              format(result.execMs)
            ) : counting ? (
              <DrillDigits drill={drill} running={running} />
            ) : (
              format(0)
            )}
          </output>
          {/* Heard once the clock stops: the case and the time, not the running figures. */}
          <p data-part="train-said" aria-live="polite">
            {drill.phase === "stopped" && result && c
              ? `${labels.get(c.id) ?? c.label}, ${format(result.execMs)}`
              : ""}
          </p>
          {drill.phase === "stopped" && result && c ? (
            <div data-part="train-result" ref={resultRef}>
              {(result.recogMs !== null || typical !== null) && (
                <p data-part="train-numbers">
                  {result.recogMs !== null && (
                    <span>
                      {t.recognition} <b>{format(result.recogMs)}</b>
                    </span>
                  )}
                  {typical !== null && (
                    <span>
                      {t.median} <b>{format(typical)}</b>
                      {/* How far from the usual time, the sign said in words too. */}
                      {!missed && result.execMs !== typical && (
                        <span
                          data-part="train-delta"
                          data-faster={faster || undefined}
                        >
                          {` ${result.execMs < typical ? "−" : "+"}${format(
                            Math.abs(result.execMs - typical),
                          )}`}
                        </span>
                      )}
                    </span>
                  )}
                </p>
              )}
              <p data-part="train-answer">
                {/* From a scramble the case was not seen before: the answer shows it. */}
                {!byPicture && (
                  <span data-part="train-answer-picture" aria-hidden="true">
                    <Picture
                      set={set}
                      stickers={stickersAt(
                        set,
                        c,
                        c.algs[0]
                          ? startIn(set, myAlg(c, choices, set))
                          : undefined,
                      )}
                      arrows
                    />
                  </span>
                )}
                <button
                  type="button"
                  data-part="train-label"
                  data-look="word"
                  data-no-drill
                  data-action="train-answer-case"
                  onClick={() => onOpenCase(c.id)}
                >
                  {labels.get(c.id) ?? c.label}
                  <Chevron />
                </button>
                {answerStart && (
                  <span>
                    {setupTurn && (
                      <span data-part="train-auf">{setupTurn} </span>
                    )}
                    <Alg moves={answerStart.moves} />
                  </span>
                )}
              </p>
              {!phone && (
                <p data-part="train-after">
                  {nextPlate(c.id)}
                  {missedPlate}
                  {!onlyWeak &&
                    !onlyId &&
                    ids.length > 1 &&
                    ids.includes(c.id) && (
                      <button
                        type="button"
                        data-action="train-later"
                        title={
                          ru
                            ? "Вернуть случай через две попытки"
                            : "Repeat after two more cases"
                        }
                        data-look="toggle"
                        aria-pressed={queued}
                        data-label={ru ? "Повторить" : "Repeat"}
                        onClick={() => toggleLater(c.id)}
                      >
                        {ru ? "Повторить" : "Repeat"}
                      </button>
                    )}
                  {drillHint && (
                    <span data-part="gesture-hint" data-input="touch">
                      {words.gestures.hint.drill}
                    </span>
                  )}
                </p>
              )}
            </div>
          ) : (
            // While the clock runs a tap anywhere stops it: the hint's words, gone from
            // sight, take no finger either (2026-12-05: a tap on the unseen count opened
            // the results and left the clock running).
            <p data-part="train-hint" inert={counting || undefined}>
              {!phone && !split && ready && summary.count === 0 && (
                <>
                  <span data-input="keys">{t.holdKey}</span>
                  <span data-input="touch">{t.holdTouch}</span>
                </>
              )}
              {!phone && split && summary.count === 0 && (
                <>
                  <span data-input="keys">
                    {byPicture
                      ? t.splitHint.pictureKey
                      : t.splitHint.scrambleKey}
                  </span>
                  <span data-input="touch">
                    {byPicture
                      ? t.splitHint.pictureTouch
                      : t.splitHint.scrambleTouch}
                  </span>
                </>
              )}
              {repeating > 0 ? (
                <span data-part="train-session">{t.repeating(repeating)}</span>
              ) : (
                // Three cases in, the slowest of the sitting stand on a plate that brings
                // them back.
                summary.count >= 3 &&
                summary.slowest.length > 0 && (
                  <button
                    type="button"
                    data-action="train-repeat"
                    data-look="plate"
                    data-size="compact"
                    data-no-drill
                    aria-keyshortcuts="S"
                    title={`${t.repeatSlow} · S`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={repeatSlow}
                  >
                    {`${t.repeatSlow}: ${summary.slowest
                      .map(
                        (id) =>
                          labels.get(id) ??
                          cases.find((each) => each.id === id)?.label ??
                          id,
                      )
                      .join(", ")}`}
                  </button>
                )
              )}
            </p>
          )}
          {!phone && drill.phase !== "stopped" && foot}
        </div>
      </Room>
      {phone && hand}
      {phone && foot}
    </section>
  );
  return (
    <>
      {only && (
        // The case it runs, in the list's words, and the plain way on to the pool.
        <p data-part="train-only">
          <span>
            {t.drillingCase(only.name)}
            {limit && (
              <span aria-live="polite">
                {" "}
                · {session.length} / {limit}
              </span>
            )}
          </span>
          <button
            type="button"
            data-action="train-only-pool"
            data-look="plate"
            data-size="compact"
            onClick={onPool}
          >
            {only.finish ?? t.drillPool}
          </button>
        </p>
      )}

      {empty ? emptyContent : poolDone ? doneContent : activeContent}
      <p data-heard role="status">
        {poolDone ? rt.allDone : ""}
      </p>
      {resultsOpen && (
        <DrillResults
          rows={resultRows}
          t={rt}
          summary={rt.pool(tally.done, tally.of)}
          tally={tally}
          format={format}
          onClose={() => setResultsOpen(false)}
          onOpen={(caseId) => {
            setResultsOpen(false);
            onOpenCase(caseId);
          }}
        />
      )}
    </>
  );
}

/** The cross colours from the person's own: it, its opposite, then the other two pairs. */
function crossOrder(own: CrossColour): CrossColour[] {
  const face = faceOfCrossColour(own);
  const opposite = crossColourOfFace(
    ({ U: "D", D: "U", F: "B", B: "F", R: "L", L: "R" } as const)[face],
  );
  return [
    own,
    opposite,
    ...CROSS_COLOURS.filter((colour) => colour !== own && colour !== opposite),
  ];
}
