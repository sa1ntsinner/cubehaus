import { eventInfo, penaltyOf, resultValue, type Solve } from "@cubehaus/core";
import { parseStat, type StatId } from "@cubehaus/stats";
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AppState, AppView } from "../app-state";
import {
  copyStatWindow,
  describeStatWindow,
  formatStatWindow,
} from "../average-copy";
import { heatOf } from "../heat";
import { focusControl } from "../input/focus-intent";
import { actionKey } from "../keys/keymap";
import { windowOf } from "../list/window";
import type { Text } from "../text";
import { AverageLine, isFull } from "./AverageLine";
import { formatFileResult } from "./file-result";
import { PossibleFacts } from "./PossibleFacts";
import { useTarget } from "./ProgressTarget";
import { SegmentedRow } from "./Segmented";
import { HandIcon, ShareButton } from "./ShareButton";
import { SolveWindow } from "./SolveWindow";
import { solveDate } from "./Timer";
import { coarse, useWindowShell } from "./window-shell";
import "../design/solve-window.css";
import "../design/average-window.css";
import { bareYear, dateFormat } from "../intl";
import { Back } from "./Back";

/** One line of the list, in px: a pointer's line, and a finger's target. */
const ROW = { fine: 36, coarse: 44 };
/** Lines built beyond the ones in view, either side. */
const OVERSCAN = 8;
/** Up to this many solves the list is the whole picture; past it the facts help. */
const FACTS_FROM = 13;
/** The strip draws one bar a solve: past this many a bar is thinner than a pixel. */
const STRIP_UP_TO = 200;

export type AverageRequest = {
  name: StatId;
  /** The session's best average of that length; else the one ending at `solve`. */
  best: boolean;
  solve: Solve;
  /** Its solves, oldest first, and the number of the last one (app.averageWindow). */
  solves: readonly Solve[];
  endNo: number;
  /**
   * A best of Progress's scope (screens/Progress.tsx): these solves, which may be of
   * several sessions, are the average; they are read again as they are, by id, and
   * there is no other average to switch to.
   */
  fixed?: boolean;
  /** Only the latest mo3 can offer a target for its next solve. */
  next?: boolean;
};

/** The days of an average that took more than one: `3–5 Jan 2025`, `28 Dec – 2 Jan`. */
export function daysOf(from: number, to: number, language: "en" | "ru") {
  const thisYear = new Date().getFullYear();
  const plain =
    new Date(from).getFullYear() === thisYear &&
    new Date(to).getFullYear() === thisYear;
  return bareYear(
    dateFormat(language === "en" ? "en-GB" : "ru", {
      day: "numeric",
      month: "short",
      year: plain ? undefined : "numeric",
    }).formatRange(new Date(from), new Date(to)),
  );
}

/**
 * One average, opened (DESIGN.md section 8, *The average window*): the solve window's
 * sibling, in the same shell. The value large, which solves it spans and when, then the
 * solves themselves in order, the dropped ones in brackets; a line opens that solve in
 * the solve window, and closing it comes back here, where the list was left.
 */
