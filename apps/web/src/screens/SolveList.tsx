import {
  type EventId,
  eventInfo,
  formatAverage,
  formatMoves,
  formatTime,
  hasTimePenalty,
  type Penalty,
  penaltyOf,
  type ResultKind,
  resultValue,
} from "@cubehaus/core";
import { parseStat, type StatId } from "@cubehaus/stats";
import {
  type CSSProperties,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { AppState, AppView, Records, SolveRow } from "../app-state";
import { describeStatWindow } from "../average-copy";
import { haptic } from "../feel/haptics";
import { reducedMotion } from "../feel/spring";
import type { GestureId } from "../gesture-hints";
import { DEFAULT_SWIPE, useSwipe } from "../input/use-swipe";
import { actionKey, type Keymap, keysFor } from "../keys/keymap";
import { isMacPlatform, keyLabel } from "../keys/label";
import { fitFile, fromGaps, narrowFile } from "../list/fit";
import {
  selectedSlots,
  solvesToGo,
  statId,
  supportsStat,
} from "../session-stats";
import type { Text } from "../text";

export { slotsFor } from "../session-stats";

// A past solve's numbers are as they stood; none of them is marked as a record.
const noRecords: Records = {
  best: false,
  ao5: false,
  ao12: false,
  mo3: false,
  ao100: false,
};

import { startGrab } from "../feel/history-grab";
import type { Start } from "../feel/unfold";
import { attemptOn, onAttempt, settled } from "../input/attempt";
import { focusControl, handBack } from "../input/focus-intent";
import { windowOf } from "../list/window";
import type { SessionStats } from "../session-stats";
import { isSessionBest, solveTip, spokenResult } from "./file-result";
import { HistoryMark } from "./HistoryMark";
import { NavIcon } from "./NavIcon";
import { Segmented } from "./Segmented";
import { cardText, emsOf, paceOf, toneGround, toneOf } from "./solve-card";

import { middleOf, pictureRoom } from "./timer-room";

type InspectAverage = (
  name: StatId,
  best: boolean,
  opener: HTMLElement | null,
  /** A press, not a key on the focused control. */
  byPointer?: boolean,
) => void;
type OpenBest = (opener: HTMLElement, byPointer: boolean) => void;

/** The last solves on a phone's timer, as cards in a row. */
const CARDS = 3;

// The compact plate and the space after it (solve-cards.css).
const PLATE = 44;
const PITCH = PLATE + 4;
/** A card beside an upright tablet's time, and on the smallest one: a finger still takes it. */
const SLIM = 48;
const SLIMMEST = 45;
/** The height a line of times took: in a narrow window it says how many totals stand. */
const LINE = 29;
/** Two averages of a minute, name and figure: what stands under the time at its widest. */
const AVERAGES = 304;
/** Upright, a window this wide holds cards of the usual size beside the time. */
const ROOMY = 850;
/** The least room between a result, its note or an average and the cards beside it. */
const CLEAR = 16;
/** How far a time or an average too wide for the room beside the cards steps to the left. */
const ASIDE = "--clear-of-cards";
/** The least height of the file, and what the gaps between the rows give to it. */
const LEAST = "--file-least";
const GIVE = "--gaps-give";
type WindowSize = 3 | 5 | 12;

/** A press held this long on a slot opens the list of statistics (iOS's long press). */
const HOLD_MS = 450;

export const SolveList = memo(function SolveList({
  app,
  view,
  words: text,
  lost = false,
  onUndo = () => void app.undo(),
  onMove,
  onStatPicker,
  onAverage,
  onBest,
  emptyHint,
  gesturesReady,
  onLearned,
  onOpen,
  onHistory,
  onHistoryNear,
  phone = false,
  peek = false,
}: {
  app: AppState;
  view: AppView;
  words: Text;
  /** A solve let go by Escape waits to be brought back. */
  lost?: boolean;
  onUndo?(): void;
  /** Opens the sheet that picks where the solve on show, or the picked ones, go. */
  onMove(opener: HTMLElement): void;
  onStatPicker?(open: boolean): void;
  onAverage?: InspectAverage;
  /** The totals' `best` opens the session's best single in the solve window. */
  onBest?: OpenBest | undefined;
  /** How to start an empty session with a keyboard. */
  emptyHint?: string | undefined;
  /** Whether a gesture may act now (between solves, nothing open). */
  gesturesReady?(): boolean;
  onLearned?(id: GestureId): void;
  /** A click, a tap or Enter on a line opens that solve (screens/SolveWindow.tsx). */
  onOpen?: ((id: string, opener: HTMLElement) => void) | undefined;
  /**
   * The whole session (screens/SolveHistory.tsx), opened out of the times: by a tap, a
   * key, or a finger pulling a phone's card up (`grab`).
   */
  onHistory?: ((opener: HTMLElement, start: Start) => void) | undefined;
  /** The last three stand as cards at the foot of a phone (DESIGN.md section 4). */
  phone?: boolean;
  /** A pointer or a finger is where it may open the whole session: fetch it. */
  onHistoryNear?: (() => unknown) | undefined;
  /**
   * A solve is open in its window over the live timer: its line stays marked, while the
   * averages under the time and the actions keep to the newest solve, as the time does.
   */
  peek?: boolean;
}) {
  const { layout, precision, recordCue } = view.settings;
  const [columns, setColumns] = useState(CARDS);
  const pace = paceOf(view.rows, precision);
  const filesVisible = layout !== "focus";
  const extendedFile = layout === "lift";
  const newest = view.newest?.solve;
  // A repeated solve keeps its line marked while its scramble is timed again.
  const shownId = view.repeat?.root.id ?? view.shown?.solve.id;
  const enabled =
    view.dbState?.kind === "persistent" || view.dbState?.kind === "memory";
  const count = enabled ? view.stats.count : view.rows.length;
  const list = useRef<HTMLOListElement>(null);
  // A line swiped to the left is deleted; Undo brings it back (input/use-swipe.ts).
  useSwipe(
    list,
    {
      config: { ...DEFAULT_SWIPE, directions: ["left"], holdMs: 350 },
      subject: (element) => element.closest<HTMLElement>("li[data-solve-id]"),
      enabled: () =>
        enabled &&
        picked.size === 0 &&
        settled() &&
        (gesturesReady?.() ?? false),
      word: () => text.deleteSolve,
      tone: () => "error",
      onCommit: (_direction, line) => {
        const id = line.dataset.solveId;
        const row = [...shown.rows, ...view.rows].find(
          ({ solve }) => solve.id === id,
        );
        if (!row) return;
        void app.deleteSolve(row.solve);
        onLearned?.("row-left");
      },
    },
    filesVisible,
  );
  const file = useRef<HTMLElement>(null);
  const [range, setRange] = useState({ top: 0, height: CARDS * PITCH });
  const visible = windowOf(
    range.top,
    range.height,
    PITCH,
    Math.ceil(count / columns),
    0,
  );
  const first = visible.first * columns;
  const last = Math.min(visible.last * columns, count);
  const [loaded, setLoaded] = useState<{
    first: number;
    rows: readonly SolveRow[];
  }>();

  useEffect(() => {
    if (!filesVisible || last <= view.rows.length) return;
    let stale = false;
    void app.page(view, first, last).then((rows) => {
      if (!stale && rows) setLoaded({ first, rows });
    });
    return () => {
      stale = true;
    };
  }, [app, view, first, last, filesVisible]);

  // A phone's card row: the three newest, or the three the solve on show is among.
  const back = phone ? count - (view.shown?.no ?? count) : 0;
  const three = back - (back % CARDS);
  // Keep the previous window in place until the requested page arrives.
  const shown = !filesVisible
    ? { first: 0, rows: [] }
    : phone
      ? three < view.rows.length
        ? { first: three, rows: view.rows.slice(three, three + CARDS) }
        : { first: 0, rows: view.rows.slice(0, CARDS) }
      : last <= view.rows.length
        ? { first, rows: view.rows.slice(first, last) }
        : (loaded ?? { first: 0, rows: view.rows.slice(0, last - first) });

  const [hover, setHover] = useState<WindowSize>();
  const [focus, setFocus] = useState<WindowSize>();
  const lit = hover ?? focus;
  const start = !peek && view.shown ? count - view.shown.no : 0;
  // A wide result can be the second line of a DNF. Budget for the whole
  // page so scrolling over a long time doesn't change its own row.
  const longest = phone
    ? 0
    : lineWidth(loaded?.rows ?? [], view.rows, precision);
  const hasRows = count > 0;
  // As many rows as any upright tablet shows: from there on more solves change nothing.
  const drawn = Math.min(40, Math.ceil(count / CARDS));
  const reserveTotals =
    extendedFile &&
    view.stats.finiteCount < 2 &&
    view.current?.event !== "333mbf";

  /** How many totals the session comes to have; a stat in a slot is no total (Stats). */
  const kind = eventInfo(view.current?.event ?? "333").kind;
  const slots = selectedSlots(
    view.current?.event ?? "333",
    view.settings.statSlots,
    layout,
  );
  const totalsToCome =
    !extendedFile || kind === "multi"
      ? 0
      : (kind === "time" ? 4 : 2) -
        Number(slots.includes("best")) -
        Number(slots.includes("mean"));

  /** Whether the list stood at the first solve when it was last scrolled or fitted. */
  const atEnd = useRef(false);
  const updateRange = useCallback((element: HTMLOListElement) => {
    const height = element.clientHeight;
    if (!height) return;
    atEnd.current =
      element.scrollTop > 0 &&
      element.scrollTop + height >= element.scrollHeight - 1;
    // Snap the bounds outwards. A wheel can leave one partial row at either end.
    const scroll = Math.max(0, element.scrollTop);
    const top = Math.floor(scroll / PITCH) * PITCH;
    const span = Math.ceil((scroll + height) / PITCH) * PITCH - top;
    setRange((previous) =>
      previous.top === top && previous.height === span
        ? previous
        : { top, height: span },
    );
  }, []);

  // A penalty can change the width before the resize notification. Fit
  // in the same commit as that edit, including a change of entry mode.
  const clock = view.shown?.solve ?? newest;
  const shape = clock && formatTime(clock.timeMs, { precision }).length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: these change the measured elements or their contents.
  useLayoutEffect(() => {
    const element = list.current;
    // A phone's cards have a size of their own (design/solve-cards.css).
    const aside = file.current;
    const main = aside?.closest("main");
    if (phone || !filesVisible || !element || !main || !aside) return;
    let middle = middleOf(main);
    let picture = main.querySelector<HTMLElement>(
      ':scope > [data-part="scramble-picture"]',
    );

    let later = 0;
    // With the clock on the screen the scramble's picture is gone and the empty room is
    // larger than the result will find it. What stood before the solve is kept for the
    // stop, unless the window itself has changed.
    const resting = () => /^(idle|stopped)$/.test(main.dataset.phase ?? "idle");
    let room = "";
    /** `told`: from inside the observer's report, where the file must keep its height. */
    function measure(told = false) {
      if (!element) return;
      const window = `${innerWidth}x${innerHeight}`;
      if (!resting() && room === window) return;
      room = window;
      lift();
      if (!hasRows) return;
      fit(told);
      // Scrolled to the first solve, it stays there as a notice takes a row away.
      if (atEnd.current) element.scrollTop = element.scrollHeight;
      updateRange(element);
    }
    // One total's height, in whichever session: the places of best and mean are kept
    // before either exists, even if one of the first two solves is a DNF.
    const total = Math.max(
      matchMedia("(pointer: coarse)").matches ? 44 : 28,
      Math.round((28 * view.settings.sizes.times) / 100),
    );
    // Beside the file the averages can reach over the foot of it, where the figures stand.
    // The time and they go up by what is missing, as far as there is free room above.
    // Counted for the widest averages and all the figures to come, from the empty session
    // on, so no solve moves them.
    function lift() {
      if (!main || !aside || innerWidth < 700) return;
      main.style.removeProperty(LEAST);
      const under = middle.findLast((part) => part.offsetWidth > 0);
      if (!under || totalsToCome === 0) return;
      const reach =
        under.offsetLeft +
        (under.offsetWidth + Math.max(under.offsetWidth, AVERAGES)) / 2;
      if (reach <= aside.offsetLeft) return;
      const short =
        under.offsetTop +
        under.offsetHeight +
        2 -
        (aside.offsetTop + aside.clientHeight - totalsToCome * total);
      const rows = getComputedStyle(main).gridTemplateRows.split(" ");
      const above = Number.parseFloat(rows[1] ?? "") || 0;
      const below = Number.parseFloat(rows[5] ?? "") || 0;
      const by = Math.min(above, Math.ceil(short));
      if (by > 0) main.style.setProperty(LEAST, `${below + by}px`);
    }
    function toMiddle() {
      for (const part of main?.children ?? [])
        if (part instanceof HTMLElement) part.style.removeProperty(ASIDE);
    }
    // The file takes what the screen leaves it (a phone at large sizes): the totals give
    // way from the last, then the whole file, so nothing in it is cut or runs into the
    // averages or the actions.
    function fit(told: boolean) {
      if (!aside || !element || !main) return;
      const parts = [...aside.children] as HTMLElement[];
      const under = main.querySelector<HTMLElement>(
        ':scope > [data-part="time-under"]',
      );
      toMiddle();
      for (const part of parts) part.removeAttribute("data-fit-hidden");
      const totals = aside.querySelector<HTMLElement>(
        '[data-part="stats-totals"]',
      );
      for (const total of totals?.children ?? [])
        total.removeAttribute("data-fit-hidden");
      totals?.removeAttribute("data-slim");
      const stacked = innerWidth < 700 && aside.getClientRects().length > 0;
      const had = [LEAST, GIVE].map((name) =>
        main.style.getPropertyValue(name),
      );
      if (stacked)
        for (const name of [LEAST, GIVE]) main.style.removeProperty(name);
      const shown = (part: Element) => part.getClientRects().length > 0;
      const gap = Number.parseFloat(getComputedStyle(aside).rowGap) || 0;
      // The shortcut floats over the list and takes no room of its own.
      const fixed = parts
        .filter(
          (part) =>
            part !== element &&
            part !== totals &&
            part.dataset.action !== "solves-history" &&
            shown(part),
        )
        .reduce((sum, part) => sum + part.offsetHeight + gap, 0);
      const rows = totals
        ? ([...totals.children] as HTMLElement[]).filter(shown)
        : [];
      // A narrow window has the file under the averages, short: its totals stay before a
      // row of cards does, and the row takes what it lacks from above the time.
      let keep = 0;
      // The space after its one row may lie in the gap over it.
      const oneRow = stacked ? PLATE : PITCH;
      if (stacked) {
        const style = getComputedStyle(main);
        const tracks = style.gridTemplateRows.split(" ");
        const file = {
          room: aside.clientHeight,
          spare: Number.parseFloat(tracks[2] ?? "") || 0,
          gap,
          fixed,
          line: LINE,
          row: oneRow,
          total,
          most: totalsToCome,
        };
        const narrow = narrowFile(file);
        keep = narrow.totals;
        const needs = fixed + (keep > 0 ? gap + keep * total : 0) + oneRow;
        const give = fromGaps({
          lack: needs - file.room - file.spare,
          gap: Number.parseFloat(style.rowGap) || 0,
          gaps: tracks.length - 1,
        });
        const least = give > 0 ? needs : narrow.least;
        const wants = [least, give].map((px) => (px > 0 ? `${px}px` : ""));
        if (told && wants.join() !== had.join()) {
          cancelAnimationFrame(later);
          later = requestAnimationFrame(() => measure());
        }
        const [height = "", gaps = ""] = told ? had : wants;
        main.style.setProperty(LEAST, height);
        main.style.setProperty(GIVE, gaps);
      }
      // The best averages come later still, and would push the whole grid along.
      const due = stacked
        ? reserveTotals && !totals
          ? 2
          : 0
        : Math.max(0, totalsToCome - rows.length);
      const taken = fixed + (totals ? totals.offsetHeight + gap : 0);
      const reserve =
        due > 0
          ? Math.min(
              Math.max(0, aside.clientHeight - taken - PITCH),
              (totals ? 0 : gap) + due * total,
            )
          : 0;

      // On a short window with large type a long average can reach
      // the totals as well. Only keep the rows that fit below it.
      let totalRoom = Infinity;
      if (totals) {
        const foot = aside.offsetTop + aside.offsetHeight;
        const roomBeside = () => {
          // Their words stand 8 px in from their edge.
          const edge =
            totals.offsetLeft +
            (totals.offsetParent === aside ? aside.offsetLeft : 0);
          let room = Infinity;
          for (const part of middle)
            if (part.offsetLeft + part.offsetWidth > edge)
              room = Math.min(
                room,
                foot - part.offsetTop - part.offsetHeight - 2,
              );
          return room;
        };
        totalRoom = roomBeside();
        for (const slim of stacked ? [] : ["", "small"]) {
          if (totalRoom >= totals.offsetHeight) break;
          totals.setAttribute("data-slim", slim);
          totalRoom = roomBeside();
        }
        // Not even so: the last ones go, and those that stay are as large as ever.
        if (totalRoom < totals.offsetHeight) {
          totals.removeAttribute("data-slim");
          totalRoom = roomBeside();
        }
      }
      const heights = rows.map((row) => row.offsetHeight);
      const result = fitFile({
        room: aside.clientHeight - reserve,
        gap,
        row: oneRow,
        fixed,
        totalsChrome:
          totals && rows.length > 0
            ? totals.offsetHeight -
              heights.reduce((sum, height) => sum + height, 0)
            : 0,
        totals: heights.filter((height) => {
          totalRoom -= height;
          return totalRoom >= 0;
        }),
        keep,
      });
      // Use layout coordinates. During the unfold the time can be
      // translated away from the place it needs when the list returns.
      const right = aside.offsetLeft + aside.offsetWidth - 8;
      const inner = aside.offsetWidth - 16;
      let clear = Infinity;
      let above = result.list;
      // In a narrow window the file stands under the averages, not beside them.
      let beside = false;
      for (const part of middle) {
        if (
          !part.offsetWidth ||
          part.offsetTop + part.offsetHeight <= aside.offsetTop ||
          part.offsetTop >= aside.offsetTop + result.list
        )
          continue;
        clear = Math.min(
          clear,
          right - part.offsetLeft - part.offsetWidth - CLEAR,
        );
        above = Math.min(above, part.offsetTop - aside.offsetTop - 8);
        beside = true;
      }
      const scale = Math.max(
        1,
        Number.parseFloat(getComputedStyle(document.documentElement).fontSize) /
          15,
      );
      const slimmest = innerWidth < 768 ? SLIMMEST : SLIM;
      // A time over a minute is 44 px at the least size there is: every card takes it, so
      // the first one doesn't widen them all.
      const card = Math.ceil(12 * scale * longest) + Math.min(4, slimmest - 44);
      // An upright tablet has a strip beside the time too narrow for three cards of the
      // usual width. Slimmer ones fit, down the whole file. Their width follows the
      // window, not the time on show, so they stay put from one solve to the next.
      const upright = beside && innerWidth <= 900 && innerHeight > innerWidth;
      const least = Math.max(upright ? slimmest : 56, card);
      const slim = CARDS * least + 4 * (CARDS - 1);
      const row = !upright
        ? inner
        : innerWidth < ROOMY
          ? slim
          : Math.max(inner, slim);
      // The cards stand beside every result alike: a longer time or average steps to the
      // left of them, as large as ever, and no card moves for it. (A pixel more: the
      // places read here are rounded to whole ones.)
      const edge = right - row - CLEAR - 1;
      const start = Number.parseFloat(getComputedStyle(main).paddingLeft) || 0;
      const steps = (part: HTMLElement) =>
        Math.min(0, edge - part.offsetLeft - part.offsetWidth);
      const fits = (part: HTMLElement) =>
        steps(part) === 0 ||
        (part.dataset.part !== "entry" &&
          part.offsetWidth + widening(part) <= edge - start);
      const stand = beside && (upright || slim <= inner) && middle.every(fits);
      const high = beside && !stand && (upright || clear < least);
      // What is left over a file's whole rows stands above them, upright under them.
      const over = upright ? 0 : result.list % PITCH;
      if (stand)
        for (const part of middle) {
          const by = steps(part);
          // A short session's cards end above it: it keeps to the middle.
          if (
            by === 0 ||
            aside.offsetTop + over + drawn * PITCH <= part.offsetTop
          )
            continue;
          part.style.setProperty(ASIDE, `${by}px`);
          if (part.dataset.part === "time")
            under?.style.setProperty(ASIDE, `${by}px`);
        }
      const width = stand
        ? row
        : upright
          ? Math.min(row, Math.max(inner, CARDS * slimmest + 4 * (CARDS - 1)))
          : high
            ? inner
            : Math.min(inner, clear);
      const n = Math.min(
        CARDS,
        Math.max(1, Math.floor((width + 4) / (least + 4))),
      );
      const room = high
        ? Math.min(result.list, Math.max(PITCH, above))
        : result.list;
      const height = Math.max(
        result.lines ? PITCH : 0,
        Math.floor(room / PITCH) * PITCH,
      );
      // Above the time or beside it, an upright tablet's newest row is at the top.
      const first = high || upright;
      const top = first ? 0 : result.list - height;
      const available = aside.clientHeight;
      if (picture) {
        const size = pictureRoom(picture, middle);
        picture.style.maxHeight = size === undefined ? "" : `${size}px`;
      }
      element.style.setProperty("--reserve", `${reserve}px`);
      element.style.setProperty("--room", `${height}px`);
      element.style.setProperty("--whole-room", `${height}px`);
      element.style.setProperty("--file-width", `${width}px`);
      element.style.setProperty("--file-scale", String(scale));
      aside.style.setProperty("--opens-foot", `${available - top - 44}px`);
      aside.toggleAttribute("data-above", first);
      setColumns(n);
      for (const row of rows.slice(result.totals))
        row.setAttribute("data-fit-hidden", "");
      if (totals && result.totals === 0)
        totals.setAttribute("data-fit-hidden", "");
      if (!result.lines) {
        // The way to the list stays without a card beside it.
        const alone = (part: HTMLElement) =>
          stacked && part.dataset.action === "solves-history";
        for (const part of parts)
          if (!alone(part) && (part !== totals || result.totals === 0))
            part.setAttribute("data-fit-hidden", "");
        if (stacked)
          aside.style.setProperty("--opens-foot", `${(available - 44) / 2}px`);
      }
    }
    measure();
    const observer = new ResizeObserver(() => measure(true));
    observer.observe(aside);
    // Its room is what the window and the scramble's lines leave it: in a narrow one the
    // rows before it give way first, and its own size says nothing of that.
    observer.observe(main);
    const moves = main.querySelector(':scope > [data-part="scramble"]');
    if (moves) observer.observe(moves);
    // The drawing can mount after the clock and the file, and does after every solve. A
    // stop is answered here too, before its first frame is painted.
    const drawing = new MutationObserver((changes) => {
      const now = main.querySelector<HTMLElement>(
        ':scope > [data-part="scramble-picture"]',
      );
      let fresh = now !== picture;
      if (fresh) {
        if (picture) observer.unobserve(picture);
        picture = now;
        if (picture) observer.observe(picture);
      }
      // The time is a new element after a press it could not take.
      if (middle.some((part) => !part.isConnected)) {
        for (const part of middle) observer.unobserve(part);
        middle = middleOf(main);
        for (const part of middle) observer.observe(part);
        fresh = true;
      }
      if (fresh || changes.some(({ type }) => type === "attributes")) measure();
    });
    if (picture) observer.observe(picture);
    drawing.observe(main, { childList: true, attributeFilter: ["data-phase"] });
    for (const part of middle) observer.observe(part);
    const totals = aside.querySelector('[data-part="stats-totals"]');
    if (totals) observer.observe(totals);
    const lettered = () => measure();
    document.fonts.addEventListener("loadingdone", lettered);
    return () => {
      cancelAnimationFrame(later);
      observer.disconnect();
      drawing.disconnect();
      toMiddle();
      if (picture) picture.style.maxHeight = "";
      main.style.removeProperty(LEAST);
      main.style.removeProperty(GIVE);
      document.fonts.removeEventListener("loadingdone", lettered);
    };
  }, [
    shape,
    clock?.dnf,
    clock?.plus2,
    view.settings.entry,
    view.current?.event,
    hasRows,
    drawn,
    filesVisible,
    phone,
    updateRange,
    reserveTotals,
    totalsToCome,
    longest,
    layout,
    view.settings.sizes.times,
  ]);

  // The file is already fading back after a stop. Let every result,
  // including one that wraps, appear in its final place on that fade.
  // A typed time arrives without a stop, so give the grid its own fade.
  const previous = useRef({ count, id: newest?.id });
  const scrolled = useRef(false);
  useLayoutEffect(() => {
    const was = previous.current;
    previous.current = { count, id: newest?.id };
    const element = list.current;
    if (
      phone ||
      !element ||
      !newest ||
      was.id === newest.id ||
      count !== was.count + 1
    )
      return;
    if (scrolled.current) element.scrollTop = 0;
    if (element.closest('main[data-phase="stopped"]') || reducedMotion())
      return;
    const fade = element.animate(
      { opacity: [0, 1] },
      { duration: 140, easing: "ease" },
    );
    const off = onAttempt(() => fade.cancel());
    return () => {
      off();
      fade.cancel();
    };
  }, [phone, count, newest]);

  // A past solve picked by the arrows stays in view, through every page that loads around
  // it, until a hand scrolls the file; back to now, the newest shows again.
  const shownNo = view.shown?.no;
  const followed = useRef(false);
  const follow = useRef<number | null>(null);
  const lastShown = useRef<number | undefined>(undefined);
  // Where the cards stood before a solve opened in its window over the live timer.
  const heldAt = useRef(0);
  /** The list is put back: a window gives the focus to a card that may go with its place. */
  const handedOn = useRef<"now" | "soon" | null>(null);
  if (lastShown.current !== shownNo) {
    lastShown.current = shownNo;
    follow.current = shownNo ?? null;
  }
  useLayoutEffect(() => {
    const element = list.current;
    const height = PITCH;
    if (phone || !element) return;
    if (shownNo === undefined) {
      if (followed.current && element.scrollTop !== heldAt.current) {
        element.scrollTop = heldAt.current;
        handedOn.current = "now";
        updateRange(element);
      }
      followed.current = false;
      heldAt.current = 0;
      return;
    }
    if (follow.current !== shownNo) return;
    if (peek && !followed.current) heldAt.current = element.scrollTop;
    followed.current = true;
    const index = count - shownNo;
    const first = Math.floor(index / columns);
    // Its window grows from the card where it stands, between two rows as well.
    const above = first * height - element.scrollTop;
    if (peek && above > -PLATE && above < element.clientHeight) return;
    const room = Math.max(1, Math.floor(element.clientHeight / height));
    // Keep its averages in view too: pointing at one never moves the cards. In its window
    // over the live timer it has none out here.
    const last = Math.floor(
      Math.min(count - 1, index + (peek ? 0 : 11)) / columns,
    );
    const at = Math.round(element.scrollTop / height);
    const top = Math.min(first, Math.max(at, last - room + 1)) * height;
    if (element.scrollTop !== top) {
      element.scrollTop = top;
      updateRange(element);
    }
  });

  const handsOn = () => {
    follow.current = null;
    walk.current = null;
    pendingFocus.current = undefined;
    handedOn.current = null;
  };

  // Picking several lines: Shift+click a range, Mod+click one more; on a touch screen a
  // long press picks one, and while any are picked a tap picks or drops another.
  const picked = view.selected;
  const press = useRef<{
    id: string;
    x: number;
    y: number;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const pressedBy = useRef<string>("mouse");
  const swallow = useRef(false);
  const endPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  // Picking a line ends with the list, and as an attempt begins under another finger.
  useEffect(() => {
    const end = () => {
      if (press.current) clearTimeout(press.current.timer);
      press.current = null;
    };
    const overtaken = onAttempt(end);
    return () => {
      overtaken();
      end();
    };
  }, []);

  // The file is one tab stop, the line on show (else the newest); the arrows walk it:
  // up and down show the line before or after (the timer's own keys) and the keyboard
  // goes with it.
  const focusId = shownId ?? newest?.id;
  const tabId = shown.rows.some(({ solve }) => solve.id === focusId)
    ? focusId
    : shown.rows[0]?.solve.id;
  // Browsing is queued. Enter can arrive before the new number, or before
  // the virtual list has mounted the button for that number.
  const walk = useRef<{ no: number; open: boolean } | null>(null);
  // A solve open only in its window is not on the timer's show. Its going, late behind a
  // write, never takes the keyboard off the line it came back to.
  const onShow = peek ? undefined : shownNo;
  const follows = peek ? newest?.id : focusId;
  const keyFollows = useRef(follows);
  const pendingFocus = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const active = document.activeElement;
    if (keyFollows.current !== follows) {
      keyFollows.current = follows;
      pendingFocus.current = element.contains(active) ? follows : undefined;
    }
    // That card is taken out a render later: the focus goes on to the newest in its place,
    // still as handed back by the window, so Space is the timer's.
    if (handedOn.current === "now") handedOn.current = "soon";
    else if (handedOn.current && !element.contains(active)) {
      handedOn.current = null;
      if (active === document.body) {
        pendingFocus.current = tabId;
        handBack();
      }
    }
    const id = pendingFocus.current;
    if (!id) return;
    // The requested row can mount on the next render or after a page read.
    // A control outside the file may have taken the keyboard meanwhile.
    if (active !== document.body && !element.contains(active)) {
      pendingFocus.current = undefined;
      return;
    }
    const button = element.querySelector<HTMLElement>(
      `li[data-solve-id="${CSS.escape(id)}"] [data-action="solve-show"]`,
    );
    if (!button) return;
    focusControl(button);
    pendingFocus.current = undefined;
    if (walk.current?.no === (onShow ?? count)) {
      const { open } = walk.current;
      walk.current = null;
      if (open) button.click();
    }
  });
  const height = PITCH;
  const newer = shown.first;
  const end = newer + shown.rows.length;
  // The actions and the slots answer for the solve on show, else the newest.
  const target = enabled
    ? (view.repeat?.shown ?? (peek ? undefined : view.shown?.solve) ?? newest)
    : undefined;
  const event = view.current?.event ?? "333";
  // The three-way choice (OK, +2, DNF; no +2 where a penalty is no time) and each
  // control's tip with its key where one is bound.
  const penaltyChoices: readonly Penalty[] = hasTimePenalty(event)
    ? ["ok", "plus2", "dnf"]
    : ["ok", "dnf"];
  const tip = (name: string, id: string) => {
    const [binding] = keysFor(view.keymap, id);
    return binding
      ? `${name} · ${keyLabel(binding, isMacPlatform(), view.settings.language)}`
      : name;
  };
  const penaltyTips: Record<Penalty, string> = {
    ok: text.penaltyOk,
    plus2: tip(text.penaltyPlus2, "solve.plus2"),
    dnf: tip(text.penaltyDnf, "solve.dnf"),
  };
  const deleteTip = tip(text.deleteSolve, "solve.delete");
  const undoTip = tip(text.undo, "undo");
  const past = peek ? null : view.shown;
  const stats = {
    stats: past ? { ...view.stats, ...past.stats } : view.stats,
    event,
    // While a scramble is repeated the newest solve is not the one set large.
    newestIsBest: past
      ? resultValue(past.solve, precision) === past.stats.best
      : !view.repeat && view.newestIsBest,
    records: past || view.repeat || !recordCue ? noRecords : view.records,
    precision,
    slots: selectedSlots(event, view.settings.statSlots, layout),
    words: text,
  } as const;
  const anchor = past?.solve ?? newest;
  const name = lit === 3 ? "mo3" : lit === 5 ? "ao5" : "ao12";
  const complete =
    !phone && lit && stats.slots.includes(name) && count - start >= lit;
  // Use the dialog's exact IDs, including either side of a page boundary
  // and any drops outside a short tablet's visible rows.
  const [group, setGroup] =
    useState<Map<string, "best" | "worst" | undefined>>();
  useEffect(() => {
    if (!complete || !anchor || !lit) {
      setGroup(undefined);
      return;
    }
    let stale = false;
    void app.averageWindow(anchor, name, false).then(({ solves }) => {
      if (stale) return;
      const detail = describeStatWindow(
        solves,
        { kind: lit === 3 ? "mo" : "ao", n: lit },
        precision,
      );
      setGroup(
        detail
          ? new Map(solves.map((solve, i) => [solve.id, detail.dropped[i]]))
          : undefined,
      );
    });
    return () => {
      stale = true;
    };
  }, [app, complete, anchor, lit, name, precision]);
  return (
    <>
      {filesVisible && (
        <aside
          ref={file}
          data-part="file"
          data-desk={phone ? undefined : ""}
          data-size-part="times"
          data-size={view.settings.sizes.times}
          style={
            phone && shown.rows.length < CARDS
              ? ({ "--shown": shown.rows.length } as CSSProperties)
              : undefined
          }
          // The times open into the whole session: pulled or tapped.
          data-opens={onHistory && count > 0 ? "" : undefined}
          onTouchStart={
            onHistory && phone && count > 0
              ? (touch) => {
                  if (!settled()) return;
                  const aside = touch.currentTarget;
                  void onHistoryNear?.();
                  startGrab(touch.nativeEvent, () => onHistory(aside, "grab"));
                }
              : undefined
          }
          aria-label={text.progress.solves}
        >
          {onHistory && count > 0 && (
            <button
              type="button"
              data-action="solves-history"
              data-look="icon"
              data-no-timer
              aria-haspopup="dialog"
              aria-label={text.sessionMenu.history}
              title={phone ? text.sessionMenu.history : undefined}
              onPointerEnter={() => void onHistoryNear?.()}
              onClick={(click) =>
                onHistory(click.currentTarget, click.detail > 0 ? "tap" : "key")
              }
            >
              <HistoryMark />
            </button>
          )}
          <ol
            ref={list}
            data-part="solves"
            data-no-timer
            reversed
            start={count - newer}
            onScroll={(event) => {
              if (phone) return;
              const element = event.currentTarget;
              scrolled.current = element.scrollTop !== 0;
              updateRange(element);
            }}
            onPointerEnter={() => void onHistoryNear?.()}
            onKeyDown={(event) => {
              if (phone || view.repeat || !enabled) return;
              const step = actionKey(view.keymap, "solve.earlier", event)
                ? -1
                : actionKey(view.keymap, "solve.later", event)
                  ? 1
                  : 0;
              if (step) {
                const no = (walk.current?.no ?? onShow ?? count) + step;
                if (no >= 1 && no <= count) walk.current = { no, open: false };
              } else if (event.key === "Enter" && walk.current) {
                event.preventDefault();
                walk.current.open = true;
              } else walk.current = null;
            }}
            onBlur={(event) => {
              if (
                event.relatedTarget &&
                !event.currentTarget.contains(event.relatedTarget)
              )
                walk.current = null;
            }}
            onWheel={handsOn}
            onTouchStart={handsOn}
            onPointerDown={handsOn}
            style={
              {
                overflowAnchor: "none",
                ...(!phone && { "--file-columns": columns }),
              } as CSSProperties
            }
          >
            {!phone && <Spacer count={newer / columns} height={height} />}
            {shown.rows.map(({ solve, no }) => {
              const drop = group?.get(solve.id);
              return (
                <li
                  key={solve.id}
                  data-card=""
                  data-row-end={
                    (!phone && (count - no + 1) % columns === 0) || undefined
                  }
                  data-marked={
                    solve.comment !== null || solve.repeats
                      ? cardText(solve, precision).note
                        ? "note"
                        : ""
                      : undefined
                  }
                  data-dropped={drop}
                  data-outside={group && !group.has(solve.id) ? "" : undefined}
                  data-solve-id={solve.id}
                  data-penalty={penaltyOf(solve)}
                  data-plus2={solve.plus2}
                  data-record={isSessionBest(solve, view) || undefined}
                  data-shown={solve.id === shownId || undefined}
                  data-newest={solve.id === newest?.id || undefined}
                  data-selected={picked.has(solve.id) || undefined}
                  aria-posinset={count - no + 1}
                  aria-setsize={count}
                  value={no}
                  style={cardStyle(solve, pace, precision)}
                >
                  {/* Keep the ordinal for the file's existing hooks, never drawn on a card. */}
                  <span data-part="solve-no" aria-hidden="true">
                    {no}
                  </span>{" "}
                  {/* The time opens the solve in its window. */}
                  <button
                    type="button"
                    data-action="solve-show"
                    tabIndex={solve.id === tabId ? 0 : -1}
                    aria-haspopup="dialog"
                    // What a `+` or a bracket stands for, said and as the tip: the line
                    // itself keeps the file's notation (DESIGN.md section 8).
                    aria-label={
                      picked.has(solve.id)
                        ? `${spokenResult(solve, precision)}, ${text.spokenPicked}`
                        : spokenResult(solve, precision)
                    }
                    aria-description={drop && text.averageWindow.dropped[drop]}
                    aria-current={solve.id === focusId || undefined}
                    title={phone ? solveTip(solve, text, precision) : undefined}
                    onPointerDown={(down) => {
                      pressedBy.current = down.pointerType;
                      endPress();
                      swallow.current = false;
                      if (
                        down.pointerType === "mouse" ||
                        !enabled ||
                        !settled()
                      )
                        return;
                      const id = solve.id;
                      press.current = {
                        id,
                        x: down.clientX,
                        y: down.clientY,
                        timer: setTimeout(() => {
                          press.current = null;
                          swallow.current = true;
                          void app.toggleSelected(id);
                        }, 450),
                      };
                    }}
                    onPointerMove={(move) => {
                      const start = press.current;
                      if (
                        start &&
                        Math.hypot(
                          move.clientX - start.x,
                          move.clientY - start.y,
                        ) > 8
                      )
                        endPress();
                    }}
                    onPointerUp={endPress}
                    onPointerCancel={endPress}
                    onContextMenu={(menu) => {
                      // The long press is the pick; no system menu over it.
                      if (pressedBy.current !== "mouse") menu.preventDefault();
                    }}
                    onClick={(click) => {
                      if (swallow.current) {
                        swallow.current = false;
                        return;
                      }
                      if (!enabled) return;
                      if (click.shiftKey) void app.selectRange(solve.id);
                      else if (
                        click.metaKey ||
                        click.ctrlKey ||
                        (picked.size > 0 && pressedBy.current !== "mouse")
                      )
                        void app.toggleSelected(solve.id);
                      // A phone's three are one control: a tap on any of them opens the
                      // list. So does a card while a scramble is solved again: a solve
                      // put on show in its window would end that. Elsewhere a card opens
                      // its own solve, by a press or Enter, and has the focus back; Space
                      // there is still the timer's.
                      else if (
                        onHistory &&
                        (view.repeat || (phone && click.detail > 0))
                      )
                        onHistory(
                          click.currentTarget,
                          click.detail > 0 ? "tap" : "key",
                        );
                      else onOpen?.(solve.id, click.currentTarget);
                    }}
                  >
                    <CardText
                      solve={solve}
                      precision={precision}
                      surface={phone ? "phone" : "desktop"}
                    />
                  </button>{" "}
                  {(solve.comment !== null || solve.repeats) && (
                    <span data-part="solve-marks">
                      {solve.comment !== null && (
                        // The least mark that a line has a comment: the file's own `//`.
                        <span
                          data-part="solve-noted"
                          role="img"
                          aria-label={`${text.comment}: ${solve.comment}`}
                          title={`${text.commentPrefix}${solve.comment}`}
                        >
                          {text.commentPrefix.trim()}
                        </span>
                      )}
                      {solve.repeats ? (
                        // How many attempts its scramble had.
                        <span
                          data-part="solve-repeats"
                          title={text.repeat.count(solve.repeats + 1)}
                        >
                          ×{solve.repeats + 1}
                        </span>
                      ) : null}
                    </span>
                  )}{" "}
                </li>
              );
            })}
            {!phone && (
              <Spacer
                count={Math.ceil((count - end) / columns)}
                height={height}
              />
            )}
          </ol>
          {enabled && count === 0 && emptyHint && (
            // Where the first line will stand; one of the two shows (CSS).
            <p data-part="solves-empty">{emptyHint}</p>
          )}
          {extendedFile && (
            <Stats
              {...stats}
              stats={view.stats}
              newestIsBest={
                past
                  ? resultValue(past.solve, precision) === view.stats.best
                  : !view.repeat && view.newestIsBest
              }
              part="totals"
              onAverage={enabled ? onAverage : undefined}
              onBest={enabled ? onBest : undefined}
            />
          )}
        </aside>
      )}
      <Stats
        {...stats}
        part="slots"
        highlight={!phone ? { hover: setHover, focus: setFocus } : undefined}
        size={view.settings.sizes.averages}
        onAverage={onAverage}
        onBest={enabled ? onBest : undefined}
        today={
          view.settings.today && enabled && event !== "333mbf"
            ? view.today
            : undefined
        }
        picker={
          enabled
            ? { app, keymap: view.keymap, onOpen: onStatPicker }
            : undefined
        }
      />
      <div
        data-part="last-actions"
        data-no-timer
        data-penalty={target ? penaltyOf(target) : undefined}
        data-selecting={picked.size > 0 || undefined}
      >
        {picked.size > 0 ? (
          <>
            {/* The count rides on the actions: the picked lines show which. */}
            <button
              type="button"
              data-action="solve-move"
              data-look="plate"
              data-size="compact"
              onClick={(click) => onMove(click.currentTarget)}
            >
              {text.moveCount(picked.size)}
            </button>
            <button
              type="button"
              data-action="solve-delete"
              data-look="plate"
              data-size="compact"
              onClick={() => void app.deleteSelected()}
            >
              {text.deleteCount(picked.size)}
            </button>
            <button
              type="button"
              data-action="selection-clear"
              data-look="plate"
              data-size="compact"
              aria-label={text.clearSelection}
              onClick={() => void app.clearSelection()}
            >
              <span aria-hidden="true">×</span>
            </button>
          </>
        ) : (
          <>
            {/* What the solve on show is: one of three, a set penalty ringed (DESIGN.md
                section 8, the actions). The keys 2, D and ⌫ keep their own meanings. */}
            <Segmented
              part="penalty"
              size="compact"
              options={penaltyChoices}
              value={target ? penaltyOf(target) : null}
              label={text.penaltyChoice}
              name={(id) =>
                id === "ok"
                  ? text.penaltyOkShort
                  : id === "plus2"
                    ? text.penaltyPlus2
                    : text.penaltyDnf
              }
              item={(id) => ({
                "data-action": `penalty-${id}`,
                "aria-label": id === "ok" ? text.penaltyOk : undefined,
                "aria-disabled": target ? undefined : "true",
                title: penaltyTips[id],
              })}
              onChange={(id) => {
                if (target) void app.penalty(target, id, true);
              }}
            />
            <button
              type="button"
              data-action="solve-delete"
              data-look="icon"
              aria-label={text.deleteSolve}
              title={deleteTip}
              disabled={!target}
              onClick={() => target && void app.deleteSolve(target)}
            >
              <NavIcon name="delete" />
            </button>
            <button
              type="button"
              data-action="undo"
              data-look="icon"
              aria-label={text.undo}
              title={undoTip}
              disabled={!enabled || !(view.canUndo || lost)}
              onClick={onUndo}
            >
              <NavIcon name="undo" />
            </button>
          </>
        )}
      </div>
    </>
  );
});

