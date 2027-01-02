import {
  eventInfo,
  formatAverage,
  formatTime,
  hasTimePenalty,
  marksFor,
  penaltyOf,
  SOLVE_MARKS,
  type Solve,
  type SplitPart,
  shownParts,
  toggleMark,
} from "@cubehaus/core";
import { stepOf } from "@cubehaus/cube";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { useCrossCount, useMoveless } from "../advice/Moveless";
import {
  type AdviceView,
  advisable,
  useSolveAdvice,
} from "../advice/SolveAdvice";
import type { AppState, AppView } from "../app-state";
import { formatSolveLine } from "../average-copy";
import { useCaseName } from "../coach/case-name";
import { Guide, useOneLook } from "../coach/Guide";
import { progressOf, STEPS, toEnter, withoutLast } from "../coach/guide-text";
import { fromEditor } from "../coach/guide-undo";
import type { Training } from "../coach/training";
import { reducedMotion, SPRINGS, springCurve } from "../feel/spring";
import { useScrub } from "../input/use-scrub";
import { EDGE_PX } from "../input/window-levels";
import { actionKey } from "../keys/keymap";
import { reconSize } from "../recon";
import { Drawing, useDrawing } from "../scramble/Picture.tsx";
import { movesUpTo, pictureSupport } from "../scramble/picture";
import type { Text } from "../text";
import { type Exercise, type NamedCase, practiceOf } from "../weak/spots";
import { CellChevron } from "./CellChevron";
import { formatFileResult, spokenResult } from "./file-result";
import { markTip } from "./MarkRow";
import { PopMenu } from "./PopMenu";
import { ReconEditor, ReconTotals } from "./Reconstruction";
import { ShareButton } from "./ShareButton";
import { COMMENT_LIMIT, Moves, noteOf, SplitLine, solveDate } from "./Timer";
import { isSheet, useWindowShell } from "./window-shell";
import "../design/solve-window.css";
import "../design/solve-plate.css";

/** A sideways swipe this long, or this fast (px per ms), steps to the next solve. */
const STEP_PX = 64;
const STEP_SPEED = 0.45;

type StepSource = "window" | "swipe" | HTMLButtonElement;

function stepSource(click: ReactMouseEvent<HTMLButtonElement>): StepSource {
  return click.detail === 0 && click.currentTarget === document.activeElement
    ? click.currentTarget
    : "window";
}

/** The line of a solve in the file behind the window, when it is drawn there. */
function lineOf(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `main [data-part="solves"] > li[data-solve-id="${CSS.escape(id)}"]`,
  );
}

/** Where the window's scrolling parts stood: its body, and the whole box where it scrolls
 * as one (a short screen); and which side of its plate was up. */
