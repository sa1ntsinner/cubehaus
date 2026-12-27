import { penaltyOf, type Solve } from "@cubehaus/core";
import {
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent,
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { AppState, AppView, SolveRow } from "../app-state";
import { type Fold, type Start, type Unfold, unfold } from "../feel/unfold";
import { findSolves, readQuery } from "../history-search";
import { focusControl } from "../input/focus-intent";
import type { Text } from "../text";
import {
  formatFileResult,
  isSessionBest,
  solveTip,
  spokenResult,
} from "./file-result";
import { HistoryMark } from "./HistoryMark";
import { SolveWindow } from "./SolveWindow";
import "../design/history.css";

import {
  currentTextScale,
  followScale,
  historyRowHeight,
} from "../feel/type-size";
import { dateFormat, plainYear } from "../intl";
import { historyColumns, historyValues } from "./history-columns";

/** Lines built beyond the ones in view, either side. */
const OVERSCAN = 12;
/** Lines come and go in runs of this many, so most frames of a scroll build nothing. */
const RUN = 8;

/** The lines' height with a pointer when no file is on screen to take it from. */
const FILE_LINE = 29;

/** The narrowest the list stands beside the time. */
const LEAST = 400;
/** The time and what stands under it, out of the list's way (design/history.css). */
const stepAside = (by: number) => {
  const main = document.querySelector<HTMLElement>("main[data-timer-surface]");
  if (!main) return;
  if (by < 0) {
    main.dataset.historyAside = "";
    main.style.setProperty("--history-aside", `${by}px`);
    return;
  }
  main.style.removeProperty("--history-aside");
  // Back in its place (240 ms), it is the timer's own again.
  setTimeout(() => {
    if (!main.style.getPropertyValue("--history-aside"))
      delete main.dataset.historyAside;
  }, 300);
};

/**
 * Where the list folds to (feel/unfold.ts): the times on the timer, or the edge it comes
 * from when none are on screen. With a pointer the surface is first set over the file, so
 * the times stand on the same pixels open and folded.
 */
function foldOf(dialog: HTMLElement, phone: boolean): Fold {
  const panel = dialog.querySelector<HTMLElement>(
    '[data-part="history-panel"]',
  );
  const file = document.querySelector<HTMLElement>('main > [data-part="file"]');
  const list = file?.querySelector<HTMLElement>('[data-part="solves"]');
  const edges = (element: Element | null | undefined) => {
    const box = element?.getBoundingClientRect();
    return box && box.width > 0 && box.height > 0 ? box : null;
  };
  const card = edges(phone ? file : list);
  // The newest line on both, by its solve.
  const pair = () => {
    const scrolled = !phone && !!list && list.scrollTop < -1;
    for (const line of (!scrolled &&
      list?.querySelectorAll<HTMLElement>("li[data-solve-id]")) ||
      []) {
      const twin = dialog.querySelector<HTMLElement>(
        `li[data-solve-id="${CSS.escape(line.dataset.solveId ?? "")}"]`,
      );
      const a = edges(line.querySelector('[data-part="solve-time"]'));
      const b = edges(twin?.querySelector('[data-part="history-time"]'));
      if (a && b) return { line, a, b };
    }
    // The file was scrolled back, so the newest line is not drawn on it: where that line
    // stands at rest is known, one line over the file's foot.
    const line = list?.querySelector<HTMLElement>("li[data-solve-id]");
    const a = edges(line?.querySelector('[data-part="solve-time"]'));
    const b = edges(
      dialog.querySelector('li[data-index="0"] [data-part="history-time"]'),
    );
    if (!line || !list || !a || !b) return null;
    const middle =
      list.getBoundingClientRect().bottom -
      line.getBoundingClientRect().height / 2;
    return {
      line,
      a: new DOMRect(a.left, middle - a.height / 2, a.width, a.height),
      b,
    };
  };
  // Measured on its newest lines, then put back where it was scrolled. Read before
  // anything is written: a read after a write has the browser style the page once more.
  const scroller = dialog.querySelector<HTMLElement>(
    '[data-part="history-scroll"]',
  );
  const away = scroller && dialog.style.getPropertyValue("--dock") !== "";
  const kept = scroller?.scrollTop ?? 0;
  // Opened from a file scrolled back, the list opens at the same solves; the file waits
  // under it on its newest again, which is where it folds to.
  const back = !phone && !away && list ? list.scrollTop : 0;
  // The figures at the size they have on the timer: kept with a pointer, grown from on a
  // phone.
  const folded = file?.querySelector('[data-part="solve-time"]');
  const size = folded
    ? Number.parseFloat(getComputedStyle(folded).fontSize)
    : 0;
  const type =
    Number.parseFloat(
      document.documentElement.style.getPropertyValue("--type"),
    ) || 1;
  if (card && size > 0)
    if (phone) dialog.style.setProperty("--time-fold", `${size / 18 / type}`);
    else dialog.style.setProperty("--time-size", `${size}px`);
  const middle = (box: DOMRect) => box.top + box.height / 2;
  const toNewest = () => {
    if (scroller) scroller.scrollTop = phone ? 0 : scroller.scrollHeight;
  };
  dialog.style.setProperty("--dock", "1");
  if (!phone) {
    const set = (name: string, value: number) =>
      dialog.style.setProperty(name, `${Math.round(value * 100) / 100}px`);
    const height = dialog.clientHeight;
    const bottom = card ? card.bottom + 8 : height - 24;
    set("--dock-bottom", height - bottom);
    set(
      "--dock-top",
      Math.round(Math.max(16, Math.min((card?.top ?? 96) - 12, bottom - 320))),
    );
    // The time and its averages stay whole beside it: where the window is too narrow for
    // both (a tablet) they step aside, as far as the list needs (2026-12-22: at 820 px it
    // covered half the time). Read from the layout, not from where they are seen: they may
    // be on their way already.
    const beside = [
      ...document.querySelectorAll<HTMLElement>(
        'main > output[data-part="time"], main > [data-part="stats"]',
      ),
    ].filter((part) => part.offsetWidth > 0);
    const left = Math.min(...beside.map((part) => part.offsetLeft));
    const right = Math.max(
      0,
      ...beside.map((part) => part.offsetLeft + part.offsetWidth),
    );
    const room = innerWidth - 16 - right - 24;
    set("--dock-width", Math.min(520, Math.max(LEAST, room)));
    stepAside(Math.max(room - LEAST, 16 - left));
    toNewest();
    const at = card ? pair() : null;
    if (at) {
      set("--dock-bottom", height - bottom + middle(at.b) - middle(at.a));
      const edge = panel?.getBoundingClientRect().right ?? innerWidth;
      set("--dock-edge", Math.max(16, edge - at.a.right));
    }
  }
  toNewest();
  const to = (panel ?? dialog).getBoundingClientRect();
  const at = card ? pair() : null;
  const marks = [
    edges(file?.querySelector('[data-action="solves-history"] svg')),
    edges(dialog.querySelector('[data-part="history-mark"]')),
  ] as const;
  const [closedMark, openMark] = marks;
  if (scroller && away) scroller.scrollTop = kept;
  else if (scroller && list && back < -1) {
    scroller.scrollTop += back;
    list.scrollTop = 0;
  }
  return {
    from: card ?? {
      top: phone ? to.bottom : to.top,
      right: to.right,
      bottom: to.bottom,
      left: phone ? to.left : to.right,
    },
    to,
    shift:
      phone && at
        ? { x: at.a.right - at.b.right, y: middle(at.a) - middle(at.b) }
        : { x: 0, y: 0 },
    pitch:
      phone && at
        ? at.line.getBoundingClientRect().height -
          (at.b ? (edges(dialog.querySelector("li"))?.height ?? 0) : 0)
        : 0,
    mark:
      closedMark && openMark
        ? {
            x:
              closedMark.left +
              closedMark.width / 2 -
              openMark.left -
              openMark.width / 2,
            y: middle(closedMark) - middle(openMark),
          }
        : { x: 0, y: 0 },
  };
}

/**
 * The whole session, opened out of the times on the timer (DESIGN.md section 8, *Past
 * solves*): on a phone the card of last times grows to the screen, newest first; with a
 * pointer the file opens to the left where it stands, newest at the foot. Only the lines in
 * view are built; one opens its solve in the solve window (screens/SolveWindow.tsx), over
 * the list, which stays where it was. One field finds solves (history-search.ts): the
 * session's solves are read once, at the first letter, and each letter after filters them
 * in memory.
 */
export function SolveHistory({
  app,
  view,
  words,
  onClose,
  onRepeat,
  onSplit,
  phone = false,
  start = "key",
  ...solving
}: {
  app: AppState;
  view: AppView;
  words: Text;
  onClose(): void;
  /** The card on a phone, else the file. */
  phone?: boolean;
  /** `grab`: a finger holds it already; `key`: it is there at once. */
  start?: Start;
  /** Solve again: the timer takes the solve on show's scramble (App.tsx). */
  onRepeat(): void;
  /** Everything before the solve into a new session; the list closes on it. */
  onSplit?: ((id: string) => void) | undefined;
} & Pick<
  ComponentProps<typeof SolveWindow>,
  // What a solve's window leads on to, as from the timer.
  "onAverage" | "onCase" | "practice"
>) {
  const modal = useRef<HTMLDialogElement>(null);
  const heading = useId();
  // The solve open in its window, by the line that was tapped.
  const [open, setOpen] = useState<HTMLElement | null>(null);
  // The line last opened stays marked in the list, where the list was left.
  const [marked, setMarked] = useState<string>();
  const scrolled = useRef<number | null>(null);
  const repeating = useRef(false);
  const count = view.stats.count;
  const event = view.current?.event ?? "333";
  const columns = historyColumns(event, count);
  const field = useRef<HTMLInputElement>(null);
  // The solve dialog keeps the list inert until its layout cleanup runs.
  const returning = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const line = returning.current;
    if (open || !line) return;
    returning.current = null;
    if (line.isConnected) focusControl(line);
    else field.current?.focus({ preventScroll: true });
  }, [open]);
  const [query, setQuery] = useState("");
  const searching = readQuery(query) !== null;
  // Every solve of the session, newest first, from the press on the field on, or from the
  // first letter; read again when the solves change (a penalty, a mark or a delete made in
  // the solve window). The keys take longer to come up than a long history to be read.
  const [asked, setAsked] = useState(false);
  const wanted = asked || searching;
  const [all, setAll] = useState<readonly SolveRow[] | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let stale = false;
    void app.page(view, 0, view.stats.count).then((rows) => {
      if (!stale && rows) setAll(rows);
    });
    return () => {
      stale = true;
    };
  }, [app, view, wanted]);
  const precision = view.settings.precision;
  const found = useMemo(
    () => (searching && all ? findSolves(all, query, precision) : null),
    [searching, all, query, precision],
  );
  // Where the matches were scrolled, kept while one is open; the full list's own place
  // (`scrolled`) waits meanwhile, so an emptied field gives the list back where it was.
  const foundScroll = useRef<number | null>(null);
  const clear = () => {
    setQuery("");
    foundScroll.current = null;
    if (!asked) setAll(null);
    field.current?.focus({ preventScroll: true });
  };

  // Shown before it is measured (the fold below): a closed dialog has no boxes.
  useLayoutEffect(() => {
    const dialog = modal.current;
    dialog?.showModal();
    // With a pointer and no on-screen keys the search takes the keyboard at once; on a
    // touch screen the sheet itself does, so no keys jump up and no ring is drawn.
    (matchMedia("(hover: hover) and (pointer: fine)").matches
      ? field.current
      : dialog
    )?.focus({ preventScroll: true });
    return () => dialog?.close();
  }, []);

  // Away from the sheet, the timer is on now again.
  const close = useCallback(() => {
    void app.live();
    onClose();
  }, [app, onClose]);
  const fold = useRef<Unfold | null>(null);
  const closeLatest = useRef(close);
  closeLatest.current = close;
  const opening = useRef({ phone, start });
  useLayoutEffect(() => {
    const dialog = modal.current;
    if (!dialog) return;
    const { phone, start } = opening.current;
    const controller = unfold(dialog, {
      start,
      axis: phone ? "y" : "x",
      measure: () => {
        const fold = foldOf(dialog, phone);
        const list = dialog.querySelector<HTMLElement>(
          '[data-part="history-scroll"]',
        );
        const line = dialog.querySelector("li[data-index]");
        // Opened where the file was scrolled to: the lines are to stand there too.
        if (!phone && list && line && scrolled.current === null)
          if (list.scrollHeight - list.clientHeight - list.scrollTop > 1)
            scrolled.current =
              list.scrollTop / line.getBoundingClientRect().height;
        return fold;
      },
      scroller: () =>
        dialog.querySelector<HTMLElement>('[data-part="history-scroll"]'),
      onShut: () => closeLatest.current(),
    });
    fold.current = controller;
    return () => {
      controller.destroy();
      fold.current = null;
      stepAside(0);
    };
  }, []);
  const leave = useCallback((byPointer: boolean) => {
    // It folds onto the newest times, so the whole session is back under it.
    stepAside(0);
    setQuery("");
    // Caught on its way and pulled up again, it reads them anew.
    setAsked(false);
    setAll(null);
    fold.current?.shut(byPointer);
  }, []);
  const openSolve = useCallback(
    (id: string, line: HTMLElement) => {
      setMarked(id);
      void app.showSolve(id).then(() => setOpen(line));
    },
    [app],
  );

  const offer = view.undoOffer;
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (offer?.kind !== "deleted") return;
    const left = offer.at + 6000 - performance.now();
    if (left <= 0) return;
    const timer = setTimeout(() => setNow(performance.now()), left);
    return () => clearTimeout(timer);
  }, [offer]);
  const undoing =
    offer?.kind === "deleted" &&
    Math.max(now, performance.now()) - offer.at < 6000
      ? offer
      : undefined;

  return (
    <dialog
      ref={modal}
      data-part="solve-history"
      data-level=""
      data-columns={columns}
      data-phone={phone || undefined}
      data-no-timer
      aria-labelledby={heading}
      tabIndex={-1}
      onCancel={(event) => {
        // The window over the list takes its own Escape.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        leave(false);
      }}
    >
      {/* The timer around it: a press there folds it back. */}
      <div
        data-part="history-veil"
        aria-hidden="true"
        onClick={() => leave(true)}
      />
      <div data-part="history-panel">
        <h1 id={heading}>{view.current?.name ?? words.solveHistory}</h1>
        <header data-part="history-head">
          <label data-look="field" data-part="history-find">
            <svg width="24" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6" />
              <path d="M15 15l5 5" />
            </svg>
            <input
              ref={field}
              type="search"
              value={query}
              placeholder={words.history.find}
              aria-label={words.history.find}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="search"
              onChange={(change) => {
                const value = change.currentTarget.value;
                setQuery(value);
                foundScroll.current = null;
                if (!asked && readQuery(value) === null) setAll(null);
              }}
              onPointerDown={() => setAsked(true)}
              onKeyDown={(down) => {
                // Escape empties the field first; on an empty one it closes the list.
                if (down.key === "Escape" && query) {
                  down.preventDefault();
                  down.stopPropagation();
                  clear();
                }
                // Enter goes to the newest match, and on a phone puts the keys away; the
                // arrows go to the newest line of whatever is listed.
                if (
                  (down.key === "Enter" && found?.length) ||
                  down.key === "ArrowDown" ||
                  down.key === "ArrowUp"
                ) {
                  down.preventDefault();
                  modal.current
                    ?.querySelector<HTMLElement>('li[data-index="0"] > button')
                    ?.focus();
                }
              }}
            />
            {query && (
              <button
                type="button"
                data-action="history-find-clear"
                aria-label={words.history.clear}
                title={words.history.clear}
                onClick={clear}
              />
            )}
          </label>
          {columns !== "clock" && (
            <div data-part="history-labels" aria-hidden="true">
              <span>{words.ao5}</span>
              {columns === "both" && <span>{words.ao12}</span>}
            </div>
          )}
        </header>
        {found?.length === 0 ? (
          <p data-part="history-none" role="status">
            {words.history.none}
          </p>
        ) : (
          <Lines
            key={found ? `found:${query}` : "all"}
            app={app}
            view={view}
            words={words}
            count={found ? found.length : count}
            found={found}
            markId={marked}
            memory={found ? foundScroll : scrolled}
            onOpen={openSolve}
            newestFirst={phone}
            columns={columns}
          />
        )}
        <span data-part="history-fade" aria-hidden="true" />
        <button
          type="button"
          data-action="dialog-close"
          data-look="icon"
          aria-label={words.backToTimer}
          title={words.backToTimer}
          onClick={(click) => leave(click.detail > 0)}
        >
          <HistoryMark part="history-mark" />
        </button>
        <span data-part="history-ring" aria-hidden="true" />
        {undoing && !open && (
          <p data-part="history-undo" role="status">
            {words.gestures.offer.deleted}
            <button
              type="button"
              data-action="history-undo"
              onClick={() => void app.undo(undoing.at)}
            >
              {words.gestures.undo}
            </button>
          </p>
        )}
      </div>
      {open && (
        <SolveWindow
          {...solving}
          stays
          app={app}
          view={view}
          words={words}
          opener={open}
          find={(id) =>
            modal.current?.querySelector<HTMLElement>(
              `li[data-solve-id="${CSS.escape(id)}"]`,
            ) ?? null
          }
          onClose={(id) => {
            returning.current = repeating.current ? null : open;
            setOpen(null);
            // Solve again: the sheet closes too, and the timer keeps that scramble.
            if (repeating.current) return;
            if (id) setMarked(id);
            void app.live();
          }}
          onRepeat={() => {
            repeating.current = true;
            onRepeat();
          }}
          onSplit={onSplit}
        />
      )}
    </dialog>
  );
}

