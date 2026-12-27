import {
  type CrossColour,
  type EventId,
  eventInfo,
  formatSolve,
  formatTime,
  marksFor,
  penaltyOf,
  resultValue,
  type Solve,
  type SolveMark,
  type SplitPart,
  shownParts,
} from "@cubehaus/core";
import type { FaceLetter } from "@cubehaus/cube/holding";
import type { TimerPhase } from "@cubehaus/timer";
import {
  Fragment,
  type ReactNode,
  type Ref,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { RepeatView } from "../app-state";
import { haptic } from "../feel/haptics";
import { type MoveBox, moveAt, moveLines } from "../input/scrub";
import { isTouchPhone } from "../input/touch-screen";
import { useScrub } from "../input/use-scrub";
import { dateFormat, dayAndTime } from "../intl";
import type { Keymap } from "../keys/keymap";
import { formatRunning, inspectionDisplay } from "../running";
import { fitNewScrambles, useFittedScramble } from "../scramble/fit-scramble";
import { Picture } from "../scramble/Picture.tsx";
import type { ZoomState } from "../scramble/PictureZoom";
import {
  cubeSizes,
  moveRows,
  movesUpTo,
  pictureSupport,
  type Turn,
  turnOf,
} from "../scramble/picture";
import { useLongScramble } from "../scramble/use-long-scramble";
import type { Settings } from "../settings";
import { type Text, text } from "../text";
import { DEFAULT_SIZES, type ViewSizes } from "../view-size";
import { CrossCells } from "./CrossCells";
import { formatFileResult, spokenResult } from "./file-result";
import { markTip } from "./MarkRow";

/** Moves under a finger closer together than this are a run (DESIGN.md section 12). */
const TURN_APART_MS = 110;

/**
 * C on a touch phone: the scramble at the top, the figure on the centre of the screen.
 * `--phone-time-room` is the free row between them; `--phone-scramble-room` the most the
 * scramble may take above the figure, so its type never pushes the figure off the centre.
 */
export function usePhoneTimeLayout(
  page: RefObject<HTMLElement | null>,
  phone: boolean,
): void {
  useLayoutEffect(() => {
    const main = page.current;
    if (!main || !phone) return;
    const selector = ':scope > output[data-part="time"]';
    const scrambleSelector = ':scope > [data-part="scramble"]';
    const fileSelector = ':scope > [data-part="file"]';
    const statsSelector = ':scope > [data-part="stats"]';
    const noteSelector = ':scope > [data-part="time-under"]';
    const below = [
      fileSelector,
      statsSelector,
      ':scope > [data-part="focus-history"]',
      ':scope > [data-part="scramble-picture"]',
      ":scope > footer",
    ].join(", ");
    // The card of last times gives way to a large timer line by line, whole lines only.
    const crowded = (file: HTMLElement, lines: number, noteBottom: number) => {
      const more = file.hasAttribute("data-more");
      if (!more && !noteBottom) return false;
      const box = file.getBoundingClientRect();
      // Where the top of a card of so many lines would be: worked out from its foot, which stays, and
      // never tried on the page. Trying it moved what is measured here, and the card then
      // changed its size back and forth every frame (320 px, 2026-12-22).
      const solves = file.querySelectorAll("li[data-solve-id]");
      const row = solves[0]?.getBoundingClientRect().height;
      const fileTop = row ? box.bottom - lines * row - 12 : box.top;
      if (
        innerHeight > innerWidth &&
        solves.length >= lines &&
        noteBottom >= fileTop
      )
        return true;
      if (!more) return false;
      const figure = main.querySelector(selector)?.getBoundingClientRect();
      if (
        figure &&
        figure.bottom > fileTop + 0.5 &&
        figure.top < box.bottom - 0.5 &&
        figure.right > box.left + 0.5 &&
        figure.left < box.right - 0.5
      )
        return true;
      if (innerHeight <= innerWidth) return false;
      const bottom = (part: string) =>
        main.querySelector(part)?.getBoundingClientRect().bottom ?? 0;
      const top = Math.max(
        bottom(scrambleSelector),
        bottom('[data-action="scramble-previous"]'),
        bottom('[data-action="scramble-next"]'),
      );
      return fileTop - top < innerHeight * 0.48;
    };
    const measure = () => {
      const file = main.querySelector<HTMLElement>(fileSelector);
      fitNewScrambles();
      const note = main.querySelector(noteSelector);
      const comment = note?.querySelector<HTMLElement>(
        '[data-part="time-comment"]',
      );
      // Fit the foot with one line. A second line left over from a taller
      // viewport would push the foot off screen and lift the time with it.
      const upright = innerHeight > innerWidth;
      comment?.toggleAttribute("data-single", upright);
      place();
      const line = comment
        ? Number.parseFloat(getComputedStyle(comment).lineHeight)
        : 0;
      const top = comment?.getBoundingClientRect().top ?? 0;
      const bottom = comment
        ? top + line
        : (note
            ?.querySelector('[data-part="time-note"]')
            ?.getBoundingClientRect().bottom ?? 0);
      if (file) {
        // Keep the grid's normal gap above the plate when a row can give way.
        const edge = bottom
          ? bottom + Number.parseFloat(getComputedStyle(main).rowGap)
          : 0;
        const lines = crowded(file, 2, edge)
          ? "1"
          : crowded(file, 3, edge)
            ? "2"
            : "";
        if (lines !== file.style.getPropertyValue("--card-lines")) {
          if (lines) file.style.setProperty("--card-lines", lines);
          else file.style.removeProperty("--card-lines");
          place();
        }
      }
      if (comment && upright) {
        let end = innerHeight;
        for (const part of main.querySelectorAll(below)) {
          const box = part.getBoundingClientRect();
          if (box.height) end = Math.min(end, box.top);
        }
        if (end - top > 2 * line) comment.removeAttribute("data-single");
      }
    };
    const place = () => {
      // On its side the averages close the file at the left edge: their figures stand on
      // the file's right edge, so they take at least its width.
      // The file stands over them and gives them their height.
      const file = main.querySelector<HTMLElement>(fileSelector);
      if (file && file.offsetWidth > 0)
        main.style.setProperty("--phone-file-width", `${file.offsetWidth}px`);
      else main.style.removeProperty("--phone-file-width");
      const stats = main.querySelector<HTMLElement>(statsSelector);
      main.style.setProperty(
        "--phone-stats-height",
        `${stats?.offsetHeight ?? 0}px`,
      );
      const time = main.querySelector<HTMLOutputElement>(selector);
      if (!time) {
        main.style.removeProperty("--phone-time-room");
        main.style.removeProperty("--phone-scramble-room");
        return;
      }
      const style = getComputedStyle(main);
      const gap = Number.parseFloat(style.rowGap);
      const halfTime = time.offsetHeight / 2;
      const above =
        main.clientHeight / 2 -
        halfTime -
        Number.parseFloat(style.paddingTop) -
        2 * gap;
      main.style.setProperty(
        "--phone-scramble-room",
        `${Math.max(0, above)}px`,
      );
      const scramble = main.querySelector<HTMLElement>(scrambleSelector);
      const room = above - (scramble ? scramble.offsetHeight : 0);
      main.style.setProperty("--phone-time-room", `${Math.max(0, room)}px`);
      // At large sizes the parts under the figure can need more than the half screen
      // below its centre: the figure then gives up the centre, rising as far as needed,
      // so no control leaves the screen (2026-11-26: Focus on its side at 150 % pushed
      // the session row off).
      const foot = main.lastElementChild;
      if (!(foot instanceof HTMLElement) || room <= 0) return;
      // Upright the foot stands on the end of the last row, so where a message makes it
      // taller than that row it reaches up into the picture instead of off the screen.
      const row =
        innerHeight > innerWidth
          ? Number.parseFloat(style.gridTemplateRows.split(" ").at(-1) ?? "")
          : Number.NaN;
      const over = Math.max(
        foot.getBoundingClientRect().bottom -
          (main.getBoundingClientRect().bottom -
            Number.parseFloat(style.paddingBottom)),
        Number.isNaN(row) ? 0 : foot.offsetHeight - row,
      );
      if (over > 0.5)
        main.style.setProperty(
          "--phone-time-room",
          `${Math.max(0, room - over)}px`,
        );
    };
    // A resize may change the number of visible rows, resizing the file itself.
    // Let the observer finish delivering this layout before writing the next.
    let frame = 0;
    const resize = new ResizeObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    });
    const watch = () => {
      children.disconnect();
      children.observe(main, { childList: true });
      const note = main.querySelector(noteSelector);
      if (note) children.observe(note, { childList: true });
      resize.disconnect();
      resize.observe(main);
      for (const part of main.querySelectorAll(
        `${selector}, ${scrambleSelector}, ${noteSelector} > [data-part="time-note"], ${below}`,
      ))
        resize.observe(part);
      // New notes must fit before their first paint.
      measure();
    };
    const children = new MutationObserver(watch);
    watch();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      children.disconnect();
      const file = main.querySelector<HTMLElement>(fileSelector);
      file?.style.removeProperty("--card-lines");
      main.style.removeProperty("--phone-time-room");
      main.style.removeProperty("--phone-scramble-room");
      main.style.removeProperty("--phone-file-width");
      main.style.removeProperty("--phone-stats-height");
    };
  }, [page, phone]);
}

