import {
  eventInfo,
  hasTimePenalty,
  penaltyOf,
  type Solve,
} from "@cubehaus/core";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { AppState, AppView, SolveRow } from "../app-state";
import { Drawing, useDrawing } from "../scramble/Picture.tsx";
import { pictureSupport } from "../scramble/picture";
import type { Text } from "../text";
import { formatFileResult, solveTip, spokenResult } from "./file-result";
import { Moves, noteOf, SplitLine, solveDate } from "./Timer";
import "../design/history.css";

/** One line of the list, in px: a finger's target (design/history.css). */
const ROW = 44;
/** Lines built beyond the ones in view, either side. */
const OVERSCAN = 12;

/**
 * A phone's whole session (DESIGN.md section 8, *The whole session on a phone*): a sheet
 * from the file's strip, the solves as numbered lines, oldest at the top and the newest at
 * the foot as in the strip, only the lines in view built; a tap puts that line's solve on
 * show, the same solve on show a click in the desktop's file makes, and opens it in place
 * with its scramble, picture, splits, comment and its actions as words a finger presses.
 */
export function SolveHistory({
  app,
  view,
  words,
  startId,
  onClose,
  onRepeat,
}: {
  app: AppState;
  view: AppView;
  words: Text;
  /** The line the strip was tapped on: it stands in view, marked. */
  startId: string | undefined;
  onClose(): void;
  /** Solve again: the timer takes the solve on show's scramble (App.tsx). */
  onRepeat(): void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [openId, setOpenId] = useState<string | null>(null);
  // The line last opened stays marked in the list, where the list was left.
  const [marked, setMarked] = useState<string>();
  const scrolled = useRef<number | null>(null);
  const precision = view.settings.precision;
  const count = view.stats.count;
  const shown = view.shown;
  // The solve opened: the one on show, or the newest, which the timer shows with nothing
  // on show (the app keeps no shown solve for it).
  const newest = view.rows[0];
  const opened =
    openId === null
      ? null
      : shown?.solve.id === openId
        ? { solve: shown.solve, no: shown.no }
        : !shown && newest?.solve.id === openId
          ? { solve: newest.solve, no: newest.no }
          : null;
  const solve = opened?.solve ?? null;

  useEffect(() => {
    const dialog = modal.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  // Away from a solve (back to the list, or the sheet gone), the timer is on now again.
  const close = useCallback(() => {
    void app.live();
    onClose();
  }, [app, onClose]);
  const back = useCallback(() => {
    setOpenId(null);
  }, []);
  const openSolve = useCallback(
    (id: string) => {
      setOpenId(id);
      setMarked(id);
      void app.showSolve(id);
    },
    [app],
  );
  // A deleted solve gives way to its neighbour on show: the list stands again, with
  // the solve's Undo at its foot.
  const wasShown = useRef<string | undefined>(undefined);
  useEffect(() => {
    const now = shown?.solve.id ?? newest?.solve.id;
    if (openId !== null && wasShown.current === openId && now !== openId)
      setOpenId(null);
    wasShown.current = now;
  }, [openId, shown, newest]);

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
      data-view={solve ? "solve" : "list"}
      aria-labelledby={heading}
      // Esc steps back from a solve to the list; a pull on the sheet closes it whole.
      onKeyDown={(key) => {
        if (key.key !== "Escape" || !solve) return;
        key.preventDefault();
        key.stopPropagation();
        back();
      }}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header data-part="history-head">
        {solve ? (
          <button type="button" data-action="history-back" onClick={back}>
            {words.history.back}
          </button>
        ) : (
          <button type="button" data-action="dialog-close" onClick={close}>
            {words.backToTimer}
          </button>
        )}
        <h1 id={heading}>{view.current?.name ?? words.solveHistory}</h1>
      </header>
      {opened ? (
        <SolveDetail
          key={opened.solve.id}
          app={app}
          solve={opened.solve}
          no={opened.no}
          words={words}
          precision={precision}
          onRepeat={onRepeat}
        />
      ) : (
        <Lines
          app={app}
          view={view}
          words={words}
          count={count}
          markId={marked ?? startId}
          memory={scrolled}
          onOpen={openSolve}
        />
      )}
      {undoing && !solve && (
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
    </dialog>
  );
}

/** The day a solve was done, for the first line of each day: `26 Nov`, `3 Mar 2025`. */
function dayOf(at: number, language: "en" | "ru") {
  const date = new Date(at);
  return new Intl.DateTimeFormat(language === "en" ? "en-GB" : "ru", {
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
  onOpen(id: string): void;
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
                onClick={() => onOpen(solve.id)}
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

function SolveDetail({
  app,
  solve,
  no,
  words,
  precision,
  onRepeat,
}: {
  app: AppState;
  solve: Solve;
  no: number;
  words: Text;
  precision: 2 | 3;
  onRepeat(): void;
}) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState<"scramble" | "failed" | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const note = noteOf(solve, precision);
  const timed = eventInfo(solve.event).kind === "time";
  const picture =
    solve.scramble !== "" && pictureSupport(solve.event) === "flat";
  const labels = words.history;

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  const keep = (value: string) => {
    setEditing(false);
    const next = value.trim();
    if (next !== (solve.comment ?? "")) void app.setComment(solve, next);
  };

  return (
    <section data-part="history-solve" data-penalty={penaltyOf(solve)}>
      <output
        data-part="history-result"
        aria-label={spokenResult(solve, precision)}
      >
        {formatFileResult(solve, precision)}
      </output>
      {note && (
        <p data-part="time-note" data-kind={note.kind}>
          {note.text}
        </p>
      )}
      <p data-part="history-meta">
        {words.solveNo(no)} · {solveDate(solve.startedAt, words.language)}
      </p>
      {editing ? (
        <form
          data-part="history-comment-form"
          onSubmit={(submit) => {
            submit.preventDefault();
            keep(field.current?.value ?? "");
          }}
        >
          <input
            ref={field}
            data-part="history-comment-input"
            aria-label={words.comment}
            placeholder={words.comment}
            defaultValue={solve.comment ?? ""}
            autoComplete="off"
            autoCapitalize="sentences"
            enterKeyHint="done"
            maxLength={500}
            // biome-ignore lint/a11y/noAutofocus: opened by its own button; the keys follow.
            autoFocus
            onBlur={(blur) => keep(blur.currentTarget.value)}
            onKeyDown={(key) => {
              if (key.key !== "Escape") return;
              key.preventDefault();
              key.stopPropagation();
              setEditing(false);
            }}
          />
        </form>
      ) : (
        solve.comment !== null && (
          <p data-part="history-comment-text">
            {words.commentPrefix}
            {solve.comment}
          </p>
        )
      )}
      {solve.splits && solve.splits.length > 0 && (
        <SplitLine
          parts={solve.splits}
          current={undefined}
          precision={precision}
        />
      )}
      {solve.scramble !== "" && (
        <p data-part="history-scramble" data-event={solve.event}>
          <span data-heard>{solve.scramble}</span>
          <span aria-hidden="true">
            <Moves line={solve.scramble} event={solve.event} upto={null} />
          </span>
        </p>
      )}
      {picture && <SolvePicture solve={solve} />}
      <div data-part="history-actions">
        {hasTimePenalty(solve.event) && (
          <button
            type="button"
            data-action="penalty-plus2"
            aria-pressed={solve.plus2 > 0}
            onClick={() => void app.penalty(solve, "plus2")}
          >
            {words.penaltyPlus2}
          </button>
        )}
        <button
          type="button"
          data-action="penalty-dnf"
          aria-pressed={solve.dnf}
          onClick={() => void app.penalty(solve, "dnf")}
        >
          {words.penaltyDnf}
        </button>
        <button
          type="button"
          data-action="solve-delete"
          onClick={() => void app.deleteSolve(solve)}
        >
          {words.deleteSolve}
        </button>
        <button
          type="button"
          data-action="comment-edit"
          aria-expanded={editing}
          onPointerDown={(down) => {
            // The field keeps the text when the finger leaves it for this word.
            if (editing) down.preventDefault();
          }}
          onClick={() => {
            if (editing) keep(field.current?.value ?? "");
            else setEditing(true);
          }}
        >
          {words.comment}
        </button>
        {solve.scramble !== "" && (
          <button
            type="button"
            data-action="scramble-copy"
            onClick={() => {
              navigator.clipboard.writeText(solve.scramble).then(
                () => setCopied("scramble"),
                () => setCopied("failed"),
              );
            }}
          >
            {copied === "scramble"
              ? labels.copied
              : copied === "failed"
                ? labels.copyFailed
                : labels.copyScramble}
          </button>
        )}
        {timed && solve.repeatOf === undefined && (
          <button type="button" data-action="solve-repeat" onClick={onRepeat}>
            {words.repeat.action}
          </button>
        )}
      </div>
      <p data-heard role="status">
        {copied === "scramble" ? words.scrambleCopied : ""}
      </p>
    </section>
  );
}

function SolvePicture({ solve }: { solve: Solve }) {
  const drawing = useDrawing(solve.event, solve.scramble);
  if (!drawing) return <div data-part="history-picture" />;
  return (
    <div data-part="history-picture" data-event={solve.event}>
      <Drawing drawing={drawing} scramble={solve.scramble} />
    </div>
  );
}
