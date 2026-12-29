import {
  type AlgPiece,
  algUnits,
  type Start,
  type TrainerCaseData,
  U_TURN,
} from "@cubehaus/algs/trainer";
import {
  createContext,
  Fragment,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAlgCells } from "../alg-cells";
import { lineOf, oneOfEachLine, startIn } from "../alg-line";
import { algRows } from "../alg-list";
import type { AlgTable } from "../alg-table";
import { NoScramble } from "../scramble/NoScramble";
import type { Text } from "../text";
import { type AlgChoices, hadAlgs, myAlg, type TrainSet } from "../train-state";
import { Moves } from "./Timer";
import "../design/safe-area.css";
import "../design/sheet.css";
import "../design/train.css";
import "../input/train-behavior.css";

export const kindOf = (move: string) =>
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
export function Alg({ moves }: { moves: string }) {
  const units = algUnits(moves);
  const gap = (piece: AlgPiece) =>
    piece.cont ? " " : <span data-part="train-gap"> </span>;
  return (
    <>
      {/* Read as one line, not move by move. */}
      <span data-heard lang="en">
        {moves}
      </span>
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

/** Moves to a line in every row. */
const Line = createContext(8);
/**
 * The algorithms of a case as one table (alg-table.ts). How many moves stand on a line
 * follows from the width there is, so it is measured before the first paint and again as
 * the width or the size of the text changes.
 */
export function CaseTable({
  table,
  children,
}: {
  table: AlgTable;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const { style, cells } = useAlgCells(box, table, true);
  return (
    <div ref={box} data-part="train-table" style={style}>
      <Line.Provider value={cells}>{children}</Line.Provider>
    </div>
  );
}

/** The moves of a row, each in its cell (alg-table.ts). One ink: a turn of the whole cube
    is quieter, for the hands turn no side there, and so is one that only turns the top. */
function AlgCells({
  moves,
  before,
  held,
  now,
  ended,
}: {
  moves: readonly string[];
  /** The first one turns the top from the picture to where the algorithm starts, */
  before: boolean;
  /** and the next one the whole cube. */
  held: boolean;
  /** The last one only turns the top to end with: as quiet as a turn of it before them. */
  ended: boolean;
  /** The move being made on the cube over the list. */
  now: number;
}) {
  const cells = useContext(Line);
  return (
    <span
      data-part="train-moves"
      data-cells=""
      aria-hidden="true"
      style={{ "--cells": cells } as object}
    >
      {moves.map((move, m) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: moves are positional.
        <Fragment key={m}>
          {m > 0 && " "}
          <span
            data-part={
              before && m === 0
                ? "train-auf"
                : held && m === Number(before)
                  ? "train-held"
                  : undefined
            }
            data-turn={
              (before && m === 0) || (ended && m === moves.length - 1)
                ? "top"
                : /^[xyz]/.test(move)
                  ? "cube"
                  : undefined
            }
            data-now={m === now ? "" : undefined}
          >
            {move}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

export { startIn };

/**
 * One algorithm in the case view: the moves from the picture as it stands. The person's own
 * algorithm starts where the picture stands; another one, listed under it, keeps the turn
 * of the top it needs from there (`from`, the picture's start) as its first move.
 */
export function AlgLine({
  set,
  alg,
  words,
  from,
  as: Tag = "li",
  spell,
  ends = (moves) => moves,
  made = 0,
}: {
  set: string;
  alg: TrainerCaseData["algs"][number];
  words: Text;
  from?: Start | undefined;
  /** `span` inside a control (the algorithm's choice). */
  as?: "li" | "span";
  /** How the moves are written (learn/algs.ts `plainMoves`). */
  spell?: ((moves: string) => string) | undefined;
  /** The moves from the picture on, with the turn of the top that ends them (PLL). */
  ends?: ((moves: readonly string[]) => readonly string[]) | undefined;
  /** How many of them are made on the cube over the list. */
  made?: number;
}) {
  const line = lineOf(set, alg, from, spell);
  const all = ends(line.moves);
  return (
    <Tag data-part="train-alg" data-copyable="">
      {/* Read as one line, not move by move. */}
      <span data-heard lang="en">
        {all.join(" ")}
      </span>
      <AlgCells
        moves={all}
        before={line.before > 0}
        held={line.held !== ""}
        now={made - 1}
        ended={all.length > line.moves.length}
      />
      <span data-part="train-count" data-heard>
        {words.train.moves(line.count)}
      </span>
    </Tag>
  );
}

/**
 * The setup: the moves that bring a solved cube to the case. On a case's page they are the
 * fewest there are (learn/leading.ts), in a try a random scramble. A press copies them.
 */
export function SetupLine({
  setup,
  words,
  tabIndex,
  alone = false,
  again = null,
}: {
  /** Null while it is on its way: its place is kept. */
  setup: string | null;
  /** None could be made: what asks for it anew. */
  again?: (() => void) | null;
  words: Text;
  tabIndex: number | undefined;
  /** On its own under what it is for: large, in the middle. */
  alone?: boolean;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (copied === null) return;
    const gone = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(gone);
  }, [copied]);
  if (setup === null)
    return (
      <p
        data-part="train-setup"
        data-waiting=""
        data-alone={alone ? "" : undefined}
        role="status"
      >
        {again ? (
          <NoScramble words={words} again={again} />
        ) : (
          <span>{words.train.preparing}</span>
        )}
      </p>
    );
  const done = copied === setup;
  // A big cube's: as large as the others it would take the whole screen.
  const long = setup.split(" ").length > 30;
  return (
    <button
      type="button"
      data-part="train-setup"
      data-action="train-setup"
      data-value={setup}
      data-alone={alone ? "" : undefined}
      data-long={long ? "" : undefined}
      tabIndex={tabIndex}
      onClick={() =>
        void navigator.clipboard.writeText(setup).then(
          () => setCopied(setup),
          () => undefined,
        )
      }
    >
      {alone ? (
        <span data-heard>{words.train.setup}</span>
      ) : (
        <span data-part="train-setup-name">{words.train.setup}</span>
      )}
      <span data-part="train-alg">
        <span data-part="train-moves">
          {alone ? <Moves line={setup} event="333" upto={null} /> : setup}
        </span>
        {/* The tick replaces Copy in place. */}
        <svg
          width="24"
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
/** How long the setup's tick stands after a copy. */
const COPIED_MS = 1600;

/**
 * The case's algorithms, all of them on the page (owner, 2026-12-16 and 2026-12-22), each a
 * plate (owner, 2026-12-28). The one the person uses stands first, framed and ticked, the
 * one the data gives first is next. One press on another makes it theirs: it is shown and
 * drilled everywhere from then on. The rows stand still under the finger; the next visit
 * begins with the new one. Each of the person's own (aw-51) that is not in use can be
 * removed, with Undo after it. A long list shows its first rows (alg-list.ts) and opens in
 * place; the next case, and this one opened again, stand folded.
 */
export function AlgChoice({
  set,
  c,
  choices,
  learnt,
  words,
  from,
  tabIndex,
  onChoose,
  own,
  onRemove,
  undo,
  written = false,
  spell,
  ends,
  made = 0,
  children,
}: {
  /** Every line goes on to the cube solved, for a person who learns (PLL). */
  ends?: ((moves: readonly string[]) => readonly string[]) | undefined;
  /** How the shipped lines are written; one's own stays as it was typed. */
  spell?: ((moves: string) => string) | undefined;
  /** How many moves of the lit row are made on the cube over the list. */
  made?: number;
  /** The first turn of the top is written on every row, the lit one too (F2L). */
  written?: boolean;
  set: TrainSet;
  c: TrainerCaseData;
  choices: AlgChoices;
  /** What each case was learnt with, where that is not its default (`learntChoices`). */
  learnt: AlgChoices;
  words: Text;
  from: Start | undefined;
  tabIndex: number | undefined;
  onChoose(moves: string): void;
  /** The person's own algorithms among the case's (aw-51), by their moves. */
  own: ReadonlySet<string>;
  onRemove(moves: string): void;
  /** An own algorithm just taken from this case: a few seconds to put it back. */
  undo: (() => void) | null;
  /** The last plate: the field for one's own. */
  children?: ReactNode;
}) {
  const t = words.train;
  const mine = myAlg(c, choices, set);
  const list = useRef<HTMLDivElement>(null);
  // The browser may still send a click after a hold, even after it opened
  // the system selection menu. Keep that release separate from a new tap.
  const press = useRef<{ start: number; held: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  // The rows stand still under the finger: what was in use as the case opened decides
  // which are in sight and in what order, not each press.
  const [entered, setEntered] = useState(mine);
  const algs = useMemo(
    () =>
      spell ? oneOfEachLine(set, c.algs, from, spell, own, entered) : c.algs,
    [set, c, from, spell, own, entered],
  );
  // Used before the one in use: never lost from the list.
  const had = useMemo(
    () => hadAlgs(c, choices, learnt, set),
    [c, choices, learnt, set],
  );
  const { folded, all } = useMemo(
    () => algRows(c.id, algs, entered, (alg) => own.has(alg.moves), had),
    [c, algs, entered, own, had],
  );
  const rows = open ? all : folded;
  // One's own just taken away is no line of the case any more, whatever was in use before.
  if (
    !rows.includes(mine) ||
    !c.algs.some((alg) => alg.moves === entered.moves)
  )
    if (entered !== mine) setEntered(mine);
  // Undo stands under the list: it comes into sight, and has the keyboard the row had.
  const back = useRef<HTMLButtonElement>(null);
  const undoable = undo !== null;
  const stood = useRef({ id: c.id, undoable });
  useLayoutEffect(() => {
    // Only as the line is taken away: on a later visit the case has the keys, as ever.
    const { id, undoable: was } = stood.current;
    stood.current = { id: c.id, undoable };
    if (!undoable || was || id !== c.id) return;
    // The row goes a moment before or after this line comes: its button has the keys till then.
    const on = document.activeElement;
    if (
      !on ||
      on === document.body ||
      on.matches('[data-action="train-own-remove"]')
    )
      back.current?.focus({ preventScroll: true });
    back.current?.scrollIntoView({ block: "nearest" });
  }, [undoable, c.id]);
  return (
    <div data-part="train-algs">
      <div
        ref={list}
        role="radiogroup"
        aria-label={t.algorithm}
        data-part="train-alg-list"
      >
        {rows.map((alg, index) => {
          const lit = alg === mine;
          const removable = own.has(alg.moves) && !lit;
          return (
            <div key={alg.moves} data-part="train-alg-row">
              {/* biome-ignore lint/a11y/useSemanticElements: a line of moves, pressed as a whole. */}
              <button
                type="button"
                role="radio"
                data-action="train-alg"
                data-value={alg.moves}
                aria-checked={lit}
                tabIndex={tabIndex ?? (lit ? 0 : -1)}
                onPointerDown={(event) => {
                  press.current = { start: event.timeStamp, held: false };
                }}
                onPointerUp={(event) => {
                  const down = press.current;
                  if (down && event.timeStamp - down.start >= 450)
                    down.held = true;
                }}
                onPointerCancel={() => {
                  if (press.current) press.current.held = true;
                }}
                onContextMenu={() => {
                  if (press.current) press.current.held = true;
                }}
                onClick={(event) => {
                  const down = press.current;
                  press.current = null;
                  if (event.detail > 0) {
                    const selection = window.getSelection();
                    if (
                      down?.held ||
                      (selection &&
                        !selection.isCollapsed &&
                        selection.containsNode(event.currentTarget, true))
                    )
                      return;
                  }
                  if (!lit) onChoose(alg.moves);
                }}
                onKeyDown={(key) => {
                  const by =
                    key.key === "ArrowDown"
                      ? 1
                      : key.key === "ArrowUp"
                        ? -1
                        : 0;
                  const next = by && rows[index + by];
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
                <AlgLine
                  as="span"
                  set={set}
                  alg={alg}
                  words={words}
                  from={lit && !written ? undefined : from}
                  spell={own.has(alg.moves) ? undefined : spell}
                  ends={ends}
                  made={lit ? made : 0}
                />
              </button>
              {removable && (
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
                    width="24"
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
          );
        })}
      </div>
      {!open && all.length > folded.length && (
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
          {t.allAlgs}
          <svg width="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M3 4.75L6 7.75L9 4.75" />
          </svg>
        </button>
      )}
      {undo && (
        <p data-part="train-own-undo" role="status">
          <span>{t.ownRemoved}</span>
          <button
            ref={back}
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
      {children}
    </div>
  );
}

/** How long Undo stands after an own algorithm is removed. */
export const UNDO_MS = 8000;

/** Escape with an open choice, sheet or levels menu over the case closes that alone. */
export const listOpen = (event: KeyboardEvent) =>
  document.querySelector('dialog[open], [data-menu="levels"]') !== null ||
  (event.target instanceof Element &&
    event.target.closest('[role="combobox"][aria-expanded="true"]') !== null);
