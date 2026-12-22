import {
  eventInfo,
  formatAverage,
  formatTime,
  hasTimePenalty,
  marksFor,
  type Penalty,
  penaltyOf,
  SOLVE_MARKS,
  type Solve,
  toggleMark,
} from "@cubehaus/core";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { advisable, SolveAdvice } from "../advice/SolveAdvice";
import type { AppState, AppView } from "../app-state";
import { formatSolveLine } from "../average-copy";
import { reducedMotion, SPRINGS, springCurve } from "../feel/spring";
import { useScrub } from "../input/use-scrub";
import { actionKey } from "../keys/keymap";
import { reconSize } from "../recon";
import { Drawing, useDrawing } from "../scramble/Picture.tsx";
import { movesUpTo, pictureSupport } from "../scramble/picture";
import type { Text } from "../text";
import { type Exercise, type NamedCase, practiceOf } from "../weak/spots";
import { formatFileResult, spokenResult } from "./file-result";
import { markTip } from "./MarkRow";
import { PopMenu } from "./PopMenu";
import { ReconEditor, ReconSummary } from "./Reconstruction";
import { Segmented } from "./Segmented";
import { ShareButton } from "./ShareButton";
import { Moves, noteOf, SplitLine, solveDate } from "./Timer";
import { isSheet, useWindowShell } from "./window-shell";
import "../design/solve-window.css";

/** A sideways swipe this long, or this fast (px per ms), steps to the next solve. */
const STEP_PX = 64;
const STEP_SPEED = 0.45;

/** The line of a solve in the file behind the window, when it is drawn there. */
function lineOf(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `main [data-part="solves"] > li[data-solve-id="${CSS.escape(id)}"]`,
  );
}

/** Where the window's scrolling parts stood: its body, and the whole box where it scrolls
 * as one (a short screen). */
export type WindowScroll = { body: number; box: number };

/** What the window needs for a mark's exercise: the F2L cases in Mine by slot, the case
 * the person named for a solve (`Which case?`), and what opens the exercise. */
export type Practice = {
  mine: Readonly<Record<string, number>>;
  named: { solveId: string; case: NamedCase; name: string } | null;
  onOpen(
    exercise: Exercise,
    solve: { id: string; no: number },
    scroll: WindowScroll,
  ): void;
};

/**
 * One solve, opened (DESIGN.md section 8, *The solve window*): a window over the timer,
 * which stays behind it out of focus; on a narrow screen a sheet at the foot. It shows
 * the solve on show (`view.shown`, else the newest), so every edit made here is the edit
 * the timer's own keys make. It grows from the line that was pressed and goes back to
 * the line of the solve it ends on; ← → (and ↑ ↓, and a sideways swipe) step to the solve
 * before or after without closing.
 */
