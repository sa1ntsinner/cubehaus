import {
  eventInfo,
  formatAverage,
  formatTime,
  hasTimePenalty,
  penaltyOf,
  type Solve,
} from "@cubehaus/core";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { AppState, AppView } from "../app-state";
import { formatSolveLine } from "../average-copy";
import { leaveSheet, sheetVeil, veilOf } from "../feel/sheet";
import { reducedMotion, SPRINGS, springCurve } from "../feel/spring";
import { useScrub } from "../input/use-scrub";
import { actionKey } from "../keys/keymap";
import { reconSize } from "../recon";
import { Drawing, useDrawing } from "../scramble/Picture.tsx";
import { movesUpTo, pictureSupport } from "../scramble/picture";
import type { Text } from "../text";
import { formatFileResult, spokenResult } from "./file-result";
import { ReconEditor, ReconSummary } from "./Reconstruction";
import { Moves, noteOf, SplitLine, solveDate } from "./Timer";
import "../design/solve-window.css";

/** At this width and under the window is a sheet at the foot (design/solve-window.css). */
const SHEET = "(max-width: 699px)";
/** The share of its size the window starts from and leaves to, at the line it came from. */
const FROM_SCALE = 0.62;
/** A sideways swipe this long, or this fast (px per ms), steps to the next solve. */
const STEP_PX = 64;
const STEP_SPEED = 0.45;

type Box = { left: number; top: number; width: number; height: number };

const coarse = () =>
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
const isSheet = () =>
  typeof matchMedia === "function" && matchMedia(SHEET).matches;

