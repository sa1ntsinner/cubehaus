import { eventInfo, penaltyOf } from "@cubehaus/core";
import {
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
import { type DetentSheet, detentSheet, nextStop } from "../feel/detent-sheet";
import type { Stop } from "../feel/detents";
import { reducedMotion } from "../feel/spring";
import { dayInFigures, findSolves, readQuery } from "../history-search";
import { focusControl } from "../input/focus-intent";
import type { Text } from "../text";
import { formatFileResult, solveTip, spokenResult } from "./file-result";
import { SolveWindow } from "./SolveWindow";
import "../design/history.css";

import {
  currentTextScale,
  followScale,
  historyRowHeight,
} from "../feel/type-size";
import { dateFormat } from "../intl";
import { Back } from "./Back";
import { historyColumns, historyValues } from "./history-columns";

/** Lines built beyond the ones in view, either side. */
const OVERSCAN = 12;

/**
 * A phone's whole session (DESIGN.md section 8, *The whole session on a phone*): a sheet
 * from the session name's menu, the solves as lines, oldest at the top and the newest at
 * the foot as in the strip, only the lines in view built; a tap opens that line's solve in
 * the solve window (screens/SolveWindow.tsx), over the list, which stays where it was.
 * One field over the list finds solves (history-search.ts): the session's solves are read
 * once, at the first letter, and each letter after filters them in memory.
 */
export function SolveHistory({
  app,
  view,
  words,
  onClose,
  onRepeat,
  detents,
}: {
  app: AppState;
  view: AppView;
  words: Text;
  onClose(): void;
  /**
   * A phone: the sheet stands at a stop and follows a finger between its stops
   * (feel/detent-sheet.ts); `grab`, a finger pulled it up from the strip and holds it.
   * Absent with a pointer, where the list is a window.
   */
  detents?: Stop | "grab" | undefined;
  /** Solve again: the timer takes the solve on show's scramble (App.tsx). */
  onRepeat(): void;
}) {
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
  const ru = words.language === "ru";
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
  // Every solve of the session, newest first, while a query asks for some; read again
  // when the solves change (a penalty, a mark or a delete made in the solve window).
  const [all, setAll] = useState<readonly SolveRow[] | null>(null);
  useEffect(() => {
    if (!searching) return;
    let stale = false;
    void app.page(view, 0, view.stats.count).then((rows) => {
      if (!stale && rows) setAll(rows);
    });
    return () => {
      stale = true;
    };
  }, [app, view, searching]);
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
    setAll(null);
    field.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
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
  // On a phone the sheet goes down its own path first; keys close it at once.
  const sheet = useRef<DetentSheet | null>(null);
  const closeLatest = useRef(close);
  closeLatest.current = close;
  const startStop = useRef(detents);
  const [expanded, setExpanded] = useState(detents === "full");
  useLayoutEffect(() => {
    const dialog = modal.current;
    const start = startStop.current;
    if (!dialog || !start) return;
    const controller = detentSheet(dialog, {
      start,
      onStop: (stop) => setExpanded(stop === "full"),
      onAway: () => closeLatest.current(),
    });
    sheet.current = controller;
    return () => {
      controller.destroy();
      sheet.current = null;
    };
  }, []);
  const leave = useCallback(
    (byPointer: boolean) => {
      if (sheet.current && byPointer && !reducedMotion())
        sheet.current.to("away");
      else close();
    },
    [close],
  );
  // The head's height, for the lines to start under it at the top stop.
  const head = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = head.current;
    const dialog = modal.current;
    if (!element || !dialog || !detents) return;
    const observer = new ResizeObserver(() =>
      dialog.style.setProperty("--head-h", `${element.offsetHeight}px`),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [detents]);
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
      data-columns={detents ? columns : undefined}
      data-detents={detents ? "" : undefined}
      data-no-timer
      aria-labelledby={heading}
      tabIndex={-1}
      onCancel={(event) => {
        // The window over the list takes its own Escape.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      }}
    >
      {detents && (
        // The timer behind, dimmed as the sheet rises; a tap on it puts the sheet away.
        <div
          data-part="history-veil"
          aria-hidden="true"
          onClick={() => leave(true)}
        />
      )}
      <div data-part="history-panel">
        <header ref={head} data-part="history-head">
          {detents && (
            // The handle on the sheet's edge, on its axis: it pulls, and a tap goes a stop
            // up (from the top, back to half).
            <button
              type="button"
              data-part="history-handle"
              aria-expanded={expanded}
              aria-label={
                expanded
                  ? ru
                    ? "Свернуть историю"
                    : "Collapse history"
                  : ru
                    ? "Развернуть историю"
                    : "Expand history"
              }
              onClick={() => {
                const controller = sheet.current;
                if (controller) controller.to(nextStop(controller.stop()));
              }}
            >
              <span />
            </button>
          )}
          <Back
            data-action="dialog-close"
            onClick={(click) => leave(click.detail > 0)}
          >
            {words.backToTimer}
          </Back>
          <h1 id={heading}>{view.current?.name ?? words.solveHistory}</h1>
          <label data-look="field" data-part="history-find">
            <svg viewBox="0 0 24 24" aria-hidden="true">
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
              // The keys come up: the sheet stands at the top, so the matches have room.
              onFocus={() => sheet.current?.to("full")}
              onChange={(change) => {
                const value = change.currentTarget.value;
                setQuery(value);
                foundScroll.current = null;
                if (readQuery(value) === null) setAll(null);
              }}
              onKeyDown={(down) => {
                // Escape empties the field first; on an empty one it closes the sheet.
                if (down.key === "Escape" && query) {
                  down.preventDefault();
                  down.stopPropagation();
                  clear();
                }
                // Enter goes to the newest match, and on a phone puts the keys away.
                if (down.key === "Enter" && found?.length) {
                  down.preventDefault();
                  modal.current
                    ?.querySelector<HTMLElement>(
                      `li[data-solve-id="${CSS.escape(found[0]?.solve.id ?? "")}"] > button`,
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
          {detents && (
            <div data-part="history-labels" aria-hidden="true">
              <span>№</span>
              <span>
                {eventInfo(event).kind === "time"
                  ? words.own.time
                  : ru
                    ? "Результат"
                    : "Result"}
              </span>
              <span>
                {columns === "clock" ? (ru ? "Начало" : "Start") : words.ao5}
              </span>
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
            foot={detents !== undefined}
            columns={columns}
          />
        )}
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
        />
      )}
    </dialog>
  );
}

/** The day a solve was done, for the first line of each day: `26 Nov`, `3 Mar 2025`.
 * Where a line is narrow, its figures instead (`dayInFigures`, design/history.css). */
function dayOf(at: number, language: "en" | "ru") {
  const date = new Date(at);
  return dateFormat(language === "en" ? "en-GB" : "ru", {
    day: "numeric",
    month: "short",
    year:
      date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  }).format(date);
}

const dayKey = (at: number) => new Date(at).toDateString();

function Lines({
  app,
  view,
  words,
  count,
  found,
  markId,
  memory,
  onOpen,
  foot = false,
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
  /** A phone's sheet: it opens on the newest line, at the foot by the thumb. */
  foot?: boolean;
  columns: ReturnType<typeof historyColumns>;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const scale = useSyncExternalStore(followScale, currentTextScale, () => 1);
  const rowHeight = historyRowHeight(scale);
  // Index 0 is the newest solve; the list draws the oldest at the top.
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
    if (!element) return;
    const top = Math.floor(element.scrollTop / rowHeight);
    const bottom = Math.ceil(
      (element.scrollTop + element.clientHeight) / rowHeight,
    );
    // Positions from the top are counted oldest first: index = count − 1 − position.
    const first = Math.max(0, count - bottom - OVERSCAN);
    const last = Math.min(count, count - top + OVERSCAN);
    setRange((was) =>
      was.first === first && was.last === last ? was : { first, last },
    );
  }, [count, rowHeight]);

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

  // Opened on the line the strip was tapped on (else the newest), a little above the foot;
  // back from a solve, where the list was left. Placed once the sheet has its height. The
  // matches of a query open on the newest, at the foot.
  const placed = useRef(0);
  const startNo = found
    ? undefined
    : view.rows.find(({ solve }) => solve.id === markId)?.no;
  const place = useCallback(() => {
    const element = scroller.current;
    if (!element || placed.current === rowHeight || element.clientHeight === 0)
      return;
    placed.current = rowHeight;
    const position = (startNo ?? count) - 1;
    element.scrollTop =
      memory.current !== null
        ? memory.current * rowHeight
        : foot
          ? element.scrollHeight
          : Math.max(
              0,
              (position + 1) * rowHeight - element.clientHeight + rowHeight * 2,
            );
    memory.current = element.scrollTop / rowHeight;
  }, [count, memory, startNo, foot, rowHeight]);
  useLayoutEffect(() => {
    place();
    measure();
  }, [place, measure]);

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
        style={{ height: count * rowHeight }}
      >
        {lines.map(({ row: { solve, no, ao5, ao12 }, index }) => {
          const older = rows[index - loaded.first + 1];
          const startsDay =
            !older || dayKey(older.solve.startedAt) !== dayKey(solve.startedAt);
          const stats = foot
            ? historyValues(columns, ao5, ao12, precision)
            : [];
          const result = formatFileResult(solve, precision);
          const mark = solve.mark ? words.mark.names[solve.mark] : null;
          const clock =
            foot && columns === "clock"
              ? dateFormat(words.locale, {
                  hour: "2-digit",
                  minute: "2-digit",
                  hourCycle: "h23",
                }).format(solve.startedAt)
              : null;
          const summary = foot
            ? [
                no,
                spokenResult(solve, precision),
                clock,
                ...stats.map((value, i) =>
                  value === "—"
                    ? null
                    : `${i ? words.ao12 : words.ao5} ${value}`,
                ),
                mark,
                solve.comment,
              ]
                .filter(Boolean)
                .join(", ")
            : [
                no,
                spokenResult(solve, precision),
                dayOf(solve.startedAt, words.language),
                mark,
                solve.comment,
              ]
                .filter(Boolean)
                .join(", ");
          const note = [mark, solve.comment?.trim()]
            .filter(Boolean)
            .join(" · ");
          return (
            <li
              key={solve.id}
              data-solve-id={solve.id}
              data-penalty={penaltyOf(solve)}
              data-plus2={solve.plus2}
              data-shown={solve.id === markId || undefined}
              aria-posinset={found ? count - index : no}
              aria-setsize={count}
              style={{
                height: rowHeight,
                top: (count - 1 - index) * rowHeight,
              }}
            >
              <button
                type="button"
                data-action="history-show"
                aria-label={summary}
                data-detail={foot && (note || startsDay) ? true : undefined}
                data-date={(foot && startsDay) || undefined}
                data-long={
                  result.length > 7 ||
                  stats.some((v) => v.length > 7) ||
                  undefined
                }
                title={solveTip(solve, words, precision)}
                aria-haspopup="dialog"
                onClick={(click) => onOpen(solve.id, click.currentTarget)}
              >
                <span data-part="history-no">{no}</span>
                <span data-part="history-time">{result}</span>
                {foot && (
                  <span data-part="history-ao5">{clock ?? stats[0]}</span>
                )}
                {foot && columns === "both" && (
                  <span data-part="history-ao12">{stats[1]}</span>
                )}
                {foot ? (
                  note && <span data-part="history-comment">{note}</span>
                ) : (
                  <span data-part="history-comment">
                    {solve.comment !== null &&
                      words.commentPrefix + solve.comment}
                  </span>
                )}
                {/* Two forms of the day, one shown by the line's width; the other is
                    display: none, so neither a screen reader nor a copy meets it. */}
                {startsDay && (
                  <span data-part="history-day">
                    <span data-form="long">
                      {dayOf(solve.startedAt, words.language)}
                    </span>
                    <span data-form="short">
                      {dayInFigures(solve.startedAt)}
                    </span>
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