/**
 * C on a touch phone: the comment's line waits, unseen, high on the screen while the keys
 * come up, so iOS finds the field in view and pans nothing; then it stands just above the
 * keys (`data-comment-placed`). Where the figure would reach that line, the figure and its
 * notes rise once (`--comment-lift`); where even that leaves no room (a phone on its side)
 * they step out (`data-comment-cramped`), and the line's own time stands for them. The
 * line grows with its words, so it is placed again whenever its size changes.
 */
export function usePhoneCommentBar(
  page: RefObject<HTMLElement | null>,
  active: boolean,
): void {
  useLayoutEffect(() => {
    const main = page.current;
    const viewport = window.visualViewport;
    if (!main || !active) return;
    const root = document.documentElement;
    const place = (fallback: boolean) => {
      const inset = Number.parseFloat(
        root.style.getPropertyValue("--keyboard-inset"),
      );
      // What the keys, or a hardware keyboard's bar alone, cover at the foot.
      const covered = viewport
        ? Math.round(root.clientHeight - viewport.height - viewport.offsetTop)
        : 0;
      if (viewport) {
        main.style.setProperty("--comment-height", `${viewport.height}px`);
        main.style.setProperty("--comment-left", `${viewport.offsetLeft}px`);
        main.style.setProperty("--comment-width", `${viewport.width}px`);
      }
      if (covered > 0)
        main.style.setProperty("--comment-bottom", `${covered}px`);
      else main.style.removeProperty("--comment-bottom");
      if (
        !(inset > 0) &&
        !fallback &&
        !main.hasAttribute("data-comment-placed")
      )
        return;
      main.setAttribute("data-comment-placed", "");
      const bar = main.querySelector<HTMLElement>('[data-part="comment-bar"]');
      const time = main.querySelector<HTMLElement>(
        ':scope > output[data-part="time"]',
      );
      if (!bar || !time) return;
      const under = main.querySelector<HTMLElement>(
        ':scope > [data-part="time-under"]',
      );
      // Measure the laid-out figure, even if the swipe is still sliding it away.
      const origin = main.getBoundingClientRect().top - main.scrollTop;
      const top = origin + time.offsetTop;
      let bottom = top + time.offsetHeight;
      for (const part of under?.children ?? [])
        if (part !== bar && part instanceof HTMLElement && part.offsetHeight)
          bottom = Math.max(
            bottom,
            origin +
              (under?.offsetTop ?? 0) +
              part.offsetTop +
              part.offsetHeight,
          );
      const barTop = bar.getBoundingClientRect().top;
      const ceiling = (viewport?.offsetTop ?? 0) + 8;
      const needed = Math.min(0, barTop - 16 - bottom);
      const cramped = top + needed < ceiling;
      main.toggleAttribute("data-comment-cramped", cramped);
      main.style.setProperty("--comment-lift", `${cramped ? 0 : needed}px`);
      // The lower phone scramble can sit under the keyboard's translucent ground.
      let coveredScramble = false;
      let above = 0;
      for (const part of main.querySelectorAll<HTMLElement>(
        ':scope > :is([data-part="scramble"], [data-part="scramble-picture"])',
      ))
        if (part.offsetHeight) {
          const box = part.getBoundingClientRect();
          if (box.top < top) above = Math.max(above, box.bottom);
          if (box.bottom > barTop) coveredScramble = true;
        }
      main.toggleAttribute(
        "data-comment-lifted",
        coveredScramble || (!cramped && needed < 0 && top + needed < above + 8),
      );
    };
    const update = () => place(false);
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    // A hardware keyboard brings no keys up: the line takes its place anyway.
    const fallback = window.setTimeout(() => place(true), 900);
    const grown = new ResizeObserver(update);
    const line = main.querySelector('[data-part="comment-bar"]');
    if (line) grown.observe(line);
    update();
    return () => {
      window.clearTimeout(fallback);
      grown.disconnect();
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      main.removeAttribute("data-comment-placed");
      main.removeAttribute("data-comment-cramped");
      main.removeAttribute("data-comment-lifted");
      main.style.removeProperty("--comment-lift");
      main.style.removeProperty("--comment-bottom");
      main.style.removeProperty("--comment-height");
      main.style.removeProperty("--comment-left");
      main.style.removeProperty("--comment-width");
    };
  }, [page, active]);
}

