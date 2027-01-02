import { penaltyOf, type Solve } from "@cubehaus/core";
import {
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent,
  memo,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { AppState, AppView, SolveRow } from "../app-state";
import { type Start, type Unfold, unfold } from "../feel/unfold";
import { findSolves, readQuery } from "../history-search";
import { focusControl } from "../input/focus-intent";
import type { Text } from "../text";
import { isSessionBest, solveTip, spokenResult } from "./file-result";
import { HistoryMark } from "./HistoryMark";
import { CardText } from "./SolveList";
import { SolveWindow } from "./SolveWindow";
import { dropDouble } from "./window-shell";
import "../design/history.css";

import { flushSync } from "react-dom";
import { currentTextScale, followScale } from "../feel/type-size";
import { dateFormat, plainYear } from "../intl";
import { CARD_GAP, type CardPlan, columnsFor, planCards } from "../list/cards";
import { deskFold, type HistoryFold, phoneFold } from "./history-fold";
import { cardText, emsOf, paceOf, toneGround, toneOf } from "./solve-card";

import { middleOf, pictureRoom } from "./timer-room";

/** Rows built beyond the ones in view, either side. */
const OVERSCAN = 5;
/** Rows come and go in runs of this many, so most frames of a scroll build nothing. */
const RUN = 4;
/** A card's height and the height a date takes over its cards, at the usual text size. */
const CARD_HEIGHT = 60;
const DATE_HEIGHT = 34;
/** The cards built before the list has been measured: a tall phone's screen and more. */
const FIRST = 48;

/** The usual width of the list beside the time. */
const WIDTH = 400;

// WebView zoom enlarges even fixed text. Keep room for the result, a
// penalty and a comment together, including the first row above the clock.
function textZoom() {
  return (
    Number(document.documentElement.style.getPropertyValue("--text-zoom")) || 1
  );
}

/** With a pointer the list lies over the column of times, and clear of the time. */
function dock(dialog: HTMLElement) {
  const list = document.querySelector(
    'main > [data-part="file"] > [data-part="solves"]',
  );
  const box = list?.getBoundingClientRect();
  const column = box && box.width > 0 && box.height > 0 ? box : null;
  const height = dialog.clientHeight;
  const fileTop = list?.parentElement?.getBoundingClientRect().top;
  // The time and its averages stay whole beside it: where the window is too narrow for
  // both (a tablet) they step aside, as far as the list needs (2026-12-22: at 820 px it
  // covered half the time). Read from the layout, not from where they are seen: they may
  // be on their way already.
  const main = document.querySelector<HTMLElement>("main");
  if (!main) return;
  const beside = middleOf(main).filter((part) => part.offsetWidth > 0);
  const left = Math.min(...beside.map((part) => part.offsetLeft));
  // The timer itself stands beside the rail.
  const from = beside[0]?.offsetParent?.getBoundingClientRect().left ?? 0;
  const right = Math.max(
    0,
    ...beside.map((part) => from + part.offsetLeft + part.offsetWidth),
  );
  const room = innerWidth - 16 - right - 24;
  const totals = list?.parentElement
    ?.querySelector('[data-part="stats-totals"]')
    ?.getBoundingClientRect();
  // On a portrait tablet even a fully shifted minute result can leave
  // too little space for the sheet. In that case open above the time.
  const available = room + left - 16;
  const high = available < 280;
  dialog.toggleAttribute("data-above", high);
  const bottom = high
    ? Math.min(...beside.map((part) => part.offsetTop)) - 12
    : totals?.height
      ? totals.top - 8
      : column
        ? Math.max(column.bottom + 8, height - 100)
        : height - 24;
  const set = (name: string, value: number) =>
    dialog.style.setProperty(name, `${Math.round(value * 100) / 100}px`);
  set("--dock-bottom", height - bottom);
  set(
    "--dock-top",
    Math.round(
      Math.max(
        8,
        Math.min(
          (fileTop ?? column?.top ?? 96) - 12,
          bottom - (high ? 180 + CARD_HEIGHT * (textZoom() - 1) : 320),
        ),
      ),
    ),
  );
  const width = high
    ? WIDTH
    : Math.min(464, Math.max(room, Math.min(WIDTH, available)));
  set("--dock-width", width);
  // At the start of a session, end in the gap before the first row that
  // cannot fit. The travelling cards have their own clearance below it.
  const scroll = dialog.querySelector('[data-part="history-scroll"]');
  if (scroll && scroll.scrollTop === 0) {
    for (const part of scroll.querySelectorAll(
      'li[data-card], [data-part="history-day"]',
    )) {
      const row = part.getBoundingClientRect();
      // Headings precede all the cards in source order.
      if (row.top >= bottom) continue;
      if (row.bottom > bottom) {
        set("--dock-bottom", height - row.top + CARD_GAP / 2);
        break;
      }
    }
  }
  // A tablet slides the time only as far as the unfolding edge has come.
  // Write to these figures alone, not an inherited property of the page.
  const by = high ? 0 : Math.min(0, room - width);
  set("--dock-shift", -by);
  if (!by) {
    // A long scramble may occupy the very top of a short window.
    // Let it return whole instead of leaving half a line under the sheet.
    const scramble = main.querySelector<HTMLElement>(
      ':scope > [data-part="scramble"]',
    );
    const panel = dialog.querySelector<HTMLElement>(
      '[data-part="history-panel"]',
    );
    if (
      !high ||
      !scramble ||
      !panel ||
      scramble.offsetTop + scramble.offsetHeight <= panel.offsetTop
    )
      return;
    return (p: number | null) => {
      scramble.style.opacity = p === null ? "" : String(Math.max(0, 1 - 4 * p));
    };
  }
  const picture = main.querySelector<HTMLElement>(
    ':scope > [data-part="scramble-picture"]',
  );
  const roomBelow = picture && pictureRoom(picture, beside, by);
  const scale =
    picture?.offsetHeight && roomBelow !== null && roomBelow !== undefined
      ? Math.min(1, roomBelow / picture.offsetHeight)
      : 1;
  const underSelector = ':scope > [data-part="time-under"]';
  // The lines under the time may be wider than it: they keep to the room beside the list.
  const edge = innerWidth - 16 - width - 12;
  const fit = (part: HTMLElement) => {
    if (!part.matches('[data-part="time-under"]')) return;
    const axis = from + part.offsetLeft + part.offsetWidth / 2 + by;
    if (axis + part.offsetWidth / 2 > edge)
      part.style.maxWidth = `${Math.floor(2 * (edge - axis))}px`;
  };
  const under = main.querySelector<HTMLElement>(underSelector);
  if (under) {
    beside.push(under);
    fit(under);
  }
  main.setAttribute("data-history-aside", "");
  let at: number | null = 0;
  // A solve marked or commented on from the open list gets its line under the time only
  // then: it steps aside with the time, before it is painted.
  const late = new MutationObserver(() => {
    if (at === null) return;
    for (const part of [
      ...middleOf(main),
      ...main.querySelectorAll<HTMLElement>(underSelector),
    ]) {
      if (!beside.includes(part)) {
        beside.push(part);
        part.style.setProperty("--history-aside", `${at * by}px`);
      }
      fit(part);
    }
  });
  late.observe(main, { childList: true });
  if (under) late.observe(under, { childList: true });
  return (p: number | null) => {
    at = p;
    if (p === null) {
      late.disconnect();
      main.removeAttribute("data-history-aside");
    }
    if (picture && scale < 1)
      picture.style.scale = p === null ? "" : String(1 - p * (1 - scale));
    for (const part of beside) {
      if (p === null) {
        part.style.removeProperty("--history-aside");
        part.style.removeProperty("max-width");
      } else part.style.setProperty("--history-aside", `${p * by}px`);
    }
  };
}

/** The newest solve in sight on the column of times, scrolled back into the past or not. */
function columnAt(): number {
  const list = document.querySelector<HTMLElement>(
    'main > [data-part="file"] > [data-part="solves"]',
  );
  if (!list || Math.abs(list.scrollTop) < 2) return 0;
  const edge = list.getBoundingClientRect();
  // Both layouts keep newest-first source order. Skip any buffer row.
  for (const row of list.querySelectorAll("li[data-solve-id]")) {
    const { top, bottom } = row.getBoundingClientRect();
    if ((top + bottom) / 2 >= edge.top && (top + bottom) / 2 <= edge.bottom)
      return Number(row.getAttribute("aria-posinset")) - 1;
  }
  return 0;
}

/** Where a list was left: the card at its upper edge, and how far that was scrolled. */
interface Place {
  index: number;
  top: number;
  /** The columns and the row height it was read with. */
  set: string;
}

/**
 * The whole session, opened out of the times on the timer (DESIGN.md section 8, *Past
 * solves*), as cards, newest first: on a phone the three last times grow into it, with a
 * pointer it comes out over the column of times. Only the cards in view are built; one
 * opens its solve in the solve window (screens/SolveWindow.tsx), over the list, which stays
 * where it was. One field finds solves (history-search.ts): the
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
  /** A grab follows a finger. Keys can take over immediately. */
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
  // The card last opened stays marked in the list, where the list was left.
  const [marked, setMarked] = useState<string>();
  const scroller = useRef<HTMLDivElement>(null);
  const cards = useRef<CardsHandle>(null);
  const scrolled = useRef<Place | null>(null);
  const repeating = useRef(false);
  const count = view.stats.count;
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
  const foundScroll = useRef<Place | null>(null);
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

  // Opened from a card while a scramble is solved again, the second press of a double click
  // may land on a card of the list: it opens no solve, which would end the repeat.
  const fromRepeat = useRef(!phone && view.repeat !== null);
  useLayoutEffect(() => {
    if (fromRepeat.current) return dropDouble().end;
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
  const unfoldedAt = useRef(0);
  useLayoutEffect(() => {
    const dialog = modal.current;
    if (!dialog) return;
    const { phone, start } = opening.current;
    let look: HistoryFold | null = null;
    let stepAside: ReturnType<typeof dock>;
    if (!phone) {
      const at = columnAt();
      if (at > 0) scrolled.current = { index: at, top: 0, set: "" };
    }
    const controller = unfold(dialog, {
      start,
      axis: phone ? "y" : "x",
      measure: () => {
        stepAside?.(null);
        if (!phone) stepAside = dock(dialog);
        cards.current?.lay();
        unfoldedAt.current = scroller.current?.scrollTop ?? 0;
        look = phone ? phoneFold(dialog) : deskFold(dialog);
        return look.way;
      },
      paint: (p) => {
        stepAside?.(p);
        look?.paint(p);
      },
      scroller: () => scroller.current,
      under: () =>
        phone
          ? []
          : document.querySelectorAll(
              'main > [data-desk] > :is([data-part="solves"], [data-action="solves-history"])',
            ),
      onShut: () => closeLatest.current(),
    });
    fold.current = controller;
    return () => {
      controller.destroy();
      fold.current = null;
      stepAside?.(null);
    };
  }, []);
  // A solve arriving in another tab can change both the cards and the
  // day breaks mid-flight. Match the newly mounted nodes at the same progress.
  const newest = view.newest?.solve.id;
  const previous = useRef({ count, newest });
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { count, newest };
    if (
      !phone &&
      (before.count !== count || before.newest !== newest) &&
      modal.current?.hasAttribute("data-moving")
    )
      fold.current?.refit();
  }, [phone, count, newest]);

  const leave = useCallback(
    (byPointer: boolean) => {
      // It folds onto the newest times, so the whole session is back under it, at its start.
      flushSync(() => {
        setQuery("");
        // Caught on its way and pulled up again, it reads them anew.
        setAsked(false);
        setAll(null);
      });
      const list = scroller.current;
      if (
        byPointer &&
        opening.current.phone &&
        list &&
        (list.scrollTop > 1 || query)
      ) {
        list.scrollTop = 0;
        flushSync(() => cards.current?.lay());
        modal.current?.toggleAttribute("data-far", true);
        fold.current?.refit();
      }
      if (
        byPointer &&
        !opening.current.phone &&
        list &&
        !modal.current?.hasAttribute("data-moving")
      ) {
        // After a search, edit or long scroll, fold onto the same visible solves.
        list.scrollTop = unfoldedAt.current;
        flushSync(() => cards.current?.lay());
        fold.current?.refit();
      }
      fold.current?.shut(byPointer);
    },
    [query],
  );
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
        <div ref={scroller} data-part="history-scroll" tabIndex={-1}>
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
                  // arrows go to the newest card of whatever is listed.
                  if (
                    (down.key === "Enter" && found?.length) ||
                    down.key === "ArrowDown" ||
                    down.key === "ArrowUp"
                  ) {
                    down.preventDefault();
                    modal.current
                      ?.querySelector<HTMLElement>(
                        'li[data-index="0"] > button',
                      )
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
          </header>
          {found?.length === 0 ? (
            <p data-part="history-none" role="status">
              {words.history.none}
            </p>
          ) : (
            <Cards
              key={found ? `found:${query}` : "all"}
              ref={cards}
              phone={phone}
              app={app}
              view={view}
              words={words}
              count={found ? found.length : count}
              found={found}
              markId={marked}
              memory={found ? foundScroll : scrolled}
              scroller={scroller}
              onOpen={openSolve}
              onLaid={() => fold.current?.refit()}
            />
          )}
        </div>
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

/** The day over its cards, `26 Dec`; `long` is how it is said, `26 December`. */
function dayOf(at: number, language: "en" | "ru", month: "short" | "long") {
  const date = new Date(at);
  return plainYear(
    dateFormat(language === "en" ? "en-GB" : "ru", {
      day: "numeric",
      month,
      year:
        date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
    }),
  ).format(date);
}

/** The same solve read again (a page read twice gives new objects): nothing to redraw. */
export function sameSolve(a: Solve, b: Solve): boolean {
  if (a === b) return true;
  const keys = Object.keys(a) as (keyof Solve)[];
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.is(a[key], b[key]))
  );
}