/** The day a solve was done, for the first line of each day: `26 Nov`, `3 Mar 2025`. */
function dayOf(at: number, language: "en" | "ru") {
  const date = new Date(at);
  return plainYear(
    dateFormat(language === "en" ? "en-GB" : "ru", {
      day: "numeric",
      month: "short",
      year:
        date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
    }),
  ).format(date);
}

const sameDay = (a: number, b: number) =>
  Math.abs(a - b) < 26 * 3_600_000 &&
  new Date(a).getDate() === new Date(b).getDate();

/** The same solve read again (a page read twice gives new objects): nothing to redraw. */
export function sameSolve(a: Solve, b: Solve): boolean {
  if (a === b) return true;
  const keys = Object.keys(a) as (keyof Solve)[];
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.is(a[key], b[key]))
  );
}

/** One line; drawn again only when something it shows has changed. */
const Line = memo(
  function Line({
    solve,
    no,
    ao5,
    ao12,
    index,
    top,
    height,
    startsDay,
    record,
    shown,
    stop,
    position,
    count,
    columns,
    precision,
    words,
    onOpen,
    onWalk,
    onStop,
  }: {
    solve: Solve;
    no: number;
    ao5: number;
    ao12: number;
    index: number;
    top: number;
    height: number;
    startsDay: boolean;
    record: boolean;
    shown: boolean;
    /** The one line Tab stops at. */
    stop: boolean;
    position: number;
    count: number;
    columns: ReturnType<typeof historyColumns>;
    precision: AppView["settings"]["precision"];
    words: Text;
    onOpen(id: string, line: HTMLElement): void;
    onWalk(key: KeyboardEvent<HTMLElement>): void;
    onStop(id: string): void;
  }) {
    const stats = historyValues(columns, ao5, ao12, precision);
    const result = formatFileResult(solve, precision);
    const mark = solve.mark ? words.mark.names[solve.mark] : null;
    const day = dayOf(solve.startedAt, words.language);
    const clock =
      columns === "clock"
        ? dateFormat(words.locale, {
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
          }).format(solve.startedAt)
        : null;
    const summary = [
      no,
      spokenResult(solve, precision),
      startsDay ? day : null,
      clock,
      ...stats.map((value, i) =>
        value === "—" ? null : `${i ? words.ao12 : words.ao5} ${value}`,
      ),
      mark,
      solve.comment,
    ]
      .filter(Boolean)
      .join(", ");
    const note = [mark, solve.comment?.trim()].filter(Boolean).join(" · ");
    return (
      <li
        data-solve-id={solve.id}
        data-index={index}
        data-penalty={penaltyOf(solve)}
        data-plus2={solve.plus2}
        data-record={record || undefined}
        data-shown={shown || undefined}
        aria-posinset={position}
        aria-setsize={count}
        style={
          {
            height,
            top,
            "--i": index,
          } as CSSProperties
        }
      >
        <button
          type="button"
          data-action="history-show"
          tabIndex={stop ? 0 : -1}
          onFocus={() => onStop(solve.id)}
          aria-label={summary}
          title={solveTip(solve, words, precision)}
          aria-haspopup="dialog"
          onKeyDown={onWalk}
          onClick={(click) => onOpen(solve.id, click.currentTarget)}
        >
          <span data-part="history-no">{no}</span>
          {startsDay && <span data-part="history-day">{day}</span>}
          <span data-part="history-comment">{note}</span>
          {columns === "clock" ? (
            <span data-part="history-clock">{clock}</span>
          ) : (
            <span data-part="history-ao5">{stats[0]}</span>
          )}
          {columns === "both" && (
            <span data-part="history-ao12">{stats[1]}</span>
          )}
          <span data-part="history-time">{result}</span>
        </button>
      </li>
    );
  },
  (was, now) => {
    const { solve: a, ...before } = was;
    const { solve: b, ...after } = now;
    return (
      (Object.keys(after) as (keyof typeof after)[]).every((key) =>
        Object.is(before[key], after[key]),
      ) && sameSolve(a, b)
    );
  },
);