/** Each colour's shortest cross after a scramble, and the colour the solve was built on. */
export type CrossLine = {
  lengths: readonly { colour: CrossColour; length: number }[];
  own: CrossColour | null;
  shortest: number;
  /** Still being counted: the cells keep their room, unseen, so nothing under them moves. */
  pending?: boolean;
};

export function Timer({
  activation,
  buttonMode,
  nextInspection,
  lastPart,
  scramble,
  event,
  pending,
  retry,
  blocked,
  stepScramble,
  onRead,
  canStepBack = true,
  deletedAt,
  stepTips,
  phase,
  displayMs,
  newest,
  justStopped,
  showTime = true,
  showPicture = true,
  pictureFaces,
  pictureButton,
  pictureZoom,
  onPictureOpen,
  onPictureClosed,
  words = text,
  inspectionMs = null,
  running = "hundredths",
  record = false,
  precision = 2,
  shownNo,
  commenting,
  onCommentChange,
  onCommentDone,
  marks,
  feedback = null,
  repeat,
  sizes = DEFAULT_SIZES,
  crossLine = null,
  reserveSplits = false,
  markedSplits,
  currentPart,
  recentSplits,
  stopped,
  cue,
  scrub,
}: {
  scramble: string | null;
  event: EventId;
  pending: boolean;
  retry: () => void;
  /** Said in place of the scramble when there can be none (a drill with no case). */
  blocked?: string | undefined;
  stepScramble?: ((direction: -1 | 1) => void) | undefined;
  /** Opens the long scramble part by part (DESIGN.md section 18a); offered at rest only. */
  onRead?: ((opener: HTMLElement) => void) | undefined;
  /** False before the first step forward: Previous has nothing to go back to. */
  canStepBack?: boolean;
  /** When the last solve was deleted (performance.now()), for the live region to say so. */
  deletedAt?: number | undefined;
  /** Previous's and Next's tips: the name and the key. */
  stepTips?: readonly [string, string] | undefined;
  activation?: ((at: number) => void) | undefined;
  buttonMode?: boolean;
  nextInspection?: boolean;
  lastPart?: boolean;
  phase: TimerPhase;
  reserveSplits?: boolean;
  markedSplits?: readonly SplitPart[] | undefined;
  currentPart?: string | undefined;
  recentSplits?: readonly SplitPart[] | undefined;
  /**
   * The solve just stopped, before it stands in the list: its time shows with its
   * penalty (a +2 from inspection, its colour and mark) from the stop on, not from
   * the write.
   */
  stopped?: Solve | undefined;
  displayMs: number;
  newest: Solve | undefined;
  justStopped: boolean;
  showTime?: boolean;
  showPicture?: boolean;
  /**
   * The colour each face's letter stands for, when the scramble is written for the cube
   * as held while solving (a last-layer or F2L drill): the picture shows that hold.
   */
  pictureFaces?: Readonly<Record<FaceLetter, FaceLetter>> | undefined;
  pictureButton: Ref<HTMLButtonElement>;
  pictureZoom: ZoomState;
  onPictureOpen: () => void;
  onPictureClosed: () => void;
  words?: Text;
  // Elapsed inspection while it runs (also while held during it), else null.
  inspectionMs?: number | null;
  running?: Settings["running"];
  record?: boolean;
  precision?: Settings["precision"];
  /** A past solve is shown in place of the newest: its number in the session. */
  shownNo?: number;
  /** C: the comment line under the time is a field. */
  commenting?: Solve | undefined;
  onCommentChange?: (text: string) => void;
  onCommentDone?: (keep: boolean) => void;
  /** What cost the solve on show its time: one quiet word under the time (MarkRow.tsx). */
  marks?: TimeMarks | undefined;
  /** An action that cannot apply: the figures nudge, the reason goes to the status. */
  feedback?: { reason: string; key: number } | null;
  /** R: a past scramble timed again, its attempts, and the ways to pick one or leave. */
  repeat?:
    | {
        view: RepeatView;
        onShow: (id: string) => void;
        onLeave: () => void;
      }
    | undefined;
  /**
   * The shortest cross of each colour in play on the solve on show, its own colour named;
   * A pending line holds its place while the worker counts.
   */
  crossLine?: CrossLine | null;
  /** Each part's size in percent: `data-size` on the scramble, picture and time. */
  sizes?: ViewSizes;
  /** The first solves' one line under the count (DESIGN.md section 7). */
  cue?: string | undefined;
  /**
   * A finger on a move shows the puzzle after it (DESIGN.md section 18a). `active`: the
   * screen is at rest with nothing over it; `ready` and `pages` are read as a touch lands.
   */
  scrub?:
    | {
        active: boolean;
        ready: () => boolean;
        pages: (x: number, y: number) => boolean;
      }
    | undefined;
}) {
  const ru = words.language === "ru";
  const action =
    phase === "running"
      ? lastPart
        ? ru
          ? "Стоп"
          : "Stop"
        : ru
          ? "Отметить этап"
          : "Mark split"
      : nextInspection && !inspectionMs && phase !== "inspecting"
        ? ru
          ? "Начать инспекцию"
          : "Start inspection"
        : ru
          ? "Начать сборку"
          : "Start solve";
  const settled = phase === "idle" || phase === "stopped";
  const shown = settled && !justStopped ? newest : undefined;
  const result = shown ?? (settled && justStopped ? stopped : undefined);
  const parts =
    phase === "running"
      ? markedSplits
      : settled
        ? (shown?.splits ??
          (justStopped ? (recentSplits ?? markedSplits) : undefined))
        : undefined;
  const splitLine =
    reserveSplits || parts || currentPart ? (
      <SplitLine
        parts={parts ?? []}
        current={currentPart}
        precision={precision}
      />
    ) : null;
  const inspection =
    inspectionMs !== null && phase !== "running" && phase !== "stopped"
      ? inspectionDisplay(inspectionMs)
      : null;
  // On a touch phone the comment's line stands over the keys, a part of the stage of its
  // own: inside the notes under the time, any shift of theirs held it to them, no wider
  // than its caret and off the top of the screen (owner's iPhone, 2026-12-27). Which of
  // the two it is does not change while it is written in.
  const phoneComment = useRef(false);
  if (!commenting) phoneComment.current = isTouchPhone();
  const commentLine = commenting && showTime && shown && !inspection && (
    <CommentLine
      key={commenting.id}
      time={formatFileResult(commenting, precision)}
      initial={commenting.comment ?? ""}
      label={words.comment}
      onChange={(text) => onCommentChange?.(text)}
      onDone={(keep) => onCommentDone?.(keep)}
    />
  );
  const line = useRef<HTMLParagraphElement>(null);
  useFittedScramble(line, scramble, sizes.scramble);
  // A scramble on five lines or more is offered part by part.
  const long = useLongScramble(line, scramble);
  const pictureVisible =
    showPicture &&
    scramble !== null &&
    (isTouchPhone() || (phase !== "ready" && phase !== "running")) &&
    pictureSupport(event) === "flat";
  const canStep =
    pictureVisible &&
    phase !== "ready" &&
    phase !== "running" &&
    event !== "sq1";
  const stepKey = canStep ? `${event}:${scramble}` : null;
  const [step, setStep] = useState<{
    key: string;
    upto: number | null;
    /** Under a finger, one move on or back: the face that turns, for the picture. */
    turn?: (Turn & { id: number }) | undefined;
    touch?: boolean;
  }>();
  const currentStep = step?.key === stepKey ? step : undefined;
  if (step && !currentStep) setStep(undefined);
  const upto = currentStep?.upto ?? null;
  // The finger's way along the scramble. Each step one move from the last turns its face
  // in the picture; a jump only changes the colours.
  const shownUpto = useRef(upto);
  shownUpto.current = upto;
  const turns = useRef(0);
  const steppedAt = useRef(Number.NEGATIVE_INFINITY);
  // The moves' boxes for the mouse, read once as the pointer comes onto the scramble.
  const hoverLines = useRef<{
    key: string;
    width: number;
    height: number;
    lines: MoveBox[][];
  } | null>(null);
  useScrub(line, {
    stepKey: scrub?.active ? stepKey : null,
    ready: () => scrub?.ready() ?? false,
    pages: (x, y) => scrub?.pages(x, y) ?? false,
    onStep: (n) => {
      if (stepKey === null || scramble === null) return;
      if (n === null) {
        setStep(undefined);
        return;
      }
      const moves = moveRows(scramble).flat();
      const before = shownUpto.current ?? moves.length - 1;
      const size = cubeSizes[event];
      const move = moves[Math.max(before, n)];
      // A run of moves, one close on another, only changes the colours: a row of
      // spins would say less, and cost the frames the finger needs.
      const now = performance.now();
      const run = now - steppedAt.current < TURN_APART_MS;
      steppedAt.current = now;
      const turn =
        !run &&
        size !== undefined &&
        move !== undefined &&
        Math.abs(n - before) === 1
          ? turnOf(move, n < before)
          : null;
      turns.current += 1;
      setStep({
        key: stepKey,
        upto: n,
        turn: turn ? { ...turn, id: turns.current } : undefined,
        touch: true,
      });
    },
  });
  const time =
    !showTime || inspection
      ? null
      : result
        ? formatFileResult(result, precision)
        : phase === "running"
          ? formatRunning(displayMs, running, event)
          : formatTime(displayMs, { precision });
  const timeBox = useRef<HTMLOutputElement>(null);
  useLanding(timeBox, phase, time);
  // What a screen reader hears: a finished solve, and a penalty set or taken off, once
  // each. The large time itself is not live, so the running figures say nothing.
  const [said, setSaid] = useState("");
  // The solve last on show (null: none, undefined: nothing seen yet, so the solve on
  // show when the timer appears is not read out as new).
  const heard = useRef<
    { id: string; penalty: string; no: number | undefined } | null | undefined
  >(undefined);
  // A solve was timed since the last one heard: the next new result is its result.
  const timed = useRef(false);
  if (phase === "running") timed.current = true;
  // A record is a hue on screen: said in words, with the result it belongs to.
  const isRecord = useRef(record);
  isRecord.current = record;
  useEffect(() => {
    // Silence while the next solve runs, so the same result twice in a row is heard twice.
    if (phase === "running") setSaid("");
  }, [phase]);
  useEffect(() => {
    const before = heard.current;
    if (!shown) {
      heard.current = null;
      // The solve that was read out went (deleted): its time is not left to be read.
      if (before) setSaid("");
      return;
    }
    const penalty = `${shown.plus2}:${shown.dnf}`;
    heard.current = { id: shown.id, penalty, no: shownNo };
    if (before === undefined) return;
    // The first solve of an empty session is new like any other.
    const changed =
      before !== null && before.id === shown.id
        ? before.penalty !== penalty
        : shownNo === undefined && timed.current;
    const another = before === null || before.id !== shown.id;
    if (another) timed.current = false;
    // A new best is felt as well as seen (feel/haptics.ts).
    if (changed && another && isRecord.current) haptic("best");
    // Another solve on show without a new one timed. Come to with ↑ ↓ it is read out; when
    // the one read out went (deleted), the old words are not left to be read again.
    else if (another && !changed) {
      const result = spokenResult(shown, precision);
      setSaid(
        shownNo !== undefined
          ? words.spokenNo(result, shownNo)
          : before?.no !== undefined
            ? result
            : "",
      );
    }
    if (changed)
      setSaid(
        another && isRecord.current
          ? `${spokenResult(shown, precision)}, ${words.spokenRecord}`
          : spokenResult(shown, precision),
      );
  }, [shown, shownNo, precision, words]);
  // A delete is said, after the line above has let go of the time that went.
  const deletion = useRef(deletedAt);
  useEffect(() => {
    if (deletedAt === undefined || deletedAt === deletion.current) return;
    deletion.current = deletedAt;
    setSaid(words.spokenDeleted);
  }, [deletedAt, words]);
  return (
    <>
      {scramble !== null && (
        <p data-heard data-part="scramble-heard" lang="en">
          {scramble}
        </p>
      )}
      <p
        ref={line}
        data-part="scramble"
        data-size-part="scramble"
        data-size={sizes.scramble}
        data-event={event}
        data-ready={scramble !== null}
        // A finger beside the moves can still hold the timer.
        data-no-timer={stepScramble ? "mouse" : undefined}
        data-upto={upto ?? undefined}
        data-over-zoom={pictureZoom !== null && pictureVisible ? "" : undefined}
        // The mouse points at the nearest move: each move answers over its whole cell
        // (half the gap to its neighbours and to the lines above and below), so the
        // picture changes as the pointer crosses the middle between two moves, not when
        // it reaches the next one's letters.
        onPointerEnter={(input) => {
          if (input.pointerType === "mouse") hoverLines.current = null;
        }}
        onPointerMove={(input) => {
          if (stepKey === null || input.pointerType !== "mouse") return;
          // Not over the two steps `‹ ›`: they are buttons of their own.
          if (
            input.target instanceof Element &&
            input.target.closest("button") !== null
          )
            return;
          const at = hoverLines.current;
          const lines =
            at?.key === stepKey &&
            at.width === window.innerWidth &&
            at.height === window.innerHeight
              ? at.lines
              : measureMoves(input.currentTarget);
          if (lines !== at?.lines)
            hoverLines.current = {
              key: stepKey,
              width: window.innerWidth,
              height: window.innerHeight,
              lines,
            };
          const n = moveAt(lines, input.clientX, input.clientY);
          if (n !== null && n !== upto) setStep({ key: stepKey, upto: n });
        }}
        onPointerLeave={(input) => {
          if (
            input.pointerType === "mouse" &&
            stepKey !== null &&
            upto !== null
          )
            setStep({ key: stepKey, upto: null });
        }}
      >
        {stepScramble && (
          // The glyphs come from CSS, so the line's text stays the scramble alone.
          <button
            type="button"
            data-no-timer
            data-action="scramble-previous"
            aria-label={words.previousScramble}
            // Unavailable rather than gone: it keeps its place, is read as dimmed, and a
            // press says there is no earlier scramble.
            aria-disabled={canStepBack ? undefined : true}
            title={stepTips?.[0]}
            onClick={() => stepScramble(-1)}
          />
        )}
        {scramble !== null ? (
          // Drawn move by move for the eye; heard once, whole, from the copy before it.
          <span data-part="scramble-moves" aria-hidden="true">
            <Moves line={scramble} event={event} upto={upto} />
          </span>
        ) : blocked ? (
          blocked
        ) : pending ? (
          // The first scramble is still being made: no words at all for the moment it
          // usually takes, then the waiting line. `No scramble` only once making one failed.
          <span data-part="scramble-wait">
            {words.waiting(eventInfo(event).label)}
          </span>
        ) : (
          <>
            {words.noScramble}{" "}
            <button data-no-timer type="button" onClick={retry}>
              {words.retry}
            </button>
          </>
        )}
        {onRead && long && scramble !== null && (
          // The glyph comes from CSS, so the line's text stays the scramble alone.
          <button
            type="button"
            data-no-timer
            data-action="scramble-read"
            aria-label={words.reading.open}
            title={words.reading.open}
            onClick={(press) => onRead(press.currentTarget)}
          />
        )}
        {scrub && stepKey !== null && (
          // Under a finger: the ground behind the move it is on, and that move again
          // beside the fingertip that hides it. Placed by input/use-scrub.ts.
          <>
            <span data-part="scrub-mark" aria-hidden="true" />
            <span data-part="scrub-lens" aria-hidden="true" />
          </>
        )}
        {stepScramble && (
          <button
            type="button"
            data-no-timer
            data-action="scramble-next"
            aria-label={words.nextScramble}
            title={stepTips?.[1]}
            onClick={() => stepScramble(1)}
          />
        )}
      </p>
      {pictureVisible && (
        <Picture
          key={event}
          event={event}
          scramble={scramble}
          alg={upto === null ? scramble : movesUpTo(scramble, upto)}
          faces={pictureFaces}
          // Under the mouse the picture is the new state at once, with no fade to lag
          // behind the pointer; under a finger one move on or back turns its face.
          stepping={
            currentStep === undefined
              ? false
              : currentStep.touch && currentStep.turn
                ? true
                : "jump"
          }
          preview={upto !== null && pictureZoom === null}
          touch={currentStep?.touch === true}
          turn={currentStep?.turn}
          buttonRef={pictureButton}
          lineRef={line}
          label={words.pictureEnlarge}
          closeLabel={words.pictureClose}
          closeWord={words.close}
          zoom={pictureZoom}
          onOpen={onPictureOpen}
          onClosed={onPictureClosed}
          size={sizes.picture}
        />
      )}
      {showTime &&
        (inspection ? (
          <output
            data-part="time"
            data-size-part="time"
            data-size={sizes.time}
            aria-live="off"
            data-phase="inspecting"
            data-band={inspection.band}
            data-penalty={inspection.penalty}
            data-armed={phase === "ready" || undefined}
          >
            {/* Held and armed, the count goes on: inspection ends when the hold lets go
                (DESIGN.md section 7). The press shows in the figure, not in a new one. */}
            {inspection.text}
          </output>
        ) : (
          <output
            ref={timeBox}
            key={feedback?.key}
            aria-live="off"
            data-part="time"
            data-size-part="time"
            data-size={sizes.time}
            data-penalty={result && penaltyOf(result)}
            // A result whose solve is still being written: a time, not the empty zero.
            data-fresh={(settled && justStopped) || undefined}
            data-plus2={result?.plus2}
            data-record={(shown && record) || undefined}
            data-result-kind={shown?.event === "333mbf" ? "multi" : undefined}
            data-wide-time={
              shown?.event !== "333mbf" && time !== null && time.length >= 7
                ? true
                : undefined
            }
            data-browsing={shownNo !== undefined || undefined}
            data-feedback={feedback ? "unavailable" : undefined}
          >
            {time !== null &&
            phase === "running" &&
            running === "hidden" &&
            !result ? (
              // The running time hidden (Settings): three dots breathing in turn where
              // the time stands; a screen reader hears nothing of them.
              <span data-part="running-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            ) : result && phoneComment.current ? (
              <span data-time-ink="">{time}</span>
            ) : (
              time
            )}
          </output>
        ))}
      {showTime && activation && (
        <button
          type="button"
          data-action="timer-activate"
          data-attempt-control=""
          data-visible={buttonMode || undefined}
          aria-disabled={settled && scramble === null}
          onClick={(event) => {
            if (!settled || scramble !== null) activation(event.timeStamp);
          }}
          onKeyDown={(event) => {
            if (event.key === " " || event.key === "Enter") {
              event.stopPropagation();
              if (event.repeat) event.preventDefault();
            }
          }}
        >
          {action}
        </button>
      )}
      {phoneComment.current && commentLine}
      {showTime &&
        (shown && !inspection ? (
          <TimeUnder
            solve={shown}
            precision={precision}
            words={words}
            commenting={commenting !== undefined}
            commentLine={phoneComment.current ? null : commentLine}
            marks={marks}
            repeat={repeat}
            crossLine={crossLine}
            splitLine={splitLine}
          />
        ) : (
          splitLine && <div data-part="time-under">{splitLine}</div>
        ))}
      {cue && <p data-part="cue">{cue}</p>}
      <p data-part="time-status" role="status">
        {feedback?.reason}
      </p>
      <p data-part="time-said" aria-live="polite">
        {said}
      </p>
    </>
  );
}