/** What two averages grow by as they pass a minute: the room is counted with it from the
 * start, so the cards don't leave it for the first such average. */
function widening(part: HTMLElement) {
  let em = 0;
  for (const value of [
    ...part.querySelectorAll<HTMLElement>("[data-stat]"),
  ].slice(0, 2))
    if (!value.textContent?.includes(":"))
      em += 0.9 * Number.parseFloat(getComputedStyle(value).fontSize);
  return em;
}

function lineWidth(
  older: readonly SolveRow[],
  recent: readonly SolveRow[],
  precision: 2 | 3,
) {
  // Thousandths over a minute don't fit the slimmest card: with them every card is as
  // wide as that takes from the first solve on.
  let width = precision === 3 ? emsOf("1:00.000") : 2.77;
  for (const page of [older, recent]) {
    for (const { solve } of page) {
      if (solve.timeMs + 2000 * solve.plus2 < 60000 && solve.event !== "333mbf")
        continue;
      const { main, note } = cardText(solve, precision);
      width = Math.max(width, emsOf(main), note ? emsOf(note) : 0);
    }
  }
  return width;
}

function cardStyle(
  solve: SolveRow["solve"],
  pace: ReturnType<typeof paceOf>,
  precision: 2 | 3,
) {
  return {
    ...toneGround(toneOf(solve, pace, precision)),
    "--ems": emsOf(cardText(solve, precision).main),
  } as CSSProperties;
}