/** One solve; drawn again only when something it shows has changed. */
const Card = memo(
  function Card({
    solve,
    index,
    column,
    top,
    tone,
    record,
    shown,
    stop,
    count,
    precision,
    words,
    onOpen,
    onWalk,
    onStop,
  }: {
    solve: Solve;
    index: number;
    column: number;
    top: number;
    /** Its place on the session's scale (screens/solve-card.ts). */
    tone: number;
    record: boolean;
    shown: boolean;
    /** The one card Tab stops at. */
    stop: boolean;
    count: number;
    precision: AppView["settings"]["precision"];
    words: Text;
    onOpen(id: string, card: HTMLElement): void;
    onWalk(key: KeyboardEvent<HTMLElement>): void;
    onStop(id: string): void;
  }) {
    const { main } = cardText(solve, precision);
    const mark = solve.mark ? words.mark.names[solve.mark] : null;
    const summary = [
      spokenResult(solve, precision),
      record ? words.best : null,
      dayOf(solve.startedAt, words.language, "long"),
      mark,
      solve.comment,
    ]
      .filter(Boolean)
      .join(", ");
    return (
      <li
        data-card=""
        data-solve-id={solve.id}
        data-index={index}
        data-penalty={penaltyOf(solve)}
        data-plus2={solve.plus2}
        data-tone={tone}
        data-record={record || undefined}
        data-shown={shown || undefined}
        aria-posinset={index + 1}
        aria-setsize={count}
        style={
          {
            ...toneGround(tone),
            "--column": column,
            "--ems": emsOf(main),
            top,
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
          <CardText solve={solve} precision={precision} surface="history" />
          {(solve.comment || mark) && (
            <span data-part="card-comment">{words.commentPrefix.trim()}</span>
          )}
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

interface CardsHandle {
  /** Sets the list where it was left, and builds the cards in view there. */
  lay(): void;
}

function Cards({
  ref,
  phone,
  app,
  view,
  words,
  count,
  found,
  markId,
  memory,
  scroller,
  onOpen,
  onLaid,
}: {
  ref: Ref<CardsHandle>;
  phone: boolean;
  app: AppState;
  view: AppView;
  words: Text;
  count: number;
  /** The matches of a query, newest first; `null` lists the whole session. */
  found: readonly SolveRow[] | null;
  markId: string | undefined;
  /** Where the list was scrolled, kept while a solve is open. */
  memory: { current: Place | null };
  scroller: { readonly current: HTMLDivElement | null };
  onOpen(id: string, card: HTMLElement): void;
  /** The cards were set again, in more or fewer columns. */
  onLaid(): void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const scale = Math.max(
    1,
    useSyncExternalStore(followScale, currentTextScale, () => 1),
  );
  // Until it is measured: a phone's own three, or as many as its width takes.
  const [columns, setColumns] = useState(() =>
    columnsFor(typeof innerWidth === "number" ? innerWidth - 32 : 358),
  );
  const height = Math.ceil(CARD_HEIGHT * scale * (phone ? 1 : textZoom()));
  // The matches stand in one run: a date over each of a few scattered solves says more than
  // they do.
  const plan: CardPlan = useMemo(
    () =>
      planCards({
        count,
        days: found ? [] : app.days(view),
        columns,
        pitch: height + CARD_GAP,
        label: Math.ceil(DATE_HEIGHT * scale),
      }),
    [app, view, count, found, columns, height, scale],
  );
  const set = `${columns}:${height}`;
  const searched = found !== null;
  // Index 0 is the newest solve.
  const [range, setRange] = useState({ first: 0, last: FIRST });
  const [paged, setPaged] = useState<{
    first: number;
    rows: readonly SolveRow[];
  }>({ first: 0, rows: [] });
  const precision = view.settings.precision;
  const pace = paceOf(view.rows, precision);

  const measure = useCallback(() => {
    const element = scroller.current;
    const lines = list.current;
    // Not shown yet, it has no room to count cards in: the newest, built first, stay.
    if (!element || !lines || lines.clientWidth === 0) return;
    setColumns(columnsFor(lines.clientWidth));
    const row = height + CARD_GAP;
    const run = row * RUN;
    const top = element.scrollTop - lines.offsetTop;
    const from = Math.floor((top - OVERSCAN * row) / run) * run;
    const to =
      Math.ceil((top + element.clientHeight + OVERSCAN * row) / run) * run;
    const next = plan.between(Math.max(0, from), Math.max(0, to));
    setRange((was) =>
      was.first === next.first && was.last === next.last ? was : next,
    );
  }, [scroller, plan, height]);

  // The newest are held already; older ones are read a page at a time.
  const held = found ?? view.rows;
  useEffect(() => {
    const last = Math.min(count, range.last);
    if (found || last <= view.rows.length) return;
    let stale = false;
    void app.page(view, range.first, last).then((rows) => {
      if (!stale && rows) setPaged({ first: range.first, rows });
    });
    return () => {
      stale = true;
    };
  }, [app, view, range, count, found]);

  // Opened on the newest card; back from a solve, or from a search, where it was left.
  const placed = useRef("");
  const keep = useCallback(() => {
    const element = scroller.current;
    if (
      !element ||
      !list.current ||
      !placed.current ||
      element.clientHeight === 0
    )
      return;
    // As it is put back: the first card clear of the field over it.
    const top = element.scrollTop;
    memory.current = {
      top,
      index: plan.between(top, plan.height).first,
      set,
    };
  }, [memory, plan, scroller, set]);
  const laid = useRef(onLaid);
  laid.current = onLaid;
  const lay = useCallback(() => {
    const element = scroller.current;
    const width = list.current?.clientWidth;
    if (!element || !width) return;
    // Built for another width, it is set again first: put in place now, it would keep a
    // place of columns it does not have.
    if (columnsFor(width) !== columns) {
      measure();
      return;
    }
    if (placed.current !== set) {
      placed.current = set;
      const at = memory.current;
      if (at)
        element.scrollTop =
          at.set === set || at.index === 0 ? at.top : plan.spot(at.index).top;
      else if (searched) element.scrollTop = 0;
      laid.current();
    }
    measure();
  }, [columns, measure, memory, plan, scroller, searched, set]);
  useImperativeHandle(ref, () => ({ lay }), [lay]);
  useLayoutEffect(lay, [lay]);
  // Another list takes its place (a query): where it stands is kept, even when its last
  // scroll was not told of yet.
  const kept = useRef(keep);
  kept.current = keep;
  useLayoutEffect(
    () => () => {
      if (!searched) kept.current();
    },
    [searched],
  );

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const onScroll = () => {
      keep();
      measure();
    };
    onScroll();
    element.addEventListener("scroll", onScroll, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      element.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, [measure, keep, scroller]);

  const built: { solve: Solve; index: number }[] = [];
  for (let index = range.first; index < Math.min(count, range.last); index++) {
    const row = held[index] ?? paged.rows[index - paged.first];
    if (row) built.push({ solve: row.solve, index });
  }
  // One stop of Tab for the whole list: the card last walked to, else the one marked. Once
  // both are scrolled away it is a card in the middle of what is drawn, so Tab goes to what
  // is looked at; at the newest end it is the newest.
  const [stop, setStop] = useState<string | null>(null);
  const near = built[range.first === 0 ? 0 : built.length >> 1];
  const stopId = (
    built.find(({ solve }) => solve.id === stop) ??
    built.find(({ solve }) => solve.id === markId) ??
    near
  )?.solve.id;
  // The arrows walk the cards: along a row, and from row to row in one column.
  const planned = useRef(plan);
  planned.current = plan;
  const walk = useCallback((key: KeyboardEvent<HTMLElement>) => {
    const from = Number(
      (key.target as Element).closest<HTMLElement>("li[data-index]")?.dataset
        .index,
    );
    const to =
      key.key === "ArrowRight"
        ? from + 1
        : key.key === "ArrowLeft"
          ? from - 1
          : key.key === "ArrowDown"
            ? planned.current.beside(from, 1)
            : key.key === "ArrowUp"
              ? planned.current.beside(from, -1)
              : Number.NaN;
    if (Number.isNaN(to)) return;
    key.preventDefault();
    const next = list.current?.querySelector<HTMLElement>(
      `li[data-index="${to}"] > button`,
    );
    next?.focus({ preventScroll: true });
    next?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <ol
      ref={list}
      data-part="history-lines"
      aria-label={words.solveHistory}
      style={
        {
          height: plan.height,
          "--columns": columns,
          "--card-height": `${height}px`,
        } as CSSProperties
      }
    >
      {plan.days
        .filter(
          ({ first, count: cards }) =>
            first < range.last && first + cards > range.first,
        )
        .map(({ first, at, top }) => (
          <li
            key={`day:${first}`}
            data-part="history-day"
            aria-hidden="true"
            style={{ top }}
          >
            {dayOf(at, words.language, "short")}
          </li>
        ))}
      {built.map(({ solve, index }) => {
        const { column, top } = plan.spot(index);
        return (
          <Card
            key={solve.id}
            solve={solve}
            index={index}
            column={column}
            top={top}
            tone={toneOf(solve, pace, precision)}
            record={isSessionBest(solve, view)}
            shown={solve.id === markId}
            stop={solve.id === stopId}
            count={count}
            precision={precision}
            words={words}
            onOpen={onOpen}
            onWalk={walk}
            onStop={setStop}
          />
        );
      })}
    </ol>
  );
}