/**
 * What a marked result stands for (DESIGN.md section 7): a +2 shows what it adds to
 * (`11.28 + 2`), a DNF the result it voids, without its +2s (`(11.28)`).
 */
export function noteOf(
  solve: Solve,
  precision: Settings["precision"],
): { kind: "raw" | "sum"; text: string } | null {
  if (solve.event === "333mbf" && solve.dnf) return null;
  if (solve.dnf)
    return {
      kind: "raw",
      text: `(${formatSolve({ ...solve, dnf: false, plus2: 0 }, { precision })})`,
    };
  if (solve.plus2 > 0)
    return {
      kind: "sum",
      text: `${formatTime(solve.timeMs, { precision })} + ${2 * solve.plus2}`,
    };
  return null;
}

/** When a past solve was done: day, month, the year only when it is not this one, time. */
export function solveDate(at: number, language: "en" | "ru") {
  return dayAndTime(at, language === "en" ? "en-GB" : "ru");
}

export function SplitLine({
  parts,
  current,
  precision,
}: {
  parts: readonly SplitPart[];
  current: string | undefined;
  precision: Settings["precision"];
}) {
  const durations = shownParts(parts, precision).map((part) =>
    formatTime(part.durationMs, { precision }),
  );
  return (
    <p
      data-part="split-line"
      data-active={current !== undefined || undefined}
      title={
        parts
          .map(({ name }, index) => `${name} ${durations[index]}`)
          .join(" · ") || undefined
      }
    >
      {parts.map(({ name }, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: Parts stay in recorded order and can share a name.
        <Fragment key={`${index}:${name}`}>
          {index > 0 && " "}
          {index > 0 && !current && (
            <>
              <span data-split-dot aria-hidden="true">
                ·
              </span>{" "}
            </>
          )}
          <span data-split-part>
            <span data-split-name>{name}</span>{" "}
            <span data-split-duration>{durations[index]}</span>
          </span>
        </Fragment>
      ))}
      {current && (
        <>
          {parts.length > 0 && " "}
          <span data-split-part data-split-current>
            <span data-split-name>{current}</span> …
          </span>
        </>
      )}
    </p>
  );
}