/** The line of a solve in the file behind the window, when it is drawn there. */
function lineOf(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `main [data-part="solves"] > li[data-solve-id="${CSS.escape(id)}"]`,
  );
}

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
  onLeave,
  onClose,
  onRepeat,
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
  /**
   * Called as the window starts to go, on a pointer's screen: from here the keys are the
   * page's again, so a Space pressed right after Esc starts the next attempt.
   */
  onLeave?: (() => void) | undefined;
  /** Called once the window has left; `id` is the solve it ended on, if it is still there. */
  onClose(id: string | undefined): void;
  /** Solve again: the timer takes this solve's scramble. Left out where it cannot. */
  onRepeat?: (() => void) | undefined;
}) {
  const modal = useRef<HTMLDialogElement>(null);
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
  const leaving = useRef(false);
  const ended = useRef(false);
  /** Ends a leave under way at once. */
  const endNow = useRef<(() => void) | null>(null);
  const outside = useRef(false);
  const closed = useRef(onClose);
  closed.current = onClose;
  const left = useRef(onLeave);
  left.current = onLeave;
  const finder = useRef(find);
  finder.current = find;
  const [edge, setEdge] = useState<-1 | 0 | 1>(0);

  /** Sends the window back where it came from, then tells the owner. */
  const leave = useCallback((then?: () => void) => {
    const dialog = modal.current;
    if (leaving.current) return;
    leaving.current = true;
    const id = kept.current?.solve.id;
    const done = () => {
      if (ended.current) return;
      ended.current = true;
      then?.();
      closed.current(id && finder.current(id) ? id : undefined);
    };
    endNow.current = done;
    if (!dialog || reducedMotion()) {
      done();
      return;
    }
    dialog.setAttribute("data-leaving", "");
    const free = () => {
      // Opened over another sheet (the whole session's list), it stays as it is: that
      // sheet is modal still, and the keys are not the timer's.
      if (dialog.parentElement?.closest("dialog[open]")) return;
      // No longer modal while it goes: the page behind is live and takes the keys. `open`
      // is put back by hand, since show() would move the focus into the window again.
      dialog.close();
      dialog.setAttribute("open", "");
      left.current?.();
    };
    if (isSheet()) {
      if (coarse()) {
        leaveSheet(dialog, done);
        return;
      }
      free();
      const from = getComputedStyle(dialog).translate;
      for (const running of dialog.getAnimations()) running.cancel();
      void Promise.all([
        dialog.animate(
          [
            { translate: from === "none" ? "0 0" : from },
            { translate: "0 100%" },
          ],
          { duration: 200, easing: "cubic-bezier(0.4, 0, 0.7, 0.2)" },
        ).finished,
        fade(veilOf(dialog), 0, 200),
      ]).then(done, done);
      return;
    }
    const style = getComputedStyle(dialog);
    const from = { transform: style.transform, opacity: style.opacity };
    for (const running of dialog.getAnimations()) running.cancel();
    free();
    const line = id ? finder.current(id) : null;
    setOrigin(dialog, line ? boxOf(line) : null);
    void Promise.all([
      dialog.animate(
        [from, { transform: `scale(${FROM_SCALE})`, opacity: 0 }],
        { duration: 170, easing: "cubic-bezier(0.4, 0, 0.7, 0.2)" },
      ).finished,
      fade(veilOf(dialog), 0, 170),
    ]).then(done, done);
  }, []);

  // Opened: the page behind goes out of focus and the window comes from its line.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once, as the window opens.
  useLayoutEffect(() => {
    const dialog = modal.current;
    if (!dialog) return;
    dialog.showModal();
    // The keys are the window's from the start; no control is ringed until Tab is pressed.
    dialog
      .querySelector<HTMLElement>('[data-part="solve-window-box"]')
      ?.focus({ preventScroll: true });
    const unveil = sheetVeil(dialog);
    const veil = veilOf(dialog);
    const reduced = reducedMotion();
    if (reduced) {
      dialog.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
      void fade(veil, 1, 120, 0);
    } else if (isSheet()) {
      const curve = springCurve(SPRINGS.sheet);
      dialog.animate([{ translate: "0 100%" }, { translate: "0 0" }], {
        duration: curve.duration,
        easing: curve.easing,
      });
      // On a touch screen the veil comes with the sheet's own spring (feel/sheet.ts).
      if (!coarse()) void fade(veil, 1, 200, 0);
    } else {
      const curve = springCurve(SPRINGS.snappy);
      setOrigin(dialog, opener?.isConnected ? boxOf(opener) : null);
      dialog.animate(
        [{ transform: `scale(${FROM_SCALE})` }, { transform: "none" }],
        { duration: curve.duration, easing: curve.easing },
      );
      dialog.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 140,
        easing: "ease-out",
      });
      void fade(veil, 1, 200, 0);
    }
    return () => {
      unveil();
      if (dialog.open) dialog.close();
    };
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

  /**
   * A second Escape while the window goes. Over another sheet that Escape was meant for
   * the sheet: the window is gone at once and the sheet is told.
   */
  const passOn = (dialog: HTMLDialogElement) => {
    if (ended.current) return;
    const under = dialog.parentElement?.closest("dialog[open]");
    if (!under) return;
    endNow.current?.();
    under.dispatchEvent(new Event("cancel", { cancelable: true }));
  };

  const shown = kept.current;
  if (!shown) return null;
  const { solve, no } = shown;

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes it, as the press outside does.
    <dialog
      ref={modal}
      data-part="solve-window"
      data-layout="solve"
      data-no-timer
      data-penalty={penaltyOf(solve)}
      aria-label={`${words.solveNo(no)}, ${spokenResult(solve, precision)}`}
      onCancel={(event) => {
        event.preventDefault();
        if (leaving.current) passOn(event.currentTarget);
        else leave();
      }}
      onClose={(event) => {
        // The browser may close the dialog itself on a second Escape, without asking.
        if (leaving.current) passOn(event.currentTarget);
      }}
      onPointerDown={(down) => {
        outside.current = down.target === down.currentTarget;
      }}
      onClick={(click) => {
        // The page behind it: a press and release there closes the window. A selection
        // dragged out of the window ends there too, and closes nothing.
        if (click.target === click.currentTarget && outside.current) leave();
        outside.current = false;
      }}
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
      />
    </dialog>
  );
}

function boxOf(element: Element): Box {
  // The whole line where the press was on a line of the file, not the figures alone.
  const box = (element.closest("li") ?? element).getBoundingClientRect();
  return { left: box.left, top: box.top, width: box.width, height: box.height };
}

/**
 * The point the window grows from and goes back to: the middle of that line, in the
 * window's own box. Read while the window stands still, so the box is its laid-out one.
 */
function setOrigin(dialog: HTMLElement, from: Box | null) {
  if (!from) {
    dialog.style.transformOrigin = "50% 50%";
    return;
  }
  const box = dialog.getBoundingClientRect();
  dialog.style.transformOrigin = `${from.left + from.width / 2 - box.left}px ${
    from.top + from.height / 2 - box.top
  }px`;
}

