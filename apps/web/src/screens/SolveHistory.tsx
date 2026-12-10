import { penaltyOf } from "@cubehaus/core";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { AppState, AppView, SolveRow } from "../app-state";
import type { Text } from "../text";
import { formatFileResult, solveTip, spokenResult } from "./file-result";
import { SolveWindow } from "./SolveWindow";
import "../design/history.css";
import { dateFormat } from "../intl";

/** One line of the list, in px: a finger's target (design/history.css). */
const ROW = 44;
/** Lines built beyond the ones in view, either side. */
const OVERSCAN = 12;

/**
 * A phone's whole session (DESIGN.md section 8, *The whole session on a phone*): a sheet
 * from the session name's menu, the solves as lines, oldest at the top and the newest at
 * the foot as in the strip, only the lines in view built; a tap opens that line's solve in
 * the solve window (screens/SolveWindow.tsx), over the list, which stays where it was.
 */
export function SolveHistory({
  app,
  view,
  words,
  onClose,
  onRepeat,
}: {
  app: AppState;
  view: AppView;
  words: Text;
  onClose(): void;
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

  useEffect(() => {
    const dialog = modal.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  // Away from the sheet, the timer is on now again.
  const close = useCallback(() => {
    void app.live();
    onClose();
  }, [app, onClose]);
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
      data-no-timer
      aria-labelledby={heading}
      onCancel={(event) => {
        // The window over the list takes its own Escape.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      }}
    >
      <header data-part="history-head">
        <button
          type="button"
          data-action="dialog-close"
          data-look="back"
          onClick={close}
        >
          {words.backToTimer}
        </button>
        <h1 id={heading}>{view.current?.name ?? words.solveHistory}</h1>
      </header>
      <Lines
        app={app}
        view={view}
        words={words}
        count={count}
        markId={marked}
        memory={scrolled}
        onOpen={openSolve}
      />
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
            const line = open;
            setOpen(null);
            // Solve again: the sheet closes too, and the timer keeps that scramble.
            if (repeating.current) return;
            if (id) setMarked(id);
            void app.live();
            if (line.isConnected) line.focus({ preventScroll: true });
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

/** The day a solve was done, for the first line of each day: `26 Nov`, `3 Mar 2025`. */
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
  markId,
  memory,
  onOpen,
}: {
  app: AppState;
  view: AppView;
  words: Text;
  count: number;
  markId: string | undefined;
  /** Where the list was scrolled, kept while a solve is open. */
  memory: { current: number | null };
  onOpen(id: string, line: HTMLElement): void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  // Index 0 is the newest solve; the list draws the oldest at the top.
  const [range, setRange] = useState({ first: 0, last: 40 });
  const [loaded, setLoaded] = useState<{
    first: number;
    rows: readonly SolveRow[];
  }>({ first: 0, rows: view.rows.slice(0, 41) });
  const precision = view.settings.precision;

  const measure = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    const top = Math.floor(element.scrollTop / ROW);
    const bottom = Math.ceil((element.scrollTop + element.clientHeight) / ROW);
    // Positions from the top are counted oldest first: index = count − 1 − position.
    const first = Math.max(0, count - bottom - OVERSCAN);
    const last = Math.min(count, count - top + OVERSCAN);
    setRange((was) =>
      was.first === first && was.last === last ? was : { first, last },
    );
  }, [count]);

  // One line more than shown, the older neighbour of the oldest: a day starts where it
  // differs.
  useEffect(() => {
    let stale = false;
    const last = Math.min(count, range.last + 1);
    void app.page(view, range.first, last).then((rows) => {
      if (!stale && rows) setLoaded({ first: range.first, rows });
    });
    return () => {
      stale = true;
    };
  }, [app, view, range, count]);

  // Opened on the line the strip was tapped on (else the newest), a little above the foot;
  // back from a solve, where the list was left. Placed once the sheet has its height.
  const placed = useRef(false);
  const startNo = view.rows.find(({ solve }) => solve.id === markId)?.no;
  const place = useCallback(() => {
    const element = scroller.current;
    if (!element || placed.current || element.clientHeight === 0) return;
    placed.current = true;
    const position = (startNo ?? count) - 1;
    element.scrollTop =
      memory.current ??
      Math.max(0, (position + 1) * ROW - element.clientHeight + ROW * 2);
  }, [count, memory, startNo]);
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
        if (placed.current) memory.current = scroll.currentTarget.scrollTop;
        measure();
      }}
      tabIndex={-1}
    >
      <ol
        data-part="history-lines"
        aria-label={words.solveHistory}
        style={{ height: count * ROW }}
      >
        {lines.map(({ row: { solve, no }, index }) => {
          const older = rows[index - loaded.first + 1];
          const startsDay =
            !older || dayKey(older.solve.startedAt) !== dayKey(solve.startedAt);
          return (
            <li
              key={solve.id}
              data-solve-id={solve.id}
              data-penalty={penaltyOf(solve)}
              data-plus2={solve.plus2}
              data-shown={solve.id === markId || undefined}
              aria-posinset={no}
              aria-setsize={count}
              style={{ top: (count - 1 - index) * ROW }}
            >
              <button
                type="button"
                data-action="history-show"
                aria-label={spokenResult(solve, precision)}
                title={solveTip(solve, words, precision)}
                aria-haspopup="dialog"
                onClick={(click) => onOpen(solve.id, click.currentTarget)}
              >
                <span data-part="history-no">{no}</span>
                <span data-part="history-time">
                  {formatFileResult(solve, precision)}
                </span>
                <span data-part="history-comment">
                  {solve.comment !== null &&
                    `${words.commentPrefix}${solve.comment}`}
                </span>
                {startsDay && (
                  <span data-part="history-day">
                    {dayOf(solve.startedAt, words.language)}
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