/**
 * Under the time: the +2 or DNF note, the splits, the solve's comment or the field C opens
 * in its place. Which solve it is, when it was done and `Solve again` are in the solve's
 * own window (screens/SolveWindow.tsx), never here.
 */
function TimeUnder({
  solve,
  precision,
  words,
  commenting,
  commentLine,
  marks,
  repeat,
  crossLine,
  splitLine,
}: {
  marks: TimeMarks | undefined;
  crossLine: CrossLine | null;
  splitLine: ReactNode;
  solve: Solve;
  precision: Settings["precision"];
  words: Text;
  commenting: boolean;
  commentLine: ReactNode;
  repeat:
    | {
        view: RepeatView;
        onShow: (id: string) => void;
        onLeave: () => void;
      }
    | undefined;
}) {
  const note = noteOf(solve, precision);
  // A solve of the 3×3 takes a mark; a repeat of one does not.
  const markable =
    marks !== undefined && !repeat && marksFor(solve.event) ? marks : undefined;
  if (
    !note &&
    !repeat &&
    !commenting &&
    !(markable && solve.mark) &&
    solve.comment === null &&
    !crossLine &&
    !splitLine
  )
    return null;
  return (
    <div data-part="time-under" data-repeat={repeat ? "" : undefined}>
      {note && (
        <p data-part="time-note" data-kind={note.kind}>
          {note.text}
        </p>
      )}
      {splitLine}
      {crossLine &&
        (crossLine.pending ? (
          <p data-part="time-cross" data-pending="" aria-hidden="true">
            <span data-part="cross-label">{words.cross.line}</span>{" "}
            <CrossCells cells={crossLine.lengths} words={words} />
          </p>
        ) : (
          <p data-part="time-cross">
            <span data-part="cross-label">{words.cross.line}</span>{" "}
            <CrossCells
              cells={crossLine.lengths}
              words={words}
              own={crossLine.own}
            />
          </p>
        ))}
      {repeat && (
        <Attempts repeat={repeat} precision={precision} words={words} />
      )}
      {commentLine}
      {!commenting && solve.comment !== null && (
        <p data-part="time-comment">
          {words.commentPrefix}
          {solve.comment}
        </p>
      )}
      {markable && (
        <>
          {/* The keys set it, and the mark stands as one quiet word; on a touch phone it
              is the status row's plate instead (App.tsx, design/marks.css). */}
          {solve.mark && (
            <p data-part="time-mark" data-mark={solve.mark}>
              <span>{words.mark.names[solve.mark]}</span>
              {solve.mark === "f2l" && markable.onCase && (
                <button
                  type="button"
                  data-action="time-f2l-case"
                  data-look="word"
                  data-no-timer
                  aria-haspopup="dialog"
                  title={markTip(
                    words,
                    markable.keymap,
                    markable.language,
                    "case",
                  )}
                  onClick={markable.onCase}
                >
                  {words.mark.which}
                </button>
              )}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** The mark's row under the time: its keys' names, and what a press does. */
export type TimeMarks = {
  keymap: Keymap;
  language: "en" | "ru";
  onMark: (mark: SolveMark | null) => void;
  onCase?: (() => void) | undefined;
};

/** When an attempt was made: its time of day, with the day when it was not today. */
function attemptDate(at: number, language: "en" | "ru") {
  const date = new Date(at);
  if (date.toDateString() !== new Date().toDateString())
    return solveDate(at, language);
  return dateFormat(language === "en" ? "en-GB" : "ru", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/**
 * The result lands (DESIGN.md section 15): at the stop the figures already on screen stay
 * where they stood, the rest is written out to their right, and the whole number settles
 * on the centre in one move. Only a transform, on the compositor; nothing waits for it,
 * and only the next press cancels it. Read once per stop: the width of the figures that ran.
 */
function useLanding(
  box: { current: HTMLOutputElement | null },
  phase: TimerPhase,
  time: string | null,
) {
  const last = useRef<{ phase: TimerPhase; time: string | null }>({
    phase,
    time,
  });
  const landing = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const before = last.current;
    last.current = { phase, time };
    const element = box.current;
    if (!element) return;
    // The key let go is not the next solve: a quick tap used to cut the move off half way,
    // and the result jumped the rest.
    if (phase === "idle" && before.phase === "stopped" && before.time === time)
      return;
    if (phase !== "stopped") {
      // Its own move, kept: asking the element for its animations made the browser work
      // out styles on every figure the running time showed.
      landing.current?.cancel();
      landing.current = null;
      return;
    }
    const ran = before.time;
    if (
      before.phase !== "running" ||
      !ran ||
      !time ||
      time.length <= ran.length ||
      !time.startsWith(ran) ||
      element.dataset.wideTime !== undefined ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const ink = element.querySelector("[data-time-ink]") ?? element;
    const text = ink.firstChild;
    if (text?.nodeType !== Node.TEXT_NODE) return;
    // Measured at the start of the frame that first shows the result, not in this commit:
    // a read here forced a layout the rest of the stop's commit threw away, and the result
    // reached the screen 45 ms later under a 6x slower CPU. Started in that frame's
    // callback, the move still begins on the frame the result first appears in.
    const frame = requestAnimationFrame(() => {
      if (text.parentNode !== ink || !element.contains(ink)) return;
      const range = document.createRange();
      range.selectNodeContents(text);
      const whole = range.getBoundingClientRect().width;
      range.setEnd(text, Math.min(ran.length, text.textContent?.length ?? 0));
      const shift = (whole - range.getBoundingClientRect().width) / 2;
      if (shift < 1) return;
      const animation = element.animate(
        [{ transform: `translateX(${shift}px)` }, { transform: "none" }],
        { duration: 240, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
      );
      animation.id = "land";
      landing.current = animation;
    });
    return () => cancelAnimationFrame(frame);
  }, [box, phase, time]);
}

/** Says on the list whether attempts lie above or below what it shows. */
function markMore(box: HTMLElement) {
  const above = box.scrollTop > 1;
  const below = box.scrollTop + box.clientHeight < box.scrollHeight - 1;
  box.toggleAttribute("data-more-above", above);
  box.toggleAttribute("data-more-below", below);
}

/**
 * R: whose scramble this is, then every attempt on it in time order, the best in `pb`.
 * A click puts an attempt on show for its +2, DNF, comment or delete.
 */
function Attempts({
  repeat: { view, onShow, onLeave },
  precision,
  words,
}: {
  repeat: {
    view: RepeatView;
    onShow: (id: string) => void;
    onLeave: () => void;
  };
  precision: Settings["precision"];
  words: Text;
}) {
  const list = useRef<HTMLOListElement>(null);
  // The attempt on show stays in sight: a new one at the foot, a picked one where it is.
  // Only the list scrolls, never the page under it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the shown attempt or the count changes.
  useEffect(() => {
    const box = list.current;
    const item = box?.querySelector<HTMLElement>("[data-shown]");
    if (!box || !item) return;
    if (item.offsetTop < box.scrollTop) box.scrollTop = item.offsetTop;
    else if (
      item.offsetTop + item.offsetHeight >
      box.scrollTop + box.clientHeight
    )
      box.scrollTop = item.offsetTop + item.offsetHeight - box.clientHeight;
    markMore(box);
  }, [view.shown.id, view.attempts.length]);
  // An edge fades only while more attempts lie past it, as the file's do.
  useEffect(() => {
    const box = list.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => markMore(box));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  let best: Solve | undefined;
  for (const attempt of view.attempts)
    if (
      Number.isFinite(resultValue(attempt, precision)) &&
      (!best || resultValue(attempt, precision) < resultValue(best, precision))
    )
      best = attempt;
  return (
    <>
      <p data-part="time-meta">
        {words.repeat.of(view.no)}{" "}
        <button
          type="button"
          data-no-timer
          data-action="repeat-leave"
          aria-label={words.repeat.leave}
          title={words.repeat.leave}
          onClick={onLeave}
        >
          <span aria-hidden="true">×</span>
        </button>
      </p>
      <ol
        ref={list}
        data-part="attempts"
        data-no-timer
        aria-label={words.repeat.attempts}
        onScroll={(scroll) => markMore(scroll.currentTarget)}
      >
        {view.attempts.map((attempt) => (
          <li
            key={attempt.id}
            data-penalty={penaltyOf(attempt)}
            data-best={
              attempt === best && view.attempts.length > 1 ? "" : undefined
            }
            data-shown={attempt.id === view.shown.id ? "" : undefined}
          >
            <button
              type="button"
              data-action="attempt-show"
              aria-pressed={attempt.id === view.shown.id}
              onClick={() => onShow(attempt.id)}
            >
              <span data-part="attempt-result">
                {formatFileResult(attempt, precision)}
              </span>{" "}
              <time
                data-part="attempt-at"
                dateTime={new Date(attempt.startedAt).toISOString()}
              >
                {attemptDate(attempt.startedAt, words.language)}
              </time>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}

export const COMMENT_LIMIT = 500;

/** A finger drawn down this far over the comment's line puts it away. */
const PUT_AWAY_PX = 40;
/** A touch that rests longer than this first is moving the caret or selecting. */
const PUT_AWAY_WITHIN_MS = 250;

/**
 * The solve's comment being written: its words always whole, on as many lines as they
 * take, with the solve's time beside them where the large one has no room. Enter, leaving
 * it or drawing it down keeps the text, Esc leaves it as it was.
 */
function CommentLine({
  time,
  initial,
  onChange,
  label,
  onDone,
}: {
  time: string;
  initial: string;
  label: string;
  onChange: (text: string) => void;
  onDone: (keep: boolean) => void;
}) {
  const [value, setValue] = useState(initial);
  const field = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  const touch = useRef<{ x: number; y: number; at: number } | null>(null);
  const finish = (keep = true) => {
    if (done.current) return;
    done.current = true;
    onDone(keep);
  };
  const leave = useRef(() => {});
  leave.current = () => finish();
  // Ready to go on writing after what is there: a browser opens it at its start.
  useLayoutEffect(() => {
    const area = field.current;
    area?.setSelectionRange(area.value.length, area.value.length);
  }, []);
  // A touch that comes down beside the line puts it away as it lifts, a drag as well as a
  // tap: iOS leaves the focus in a field when bare ground is touched. Not the touch that
  // opened it: that one came down before.
  useEffect(() => {
    let beside: number | null = null;
    const down = (event: PointerEvent) => {
      const line = field.current?.parentElement;
      if (event.pointerType !== "mouse")
        beside =
          event.target instanceof Node && line?.contains(event.target)
            ? null
            : event.pointerId;
    };
    // That touch does this alone: what comes back under the finger is not pressed by it.
    const up = (event: PointerEvent) => {
      if (event.pointerId !== beside) return;
      beside = null;
      if (event.type === "pointerup") {
        const clear = () => {
          clearTimeout(timeout);
          document.removeEventListener("click", swallow, true);
          document.removeEventListener("pointerdown", clear, true);
        };
        const swallow = (click: MouseEvent) => {
          if (click.detail === 0) return;
          clear();
          click.preventDefault();
          click.stopPropagation();
        };
        document.addEventListener("click", swallow, true);
        document.addEventListener("pointerdown", clear, true);
        const timeout = setTimeout(clear, 400);
      }
      leave.current();
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
    };
  }, []);
  // As tall as its words. The width changes too: the phone turned, the time beside it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again when the text changes.
  useLayoutEffect(() => {
    const area = field.current;
    if (!area) return;
    let width = -1;
    const fit = () => {
      if (area.offsetWidth === width) return;
      width = area.offsetWidth;
      const atEnd = area.selectionEnd === area.value.length;
      area.style.height = "auto";
      area.style.height = `${area.scrollHeight}px`;
      if (atEnd) area.scrollTop = area.scrollHeight;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(area);
    return () => watch.disconnect();
  }, [value]);
  return (
    <div
      data-part="comment-bar"
      onTouchStart={(event) => {
        const finger = event.touches[0];
        // A comment longer than its room is scrolled by that finger, not put away.
        const area = field.current;
        const scrolls =
          area &&
          event.target === area &&
          area.scrollHeight > area.clientHeight + 1;
        touch.current =
          finger && event.touches.length === 1 && !scrolls
            ? { x: finger.clientX, y: finger.clientY, at: event.timeStamp }
            : null;
      }}
      onTouchMove={(event) => {
        const from = touch.current;
        const finger = event.touches[0];
        if (!from || !finger) return;
        const down = finger.clientY - from.y;
        const aside = Math.abs(finger.clientX - from.x);
        if (Math.hypot(down, aside) < 10) {
          if (event.timeStamp - from.at > PUT_AWAY_WITHIN_MS)
            touch.current = null;
          return;
        }
        if (down < aside) touch.current = null;
        else if (down >= PUT_AWAY_PX) leave.current();
      }}
    >
      <span data-part="comment-bar-time" aria-hidden="true">
        {time}
      </span>
      <textarea
        ref={field}
        rows={1}
        data-part="time-comment-input"
        data-no-timer
        name="solve-comment"
        maxLength={COMMENT_LIMIT}
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="sentences"
        enterKeyHint="done"
        // biome-ignore lint/a11y/noAutofocus: C opens the field to type in at once.
        autoFocus
        value={value}
        onChange={(change) => {
          setValue(change.currentTarget.value);
          onChange(change.currentTarget.value);
        }}
        onKeyDown={(key) => {
          // The input method's own key ends its word, not the comment (as in SolveWindow).
          if (key.nativeEvent.isComposing || key.keyCode === 229) return;
          if (key.key === "Enter" && !key.shiftKey) {
            key.preventDefault();
            finish();
          } else if (key.key === "Escape") {
            key.preventDefault();
            key.stopPropagation();
            finish(false);
          }
        }}
        onBlur={() => finish()}
      />
    </div>
  );
}

/** What a move does, for its colour (DESIGN.md section 11). */
export type MoveKind = "plain" | "prime" | "double" | "wide" | "rotation";
export function moveKind(move: string, event: EventId): MoveKind {
  if (/^[xyz]/.test(move)) return "rotation";
  if (event === "minx")
    return move.includes("--") || move.endsWith("'") ? "prime" : "plain";
  if (event === "clock") return move.endsWith("-") ? "prime" : "plain";
  if (event === "sq1") return move === "/" ? "wide" : "plain";
  if (event === "pyram" || event === "skewb")
    return move.endsWith("'") ? "prime" : "plain";
  if (/w|^\d|^[MES]|^[rludfb]/.test(move)) return "wide";
  if (/2'?$/.test(move)) return "double";
  if (move.endsWith("'")) return "prime";
  return "plain";
}

/** Where to wrap two lines of monospace moves, including the 0.6ch between them. */
function balancedBreak(moves: readonly string[]): number {
  const advance = (move: string) => move.length + 0.6;
  const halfway = moves.reduce((sum, move) => sum + advance(move), 0) / 2;
  let width = 0;
  for (const [index, move] of moves.entries()) {
    const next = advance(move);
    if (width + next / 2 >= halfway) return index;
    width += next;
  }
  return -1;
}

/** The moves' boxes on screen, as lines, for pointing at them (input/scrub.ts). */
function measureMoves(scramble: HTMLElement): MoveBox[][] {
  const boxes: MoveBox[] = [];
  for (const span of scramble.querySelectorAll<HTMLElement>("[data-n]")) {
    const box = span.getBoundingClientRect();
    boxes.push({
      n: Number(span.dataset.n),
      left: box.left,
      right: box.right,
      top: box.top,
      bottom: box.bottom,
    });
  }
  return moveLines(boxes);
}

/**
 * A scramble as moves; the spaces between them stay text, so it reads and copies as written.
 * The scramble's own line breaks (Megaminx) stay breaks.
 */
export function Moves({
  line,
  event,
  upto,
  now,
}: {
  line: string;
  event: EventId;
  upto: number | null;
  /** The move to make next, where a cube says how far it is: those before it are done. */
  now?: number | undefined;
}) {
  let next = 0;
  const rows =
    event === "sq1"
      ? line.split("\n").map((row) => row.match(/\([^)]*\)|\S+/g) ?? [])
      : moveRows(line);
  return rows.map((row, rowIndex) => {
    const phoneBreak =
      (event === "333" || event === "333oh") &&
      row.length >= 16 &&
      row.length <= 21 &&
      row.every((move) => move.length <= 2)
        ? balancedBreak(row)
        : -1;
    const spans = row.map((move) => {
      const n = next++;
      return (
        <span
          key={n}
          data-move={moveKind(move, event)}
          data-n={n}
          data-after={upto !== null && n > upto ? "" : undefined}
          data-turned={
            now === undefined || n > now ? undefined : n < now ? "done" : "now"
          }
        >
          {move}
        </span>
      );
    });
    // Square-1: a turn pair and the slash after it are one unit that never breaks.
    const units: ReactNode[][] = [];
    spans.forEach((span, index) => {
      if (event === "sq1" && row[index] === "/" && units.length > 0)
        units[units.length - 1]?.push(" ", span);
      else units.push([span]);
    });
    const drawn = units.map((unit, index) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: units keep their order within a row.
      <Fragment key={index}>
        {index === phoneBreak && <br data-part="balanced-scramble-break" />}
        {index > 0 && index !== units.length - 2 && " "}
        {unit.length > 1 ? <span data-part="move-unit">{unit}</span> : unit}
      </Fragment>
    ));
    // The last two in one span, so the timer can keep them on one line (fit-scramble.ts).
    const moves = [
      ...drawn.slice(0, -2),
      drawn.length > 2 && " ",
      <span key="pair" data-part="move-pair">
        {drawn.slice(-2)}
      </span>,
    ];
    return (
      // Keyed by the scramble too: a new scramble draws its moves anew rather than patching
      // the old ones. WebKit (iPhone, on its side) kept a patched row's fitted width from
      // the scramble before, one gap short, and glued the row's last two moves together.
      // biome-ignore lint/suspicious/noArrayIndexKey: rows repeat; their order is the identity.
      <Fragment key={`${line}:${rowIndex}`}>
        {rowIndex > 0 && <br />}
        {event === "333mbf" ? (
          <span data-part="cube-scramble">{moves}</span>
        ) : (
          moves
        )}
      </Fragment>
    );
  });
}