export function SolveWindow({
  app,
  view,
  words,
  opener,
  editing = false,
  find = lineOf,
  veil = true,
  onLeave,
  onClose,
  onRepeat,
  onAverage,
  stays = false,
  onCase,
  practice,
  scroll,
}: {
  app: AppState;
  view: AppView;
  words: Text;
  /** What was pressed to open it: the window grows from there. */
  opener: HTMLElement | null;
  /** Opened straight in the reconstruction editor (E on the timer). */
  editing?: boolean;
  /** The line of a solve in the list the window was opened from; the file's by default. */
  find?: (id: string) => HTMLElement | null;
  /** False over the average's window, whose veil the page is under already. */
  veil?: boolean;
  /**
   * Called as the window starts to go, on a pointer's screen: from here the keys are the
   * page's again, so a Space pressed right after Esc starts the next attempt.
   */
  onLeave?: (() => void) | undefined;
  /** Called once the window has left; `id` is the solve it ended on, if it is still there. */
  onClose(id: string | undefined): void;
  /** `Which case?` beside an F2L mark: opens the F2L cases, from where the window was
   * scrolled. Left out where it cannot. */
  onCase?: ((scroll: WindowScroll) => void) | undefined;
  /** The exercise of the solve's mark, beside Solve again (weak/spots.ts, `practiceOf`):
   * what it needs to choose one, and what opens it. Left out where none may open. */
  practice?: Practice | undefined;
  /** Where the window stood when it was left for the F2L cases or an exercise. */
  scroll?: WindowScroll | undefined;
  /** Solve again: the timer takes this solve's scramble. Left out where it cannot. */
  onRepeat?: (() => void) | undefined;
  /**
   * An average that ended on this solve was pressed: resolves to what opens its window
   * from the figure pressed, run as this one fades under it. Left out where the window
   * is over the average's own.
   */
  /** Over the list of past solves: it stays open under an average, which comes back to it. */
  stays?: boolean;
  onAverage?:
    | ((
        name: "ao5" | "ao12",
        solve: Solve,
      ) => Promise<((from: HTMLElement) => void) | null>)
    | undefined;
}) {
  const body = useRef<HTMLDivElement>(null);
  const precision = view.settings.precision;
  const newest = view.rows[0];
  const lead = view.shown
    ? {
        solve: view.shown.solve,
        no: view.shown.no,
        ao5: view.shown.stats.ao5 ?? NaN,
        ao12: view.shown.stats.ao12 ?? NaN,
      }
    : newest
      ? {
          solve: newest.solve,
          no: newest.no,
          ao5: newest.ao5,
          ao12: newest.ao12,
        }
      : null;
  // The last solve drawn stays while the window leaves (a delete takes it from the view).
  const kept = useRef(lead);
  const stepping = useRef<-1 | 1 | 0>(0);
  const swiped = useRef<-1 | 1 | 0>(0);
  const [edge, setEdge] = useState<-1 | 0 | 1>(0);
  const { leave, handOff, leaving, shell } = useWindowShell({
    opener,
    veil,
    // Back to the line of the solve it ends on.
    home: () => {
      const id = kept.current?.solve.id;
      return id ? find(id) : null;
    },
    onLeave,
    onClose: () => {
      const id = kept.current?.solve.id;
      onClose(id && find(id) ? id : undefined);
    },
  });

  // Back from the F2L cases or an exercise: where it stood, once the shell has opened it
  // (a closed dialog has no layout to scroll).
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as the window opens.
  useLayoutEffect(() => {
    const part = body.current;
    if (!scroll || !part) return;
    part.scrollTop = scroll.body;
    const whole = part.closest<HTMLElement>('[data-part="solve-window-box"]');
    if (whole) whole.scrollTop = scroll.box;
  }, []);

  // The solve went from under the window (deleted here or elsewhere, the session
  // changed): the window goes with it. A step to a neighbour is the window's own.
  const leadId = lead?.solve.id;
  const shownId = useRef(leadId);
  useLayoutEffect(() => {
    if (leadId === shownId.current) return;
    if (leadId !== undefined && stepping.current !== 0) {
      shownId.current = leadId;
      stepping.current = 0;
      setEdge(0);
      const from = swiped.current;
      swiped.current = 0;
      const part = body.current;
      if (from !== 0 && part && !reducedMotion()) {
        const curve = springCurve(SPRINGS.snappy);
        part.animate(
          [
            { translate: `${from * 36}px 0`, opacity: 0 },
            { translate: "0 0", opacity: 1 },
          ],
          { duration: curve.duration, easing: curve.easing },
        );
      }
      return;
    }
    leave();
  });
  if (lead && (leadId === shownId.current || stepping.current !== 0))
    kept.current = lead;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `leaving` is the shell's ref, the same one for the window's life.
  const step = useCallback(
    (by: -1 | 1, swipe = false) => {
      if (leaving.current || stepping.current !== 0) return;
      stepping.current = by;
      swiped.current = swipe ? by : 0;
      void app.browse(by).then((moved) => {
        if (moved) return;
        stepping.current = 0;
        swiped.current = 0;
        // Nothing that way: the window gives a little and comes back.
        setEdge(by);
        const part = body.current;
        if (part && !reducedMotion())
          part.animate(
            [
              { translate: "0 0" },
              { translate: `${by * -10}px 0` },
              { translate: "0 0" },
            ],
            { duration: 220, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
          );
      });
    },
    [app],
  );

  const shown = kept.current;
  if (!shown) return null;
  const { solve, no } = shown;

  return (
    <dialog
      {...shell}
      data-part="solve-window"
      data-penalty={penaltyOf(solve)}
      aria-label={`${words.solveNo(no)}, ${spokenResult(solve, precision)}`}
    >
      <Content
        app={app}
        view={view}
        words={words}
        solve={solve}
        no={no}
        ao5={shown.ao5}
        ao12={shown.ao12}
        first={no === 1}
        last={solve.id === newest?.solve.id}
        edge={edge}
        bodyRef={body}
        startEditing={editing}
        onStep={step}
        onLeave={leave}
        onRepeat={onRepeat}
        onCase={onCase}
        practice={practice}
        onAverage={
          onAverage &&
          ((name, from) => {
            // Its solves are read first; the average's window then takes this one's
            // place as it fades.
            void onAverage(name, solve).then((open) => {
              if (open && stays) open(from);
              else if (open) handOff(() => open(from));
            });
          })
        }
      />
    </dialog>
  );
}

function Content({
  app,
  view,
  words,
  solve,
  no,
  ao5,
  ao12,
  first,
  last,
  edge,
  bodyRef,
  startEditing,
  onStep,
  onLeave,
  onRepeat,
  onAverage,
  onCase,
  practice,
}: {
  app: AppState;
  view: AppView;
  words: Text;
  solve: Solve;
  no: number;
  ao5: number;
  ao12: number;
  first: boolean;
  last: boolean;
  /** A step met the end of the session that way: said to a screen reader. */
  edge: -1 | 0 | 1;
  bodyRef: { current: HTMLDivElement | null };
  startEditing: boolean;
  onStep(by: -1 | 1, swipe?: boolean): void;
  onLeave(then?: () => void): void;
  onRepeat: (() => void) | undefined;
  onAverage: ((name: "ao5" | "ao12", from: HTMLElement) => void) | undefined;
  onCase: ((scroll: WindowScroll) => void) | undefined;
  practice: Practice | undefined;
}) {
  const precision = view.settings.precision;
  const keymap = view.keymap;
  const penaltyChoices: readonly Penalty[] = hasTimePenalty(solve.event)
    ? ["ok", "plus2", "dnf"]
    : ["ok", "dnf"];
  // What cost the solve its time: the 3×3's, never a repeat's (MarkRow.tsx).
  const markable = marksFor(solve.event) && solve.repeatOf === undefined;
  const count = Math.max(view.stats.count, no);
  const kind = eventInfo(solve.event).kind;
  const note = noteOf(solve, precision);
  const result = formatFileResult(solve, precision);
  const hasPicture =
    solve.scramble !== "" && pictureSupport(solve.event) === "flat";
  // The move the pointer is on, for this solve only: a step to another starts whole.
  const [look, setLook] = useState<{ id: string; n: number } | null>(null);
  const upto = look?.id === solve.id ? look.n : null;
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  const [typing, setTyping] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // The exercise of the mark: only a step that has one, and for F2L the case the person
  // named for this solve. Nothing is guessed from the scramble.
  const named = practice?.named?.solveId === solve.id ? practice.named : null;
  const mark = markable ? solve.mark : null;
  const exercise =
    practice && mark && mark !== "lockup"
      ? (() => {
          const found = practiceOf(mark, practice.mine, named?.case ?? null);
          return found
            ? {
                exercise: found,
                label:
                  mark === "f2l" && named
                    ? words.mark.practiseCase(named.name)
                    : words.mark.practise[mark],
              }
            : null;
        })()
      : null;
  // Where it stands: kept when it is left for the F2L cases or an exercise, and taken
  // again when it comes back from them.
  const scrolled = (): WindowScroll => ({
    body: bodyRef.current?.scrollTop ?? 0,
    box: box.current?.scrollTop ?? 0,
  });
  // The window as the reconstruction editor (screens/Reconstruction.tsx), for this solve.
  const cube = reconSize(solve);
  const [editing, setEditing] = useState<string | null>(
    startEditing ? solve.id : null,
  );
  const recon = cube !== undefined && editing === solve.id;
  const event = solve.event;
  useLayoutEffect(() => {
    if (recon) return app.activity.reconstruction(event);
  }, [app, event, recon]);
  const hasRecon = cube !== undefined && (solve.solution ?? "").trim() !== "";
  const moved = useRef<{ height: number } | null>(null);
  const turn = (to: boolean) => {
    const dialog = box.current?.closest("dialog");
    if (dialog) {
      const height = dialog.getBoundingClientRect().height;
      moved.current = { height };
      // On a wide screen the window keeps its size: only what it holds changes.
      dialog.style.height = to && !isSheet() ? `${height}px` : "";
    }
    setEditing(to ? solve.id : null);
  };
  useLayoutEffect(() => {
    const from = moved.current;
    moved.current = null;
    const dialog = box.current?.closest("dialog");
    if (!dialog) return;
    if (!recon) {
      dialog.style.height = "";
      box.current?.focus({ preventScroll: true });
    }
    if (!from || reducedMotion()) return;
    const curve = springCurve(SPRINGS.snappy);
    if (isSheet()) {
      // The sheet grows, or gives the room back, from where its top edge stood.
      const by = dialog.getBoundingClientRect().height - from.height;
      if (Math.abs(by) > 1)
        dialog.animate([{ translate: `0 ${by}px` }, { translate: "0 0" }], {
          duration: curve.duration,
          easing: curve.easing,
        });
    }
    box.current?.animate(
      [
        { opacity: 0, scale: 0.985 },
        { opacity: 1, scale: 1 },
      ],
      { duration: 160, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );
  }, [recon]);
  // The newest solve while it is the session's best, as the list and the timer mark it.
  const newest = view.rows[0];
  const record =
    view.settings.recordCue &&
    !view.repeat &&
    newest?.record === true &&
    newest.solve.id === solve.id;
  // A finger on a move looks at it, as on the timer (input/use-scrub.ts): that touch is
  // neither a step to another solve nor the sheet's pull.
  const line = useRef<HTMLParagraphElement>(null);
  const steps = hasPicture && solve.event !== "sq1";
  useScrub(line, {
    stepKey: steps && !recon ? solve.id : null,
    ready: () => true,
    pages: () => false,
    onStep: (n) => setLook(n === null ? null : { id: solve.id, n }),
    figure: () =>
      box.current?.querySelector<HTMLElement>(
        '[data-part="solve-window-picture"]',
      ) ?? null,
    bounds: () => bodyRef.current?.getBoundingClientRect() ?? null,
    sheet: true,
  });

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = () => {
    navigator.clipboard.writeText(formatSolveLine(solve, precision)).then(
      () => setCopied("done"),
      () => setCopied("failed"),
    );
  };
  const remove = () => {
    // The window goes back to its line first; the line then goes with the solve.
    onLeave(() => void app.deleteSolve(solve));
  };
  const again =
    onRepeat && kind === "time" && solve.repeatOf === undefined
      ? () => onLeave(onRepeat)
      : undefined;

  const keys = (key: ReactKeyboardEvent<HTMLDivElement>) => {
    if (key.target instanceof HTMLTextAreaElement) return;
    const plain = !key.altKey && !key.metaKey && !key.ctrlKey && !key.shiftKey;
    const act = (run: () => void) => {
      key.preventDefault();
      key.stopPropagation();
      if (!key.repeat) run();
    };
    if (plain && (key.key === "ArrowLeft" || key.key === "ArrowUp"))
      act(() => onStep(-1));
    else if (plain && (key.key === "ArrowRight" || key.key === "ArrowDown"))
      act(() => onStep(1));
    else if (actionKey(keymap, "solve.plus2", key)) {
      if (hasTimePenalty(solve.event))
        act(() => void app.penalty(solve, "plus2"));
    } else if (actionKey(keymap, "solve.dnf", key))
      act(() => void app.penalty(solve, "dnf"));
    else if (actionKey(keymap, "solve.delete", key)) act(remove);
    else if (actionKey(keymap, "solve.comment", key))
      act(() => box.current?.querySelector("textarea")?.focus());
    else if (
      markable &&
      [...SOLVE_MARKS, "clear"].some((mark) =>
        actionKey(keymap, `solve.mark.${mark}`, key),
      )
    ) {
      const pressed =
        SOLVE_MARKS.find((mark) =>
          actionKey(keymap, `solve.mark.${mark}`, key),
        ) ?? null;
      act(
        () =>
          void app.setMark(
            solve,
            pressed === null ? null : toggleMark(solve.mark, pressed),
          ),
      );
    } else if (actionKey(keymap, "solve.reconstruct", key)) {
      if (cube !== undefined) act(() => turn(true));
    } else if (actionKey(keymap, "solve.repeat", key)) {
      if (again) act(again);
    } else if (
      actionKey(keymap, "solve.copy", key) ||
      (actionKey(keymap, "scramble.copy", key) &&
        window.getSelection()?.isCollapsed !== false)
    )
      act(copy);
    else if (actionKey(keymap, "undo", key)) act(() => void app.undo());
  };

  // A sideways swipe steps to the solve before or after; the sheet's own pull is down.
  const touch = useRef<{ x: number; y: number; at: number } | null>(null);

  if (recon && cube !== undefined)
    return (
      <div
        ref={box}
        data-part="solve-window-box"
        data-window-box
        data-mode="recon"
        data-no-sheet-pull
        tabIndex={-1}
      >
        <ReconEditor
          key={solve.id}
          app={app}
          solve={solve}
          size={cube}
          no={no}
          words={words}
          precision={precision}
          onBack={() => turn(false)}
          onClose={() => onLeave()}
        />
      </div>
    );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the window's own keys and swipe, over its controls.
    <div
      ref={box}
      data-part="solve-window-box"
      data-window-box
      data-typing={typing || undefined}
      tabIndex={-1}
      onKeyDown={keys}
      onTouchStart={(start) => {
        const finger = start.touches[0];
        touch.current =
          start.touches.length === 1 &&
          finger &&
          !(start.target instanceof HTMLTextAreaElement) &&
          // A finger on a move has the move (marked as the touch came down).
          !(
            start.target instanceof Element &&
            start.target.closest("[data-no-sheet-pull]")
          )
            ? { x: finger.clientX, y: finger.clientY, at: start.timeStamp }
            : null;
      }}
      onTouchEnd={(end) => {
        const from = touch.current;
        const finger = end.changedTouches[0];
        touch.current = null;
        if (!from || !finger || window.getSelection()?.isCollapsed === false)
          return;
        const dx = finger.clientX - from.x;
        const dy = finger.clientY - from.y;
        const speed = Math.abs(dx) / Math.max(1, end.timeStamp - from.at);
        if (Math.abs(dx) < 1.5 * Math.abs(dy)) return;
        if (
          Math.abs(dx) >= STEP_PX ||
          (Math.abs(dx) > 24 && speed > STEP_SPEED)
        )
          onStep(dx < 0 ? 1 : -1, true);
      }}
    >
      <header data-part="solve-window-head">
        <button
          type="button"
          data-action="solve-earlier"
          data-look="icon"
          aria-label={words.earlierSolve}
          title={words.earlierSolve}
          aria-disabled={first || undefined}
          onClick={() => onStep(-1)}
        />
        {/* Which solve of how many: the number keeps the width of the session's longest,
            so the head stands still while the steps walk. */}
        <p data-part="solve-window-meta">
          <span data-heard>{words.solveOf(no, count)}</span>
          <span
            data-part="solve-window-no"
            aria-hidden="true"
            style={{ minWidth: `${String(count).length}ch` }}
          >
            {no}
          </span>
          {count > 1 && (
            <span data-part="solve-window-count" aria-hidden="true">
              {words.ofCount(count)}
            </span>
          )}
        </p>
        <button
          type="button"
          data-action="solve-later"
          data-look="icon"
          aria-label={words.laterSolve}
          title={words.laterSolve}
          aria-disabled={last || undefined}
          onClick={() => onStep(1)}
        />
        {/* The rarer actions and the solve's date, behind one plate at the start of the
            head, opposite the way out. */}
        <PopMenu
          part="solve-more"
          label={words.solveWindow.more}
          look={{ "data-look": "icon" }}
          trigger={<span data-part="more-dots" aria-hidden="true" />}
          side="below-start"
          heading={
            <>
              <time dateTime={new Date(solve.startedAt).toISOString()}>
                {solveDate(solve.startedAt, words.language)}
              </time>
              {solve.inspectionMs !== null && kind === "time" && (
                <span data-fact="inspection">
                  {words.solveWindow.inspection}{" "}
                  {formatTime(solve.inspectionMs, { precision })}
                </span>
              )}
            </>
          }
        >
          {(close) => (
            <>
              {again && (
                <button
                  type="button"
                  role="menuitem"
                  data-action="solve-repeat"
                  onClick={() => {
                    close();
                    again();
                  }}
                >
                  {words.repeat.action}
                </button>
              )}
              {cube !== undefined && !hasRecon && (
                // The editor of a solve not yet reconstructed: a quiet way in, here; a
                // reconstruction once written stands on the solve's face.
                <button
                  type="button"
                  role="menuitem"
                  data-action="recon-open"
                  onClick={() => {
                    close();
                    turn(true);
                  }}
                >
                  {words.recon.title}
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                data-action="solve-copy"
                onClick={() => {
                  copy();
                  // The word turns to Copied for a moment, then the list goes.
                  setTimeout(close, 700);
                }}
              >
                {copied === "done"
                  ? words.history.copied
                  : copied === "failed"
                    ? words.history.copyFailed
                    : words.solveWindow.copy}
              </button>
              <ShareButton
                label={words.solveWindow.share}
                look={{ role: "menuitem" }}
                text={() => formatSolveLine(solve, precision)}
                onPress={close}
              />
              <hr data-part="pop-menu-rule" />
              <button
                type="button"
                role="menuitem"
                data-action="solve-delete"
                data-tone="danger"
                onClick={() => {
                  close();
                  remove();
                }}
              >
                {words.deleteSolve}
              </button>
            </>
          )}
        </PopMenu>
        <button
          type="button"
          data-action="dialog-close"
          data-look="icon"
          aria-label={words.close}
          title={words.close}
          onClick={() => onLeave()}
        />
      </header>
      <div ref={bodyRef} data-part="solve-window-body">
        {solve.scramble !== "" && (
          <p
            ref={line}
            data-part="solve-window-scramble"
            data-event={solve.event}
            data-upto={upto ?? undefined}
            onPointerMove={(move) => {
              if (move.pointerType !== "mouse" || !steps) return;
              const at =
                move.target instanceof Element
                  ? move.target.closest<HTMLElement>("[data-n]")
                  : null;
              if (at && Number(at.dataset.n) !== upto)
                setLook({ id: solve.id, n: Number(at.dataset.n) });
            }}
            onPointerLeave={(leave) => {
              if (leave.pointerType === "mouse") setLook(null);
            }}
          >
            {steps && (
              <>
                <span data-part="scrub-mark" aria-hidden="true" />
                <span data-part="scrub-lens" aria-hidden="true" />
              </>
            )}
            <span data-heard>{solve.scramble}</span>
            <span aria-hidden="true">
              <Moves line={solve.scramble} event={solve.event} upto={upto} />
            </span>
          </p>
        )}
        <div data-part="solve-window-result">
          <output
            data-part="solve-window-time"
            data-penalty={penaltyOf(solve)}
            data-record={record || undefined}
            data-long={result.length >= 8 || undefined}
            aria-label={spokenResult(solve, precision)}
          >
            {result}
          </output>
          {note && (
            <p data-part="time-note" data-kind={note.kind}>
              {note.text}
            </p>
          )}
          {kind === "time" && !(Number.isNaN(ao5) && Number.isNaN(ao12)) && (
            <p data-part="solve-window-averages">
              {(
                [
                  ["ao5", ao5],
                  ["ao12", ao12],
                ] as const
              ).map(
                ([name, value]) =>
                  !Number.isNaN(value) &&
                  (onAverage ? (
                    // The average that ended on this solve opens in its own window.
                    <button
                      type="button"
                      key={name}
                      data-slot={name}
                      data-action="solve-average"
                      aria-haspopup="dialog"
                      onClick={(press) => onAverage(name, press.currentTarget)}
                    >
                      <span data-part="slot-name">{words[name]}</span>{" "}
                      <span data-stat={name}>
                        {formatAverage(value, { precision })}
                      </span>
                    </button>
                  ) : (
                    <span key={name} data-slot={name}>
                      <span data-part="slot-name">{words[name]}</span>{" "}
                      <span data-stat={name}>
                        {formatAverage(value, { precision })}
                      </span>
                    </span>
                  )),
              )}
            </p>
          )}
          {solve.splits && solve.splits.length > 0 && (
            <SplitLine
              parts={solve.splits}
              current={undefined}
              precision={precision}
            />
          )}
        </div>
        {hasPicture && (
          <SolvePicture
            solve={solve}
            alg={
              upto === null ? solve.scramble : movesUpTo(solve.scramble, upto)
            }
            stepping={upto !== null}
          />
        )}
      </div>
      <div data-part="solve-window-notes">
        <Comment
          key={solve.id}
          solve={solve}
          words={words}
          onTyping={setTyping}
          onKeep={(next) => app.setComment(solve, next)}
          onDone={() => box.current?.focus({ preventScroll: true })}
        />
        {cube !== undefined && hasRecon && (
          <ReconSummary
            solve={solve}
            size={cube}
            words={words}
            precision={precision}
            onOpen={() => turn(true)}
          />
        )}
        {advisable(solve, view.settings) && (
          <SolveAdvice
            app={app}
            view={view}
            solve={solve}
            settings={view.settings}
            words={words}
          />
        )}
      </div>
      {/* Under the thumb, two small choices: the penalty, and what cost the time. */}
      <div data-part="solve-window-choices">
        <Segmented
          part="solve-penalty"
          size="compact"
          options={penaltyChoices}
          value={penaltyOf(solve)}
          label={words.penaltyChoice}
          name={(id) =>
            id === "ok"
              ? words.penaltyOkShort
              : id === "plus2"
                ? words.penaltyPlus2
                : words.penaltyDnf
          }
          item={(id) => ({
            "data-action": `penalty-${id}`,
            "aria-label": id === "ok" ? words.penaltyOk : undefined,
          })}
          onChange={(id) => void app.penalty(solve, id, true)}
        />
        {markable && (
          <PopMenu
            part="solve-mark"
            label={
              solve.mark
                ? `${words.mark.label}: ${words.mark.names[solve.mark]}`
                : words.mark.label
            }
            look={{
              "data-look": "plate",
              "data-size": "compact",
              "data-set": solve.mark ? "" : undefined,
            }}
            trigger={
              <>
                <span>
                  {solve.mark ? words.mark.names[solve.mark] : words.mark.ask}
                </span>
                <svg
                  data-part="plate-chevron"
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.25"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M6 15l6-6 6 6" />
                </svg>
              </>
            }
            side="above-end"
          >
            {(close) => (
              <>
                {SOLVE_MARKS.map((each) => (
                  <button
                    key={each}
                    type="button"
                    role="menuitemradio"
                    data-action={`mark-${each}`}
                    aria-checked={solve.mark === each}
                    title={markTip(words, keymap, words.language, each)}
                    onClick={() => {
                      close();
                      void app.setMark(solve, toggleMark(solve.mark, each));
                    }}
                  >
                    {words.mark.names[each]}
                  </button>
                ))}
                {((solve.mark === "f2l" && onCase) ||
                  (exercise && practice)) && <hr data-part="pop-menu-rule" />}
                {solve.mark === "f2l" && onCase && (
                  <button
                    type="button"
                    role="menuitem"
                    data-action="mark-case"
                    aria-haspopup="dialog"
                    title={markTip(words, keymap, words.language, "case")}
                    onClick={() => {
                      close();
                      onCase(scrolled());
                    }}
                  >
                    {words.mark.which}
                  </button>
                )}
                {/* From the mistake to its exercise, where the mark is. */}
                {exercise && practice && (
                  <button
                    type="button"
                    role="menuitem"
                    data-action="solve-practise"
                    onClick={() => {
                      close();
                      const at = scrolled();
                      onLeave(() =>
                        practice.onOpen(
                          exercise.exercise,
                          { id: solve.id, no },
                          at,
                        ),
                      );
                    }}
                  >
                    {exercise.label}
                  </button>
                )}
              </>
            )}
          </PopMenu>
        )}
      </div>
      <p data-heard role="status">
        {copied === "done"
          ? words.solveCopied
          : copied === "failed"
            ? words.solveCopyFailed
            : edge < 0
              ? words.noEarlier
              : edge > 0
                ? words.noLater
                : ""}
      </p>
    </div>
  );
}

/** A comment as it is stored: every line as written, without blank ends. */
export function keptComment(written: string): string {
  return written
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .replace(/^\n+|\n+$/g, "")
    .replace(/^[ \t]+(?=\S)/, "");
}

/**
 * The comment as a quiet line that is its own field: a click or C writes in it, Enter or
 * leaving it keeps the text, Esc leaves it as it was.
 */
function Comment({
  solve,
  words,
  onTyping,
  onKeep,
  onDone,
}: {
  solve: Solve;
  words: Text;
  onTyping(typing: boolean): void;
  onKeep(comment: string): Promise<void>;
  /** The field was left by a key: the keys are the window's again. */
  onDone(): void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  // The previous save can still be in the queue when the field opens again.
  // Show the latest submission until its own write finishes, even for an erase.
  const [pending, setPending] = useState<{ text: string } | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const before = useRef("");
  const value = draft ?? pending?.text ?? solve.comment ?? "";
  // The field is as tall as its text, up to a few lines (design/solve-window.css).
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again when the text changes.
  useLayoutEffect(() => {
    const area = field.current;
    if (!area) return;
    const fit = () => {
      area.style.height = "auto";
      area.style.height = `${area.scrollHeight}px`;
      more();
    };
    // On a short screen it may hold fewer lines than it has: say that there are more.
    const more = () =>
      area.parentElement?.toggleAttribute(
        "data-more",
        area.scrollHeight - area.clientHeight - area.scrollTop > 1,
      );
    fit();
    // The prefix grows with the text size, which comes after the first frame on a phone:
    // the field is measured again then, so no line of the comment is cut.
    const prefix = area.previousElementSibling;
    if (!prefix) return;
    const watch = new ResizeObserver(fit);
    watch.observe(prefix);
    const room = new ResizeObserver(more);
    room.observe(area);
    area.addEventListener("scroll", more, { passive: true });
    return () => {
      watch.disconnect();
      room.disconnect();
      area.removeEventListener("scroll", more);
    };
  }, [value]);
  return (
    <label
      data-part="solve-window-comment"
      data-look="field"
      data-filled={value !== ""}
    >
      <span aria-hidden="true">{words.commentPrefix.trim()}</span>
      <textarea
        ref={field}
        rows={1}
        name="solve-comment"
        aria-label={words.comment}
        placeholder={words.comment}
        autoComplete="off"
        autoCapitalize="sentences"
        enterKeyHint="done"
        maxLength={500}
        value={value}
        onChange={(change) => setDraft(change.currentTarget.value)}
        onFocus={(focus) => {
          before.current = focus.currentTarget.value;
          setDraft(before.current);
          onTyping(true);
        }}
        onBlur={(blur) => {
          setDraft(null);
          onTyping(false);
          // Read from its start again, where it is longer than its field.
          blur.currentTarget.scrollTop = 0;
          // Kept as written, its lines too; only the empty room round it goes.
          if (blur.currentTarget.value === before.current) return;
          const next = keptComment(blur.currentTarget.value);
          const submission = { text: next };
          setPending(submission);
          void onKeep(next).finally(() => {
            setPending((last) => (last === submission ? null : last));
          });
        }}
        onKeyDown={(key) => {
          if (key.key === "Enter" && !key.shiftKey) {
            key.preventDefault();
            key.currentTarget.blur();
            onDone();
          } else if (key.key === "Escape") {
            // Esc leaves the comment as it was and stays in the window.
            key.preventDefault();
            key.stopPropagation();
            key.currentTarget.value = before.current;
            key.currentTarget.blur();
            onDone();
          }
        }}
      />
    </label>
  );
}

function SolvePicture({
  solve,
  alg,
  stepping,
}: {
  solve: Solve;
  alg: string;
  stepping: boolean;
}) {
  const drawing = useDrawing(solve.event, alg);
  return (
    <div
      data-part="solve-window-picture"
      data-event={solve.event}
      data-stepping={stepping || undefined}
    >
      {drawing && <Drawing drawing={drawing} scramble={solve.scramble} />}
    </div>
  );
}