function Lines({
  app,
  view,
  words,
  count,
  found,
  markId,
  memory,
  onOpen,
  newestFirst,
  columns,
}: {
  app: AppState;
  view: AppView;
  words: Text;
  count: number;
  /** The matches of a query, newest first; `null` lists the whole session. */
  found: readonly SolveRow[] | null;
  markId: string | undefined;
  /** Where the list was scrolled, kept while a solve is open. */
  memory: { current: number | null };
  onOpen(id: string, line: HTMLElement): void;
  /** On a phone the newest stands at the top; with a pointer at the foot, as in the file. */
  newestFirst: boolean;
  columns: ReturnType<typeof historyColumns>;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const scale = useSyncExternalStore(followScale, currentTextScale, () => 1);
  // With a pointer the lines keep the file's own pitch, so the times stay where they were.
  const [fileLine] = useState(() =>
    newestFirst || matchMedia("(pointer: coarse)").matches
      ? 0
      : (document
          .querySelector('main > [data-part="file"] li[data-solve-id]')
          ?.getBoundingClientRect().height ??
          0) ||
        FILE_LINE,
  );
  const rowHeight = fileLine || historyRowHeight(scale);
  // Index 0 is the newest solve.
  const [range, setRange] = useState({ first: 0, last: 40 });
  const [paged, setPaged] = useState<{
    first: number;
    rows: readonly SolveRow[];
  }>({ first: 0, rows: view.rows.slice(0, 41) });
  // The matches are in memory already; the whole session is read a page at a time.
  const loaded = found
    ? { first: range.first, rows: found.slice(range.first, range.last + 1) }
    : paged;
  const precision = view.settings.precision;

  const measure = useCallback(() => {
    const element = scroller.current;
    // Not shown yet, it has no room to count lines in: the newest, built first, stay.
    if (!element || element.clientHeight === 0) return;
    const top = Math.floor(element.scrollTop / rowHeight);
    const bottom = Math.ceil(
      (element.scrollTop + element.clientHeight) / rowHeight,
    );
    const from = (newestFirst ? top : count - bottom) - OVERSCAN;
    const to = (newestFirst ? bottom : count - top) + OVERSCAN;
    const first = Math.max(0, Math.floor(from / RUN) * RUN);
    const last = Math.min(count, Math.ceil(to / RUN) * RUN);
    setRange((was) =>
      was.first === first && was.last === last ? was : { first, last },
    );
  }, [count, rowHeight, newestFirst]);

  // One line more than shown, the older neighbour of the oldest: a day starts where it
  // differs.
  useEffect(() => {
    if (found) return;
    let stale = false;
    const last = Math.min(count, range.last + 1);
    void app.page(view, range.first, last).then((rows) => {
      if (!stale && rows) setPaged({ first: range.first, rows });
    });
    return () => {
      stale = true;
    };
  }, [app, view, range, count, found]);

  // Opened on the newest line; back from a solve, where the list was left.
  const placed = useRef(0);
  const place = useCallback(() => {
    const element = scroller.current;
    if (!element || placed.current === rowHeight || element.clientHeight === 0)
      return;
    // Placed before, the lines have another height now: it stays where it stands, told of
    // by a scroll event or not yet.
    if (placed.current > 0) memory.current = element.scrollTop / placed.current;
    placed.current = rowHeight;
    element.scrollTop =
      memory.current !== null
        ? memory.current * rowHeight
        : newestFirst
          ? // It opens at the top by itself; scrolled before it was placed, it stays.
            element.scrollTop
          : element.scrollHeight;
    memory.current = element.scrollTop / rowHeight;
  }, [memory, newestFirst, rowHeight]);
  useLayoutEffect(() => {
    place();
    measure();
  }, [place, measure]);

  // Another list takes its place (a query): where it stands is kept, even when its last
  // scroll was not told of yet.
  useLayoutEffect(() => {
    const element = scroller.current;
    return () => {
      if (element && placed.current > 0 && element.clientHeight > 0)
        memory.current = element.scrollTop / placed.current;
    };
  }, [memory]);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      place();
      measure();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [measure, place]);

  const rows = loaded.rows;
  const lines = rows
    .map((row, offset) => ({ row, index: loaded.first + offset }))
    .filter(({ index }) => index >= range.first && index < range.last);
  // One stop of Tab for the whole list: the line last walked to, else the one marked. Once
  // both are scrolled away it is a line in the middle of what is drawn, so Tab goes to what
  // is looked at; at the newest end it is the newest.
  const [stop, setStop] = useState<string | null>(null);
  const near = lines[range.first === 0 ? 0 : lines.length >> 1];
  const stopId = (
    lines.find(({ row }) => row.solve.id === stop) ??
    lines.find(({ row }) => row.solve.id === markId) ??
    near
  )?.row.solve.id;
  // ↑ ↓ walk the lines, as they do in the file.
  const walk = useCallback(
    (key: KeyboardEvent<HTMLElement>) => {
      const step = key.key === "ArrowDown" ? 1 : key.key === "ArrowUp" ? -1 : 0;
      const line = (key.target as Element).closest<HTMLElement>(
        "li[data-index]",
      );
      if (!step || !line) return;
      key.preventDefault();
      const index = Number(line.dataset.index) + (newestFirst ? step : -step);
      const next = scroller.current?.querySelector<HTMLElement>(
        `li[data-index="${index}"] > button`,
      );
      next?.focus();
      next?.scrollIntoView({ block: "nearest" });
    },
    [newestFirst],
  );
  return (
    <div
      ref={scroller}
      data-part="history-scroll"
      onScroll={(scroll) => {
        if (placed.current)
          memory.current = scroll.currentTarget.scrollTop / rowHeight;
        measure();
      }}
      tabIndex={-1}
    >
      <ol
        data-part="history-lines"
        aria-label={words.solveHistory}
        style={
          {
            height: count * rowHeight,
            "--history-row": `${rowHeight}px`,
          } as CSSProperties
        }
      >
        {lines.map(({ row: { solve, no, ao5, ao12 }, index }) => {
          // The day stands on the first line of each day, going down.
          const above = rows[index - loaded.first + (newestFirst ? -1 : 1)];
          const startsDay =
            !above || !sameDay(above.solve.startedAt, solve.startedAt);
          return (
            <Line
              key={solve.id}
              solve={solve}
              no={no}
              ao5={ao5}
              ao12={ao12}
              index={index}
              top={(newestFirst ? index : count - 1 - index) * rowHeight}
              height={rowHeight}
              startsDay={startsDay}
              record={isSessionBest(solve, view)}
              shown={solve.id === markId}
              stop={solve.id === stopId}
              position={found ? count - index : no}
              count={count}
              columns={columns}
              precision={precision}
              words={words}
              onOpen={onOpen}
              onWalk={walk}
              onStop={setStop}
            />
          );
        })}
      </ol>
    </div>
  );
}