export type WindowScroll = { body: number; box: number; analysis?: boolean };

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
  onSplit,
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
  /** Everything before this solve into a new session. Left out where it cannot. */
  onSplit?: ((id: string) => void) | undefined;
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
  const newest = view.newest;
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
  const stepping = useRef<{ by: -1 | 1; source: StepSource } | null>(null);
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
    if (leadId !== undefined && stepping.current) {
      const { by, source } = stepping.current;
      shownId.current = leadId;
      stepping.current = null;
      setEdge(0);
      const part = body.current;
      // Enter and Space can press the same button again until it reaches the end.
      const target =
        source instanceof HTMLButtonElement &&
        source.isConnected &&
        !source.disabled &&
        source.ariaDisabled !== "true"
          ? source
          : part?.closest<HTMLElement>("[data-window-box]");
      target?.focus({ preventScroll: true });
      if (source === "swipe" && part && !reducedMotion()) {
        const curve = springCurve(SPRINGS.snappy);
        part.animate(
          [
            { translate: `${by * 36}px 0`, opacity: 0 },
            { translate: "0 0", opacity: 1 },
          ],
          { duration: curve.duration, easing: curve.easing },
        );
      }
      return;
    }
    leave();
  });
  if (lead && (leadId === shownId.current || stepping.current))
    kept.current = lead;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `leaving` is the shell's ref, the same one for the window's life.
  const step = useCallback(
    (by: -1 | 1, source: StepSource = "window") => {
      if (leaving.current || stepping.current) return;
      stepping.current = { by, source };
      void app.browse(by).then((moved) => {
        if (moved) return;
        stepping.current = null;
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

  // The plate turned over to the analysis: it stays so while the steps walk, and Back,
  // an edge swipe and Escape turn it back before they close the window.
  const [analysis, setAnalysisOpen] = useState(scroll?.analysis ?? false);

  // Replacing the rows can briefly shorten a scrolled body. Return it to
  // the same line before painting either side of the plate.
  const turnTop = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (body.current && turnTop.current !== undefined)
      body.current.scrollTop = turnTop.current;
    turnTop.current = undefined;
  });

  const setAnalysis = (open: boolean) => {
    if (open !== analysis) turnTop.current = body.current?.scrollTop;
    setAnalysisOpen(open);
  };

  /** Its moves are being entered over the analysis it has without them: a level more. */
  const [entry, setEntry] = useState<string | null>(null);

  /** The average last asked for; a step or the window's end leaves it unanswered. */
  const asked = useRef(0);
  const steppedTo = kept.current?.solve.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new solve is what ends it.
  useEffect(
    () => () => {
      asked.current += 1;
    },
    [steppedTo],
  );

  const shown = kept.current;
  if (!shown) return null;
  const { solve, no } = shown;
  if (entry && entry !== solve.id) setEntry(null);
  const showAnalysis = (open: boolean) => {
    setEntry(null);
    setAnalysis(open);
  };
  /** One level up from the plate's other side. */
  const up = () => (entry === solve.id ? setEntry(null) : setAnalysis(false));

  return (
    <dialog
      {...shell}
      onCancel={(event) => {
        if (
          event.target === event.currentTarget &&
          event.currentTarget.dataset.inner !== undefined
        ) {
          event.preventDefault();
          up();
        } else shell.onCancel(event);
      }}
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
        analysis={analysis}
        onAnalysis={showAnalysis}
        entry={entry === solve.id}
        onEntry={(open) => setEntry(open ? solve.id : null)}
        onUp={up}
        onStep={step}
        onLeave={leave}
        onRepeat={onRepeat}
        onSplit={onSplit}
        onCase={onCase}
        practice={practice}
        onAverage={
          onAverage &&
          ((name, from) => {
            // Its solves are read first; the average's window then takes this one's
            // place as it fades. Asked for again, stepped on or closed meanwhile, the
            // answer is for a window that is no more.
            asked.current += 1;
            const mine = asked.current;
            void onAverage(name, solve).then((open) => {
              if (asked.current !== mine || leaving.current) return;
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
  analysis,
  onAnalysis,
  entry,
  onEntry,
  onUp,
  onStep,
  onLeave,
  onRepeat,
  onSplit,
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
  /** The plate shows the analysis. */
  analysis: boolean;
  onAnalysis(open: boolean): void;
  /** The moves are being entered over the analysis: that is the level under them. */
  entry: boolean;
  onEntry(open: boolean): void;
  /** One level up from the plate's other side. */
  onUp(): void;
  onStep(by: -1 | 1, source?: StepSource): void;
  onLeave(then?: () => void): void;
  onRepeat: (() => void) | undefined;
  onSplit: ((id: string) => void) | undefined;
  onAverage: ((name: "ao5" | "ao12", from: HTMLElement) => void) | undefined;
  onCase: ((scroll: WindowScroll) => void) | undefined;
  practice: Practice | undefined;
}) {
  const precision = view.settings.precision;
  const keymap = view.keymap;
  // What cost the solve its time: the 3×3's, never a repeat's (MarkRow.tsx).
  const markable = marksFor(solve.event) && solve.repeatOf === undefined;
  const count = Math.max(view.stats.count, no);
  const kind = eventInfo(solve.event).kind;
  const result = formatFileResult(solve, precision);
  const hasPicture =
    solve.scramble !== "" && pictureSupport(solve.event) === "flat";
  // The move the pointer is on, for this solve only: a step to another starts whole.
  const [look, setLook] = useState<{ id: string; n: number } | null>(null);
  const upto = look?.id === solve.id ? look.n : null;
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  const [typing, setTyping] = useState(false);
  // A solve without its moves, or left half way through them, is entered on the plate
  // where its analysis will stand (coach/Guide.tsx).
  const asked = advisable(solve, view.settings);
  const written = solve.solution ?? "";
  const progress = useMemo(
    () => (asked ? progressOf(solve.scramble, written) : null),
    [asked, solve.scramble, written],
  );
  const entering = toEnter(progress);
  // Undo belongs to the moves confirmed for each solve in this window. Only
  // the current visit can give the Guide the keys back when its ways arrive.
  const [entries, setEntries] = useState(() => new Map<string, string>());
  const handwritten = useMemo(
    () => fromEditor(solve.id, written),
    [solve.id, written],
  );
  const enteredHere = !handwritten && entries.get(solve.id) === written;
  const [active, setActive] = useState<string | null>(null);
  if (active && active !== solve.id) setActive(null);
  const { advice, context } = useSolveAdvice({
    enteredHere,
    app,
    view,
    solve,
    settings: view.settings,
    words,
    unfinished: entering !== null,
  });
  const [crossCount, setCrossCount] = useCrossCount(solve.id);
  const moveless = useMoveless({
    view,
    asked: entering !== null && written.trim() === "",
    scramble: solve.scramble,
    splits: solve.splits,
    count: crossCount,
    context,
    words,
  });
  const review = advice ?? (entry ? null : moveless);
  const oneLook = useOneLook(app, analysis && entering !== null);
  const guided = useMemo(
    () => context && { ...context, oneLook },
    [context, oneLook],
  );
  /** The step that comes next, as the plate's cell says it. */
  const question = () => {
    const step = STEPS[entering?.at ?? 0];
    if (written.trim() === "" || step === undefined) return words.guide.first;
    return words.guide.next(
      typeof step === "number"
        ? words.guide.pair(step)
        : step === "cross"
          ? words.advice.names.cross
          : words.advice.names[step],
    );
  };
  const enter = (next: string) => {
    // Only a confirmation gives this window its own Undo. A step back
    // can expose a line we have never seen before.
    if (next.length > written.length)
      setEntries((previous) => new Map(previous).set(solve.id, next));
    setActive(solve.id);
    onEntry(false);
    void app.setReconstruction(solve, next);
  };
  // The window and the focused suggestion take the same step back, even
  // after reopening a solve and stepping away from it and back.
  const previous =
    enteredHere ||
    (!handwritten &&
      (progress?.bareMoves || entering?.namedStep || progress?.finishedStep))
      ? withoutLast(written)
      : undefined;
  const undoStep = previous === undefined ? undefined : () => enter(previous);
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
    analysis,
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
  const hasRecon = cube !== undefined && written.trim() !== "";
  const moved = useRef<{ height: number } | null>(null);
  const turn = (to: boolean) => {
    const dialog = box.current?.closest("dialog");
    if (dialog) {
      const height = dialog.getBoundingClientRect().height;
      moved.current = { height };
      // On a wide screen the window keeps its height: only what it holds changes.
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
  const newest = view.newest;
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
    if (
      key.key === "Escape" &&
      box.current?.closest("dialog")?.dataset.inner !== undefined
    )
      act(onUp);
    // Between steps and after PLL the window can hold focus instead of a way.
    // A protected line must not let Backspace fall through to deleting the solve.
    else if (
      analysis &&
      plain &&
      key.key === "Backspace" &&
      (entering || written)
    )
      act(() => undoStep?.());
    else if (plain && (key.key === "ArrowLeft" || key.key === "ArrowUp"))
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
      act(() => {
        // The comment is on the plate's other side: turned back within this very press, so
        // that the next letter is already the comment's.
        flushSync(() => onAnalysis(false));
        box.current?.querySelector("textarea")?.focus();
      });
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
      data-mode="solve"
      data-typing={typing || undefined}
      tabIndex={-1}
      onKeyDown={keys}
      onTouchStart={(start) => {
        const finger = start.touches[0];
        touch.current =
          start.touches.length === 1 &&
          finger &&
          // From the edge it is the way back, not a step to the next solve.
          finger.clientX > EDGE_PX &&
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
          onStep(dx < 0 ? 1 : -1, "swipe");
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
          onClick={(click) => onStep(-1, stepSource(click))}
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
          onClick={(click) => onStep(1, stepSource(click))}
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
              {onSplit && !first && (
                // Here and on its key only, never on the times a hand rests by: sessions
                // were divided by accident from there (2026-12-25).
                <button
                  type="button"
                  role="menuitem"
                  data-action="solve-split"
                  onClick={() => {
                    close();
                    onLeave(() => onSplit(solve.id));
                  }}
                >
                  {words.splitHere}
                </button>
              )}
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
      <div
        ref={bodyRef}
        data-part="solve-window-body"
        data-withheld={(asked && !entering && !review) || undefined}
      >
        <output
          data-part="solve-window-time"
          data-penalty={penaltyOf(solve)}
          data-record={record || undefined}
          data-long={result.length >= 8 || undefined}
          data-minute={result.length === 7 || undefined}
          aria-label={spokenResult(solve, precision)}
        >
          {result}
        </output>
        {hasPicture && (
          <SolvePicture
            solve={solve}
            alg={
              upto !== null
                ? movesUpTo(solve.scramble, upto)
                : analysis && entering
                  ? [solve.scramble, ...entering.moves].join(" ")
                  : solve.scramble
            }
            stepping={upto !== null}
          />
        )}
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
        <Plate
          app={app}
          solve={solve}
          words={words}
          precision={precision}
          ao5={kind === "time" ? ao5 : NaN}
          ao12={kind === "time" ? ao12 : NaN}
          onAverage={onAverage}
          mark={
            markable && (
              <PopMenu
                part="solve-mark"
                label={
                  solve.mark
                    ? `${words.mark.label}: ${words.mark.names[solve.mark]}`
                    : words.mark.label
                }
                look={{
                  "data-cell": "",
                  "data-set": solve.mark ? "" : undefined,
                }}
                trigger={
                  <>
                    <span data-part="cell-name">
                      {solve.mark
                        ? words.mark.names[solve.mark]
                        : words.mark.ask}
                    </span>
                    <CellChevron up />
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
                      (exercise && practice)) && (
                      <hr data-part="pop-menu-rule" />
                    )}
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
            )
          }
          comment={
            <Comment
              key={solve.id}
              solve={solve}
              words={words}
              onTyping={setTyping}
              withAdvice={review !== null || entering !== null}
              waiting={app.unkeptComment(solve.id)}
              onKeep={(next) => app.setComment(solve, next)}
              onDone={() => box.current?.focus({ preventScroll: true })}
            />
          }
          recon={
            cube !== undefined && hasRecon ? (
              <button
                type="button"
                data-cell
                data-part="solve-recon"
                data-action="recon-open"
                onClick={() => turn(true)}
              >
                <span data-part="cell-name">{words.recon.title}</span>
                <span data-part="cell-value">
                  <ReconTotals
                    solve={solve}
                    size={cube}
                    words={words}
                    precision={precision}
                    unfinished={entering !== null}
                  />
                </span>
                <CellChevron />
              </button>
            ) : null
          }
          advice={review}
          guide={
            !entering || review
              ? null
              : {
                  question: question(),
                  face: (
                    <Guide
                      key={solve.id}
                      solve={solve}
                      resume={entry || active === solve.id}
                      progress={entering}
                      previous={previous}
                      context={guided}
                      words={words}
                      count={crossCount}
                      onKeep={enter}
                      onCount={(next) => {
                        setCrossCount(next);
                        onEntry(false);
                      }}
                      onBack={onUp}
                      onWrite={() => turn(true)}
                    />
                  ),
                }
          }
          onUndo={enteredHere && !entering ? undoStep : undefined}
          training={
            review?.training && practice ? (
              <TrainCell
                training={review.training}
                words={words}
                onOpen={() => {
                  const { exercise } = review.training as Training;
                  const at = scrolled();
                  onLeave(() =>
                    practice.onOpen(exercise, { id: solve.id, no }, at),
                  );
                }}
              />
            ) : null
          }
          onEnter={entering && moveless ? () => onEntry(true) : undefined}
          analysis={analysis}
          onAnalysis={onAnalysis}
        />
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

/**
 * Everything there is to read and to press about a solve, as the cells of one plate
 * (DESIGN.md section 8, *The solve window*): the averages it closed, what went wrong, the
 * comment, the way into its reconstruction and its analysis. The analysis takes the
 * plate's own place, beside the cube and the scramble it speaks of.
 */
function Plate({
  app,
  solve,
  words,
  precision,
  ao5,
  ao12,
  onAverage,
  mark,
  comment,
  recon,
  advice,
  guide,
  onUndo,
  training,
  onEnter,
  analysis,
  onAnalysis,
}: {
  app: AppState;
  solve: Solve;
  words: Text;
  precision: 2 | 3;
  ao5: number;
  ao12: number;
  onAverage: ((name: "ao5" | "ao12", from: HTMLElement) => void) | undefined;
  mark: ReactNode;
  comment: ReactNode;
  recon: ReactNode;
  advice: AdviceView | null;
  /** The solve is still to be entered: what is asked next, and where it is answered. */
  guide: { question: string; face: ReactNode } | null;
  /** Takes back the last step, while the solve was entered here. */
  onUndo: (() => void) | undefined;
  /** The one thing to train next. */
  training: ReactNode;
  /** From an analysis without the moves to entering them. */
  onEnter: (() => void) | undefined;
  analysis: boolean;
  onAnalysis(open: boolean): void;
}) {
  const plate = useRef<HTMLDivElement>(null);
  const penalty = penaltyOf(solve);
  const note = noteOf(solve, precision);
  // Between two solves the plate stays turned while the next one is worked out.
  const turned =
    analysis &&
    (guide !== null ||
      (advice !== null &&
        (advice.lines !== null ||
          advice.state === "working" ||
          onUndo !== undefined)));
  // Turned over it is a level of its own to the ways back (input/window-levels.ts).
  useLayoutEffect(() => {
    const dialog = plate.current?.closest("dialog");
    if (!turned || !dialog) return;
    dialog.dataset.inner = "";
    return () => {
      delete dialog.dataset.inner;
    };
  }, [turned]);
  /** The control that had the keys last. */
  const held = useRef<Element | null>(null);
  useEffect(() => {
    const dialog = plate.current?.closest("dialog");
    const note = (focus: FocusEvent) => {
      held.current = focus.target as Element;
    };
    dialog?.addEventListener("focusin", note);
    return () => dialog?.removeEventListener("focusin", note);
  }, []);
  // It grows and gives back from the height it had, and what comes in slides the way it
  // opened; the focus goes with it.
  const motion = useRef<Animation | null>(null);
  const was = useRef<{ turned: boolean; height: number }>({
    turned,
    height: 0,
  });
  useLayoutEffect(() => {
    const element = plate.current;
    if (!element) return;
    const from = was.current;
    // The last resting height sets the minimum. An interrupted turn only
    // supplies the visual start, and must not constrain the new destination.
    let start = from.height;
    if (from.turned !== turned && motion.current) {
      start = element.offsetHeight;
      motion.current.cancel();
      motion.current = null;
    }
    // Turned over it is never the lower of its two sides: nothing under it moves.
    if (from.turned !== turned && turned) {
      element.style.setProperty("--was", `${from.height}px`);
      // In landscape the observer still has the front's cap until the next frame.
      const body = element.parentElement;
      if (body) element.style.setProperty("--body-h", `${body.clientHeight}px`);
    }
    // The opening window may still be scaling when the review arrives.
    const height = element.offsetHeight;
    if (!motion.current) was.current = { turned, height };
    const box = element.closest<HTMLElement>("[data-window-box]");
    if (from.turned === turned) {
      // The control the keys were on may have gone with its solve: they stay in the window
      // while it is the one that has them. Tab past the last control is no such thing: the
      // browser's own bar has its turn, and that control still stands.
      if (
        document.activeElement === document.body &&
        held.current?.isConnected === false &&
        box?.closest("dialog")?.matches(":modal:not([data-leaving])")
      )
        box.focus({ preventScroll: true });
      return;
    }
    (
      element.querySelector<HTMLElement>(
        turned
          ? '[data-action="analysis-back"]'
          : '[data-action="advice-open"]',
      ) ?? box
    )?.focus({ preventScroll: true });
    if (reducedMotion()) return;
    const curve = springCurve(SPRINGS.snappy);
    const turn = element.animate(
      [
        { height: `${start}px`, overflow: "hidden" },
        { height: `${height}px`, overflow: "hidden" },
      ],
      { duration: curve.duration, easing: curve.easing },
    );
    motion.current = turn;
    turn.onfinish = () => {
      if (motion.current !== turn) return;
      motion.current = null;
      was.current.height = element.offsetHeight;
    };
    for (const child of element.children)
      child.animate(
        [
          { opacity: 0, translate: `${turned ? 16 : -16}px 0` },
          { opacity: 1, translate: "0 0" },
        ],
        { duration: 180, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
      );
  });
  // A list longer than the plate says so: its lower end fades until it is reached.
  const more = () => {
    const element = plate.current;
    element?.toggleAttribute(
      "data-more",
      turned &&
        element.scrollHeight - element.clientHeight - element.scrollTop > 2,
    );
  };
  const told = useRef(more);
  told.current = more;
  useLayoutEffect(() => {
    const element = plate.current;
    if (!element) return;
    const body = element.parentElement;
    const watch = new ResizeObserver((entries) => {
      for (const entry of entries)
        if (entry.target === body)
          element.style.setProperty(
            "--body-h",
            `${entry.contentRect.height}px`,
          );
      if (!motion.current) was.current.height = element.offsetHeight;
      told.current();
    });
    watch.observe(element);
    if (body) watch.observe(body);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => told.current());
  if (turned && guide)
    return (
      <div ref={plate} data-part="solve-plate" data-turned="" data-guide="">
        {guide.face}
      </div>
    );
  if (turned && advice)
    return (
      <div
        ref={plate}
        onScroll={more}
        data-part="solve-plate"
        data-turned=""
        data-head-only={!advice.summary || undefined}
        aria-busy={advice.state === "working" || undefined}
      >
        <section
          data-part="solve-analysis"
          aria-label={words.advice.title}
          data-state={advice.state}
        >
          <div data-part="analysis-head">
            <button
              type="button"
              data-cell
              data-action="analysis-back"
              aria-label={[
                words.advice.title,
                ...(advice.lines === null && advice.summary
                  ? [advice.summary]
                  : []),
                words.advice.back,
              ].join(", ")}
              onClick={() => onAnalysis(false)}
            >
              <CellChevron />
              <span data-part="cell-name">{words.advice.title}</span>
              {advice.lines === null && advice.summary && (
                <span data-part="cell-value">{advice.summary}</span>
              )}
            </button>
            {onUndo && (
              <button
                type="button"
                data-cell
                data-action="guide-undo"
                aria-label={words.guide.undo}
                title={words.guide.undo}
                onClick={onUndo}
              >
                <svg
                  aria-hidden="true"
                  width="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.25"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3" />
                </svg>
              </button>
            )}
            {training}
          </div>
          {advice.lines}
          {onEnter && advice.lines && (
            <button
              type="button"
              data-cell
              data-action="analysis-enter"
              onClick={onEnter}
            >
              <span data-part="cell-name">{words.guide.enter}</span>
              <CellChevron />
            </button>
          )}
        </section>
      </div>
    );
  const averages = (
    [
      ["ao5", ao5],
      ["ao12", ao12],
    ] as const
  ).filter(([, value]) => !Number.isNaN(value));
  return (
    <div ref={plate} data-part="solve-plate">
      {averages.length > 0 && (
        <div data-part="plate-row">
          {averages.map(([name, value]) => {
            const face = (
              <>
                <span data-part="cell-name">{words[name]}</span>
                <span data-part="cell-value" data-stat={name}>
                  {formatAverage(value, { precision })}
                </span>
              </>
            );
            // The average that ended on this solve opens in its own window; over that
            // window it is a figure.
            return onAverage ? (
              <button
                type="button"
                key={name}
                data-cell
                data-slot={name}
                data-action="solve-average"
                aria-haspopup="dialog"
                onClick={(press) => onAverage(name, press.currentTarget)}
              >
                {face}
              </button>
            ) : (
              <p key={name} data-cell data-slot={name}>
                {face}
              </p>
            );
          })}
        </div>
      )}
      {solve.splits && solve.splits.length > 0 && (
        <div data-part="plate-row">
          {solve.splits.length > MOST_IN_LINE ? (
            <StepTimes
              parts={solve.splits}
              words={words}
              precision={precision}
            />
          ) : (
            <div data-cell>
              <SplitLine
                parts={solve.splits}
                current={undefined}
                precision={precision}
              />
            </div>
          )}
        </div>
      )}
      {/* What went wrong: the penalty, on or off, and what cost the time. A penalty that is
          on says what it is made of. */}
      <div data-part="plate-row" data-wrong="">
        {hasTimePenalty(solve.event) && (
          <button
            type="button"
            data-cell
            data-action="penalty-plus2"
            data-room={penalty ? note?.text : undefined}
            aria-pressed={penalty === "plus2"}
            aria-label={
              penalty === "plus2" && note
                ? `${words.penaltyPlus2}, ${note.text}`
                : words.penaltyPlus2
            }
            onClick={() => void app.pressPenalty(solve, "plus2")}
          >
            <span data-part="cell-name">
              {penalty === "plus2" ? note?.text : words.penaltyPlus2}
            </span>
          </button>
        )}
        <button
          type="button"
          data-cell
          data-action="penalty-dnf"
          data-room={penalty ? note?.text : undefined}
          aria-pressed={penalty === "dnf"}
          onClick={() => void app.pressPenalty(solve, "dnf")}
        >
          <span data-part="cell-name">
            {penalty === "dnf" && note
              ? `${words.penaltyDnf} ${note.text}`
              : words.penaltyDnf}
          </span>
        </button>
        {mark}
      </div>
      <div data-part="plate-row">{comment}</div>
      {recon && <div data-part="plate-row">{recon}</div>}
      {guide && (
        <div data-part="plate-row">
          <button
            type="button"
            data-cell
            data-part="solve-advice"
            data-action="advice-open"
            data-state="ask"
            onClick={() => onAnalysis(true)}
          >
            <span data-part="cell-name">{words.advice.title}</span>
            <span data-part="cell-value">{guide.question}</span>
            <CellChevron />
          </button>
        </div>
      )}
      {advice?.summary && !guide && (
        <div data-part="plate-row">
          {advice.lines ? (
            <button
              type="button"
              data-cell
              data-part="solve-advice"
              data-action="advice-open"
              data-state={advice.state}
              onClick={() => onAnalysis(true)}
            >
              <span data-part="cell-name">{words.advice.title}</span>
              <span data-part="cell-value">{advice.summary}</span>
              <CellChevron />
            </button>
          ) : (
            <p
              data-cell
              data-part="solve-advice"
              data-state={advice.state}
              aria-busy={advice.state === "working" || undefined}
            >
              <span data-part="cell-name">{words.advice.title}</span>
              <span data-part="cell-value">{advice.summary}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** More times than this do not stand on one line with their names. */
const MOST_IN_LINE = 4;

/** A time for every step: a cell each, under the step's name as the guide's strip has it. */
function StepTimes({
  parts,
  words,
  precision,
}: {
  parts: readonly SplitPart[];
  words: Text;
  precision: 2 | 3;
}) {
  const named = (name: string) => {
    const step = stepOf(name) ?? name;
    return step === "cross"
      ? words.advice.cross
      : (/^([1-4])\w\w pair$/.exec(step)?.[1] ?? step);
  };
  return shownParts(parts, precision).map((part, n) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: parts keep their recorded order and may share a name.
    <p key={n} data-cell data-step-time="">
      <span data-part="cell-name">{named(part.name)}</span>
      <span data-part="cell-value">
        {formatTime(part.durationMs, { precision })}
      </span>
    </p>
  ));
}

/** From the analysis to the exercise of its costliest finding: one, on the case itself. */
function TrainCell({
  training,
  words,
  onOpen,
}: {
  training: Training;
  words: Text;
  onOpen(): void;
}) {
  const { step, number, set, caseId } = training;
  const name = useCaseName(set, caseId);
  const label =
    step === "pair"
      ? words.guide.train.pair(number)
      : step === "cross" || step === "xcross"
        ? words.guide.train[step]
        : step === "f2l"
          ? "F2L"
          : [step.toUpperCase(), name?.replace(/^(OLL|PLL) /, "")]
              .filter(Boolean)
              .join(" ");
  return (
    <button
      type="button"
      data-cell
      data-action="analysis-train"
      onClick={onOpen}
    >
      <span data-part="cell-name">{words.mark.practiseCase(label)}</span>
      <CellChevron />
    </button>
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
  withAdvice,
  words,
  waiting,
  onTyping,
  onKeep,
  onDone,
}: {
  solve: Solve;
  words: Text;
  /** The fifth row changes the cell height on desktop. */
  withAdvice: boolean;
  /** Words the history has not taken yet (null: erased); they stand here all the same. */
  waiting: string | null | undefined;
  onTyping(typing: boolean): void;
  /** Resolves to whether the history took it. */
  onKeep(comment: string): Promise<boolean>;
  /** The field was left by a key: the keys are the window's again. */
  onDone(): void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  // The previous save can still be in the queue when the field opens again.
  // Show the latest submission until its own write finishes, even for an erase.
  const [pending, setPending] = useState<{ text: string } | null>(() =>
    waiting === undefined ? null : { text: waiting ?? "" },
  );
  const [draft, setDraft] = useState<string | null>(null);
  const before = useRef("");
  // Being written and not handed over: a step or the window's end takes the field away
  // with the keys still in it, and a field taken away is not always told it lost them.
  const unsaved = useRef<string | null>(null);
  const keep = useRef(onKeep);
  keep.current = onKeep;
  useLayoutEffect(
    () => () => {
      if (unsaved.current !== null)
        void keep.current(keptComment(unsaved.current));
      unsaved.current = null;
    },
    [],
  );
  const value = draft ?? pending?.text ?? solve.comment ?? "";
  // The field is as tall as its text, up to a few lines (design/solve-window.css).
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again when the text or the cell height changes.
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
    // The cell can get shorter without changing the prefix. Its padding
    // changes the field's content box even while the inline height stays put.
    let minimum = getComputedStyle(area).minHeight;
    let frame = 0;
    const room = new ResizeObserver(() => {
      const next = getComputedStyle(area).minHeight;
      if (next !== minimum) {
        minimum = next;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(fit);
      }
      more();
    });
    room.observe(area);
    area.addEventListener("scroll", more, { passive: true });
    return () => {
      watch.disconnect();
      room.disconnect();
      cancelAnimationFrame(frame);
      area.removeEventListener("scroll", more);
    };
  }, [value, withAdvice]);
  // Read from its start again, where it is longer than its field. Not as the focus goes: on
  // a phone the row is hidden at that moment (design/solve-plate.css), and nothing scrolls.
  const written = draft === null;
  useLayoutEffect(() => {
    if (written && field.current) field.current.scrollTop = 0;
  }, [written]);
  return (
    <label data-part="solve-window-comment" data-cell>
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
        maxLength={COMMENT_LIMIT}
        value={value}
        onChange={(change) => {
          const { value: text } = change.currentTarget;
          setDraft(text);
          unsaved.current = text === before.current ? null : text;
        }}
        onFocus={(focus) => {
          before.current = focus.currentTarget.value;
          setDraft(before.current);
          onTyping(true);
        }}
        onBlur={(blur) => {
          setDraft(null);
          unsaved.current = null;
          onTyping(false);
          // Kept as written, its lines too; only the empty room round it goes.
          if (blur.currentTarget.value === before.current) return;
          const next = keptComment(blur.currentTarget.value);
          const submission = { text: next };
          setPending(submission);
          void onKeep(next).then((taken) => {
            if (taken)
              setPending((last) => (last === submission ? null : last));
          });
        }}
        onKeyDown={(key) => {
          // The input method's own: a word taken or given up, not the comment. WebKit
          // sends the one that ends a word after the composition, as key 229.
          if (key.nativeEvent.isComposing || key.keyCode === 229) return;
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