export function CardText({
  solve,
  precision,
  surface,
}: {
  solve: SolveRow["solve"];
  precision: 2 | 3;
  surface: "history" | "phone" | "desktop";
}) {
  const { main, note } = cardText(solve, precision);
  return (
    // A distinct hook keeps the sheet's :has(comment) rules from restyling
    // every figure in the column when just one solve comes in.
    <span data-part={surface === "desktop" ? "file-figures" : "card-text"}>
      <span data-part={surface === "history" ? "history-time" : "solve-time"}>
        {main}
      </span>
      {/* Said with a space between, as the label has it. */}
      {note && (
        <>
          {" "}
          <span data-part="card-note">{note}</span>
        </>
      )}
    </span>
  );
}

function Spacer({ count, height }: { count: number; height: number }) {
  if (!count || !height) return null;
  return (
    <li
      aria-hidden="true"
      style={{
        gridColumn: "1/-1",
        height: count * height,
        padding: 0,
        pointerEvents: "none",
      }}
    />
  );
}

// The rolling stats printed in each timed solve's file row.
const fileColumns = [
  { name: "ao5", size: 5 },
  { name: "ao12", size: 12 },
] as const;

const availableStats = [
  "ao5",
  "ao12",
  "mo3",
  "ao50",
  "ao100",
  "best",
  "mean",
] as const;