export function AverageWindow({
  request,
  app,
  view,
  words,
  opener,
  onBack,
  inPlace = false,
  onLeave,
  onClose,
  onRepeat,
}: {
  request: AverageRequest;
  app: AppState;
  view: AppView;
  words: Text;
  /** What was pressed to open it: the window grows from there. */
  opener: HTMLElement | null;
  /** Opened from a solve's window: that window opens again in this one's place. */
  onBack?: (() => void) | undefined;
  /** It stands in that window's place, which is not on the page meanwhile. */
  inPlace?: boolean;
  onLeave?: (() => void) | undefined;
  /** `again`: Escape was pressed once more while the window went. */
  onClose(again: boolean): void;
  /** Solve again, from a solve opened here: the timer takes its scramble (App.tsx). */
  onRepeat?: (() => void) | undefined;
}) {
  const { precision, language } = view.settings;
  const keymap = view.keymap;
  const labels = words.averageWindow;
  const stat = useMemo(() => parseStat(request.name), [request.name]);
  const [data, setData] = useState({
    solves: request.solves,
    endNo: request.endNo,
  });
  // The window shows this average or the session's best of its length; the head switches
  // between the two when they differ.
  const [best, setBest] = useState(request.best);
  const [other, setOther] = useState<number | null>(null);
  const detail = useMemo(
    () => (stat ? describeStatWindow(data.solves, stat, precision) : null),
    [data.solves, stat, precision],
  );
  const nextMean =
    request.next &&
    !best &&
    stat?.kind === "mo" &&
    stat.n === 3 &&
    eventInfo(request.solve.event).kind === "time";
  const [target] = useTarget(
    nextMean ? request.solve.event : undefined,
    view.dbState?.kind === "persistent" || view.dbState?.kind === "memory"
      ? view.dbState.store.settings
      : undefined,
  );
  const count = data.solves.length;
  const firstNo = data.endNo - count + 1;
  // Up to twelve solves each line is the whole solve; past that the compact list.
  const full = isFull(count);
  const [row] = useState(() => (coarse() ? ROW.coarse : ROW.fine));

  const { leave, shell } = useWindowShell({
    opener,
    home: () => (opener?.isConnected ? opener : null),
    back: onBack,
    onLeave,
    onClose,
  });

  // The solve open in its window, over this one: its line, what the timer showed, and
  // the session it showed when the solve is another session's (visited meanwhile).
  const [open, setOpen] = useState<{
    line: HTMLElement;
    before: string | undefined;
    session: string | undefined;
  } | null>(null);
  // Out of sight while a solve is open over it; back as that window starts to go.
  const [under, setUnder] = useState(false);
  const repeating = useRef(false);
  const fallback = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ first: 0, last: 24 });
  /** The line the arrows stand on; none until one is pressed. */
  const [cursor, setCursor] = useState<number | null>(null);
  const focusCursor = useRef(false);
  const [copy, setCopy] = useState<
    Awaited<ReturnType<typeof copyStatWindow>> | { kind: "none" }
  >({ kind: "none" });

  const measure = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    const next = windowOf(
      element.scrollTop,
      element.clientHeight,
      row,
      count,
      OVERSCAN,
    );
    setRange((was) =>
      was.first === next.first && was.last === next.last
        ? was
        : { first: next.first, last: next.last },
    );
  }, [count, row]);
  useLayoutEffect(measure, [measure]);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [measure]);

  // The solves as they are now: a penalty, a comment or a delete made in a solve's window
  // (or undone) shows here, and an average that is no more closes its window.
  const stats = view.stats;
  const read = useCallback(() => {
    const store =
      view.dbState?.kind === "persistent" || view.dbState?.kind === "memory"
        ? view.dbState.store
        : undefined;
    if (request.fixed) {
      // A solve deleted meanwhile takes the average with it: the window goes.
      if (store)
        void Promise.all(
          request.solves.map(({ id }) => store.solves.get(id)),
        ).then((solves) =>
          setData((was) => ({
            solves: solves.every(Boolean) ? (solves as Solve[]) : [],
            endNo: was.endNo,
          })),
        );
      return;
    }
    void app.averageWindow(request.solve, request.name, best).then((next) =>
      setData((was) => ({
        solves: next.solves,
        endNo: next.endNo || was.endNo,
      })),
    );
    // Where the other one ends: a switch only where there are two different averages.
    void app
      .averageWindow(request.solve, request.name, !best)
      .then((next) => setOther(next.solves.length > 0 ? next.endNo : null));
  }, [app, request, best, view.dbState]);
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      if (request.fixed) return;
      void app
        .averageWindow(request.solve, request.name, !request.best)
        .then((next) => setOther(next.solves.length > 0 ? next.endNo : null));
      return;
    }
    read();
  }, [app, request, read]);
  const switchTo = (next: boolean) => {
    if (next === best) return;
    setCursor(null);
    if (scroller.current) scroller.current.scrollTop = 0;
    setBest(next);
  };
  const seen = useRef(stats);
  useEffect(() => {
    if (seen.current === stats || open) return;
    seen.current = stats;
    read();
  }, [stats, open, read]);
  useEffect(() => {
    // Out of the effect: the window it goes back to is drawn at once (`handOff`).
    if (!detail) queueMicrotask(() => leave());
  }, [detail, leave]);

  useEffect(() => {
    if (copy.kind !== "copied") return;
    const timer = setTimeout(() => setCopy({ kind: "none" }), 1600);
    return () => clearTimeout(timer);
  }, [copy]);
  useEffect(() => {
    if (copy.kind !== "fallback") return;
    fallback.current?.focus();
    fallback.current?.select();
  }, [copy]);

  const write = async () => {
    if (!detail || !stat) return;
    const text = formatStatWindow(data.solves, stat, language, precision);
    setCopy(
      await copyStatWindow(text, (value) =>
        navigator.clipboard.writeText(value),
      ),
    );
  };

  /** A line pressed: its solve opens in the solve window, over this one. */
  const openSolve = (solve: Solve, index: number, pressed: HTMLElement) => {
    const before = view.shown?.solve.id;
    // A best of several sessions (Progress) can span them: a solve of another one opens
    // in its own session, visited for as long as its window stands, as Progress visits
    // the best's own.
    const here = view.current?.id;
    const away = here && solve.sessionId !== here ? here : undefined;
    setCursor(index);
    void (async () => {
      if (away) await app.visitSession(solve.sessionId);
      await app.showSolve(solve.id);
      // A session gone meanwhile: nothing opens.
      if (app.view.current?.id !== solve.sessionId) {
        if (away) await app.visitSession(away);
        return;
      }
      setUnder(true);
      setOpen({ line: pressed, before, session: away });
    })();
  };

  const lineOf = (id: string) =>
    scroller.current?.querySelector<HTMLElement>(
      `li[data-solve-id="${CSS.escape(id)}"] > button`,
    ) ?? null;

  /** Brings a line into the list's view and puts the arrows, and the focus, on it. */
  const walk = (to: number) => {
    const index = Math.min(count - 1, Math.max(0, to));
    const element = scroller.current;
    if (full) {
      // Every line is built, each as tall as its scramble: the line itself comes into view.
      const id = data.solves[index]?.id;
      const line = id
        ? element?.querySelector<HTMLElement>(
            `li[data-solve-id="${CSS.escape(id)}"]`,
          )
        : null;
      line?.scrollIntoView({ block: "nearest" });
    } else if (element) {
      const top = index * row;
      if (top < element.scrollTop) element.scrollTop = top;
      else if (top + row > element.scrollTop + element.clientHeight)
        element.scrollTop = top + row - element.clientHeight;
    }
    focusCursor.current = true;
    setCursor(index);
    measure();
  };
  useLayoutEffect(() => {
    if (!focusCursor.current || cursor === null) return;
    const id = data.solves[cursor]?.id;
    const line = id ? lineOf(id) : null;
    if (!line) return;
    focusCursor.current = false;
    line.focus({ preventScroll: true });
  });

  const keys = (key: ReactKeyboardEvent<HTMLDivElement>) => {
    if (key.target === fallback.current) return;
    const plain = !key.altKey && !key.metaKey && !key.ctrlKey && !key.shiftKey;
    const act = (run: () => void, held = false) => {
      key.preventDefault();
      key.stopPropagation();
      if (held || !key.repeat) run();
    };
    if (actionKey(keymap, "average.close", key)) act(() => leave());
    else if (
      actionKey(keymap, "average.copy", key) &&
      window.getSelection()?.isCollapsed !== false
    )
      act(() => void write());
    else if (!plain || copy.kind === "fallback") return;
    else if (key.key === "ArrowDown")
      act(() => walk(cursor === null ? 0 : cursor + 1), true);
    else if (key.key === "ArrowUp")
      act(() => walk(cursor === null ? count - 1 : cursor - 1), true);
    else if (key.key === "Home") act(() => walk(0));
    else if (key.key === "End") act(() => walk(count - 1));
    // Space is never the timer's here; on a line it presses the line, as Enter does.
    else if (key.key === " " && !(key.target instanceof HTMLButtonElement))
      key.preventDefault();
  };

  if (!detail || !stat) return null;
  const first = data.solves[0] as Solve;
  const last = data.solves[count - 1] as Solve;
  // From the timer the best is the session's; from Progress it is what was asked for.
  const bestName = request.fixed
    ? `${words.best} ${detail.name}`
    : words.sessionBest(detail.name);
  const title = best ? bestName : detail.name;
  const switchable = other !== null && other > 0 && other !== data.endNo;
  const dnf = !Number.isFinite(detail.value);
  const oneDay =
    new Date(first.startedAt).toDateString() ===
    new Date(last.startedAt).toDateString();
  const { facts } = detail;
  const showFacts = count >= FACTS_FROM;
  const showStrip = showFacts && count <= STRIP_UP_TO;
  // The strip's bars stand on zero, so their heights compare as the times do.
  const tallest = showStrip
    ? detail.values.reduce(
        (max, value) => (Number.isFinite(value) && value > max ? value : max),
        0,
      )
    : 0;
  // Each bar takes the colour of its time, the fastest green, the slowest coral
  // (DESIGN.md section 14g).
  const fastest = showStrip
    ? detail.values.reduce(
        (min, value) => (Number.isFinite(value) && value < min ? value : min),
        Infinity,
      )
    : 0;
  const tab = cursor ?? 0;

  return (
    <>
      <dialog
        {...shell}
        data-part="average-window"
        data-under={under ? "" : undefined}
        data-over={inPlace ? "" : undefined}
        aria-label={`${title}, ${detail.formatted}`}
      >
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the window's own keys, over its controls. */}
        <div
          ref={box}
          data-part="solve-window-box"
          data-window-box
          data-kind="average"
          tabIndex={-1}
          onKeyDown={keys}
        >
          <header data-part="solve-window-head">
            {switchable ? (
              <>
                <h1 data-heard>{title}</h1>
                {/* This average and the session's best of its length, as two words; the
                    one on show on the lighter ground (DESIGN.md section 8). */}
                <SegmentedRow
                  part="average-window-switch"
                  size="compact"
                  label={title}
                >
                  <button
                    type="button"
                    data-action="average-current"
                    data-part="plate-option"
                    data-label={detail.name}
                    data-on={!best ? "" : undefined}
                    aria-pressed={!best}
                    onClick={() => switchTo(false)}
                  >
                    {detail.name}
                  </button>
                  <button
                    type="button"
                    data-action="average-best"
                    data-part="plate-option"
                    data-label={bestName}
                    data-on={best ? "" : undefined}
                    aria-pressed={best}
                    onClick={() => switchTo(true)}
                  >
                    {bestName}
                  </button>
                </SegmentedRow>
              </>
            ) : (
              <h1 data-part="solve-window-meta">{title}</h1>
            )}
            {/* The two ways to hand it on, opposite the way out. Copy is always one press;
                Share stands beside it where there is a system sheet to open. */}
            <span data-part="average-hands">
              <button
                type="button"
                data-action="average-copy"
                data-look="icon"
                data-hand=""
                data-done={copy.kind === "copied" || undefined}
                aria-label={words.solveWindow.copy}
                title={
                  copy.kind === "copied"
                    ? words.history.copied
                    : words.solveWindow.copy
                }
                onClick={() => void write()}
              >
                <HandIcon kind={copy.kind === "copied" ? "done" : "copy"} />
              </button>
              <ShareButton
                label={words.solveWindow.share}
                look={{ "data-look": "icon" }}
                icon={<HandIcon kind="share" />}
                text={() =>
                  formatStatWindow(data.solves, stat, language, precision)
                }
              />
            </span>
            {onBack ? (
              // Opened from a solve's window: going out of it is going back to that one.
              <Back data-action="dialog-close" onClick={() => leave()}>
                {words.recon.backWord}
              </Back>
            ) : (
              <button
                type="button"
                data-action="dialog-close"
                data-look="icon"
                aria-label={words.close}
                title={words.close}
                onClick={() => leave()}
              />
            )}
          </header>
          <div data-part="average-window-body" data-full={full || undefined}>
            <div data-part="solve-window-result">
              <output
                data-part="solve-window-time"
                data-penalty={dnf ? "dnf" : "ok"}
                data-long={detail.formatted.length >= 8 || undefined}
              >
                {detail.formatted}
              </output>
              <p data-part="solve-window-facts">
                {oneDay ? (
                  <time dateTime={new Date(last.startedAt).toISOString()}>
                    {solveDate(last.startedAt, language)}
                  </time>
                ) : (
                  <span data-fact="days">
                    {daysOf(first.startedAt, last.startedAt, language)}
                  </span>
                )}
              </p>
              {showFacts && (
                <dl data-part="average-window-facts">
                  {(
                    [
                      ["best", words.best, facts.best, undefined],
                      [
                        "worst",
                        labels.worst,
                        dnf ? null : facts.worst,
                        undefined,
                      ],
                      [
                        "mean",
                        words.mean,
                        stat.kind === "ao" ? facts.mean : null,
                        undefined,
                      ],
                      ["deviation", "σ", facts.deviation, labels.deviation],
                    ] as const
                  ).map(
                    ([fact, name, value, spoken]) =>
                      value !== null && (
                        <div key={fact} data-fact={fact}>
                          <dt title={spoken}>
                            <span aria-hidden={spoken ? "true" : undefined}>
                              {name}
                            </span>
                            {spoken && <span data-heard>{spoken}</span>}
                          </dt>
                          <dd>{value}</dd>
                        </div>
                      ),
                  )}
                </dl>
              )}
              {nextMean && last.id === request.solve.id && (
                <PossibleFacts
                  values={data.solves
                    .slice(1)
                    .map((solve) => resultValue(solve, precision))}
                  stat={stat}
                  target={target}
                  precision={precision}
                  words={labels.possible}
                  part="average-window-next"
                />
              )}
              {showStrip && tallest > 0 && (
                <svg
                  data-part="average-window-strip"
                  viewBox={`0 0 ${count} 40`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  {detail.values.map((value, index) => {
                    const finite = Number.isFinite(value);
                    const height = finite
                      ? Math.max(1, (value / tallest) * 40)
                      : 40;
                    return (
                      <rect
                        key={(data.solves[index] as Solve).id}
                        data-bar={
                          finite
                            ? detail.dropped[index]
                              ? "dropped"
                              : "counted"
                            : "dnf"
                        }
                        x={index + 0.15}
                        y={40 - height}
                        width={0.7}
                        height={height}
                        style={
                          finite
                            ? {
                                fill: heatOf(
                                  tallest > fastest
                                    ? (value - fastest) / (tallest - fastest)
                                    : 0,
                                ),
                              }
                            : undefined
                        }
                      />
                    );
                  })}
                </svg>
              )}
            </div>
            {copy.kind === "fallback" ? (
              <label data-part="average-window-fallback">
                {labels.fallback}
                <textarea
                  ref={fallback}
                  data-part="average-copy-text"
                  readOnly
                  value={copy.text}
                />
              </label>
            ) : (
              <div
                ref={scroller}
                data-part="average-window-scroll"
                data-full={full || undefined}
                style={{ "--row": `${row}px` } as CSSProperties}
                onScroll={measure}
              >
                <ol
                  data-part="average-window-lines"
                  aria-label={labels.solves}
                  data-full={full || undefined}
                  style={full ? undefined : { height: count * row }}
                >
                  {(full
                    ? data.solves
                    : data.solves.slice(range.first, range.last)
                  ).map((solve, offset) => {
                    const index = full ? offset : range.first + offset;
                    const dropped = detail.dropped[index];
                    const result = formatFileResult(solve, precision);
                    const no = firstNo + index;
                    const plus = result.endsWith("+");
                    const figure = plus ? result.slice(0, -1) : result;
                    const after = `${plus ? "+" : ""}${dropped ? ")" : ""}`;
                    const head = (
                      <button
                        key={solve.id}
                        type="button"
                        data-action="average-solve"
                        aria-haspopup="dialog"
                        tabIndex={index === tab ? 0 : -1}
                        onFocus={() => setCursor(index)}
                        onClick={(click) =>
                          openSolve(solve, index, click.currentTarget)
                        }
                      >
                        {/* The name is the line as it reads, with the words the
                              figures leave out: no label to drift from the text. */}
                        {data.endNo > 0 && (
                          <span data-heard>{`${words.solveNo(no)} `}</span>
                        )}
                        {/* The bracket and the + hang outside the figure, so every
                            decimal stands under the one above it. */}
                        <span data-heard>
                          {dropped ? `(${result})` : result}
                        </span>
                        {!full && (
                          <span data-part="average-no" aria-hidden="true">
                            {data.endNo > 0 && no}
                          </span>
                        )}
                        <span data-part="average-time" aria-hidden="true">
                          <span data-part="average-figure">
                            {dropped && <span data-hang="before">(</span>}
                            {figure}
                            {after && <span data-hang="after">{after}</span>}
                          </span>
                        </span>
                        {dropped && (
                          <span data-heard>{labels.dropped[dropped]}</span>
                        )}
                        {full ? (
                          // The comment stands under the scramble (AverageLine); the
                          // button keeps it for a screen reader.
                          solve.comment !== null && (
                            <span
                              data-heard
                            >{`${words.commentPrefix}${solve.comment}`}</span>
                          )
                        ) : (
                          <span data-part="average-comment">
                            {solve.comment !== null &&
                              `${words.commentPrefix}${solve.comment}`}
                          </span>
                        )}
                      </button>
                    );
                    const attributes = {
                      "data-solve-id": solve.id,
                      "data-dropped": dropped,
                      "data-penalty": penaltyOf(solve),
                      "aria-posinset": index + 1,
                      "aria-setsize": count,
                    };
                    return full ? (
                      <AverageLine
                        key={solve.id}
                        solve={solve}
                        head={head}
                        words={words}
                        attributes={attributes}
                      />
                    ) : (
                      <li
                        key={solve.id}
                        {...attributes}
                        style={{ top: index * row }}
                      >
                        {head}
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
          </div>
          <p data-heard role="status">
            {copy.kind === "copied" ? labels.copied : ""}
          </p>
        </div>
      </dialog>
      {open && (
        <SolveWindow
          app={app}
          view={view}
          words={words}
          opener={open.line}
          veil={false}
          find={lineOf}
          onLeave={() => setUnder(false)}
          onClose={(id) => {
            const { line, before, session } = open;
            setOpen(null);
            setUnder(false);
            // Solve again: this window closes too, and the timer keeps that scramble.
            if (repeating.current) return;
            // The timer is left on what it showed before, in the session it showed.
            void (async () => {
              if (session) await app.visitSession(session);
              await (before ? app.showSolve(before) : app.live());
            })();
            read();
            // Back on the line of the solve it ended on, where the list was left.
            const back = (id ? lineOf(id) : null) ?? line;
            requestAnimationFrame(() => {
              if (back.isConnected) focusControl(back);
              else box.current?.focus({ preventScroll: true });
            });
          }}
          // A visited session is not the one open: its scramble is not timed again
          // from here.
          onRepeat={
            onRepeat && !open.session
              ? () => {
                  repeating.current = true;
                  onRepeat();
                }
              : undefined
          }
        />
      )}
    </>
  );
}