function fade(
  element: HTMLElement | undefined,
  to: 0 | 1,
  duration: number,
  from?: number,
): Promise<unknown> {
  if (!element) return Promise.resolve();
  const start = from ?? Number(getComputedStyle(element).opacity);
  for (const running of element.getAnimations()) running.cancel();
  element.style.opacity = String(to);
  return element.animate([{ opacity: start }, { opacity: to }], {
    duration,
    easing: "ease-out",
  }).finished;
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
}) {
  const precision = view.settings.precision;
  const keymap = view.keymap;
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
  // The window as the reconstruction editor (screens/Reconstruction.tsx), for this solve.
  const cube = reconSize(solve);
  const [editing, setEditing] = useState<string | null>(
    startEditing ? solve.id : null,
  );
  const recon = cube !== undefined && editing === solve.id;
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
    else if (actionKey(keymap, "solve.reconstruct", key)) {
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
          aria-label={words.earlierSolve}
          title={words.earlierSolve}
          aria-disabled={first || undefined}
          onClick={() => onStep(-1)}
        />
        <p data-part="solve-window-meta">
          <span data-part="solve-window-no">{words.solveNo(no)}</span>
        </p>
        <button
          type="button"
          data-action="solve-later"
          aria-label={words.laterSolve}
          title={words.laterSolve}
          aria-disabled={last || undefined}
          onClick={() => onStep(1)}
        />
        <button
          type="button"
          data-action="dialog-close"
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
                  !Number.isNaN(value) && (
                    <span key={name} data-slot={name}>
                      <span data-part="slot-name">{words[name]}</span>{" "}
                      <span data-stat={name}>
                        {formatAverage(value, { precision })}
                      </span>
                    </span>
                  ),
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
          <p data-part="solve-window-facts">
            <time dateTime={new Date(solve.startedAt).toISOString()}>
              {solveDate(solve.startedAt, words.language)}
            </time>
            {solve.inspectionMs !== null && kind === "time" && (
              <span data-fact="inspection">
                {words.solveWindow.inspection}{" "}
                {formatTime(solve.inspectionMs, { precision })}
              </span>
            )}
          </p>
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
          onKeep={(next) => void app.setComment(solve, next)}
          onDone={() => box.current?.focus({ preventScroll: true })}
        />
        {cube !== undefined && !hasRecon && (
          // One quiet word: the editor is behind it, not on the solve's face.
          <button
            type="button"
            data-action="recon-open"
            onClick={() => turn(true)}
          >
            {words.recon.title}
          </button>
        )}
        {cube !== undefined && hasRecon && (
          <ReconSummary
            solve={solve}
            size={cube}
            words={words}
            precision={precision}
            onOpen={() => turn(true)}
          />
        )}
      </div>
      <div data-part="solve-window-actions">
        {again && (
          <button type="button" data-action="solve-repeat" onClick={again}>
            {words.repeat.action}
          </button>
        )}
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
        <button type="button" data-action="solve-copy" onClick={copy}>
          {/* Both words keep their room, so the row does not move when one gives way. */}
          <span data-shown={copied === null || undefined}>
            {words.solveWindow.copy}
          </span>
          <span data-shown={copied !== null || undefined} aria-hidden="true">
            {copied === "failed"
              ? words.history.copyFailed
              : words.history.copied}
          </span>
        </button>
        <button type="button" data-action="solve-delete" onClick={remove}>
          {words.deleteSolve}
        </button>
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
  onKeep(comment: string): void;
  /** The field was left by a key: the keys are the window's again. */
  onDone(): void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(solve.comment ?? "");
  const [typing, setTyping] = useState(false);
  // A comment changed elsewhere (an undo) shows; one being typed is left alone.
  const stored = useRef(solve.comment);
  if (stored.current !== solve.comment) {
    stored.current = solve.comment;
    if (!typing) setValue(solve.comment ?? "");
  }
  // The field is as tall as its text, up to a few lines (design/solve-window.css).
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again when the text changes.
  useLayoutEffect(() => {
    const area = field.current;
    if (!area) return;
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight}px`;
  }, [value]);
  return (
    <label data-part="solve-window-comment" data-filled={value !== ""}>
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
        onChange={(change) => setValue(change.currentTarget.value)}
        onFocus={() => {
          setTyping(true);
          onTyping(true);
        }}
        onBlur={(blur) => {
          setTyping(false);
          onTyping(false);
          // Kept as written, its lines too; only the empty room round it goes.
          const next = keptComment(blur.currentTarget.value);
          setValue(next);
          if (next !== (solve.comment ?? "")) onKeep(next);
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
            key.currentTarget.value = solve.comment ?? "";
            setValue(solve.comment ?? "");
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