function statLabel(name: StatId, words: Text): string {
  return name === "best" || name === "mean" ? words[name] : name;
}

type Highlight = {
  hover(size?: WindowSize): void;
  focus(size?: WindowSize): void;
};

/** The averages that light their solves among the cards. */
const WINDOWS: Partial<Record<StatId, WindowSize>> = {
  mo3: 3,
  ao5: 5,
  ao12: 12,
};

/** On an average, or in the gap between two that stand next to each other. */
function onAverages(row: Element, x: number, y: number) {
  const boxes = [...row.children].map(
    (slot) =>
      (slot.getAttribute("data-slot") as StatId) in WINDOWS &&
      slot.getBoundingClientRect(),
  );
  return boxes.some((a, i) => {
    const b = boxes[i + 1] || a;
    return (
      a &&
      b &&
      x >= Math.min(a.left, b.left) &&
      x < Math.max(a.right, b.right) &&
      y >= Math.min(a.top, b.top) &&
      y < Math.max(a.bottom, b.bottom)
    );
  });
}

function StatSlots({
  stats,
  event,
  newestIsBest,
  records,
  slots,
  words,
  picker,
  format,
  onAverage,
  onBest,
  today,
  highlight,
  size,
}: {
  today?: number | undefined;
  highlight?: Highlight | undefined;
  size: number;
  stats: SessionStats;
  event: EventId;
  newestIsBest: boolean;
  records: Records;
  slots: readonly StatId[];
  words: Text;
  picker:
    | {
        app: AppState;
        keymap: Keymap;
        onOpen: ((open: boolean) => void) | undefined;
      }
    | undefined;
  format(name: StatId, value: number): string;
  onAverage: InspectAverage | undefined;
  onBest: OpenBest | undefined;
}) {
  const tell = picker?.onOpen;
  // A press held on a slot (a finger, or the mouse's main button): the list of statistics
  // opens once it has been held HOLD_MS, and the release that follows opens nothing else.
  const hold = useRef<{
    timer: number;
    id: number;
    touch: boolean;
    x: number;
    y: number;
    fired: boolean;
  } | null>(null);
  const swallowClick = useRef(false);
  const openingPress = useRef<{
    id: number;
    x: number;
    y: number;
    touch: boolean;
  } | null>(null);
  const releaseClick = useRef(false);
  const endOpening = useRef<(x: number, y: number) => void>(() => {});
  endOpening.current = (x, y) => {
    const from = openingPress.current;
    if (!from) return;
    openingPress.current = null;
    // Implicit touch capture keeps the event on the slot. The visible item
    // under the lifted finger, after a deliberate slide, is the choice.
    if (Math.hypot(x - from.x, y - from.y) <= 10) return;
    const item = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>("[data-stat-choice]");
    if (item && options.current?.contains(item)) item.click();
  };
  useLayoutEffect(() => {
    const down = () => {
      releaseClick.current = false;
      openingPress.current = null;
    };
    const up = (event: PointerEvent) => {
      if (openingPress.current?.id === event.pointerId)
        endOpening.current(event.clientX, event.clientY);
    };
    // A native callout can cancel the pointer before the finger lifts.
    const touchEnd = (event: TouchEvent) => {
      if (!openingPress.current?.touch) return;
      const touch = event.changedTouches[0];
      if (touch) endOpening.current(touch.clientX, touch.clientY);
    };
    const move = (event: TouchEvent) => {
      if (openingPress.current?.touch) event.preventDefault();
    };
    const click = (event: MouseEvent) => {
      if (!releaseClick.current || event.detail === 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("touchend", touchEnd, true);
    document.addEventListener("touchmove", move, { passive: false });
    document.addEventListener("mousedown", click, true);
    document.addEventListener("click", click, true);
    document.addEventListener("keydown", down, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("touchend", touchEnd, true);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("mousedown", click, true);
      document.removeEventListener("click", click, true);
      document.removeEventListener("keydown", down, true);
    };
  }, []);
  const [choosing, setChoosing] = useState<{
    index: number;
    above: boolean;
    maxHeight: number;
  } | null>(null);
  // An attempt began: no list opens from a press under way, and an open one closes.
  const overtake = useRef(() => {});
  overtake.current = () => {
    letGo();
    if (choosing) close(false);
  };
  useEffect(() => {
    const overtaken = onAttempt(() => overtake.current());
    return () => {
      overtaken();
      window.clearTimeout(hold.current?.timer);
    };
  }, []);
  const opener = useRef<HTMLButtonElement | null>(null);
  const options = useRef<HTMLDivElement>(null);
  const [custom, setCustom] = useState("");
  const [invalid, setInvalid] = useState(false);
  const choices = availableStats.filter((stat) => supportsStat(event, stat));
  const preview = choosing && picker ? picker.app.statPreview(choices) : null;
  useEffect(() => () => tell?.(false), [tell]);
  useLayoutEffect(() => {
    const panel = options.current;
    if (invalid && panel) panel.scrollTop = panel.scrollHeight;
  }, [invalid]);
  const chosenStat = choosing ? slots[choosing.index] : undefined;
  useLayoutEffect(() => {
    if (!chosenStat) return;
    const current = chosenStat;
    const selected = options.current?.querySelector<HTMLButtonElement>(
      `[data-stat-choice="${current}"]`,
    );
    (selected ?? options.current?.querySelector("button"))?.focus({
      preventScroll: true,
    });
  }, [chosenStat]);
  function close(restore: boolean) {
    setChoosing(null);
    tell?.(false);
    if (restore) opener.current?.focus({ preventScroll: true });
  }
  // A press on ground that takes no focus, the rail's, closes the list as any other does:
  // on its end, so the press itself is still one with the list open and starts nothing.
  const picking = choosing !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: close only sets state.
  useEffect(() => {
    if (!picking) return;
    const outside = (event: PointerEvent) =>
      event.target instanceof Element &&
      !event.target.closest('[data-part="stats"]');
    // Begun outside too: a drag over the custom number may end anywhere.
    let begun = false;
    const down = (event: PointerEvent) => {
      begun = outside(event);
    };
    const up = (event: PointerEvent) => {
      if (begun && outside(event)) close(false);
      begun = false;
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", up);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", up);
    };
  }, [picking]);
  function pick(stat: StatId) {
    if (choosing) void picker?.app.setStatSlot(choosing.index, stat);
    close(true);
  }
  // An average still waiting for solves says how many, not a bare dash.
  const toGo = (name: StatId) => solvesToGo(name, stats.count);
  useLayoutEffect(() => {
    if (!picking) return;
    const resize = () => {
      const button = opener.current;
      if (!button) return;
      const room = pickerRoom(button);
      setChoosing((current) => current && { ...current, ...room });
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [picking]);
  /** The list of statistics for the slot at `index`, opened from `button`. */
  const choose = (index: number, button: HTMLButtonElement) => {
    if (choosing?.index === index || attemptOn()) return;
    opener.current = button;
    setCustom("");
    setInvalid(false);
    setChoosing({ index, ...pickerRoom(button) });
    tell?.(true);
  };
  /**
   * A tap or a click on a slot opens what it stands for, as a line of the file opens its
   * solve: an average in the average window, the best single in the solve window. A stat
   * with no window of its own (the mean) opens the list of statistics instead.
   */
  const open = (
    name: StatId,
    index: number,
    button: HTMLButtonElement,
    byPointer: boolean,
  ) => {
    if (parseStat(name) && onAverage) onAverage(name, false, button, byPointer);
    else if (name === "best" && onBest) onBest(button, byPointer);
    else choose(index, button);
  };
  const letGo = () => {
    window.clearTimeout(hold.current?.timer);
    hold.current = null;
  };
  return (
    <section
      data-part="stats"
      data-size-part="averages"
      data-size={size}
      data-no-timer
      aria-label={words.stats}
      onBlur={(event) => {
        if (
          choosing &&
          !releaseClick.current &&
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          close(false);
      }}
    >
      {(slots.length > 0 || today !== undefined) && (
        <p
          data-part="stats-now"
          onPointerMove={(event) => {
            const { currentTarget, target, clientX, clientY } = event;
            if (
              highlight &&
              target === currentTarget &&
              !onAverages(currentTarget, clientX, clientY)
            )
              highlight.hover();
          }}
          onPointerLeave={() => highlight?.hover()}
        >
          {slots.map((name, index) => {
            const slot = ["first", "second", "third", "fourth"][index];
            if (name === "best" && newestIsBest)
              // Its line stays empty on a phone, so the cards over it stay put.
              return (
                <span key={slot} data-slot-kept="" aria-hidden="true">
                  <span data-part="slot-name">{statLabel(name, words)}</span> 0
                </span>
              );
            const value = (
              <>
                <span data-part="slot-name">{statLabel(name, words)}</span>{" "}
                <span data-stat={name} data-record={records[name] || undefined}>
                  {Number.isNaN(stats[name] ?? NaN) && toGo(name) !== null ? (
                    <span
                      data-part="to-go"
                      title={words.toGoTip(toGo(name) as number)}
                    >
                      {words.toGo(toGo(name) as number)}
                    </span>
                  ) : (
                    format(name, stats[name] ?? NaN)
                  )}
                </span>
              </>
            );
            const length = WINDOWS[name];
            return picker ? (
              <button
                type="button"
                key={slot}
                data-slot={name}
                aria-haspopup="dialog"
                aria-expanded={choosing?.index === index}
                aria-keyshortcuts="Shift+Enter"
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") highlight?.hover(length);
                }}
                onPointerLeave={(e) => {
                  // The cards stay lit across the gap to the next average.
                  const row = e.currentTarget.parentElement;
                  if (
                    highlight &&
                    row &&
                    !onAverages(row, e.clientX, e.clientY)
                  )
                    highlight.hover();
                }}
                onFocus={(event) => {
                  highlight?.focus(
                    event.currentTarget.matches(":focus-visible")
                      ? length
                      : undefined,
                  );
                }}
                onBlur={(event) => {
                  // The next slot sets its own, so the cards don't blink.
                  const next = event.relatedTarget?.closest("[data-slot]");
                  if (
                    !next ||
                    !event.currentTarget.parentElement?.contains(next)
                  )
                    highlight?.focus();
                }}
                onPointerDown={(event) => {
                  if (!event.isPrimary || event.button !== 0) return;
                  letGo();
                  swallowClick.current = false;
                  if (!settled()) return;
                  const button = event.currentTarget;
                  const press = {
                    id: event.pointerId,
                    touch: event.pointerType === "touch",
                    x: event.clientX,
                    y: event.clientY,
                    fired: false,
                    timer: window.setTimeout(() => {
                      press.fired = true;
                      swallowClick.current = true;
                      releaseClick.current = true;
                      openingPress.current = press;
                      haptic("toggle");
                      choose(index, button);
                    }, HOLD_MS),
                  };
                  hold.current = press;
                }}
                onPointerMove={(event) => {
                  const press = hold.current;
                  if (
                    press &&
                    !press.fired &&
                    Math.hypot(
                      event.clientX - press.x,
                      event.clientY - press.y,
                    ) > 10
                  )
                    letGo();
                }}
                onPointerUp={letGo}
                onPointerCancel={letGo}
                onContextMenu={(event) => {
                  // A right click, or a long press the system names: the list of
                  // statistics, never the browser's own menu.
                  event.preventDefault();
                  if (hold.current?.fired) return;
                  if (hold.current) {
                    releaseClick.current = true;
                    openingPress.current = hold.current;
                    swallowClick.current = true;
                  }
                  letGo();
                  choose(index, event.currentTarget);
                }}
                onKeyDown={(event) => {
                  // Shift+Enter, the menu key, Shift+F10 or Alt with an arrow: the list.
                  if (
                    (event.key === "Enter" && event.shiftKey) ||
                    event.key === "ContextMenu" ||
                    (event.key === "F10" && event.shiftKey) ||
                    (event.altKey &&
                      (event.key === "ArrowDown" || event.key === "ArrowUp"))
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    choose(index, event.currentTarget);
                  }
                }}
                onClick={(event) => {
                  if (swallowClick.current) {
                    swallowClick.current = false;
                    return;
                  }
                  if (choosing?.index === index) {
                    close(true);
                    return;
                  }
                  if (choosing) close(false);
                  open(name, index, event.currentTarget, event.detail > 0);
                }}
              >
                {value}
              </button>
            ) : (
              <span key={slot} data-slot={name}>
                {value}
              </span>
            );
          })}
          {today !== undefined && (
            <span data-slot="today">
              {/* One line, centred in the slot's height as a button's is. */}
              <span>
                <span data-part="slot-name">{words.progress.today}</span>{" "}
                <span data-stat="today">{today}</span>
              </span>
            </span>
          )}
        </p>
      )}
      {choosing && picker && preview && (
        <div
          ref={options}
          data-part="stat-picker"
          data-side={choosing.above ? "above" : "below"}
          style={
            { "--picker-height": `${choosing.maxHeight}px` } as CSSProperties
          }
          role="dialog"
          aria-label={words.chooseStat}
          onKeyDown={(event) => {
            if (actionKey(picker.keymap, "stat-picker.close", event)) {
              event.preventDefault();
              event.stopPropagation();
              close(true);
            } else if (
              (event.target as Element).closest("[data-stat-choice]")
            ) {
              const step = actionKey(
                picker.keymap,
                "stat-picker.previous",
                event,
              )
                ? -1
                : actionKey(picker.keymap, "stat-picker.next", event)
                  ? 1
                  : 0;
              if (step === 0) return;
              const buttons = [
                ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  "[data-stat-choice]",
                ),
              ];
              const index = buttons.indexOf(event.target as HTMLButtonElement);
              event.preventDefault();
              event.stopPropagation();
              buttons[
                (index + step + buttons.length) % buttons.length
              ]?.focus();
            }
          }}
        >
          {choices.map((name) => (
            <button
              type="button"
              key={name}
              data-stat-choice={name}
              aria-current={name === chosenStat || undefined}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(name)}
            >
              <span data-part="stat-choice-name">{statLabel(name, words)}</span>
              <span data-part="stat-choice-value">
                {format(name, preview[name] ?? NaN) || "–"}
              </span>
            </button>
          ))}
          {eventInfo(event).kind === "time" && (
            <form
              data-part="custom-stat"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                const name = `ao${custom}`;
                if (statId(name)) pick(name);
                else setInvalid(true);
              }}
            >
              <label>
                {words.averageLength}{" "}
                <input
                  inputMode="numeric"
                  autoComplete="off"
                  enterKeyHint="done"
                  name="average-length"
                  value={custom}
                  onChange={(event) => {
                    setCustom(event.currentTarget.value);
                    setInvalid(false);
                  }}
                />
              </label>
              <button
                type="submit"
                aria-label={words.customAverage}
                title={words.customAverage}
                onMouseDown={(event) => event.preventDefault()}
              >
                {words.customAverage}
              </button>
              {invalid && <span role="alert">{words.averageLengthError}</span>}
            </form>
          )}
        </div>
      )}
    </section>
  );
}

function Stats({
  stats,
  event,
  newestIsBest,
  records,
  words: text,
  slots,
  picker,
  part,
  precision,
  onAverage,
  onBest,
  today,
  highlight,
  size = 100,
}: {
  today?: number | undefined;
  highlight?: Highlight | undefined;
  size?: number;
  stats: SessionStats;
  event: EventId;
  newestIsBest: boolean;
  records: Records;
  words: Text;
  slots: readonly StatId[];
  picker?: Parameters<typeof StatSlots>[0]["picker"];
  part: "slots" | "totals";
  precision: 2 | 3;
  onAverage?: InspectAverage | undefined;
  onBest?: OpenBest | undefined;
}) {
  const kind: ResultKind = eventInfo(event).kind;
  // Fewest Moves averages move counts; Multi-Blind has no average.
  const single = (value: number) =>
    kind === "moves" ? formatMoves(value) : formatTime(value, { precision });
  const average = (value: number) =>
    kind === "moves"
      ? formatMoves(value, { mean: true })
      : formatAverage(value, { precision });
  if (part === "slots") {
    return (
      <StatSlots
        size={size}
        highlight={highlight}
        stats={stats}
        event={event}
        newestIsBest={newestIsBest}
        records={records}
        slots={slots}
        words={text}
        picker={picker}
        onAverage={onAverage}
        onBest={onBest}
        today={today}
        format={(name, value) =>
          name === "best" ? single(value) : average(value)
        }
      />
    );
  }
  if (stats.count < 2 || kind === "multi") return null;
  const showMean = stats.finiteCount >= 2;
  // The best stays when the newest solve is it (10.00, 12.00, 9.00 keeps `best 9.00`).
  const showBest = showMean && !slots.includes("best");
  // Each complete window supplies a value, including DNF. A best itself must be finite.
  const columnBests =
    kind === "time"
      ? fileColumns.filter(
          ({ name, size }) =>
            stats.count > size && Number.isFinite(stats[`${name}-best`]),
        )
      : [];
  if (!showMean && columnBests.length === 0) return null;
  // One line a number. A line that leads somewhere is one button over its whole width;
  // the mean leads nowhere (its solves are the list itself) and is plain text.
  const row = (
    total: string,
    label: string,
    stat: string,
    value: string,
    open?: (opener: HTMLElement, byPointer: boolean) => void,
    record?: boolean,
  ) => {
    const cells = (
      <>
        <span data-part="total-name">{label}</span>
        <span data-stat={stat}>{value}</span>
      </>
    );
    return (
      <li key={total} data-total={total} data-record={record || undefined}>
        {open ? (
          <button
            type="button"
            data-action="total-open"
            aria-haspopup="dialog"
            onClick={(click) => open(click.currentTarget, click.detail > 0)}
          >
            {cells}
          </button>
        ) : (
          <span data-part="total-line">{cells}</span>
        )}
      </li>
    );
  };
  return (
    <ul data-part="stats-totals" data-no-timer>
      {showBest &&
        row(
          "best",
          text.best,
          "best",
          single(stats.best),
          onBest,
          records.best && newestIsBest,
        )}
      {showMean &&
        !slots.includes("mean") &&
        row("mean", text.mean, "mean", average(stats.mean))}
      {columnBests.map(({ name }) =>
        row(
          `${name}-best`,
          `${text.best} ${text[name]}`,
          `${name}-best`,
          average(stats[`${name}-best`] ?? NaN),
          onAverage &&
            ((opener, byPointer) => onAverage(name, true, opener, byPointer)),
          records[name],
        ),
      )}
    </ul>
  );
}

function pickerRoom(button: HTMLButtonElement) {
  const rect = button.getBoundingClientRect();
  // The room below ends at the status row, which the list must not cover
  // (a tablet opened it downward over the row, its custom field cut off).
  const foot =
    button
      .closest("main")
      ?.querySelector(':scope > [data-part="status-line"]')
      ?.getBoundingClientRect().top || window.innerHeight;
  const below = Math.min(window.innerHeight, foot) - rect.bottom;
  const above = below < 440 && rect.top > below;
  return {
    above,
    maxHeight: Math.max(90, (above ? rect.top : below) - 24),
  };
}
