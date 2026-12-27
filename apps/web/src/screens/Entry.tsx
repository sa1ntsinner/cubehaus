import {
  eventInfo,
  formatMoves,
  formatSolve,
  multiLimitMs,
  multiPoints,
  newId,
  parseTime,
  type Session,
  type Solve,
} from "@cubehaus/core";
import { checkFewestMoves } from "@cubehaus/scramble/cubing";
import { useEffect, useId, useRef, useState } from "react";
import { fmClock } from "../entry-clock";
import { watchSleep } from "../input/slept";
import { isTouchPhone } from "../input/touch-screen";
import { actionKey, type Keymap } from "../keys/keymap";
import { typeLatin } from "../keys/latin";
import type { Text } from "../text";

type MultiFields = { solved: string; attempted: number };
type EntryResult = { solve: Solve; feedback?: string } | { error: string };

export async function prepareEntry(
  session: Pick<Session, "id" | "event">,
  scramble: string,
  value: string,
  startedAt: number,
  words: Text,
  multi?: MultiFields,
): Promise<EntryResult> {
  const solve: Solve = {
    id: newId(startedAt),
    sessionId: session.id,
    event: session.event,
    input: "manual",
    scramble,
    startedAt,
    inspectionMs: null,
    comment: null,
    timeMs: 0,
    plus2: 0,
    dnf: false,
  };

  const kind = eventInfo(session.event).kind;
  if (kind === "moves") {
    const checked = await checkFewestMoves(scramble, value);
    solve.solution = value;
    if ("moves" in checked) {
      solve.moves = checked.moves;
      return { solve, feedback: formatMoves(checked.moves) };
    }
    solve.dnf = true;
    const reason = checked.dnf;
    const feedback =
      reason === "Solution exceeds 80 ETM"
        ? words.fmcOver
        : reason.startsWith("Invalid move: ")
          ? words.entry.invalidMove(reason.slice("Invalid move: ".length))
          : words.entry.unsolved;
    return { solve, feedback };
  }

  const time = parseTime(value);
  if ("error" in time) return { error: words.entry.invalidTime };
  Object.assign(solve, time);
  if (kind === "time") return { solve };
  if (!multi) return { error: words.entry.invalidAttempted };

  const solved = Number(multi.solved);
  const attempted = multi.attempted;
  if (!Number.isSafeInteger(attempted) || attempted < 2)
    return { error: words.entry.invalidAttempted };
  if (
    !/^\d+$/.test(multi.solved) ||
    !Number.isSafeInteger(solved) ||
    solved > attempted
  )
    return { error: words.entry.invalidCount };

  solve.cubesSolved = solved;
  solve.cubesAttempted = attempted;
  solve.timeMs = Math.min(solve.timeMs, multiLimitMs(attempted));
  if (multiPoints(solved, attempted) === null) {
    solve.dnf = true;
    return { solve, feedback: words.mbfDnf };
  }
  return { solve, feedback: formatSolve(solve) };
}

function FewestClock({ words }: { words: Text }) {
  const [started, setStarted] = useState<number>();
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (started === undefined) return;
    const tick = () => {
      const elapsed = Math.max(0, performance.now() - started);
      setElapsed(elapsed);
      if (fmClock(elapsed).over) clearInterval(interval);
    };
    const interval = setInterval(tick, 100);
    // The hour goes on while a locked phone sleeps, though its clock does not.
    const awake = watchSleep((ms) => setStarted(started - ms));
    return () => {
      clearInterval(interval);
      awake();
    };
  }, [started]);
  const clock = fmClock(elapsed);
  return (
    <>
      <output
        data-part="fm-clock"
        // The hour counts down in silence, as the timer's figures run.
        aria-live="off"
        data-warn={clock.warn}
        data-over={clock.over}
      >
        {clock.text}
      </output>
      <button
        type="button"
        data-action="fm-start"
        data-look="plate"
        data-size="compact"
        disabled={started !== undefined}
        onClick={() => setStarted(performance.now())}
      >
        {words.entry.startClock}
      </button>
    </>
  );
}

/** "5/7", "5 / 7": solved and attempted; anything else is not a pair. */
export function splitCount(
  value: string,
): { solved: string; attempted: string } | null {
  const pair = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(value);
  return pair
    ? { solved: pair[1] as string, attempted: pair[2] as string }
    : null;
}

/**
 * A phone typing a Fewest Moves solution (DESIGN.md section 13, 2026-11-27): the clock and
 * its word step back and the solution, with its word, comes to stand under the scramble.
 * iOS lays its keys over the page and pans it to reveal the field by where the field is
 * seen when it takes the focus: from its place under the clock it panned the whole page up
 * 215 pt, the scramble off the top, and even from under the scramble by more than a line.
 * So, as the comment line does (screens/Timer.tsx), the form waits unseen at the top of the
 * screen, where iOS pans nothing, until the keys are up (or, with a hardware keyboard,
 * 900 ms), then fades in under the scramble. Gives what undoes it.
 */
function placeForTyping(form: HTMLFormElement | null): () => void {
  const main = form?.parentElement;
  if (!form || !main) return () => {};
  main.setAttribute("data-entry-typing", "");
  main.setAttribute("data-entry-waiting", "");
  const viewport = window.visualViewport;
  const root = document.documentElement;
  const place = (fallback: boolean) => {
    const inset = Number.parseFloat(
      root.style.getPropertyValue("--keyboard-inset"),
    );
    if (inset > 0 || fallback) {
      main.removeAttribute("data-entry-waiting");
      stop();
    }
  };
  const update = () => place(false);
  const fallback = window.setTimeout(() => place(true), 900);
  function stop() {
    window.clearTimeout(fallback);
    viewport?.removeEventListener("resize", update);
    viewport?.removeEventListener("scroll", update);
  }
  viewport?.addEventListener("resize", update);
  viewport?.addEventListener("scroll", update);
  update();
  return () => {
    stop();
    main.removeAttribute("data-entry-waiting");
    main.removeAttribute("data-entry-typing");
  };
}

export function Entry({
  session,
  scramble,
  words,
  keymap,
  onSave,
  onUndo,
  multi,
  awake = true,
}: {
  /** The last edit taken back, while there is nothing typed to take back. */
  onUndo?: () => void;
  /** The timer is the front screen with no sheet over it. */
  awake?: boolean;
  session: Session;
  scramble: string | null;
  words: Text;
  keymap?: Keymap;
  onSave: (solve: Solve) => void;
  multi:
    | {
        attempted: number;
        setAttempted: (count: number) => void;
        locked: boolean;
        measuredMs: number | undefined;
        discard: () => void;
      }
    | undefined;
}) {
  const kind = eventInfo(session.event).kind;
  const fieldId = useId();
  const [selection, setSelection] = useState<number | null>(0);
  const [value, setValue] = useState<string | null>(null);
  const [solved, setSolved] = useState("");
  const [attempted, setAttempted] = useState(String(multi?.attempted ?? ""));
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Solve>();
  const [checking, setChecking] = useState(false);
  const [clockRun, setClockRun] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  // Leaving the field puts the clock back a moment later: a press on Check moves the focus
  // out and back, and a tap on a word under the field must land where it was pressed.
  const untype = useRef<ReturnType<typeof setTimeout>>(undefined);
  const typed = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      clearTimeout(untype.current);
      typed.current?.();
    },
    [],
  );
  // Typing is the way in: the field takes the keyboard on arrival, unless the person has
  // put it somewhere of their own, and keeps it through a check that disables it.
  const refocus = useRef(false);
  // The timer stays mounted asleep under other screens: arrival is its waking too, and
  // nothing is taken while it sleeps or a sheet is open over it.
  useEffect(() => {
    if (!awake) return;
    const active = document.activeElement;
    if (
      matchMedia("(hover: hover)").matches &&
      (!active || active === document.body || active.tagName === "MAIN")
    )
      fieldRef.current?.focus({ preventScroll: true });
  }, [awake]);
  useEffect(() => {
    if (checking || !refocus.current) return;
    refocus.current = false;
    fieldRef.current?.focus({ preventScroll: true });
  }, [checking]);
  const measuredMs = multi?.measuredMs;
  // A time just measured, or brought back by Undo, is the one in the field, not what was
  // typed there before it.
  useEffect(() => {
    if (measuredMs !== undefined) setValue(null);
  }, [measuredMs]);
  const input =
    value ?? (measuredMs === undefined ? "" : (measuredMs / 1000).toFixed(3));
  const attemptedInput = multi?.locked ? String(multi.attempted) : attempted;
  const countChanged =
    !!multi &&
    (!/^\d+$/.test(attemptedInput) ||
      Number(attemptedInput) !== multi.attempted);
  const timerRunning = multi?.locked && measuredMs === undefined;
  const shownPreview = preview?.scramble === scramble ? preview : undefined;

  function updateCaret(field: HTMLInputElement) {
    const { selectionStart, selectionEnd, scrollWidth, clientWidth } = field;
    setSelection(
      selectionStart === selectionEnd && scrollWidth <= clientWidth
        ? selectionStart
        : null,
    );
  }

  function save(solve: Solve) {
    onSave(solve);
    setPreview(undefined);
    setValue(null);
    setSelection(0);
    setSolved("");
    if (multi) setAttempted(String(multi.attempted));
    setError("");
    if (kind === "moves") setClockRun((value) => value + 1);
  }

  async function submit() {
    // "5/7" in a count field reads as 5 solved of 7, as a result is written.
    const pair = multi ? (splitCount(solved) ?? splitCount(attempted)) : null;
    let solvedNow = solved;
    let typedCount = attemptedInput;
    if (pair && !multi?.locked) {
      solvedNow = pair.solved;
      typedCount = pair.attempted;
      setSolved(pair.solved);
      setAttempted(pair.attempted);
    } else if (pair) {
      // The count is fixed while its attempt is timed: "5/7" must name that count.
      if (Number(pair.attempted) !== multi?.attempted) {
        setError(words.entry.invalidCount);
        return;
      }
      solvedNow = pair.solved;
    }
    const changed =
      !!multi &&
      (!/^\d+$/.test(typedCount) || Number(typedCount) !== multi.attempted);
    if (multi && changed && !checking && !timerRunning) {
      // The scrambles on show are for the old count: the new one is applied first.
      setError(
        /^\d+$/.test(typedCount) && Number(typedCount) >= 2
          ? words.entry.countFirst(multi.attempted, Number(typedCount))
          : words.entry.invalidAttempted,
      );
      return;
    }
    if (scramble === null || checking || changed || timerRunning) return;
    if (shownPreview) {
      save(shownPreview);
      return;
    }
    setError("");
    setFeedback("");
    refocus.current = document.activeElement === fieldRef.current;
    setChecking(true);
    try {
      const result = await prepareEntry(
        session,
        scramble,
        input,
        Date.now(),
        words,
        multi && { solved: solvedNow, attempted: multi.attempted },
      );
      if (!form.current) return;
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setFeedback(result.feedback ?? "");
      if (kind === "moves") setPreview(result.solve);
      else save(result.solve);
    } catch {
      if (form.current) setError(words.entry.checkFailed);
    } finally {
      if (form.current) setChecking(false);
    }
  }

  function discard() {
    if (multi) {
      multi.discard();
      setAttempted(String(multi.attempted));
    }
    setValue(null);
    setSelection(0);
    setSolved("");
    setError("");
    setFeedback("");
  }

  const field = (
    <input
      ref={fieldRef}
      type="text"
      id={fieldId}
      data-part="entry-input"
      data-draw-caret={kind === "time" && selection !== null ? "" : undefined}
      placeholder={kind === "multi" ? "–" : undefined}
      value={input}
      autoComplete="off"
      // A time or a solution is not prose: iOS offered words over the keys ("I", "The").
      autoCorrect="off"
      spellCheck={false}
      disabled={checking || timerRunning}
      onFocus={({ currentTarget }) => {
        if (kind === "time") updateCaret(currentTarget);
        if (kind === "moves" && isTouchPhone()) {
          clearTimeout(untype.current);
          if (!typed.current) typed.current = placeForTyping(form.current);
        }
      }}
      onBlur={() => {
        if (kind !== "moves") return;
        clearTimeout(untype.current);
        untype.current = setTimeout(() => {
          typed.current?.();
          typed.current = null;
        }, 200);
      }}
      onSelect={
        kind === "time"
          ? ({ currentTarget }) => updateCaret(currentTarget)
          : undefined
      }
      onCompositionStart={
        kind === "time" ? () => setSelection(null) : undefined
      }
      onCompositionEnd={
        kind === "time"
          ? ({ currentTarget }) => updateCaret(currentTarget)
          : undefined
      }
      onKeyDown={kind === "moves" ? typeLatin : undefined}
      onChange={(event) => {
        setValue(event.currentTarget.value);
        if (kind === "time" && !(event.nativeEvent as InputEvent).isComposing)
          updateCaret(event.currentTarget);
        setPreview(undefined);
        setError("");
        setFeedback("");
      }}
    />
  );

  return (
    <form
      ref={form}
      data-part="entry"
      data-entry-dirty={
        !!(input || solved || countChanged || checking) || undefined
      }
      data-no-timer
      noValidate
      onKeyDown={(event) => {
        if (event.repeat || event.isDefaultPrevented()) return;
        if (event.key.length === 1 && !event.metaKey && !event.ctrlKey) return;
        if (
          measuredMs !== undefined &&
          actionKey(keymap ?? {}, "entry.discard", event)
        ) {
          event.preventDefault();
          event.stopPropagation();
          discard();
        } else if (
          onUndo &&
          !input &&
          !solved &&
          // From any empty field of a Multi-Blind: Escape leaves the keys in the count's.
          (event.target === fieldRef.current || (!!multi && !countChanged)) &&
          actionKey(keymap ?? {}, "undo", event)
        ) {
          event.preventDefault();
          event.stopPropagation();
          onUndo();
        } else if (actionKey(keymap ?? {}, "entry.submit", event)) {
          if (event.code === "Enter") return;
          event.preventDefault();
          event.stopPropagation();
          void submit();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {kind === "moves" && <FewestClock key={clockRun} words={words} />}
      {multi && (
        <>
          <label>
            {words.entry.attempted}
            <input
              // Text, not number: a number field drops the "/" of "5/7" and keeps 57.
              type="text"
              inputMode="numeric"
              autoComplete="off"
              data-part="cubes-attempted"
              placeholder="–"
              value={attemptedInput}
              disabled={multi.locked || checking}
              onChange={(event) => {
                setAttempted(event.currentTarget.value);
                setError("");
                setFeedback("");
              }}
            />
          </label>
          <button
            type="button"
            data-action="entry-scrambles"
            data-look="plate"
            data-size="compact"
            disabled={multi.locked || checking || !countChanged}
            onClick={() => {
              const pair = splitCount(attempted);
              if (pair) {
                setAttempted(pair.attempted);
                setSolved(pair.solved);
              }
              const typed = pair?.attempted ?? attempted;
              const count = Number(typed);
              if (
                !/^\d+$/.test(typed) ||
                !Number.isSafeInteger(count) ||
                count < 2
              ) {
                setError(words.entry.invalidAttempted);
                return;
              }
              multi.setAttempted(count);
            }}
          >
            {words.entry.scrambles}
          </button>
          <label>
            {words.entry.solved}
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              data-part="cubes-solved"
              placeholder="–"
              value={solved}
              disabled={checking || timerRunning}
              onChange={(event) => {
                setSolved(event.currentTarget.value);
                setError("");
                setFeedback("");
              }}
            />
          </label>
        </>
      )}
      <label htmlFor={fieldId}>
        {kind === "moves" ? words.entry.solution : words.entry.time}
        {kind === "time" ? (
          <span data-part="typed-time">
            {field}
            {selection !== null && (
              <span data-part="typed-caret-track" aria-hidden="true">
                <span>
                  {input.slice(0, selection)}
                  <i data-part="typed-caret" />
                  {input.slice(selection)}
                </span>
              </span>
            )}
          </span>
        ) : (
          field
        )}
      </label>
      <button
        type="submit"
        data-action="entry-save"
        data-look="plate"
        data-size="compact"
        disabled={scramble === null || checking || timerRunning}
      >
        {kind === "moves" && !shownPreview ? words.entry.check : words.save}
      </button>
      {measuredMs !== undefined && (
        <button
          type="button"
          data-look="plate"
          data-size="compact"
          onClick={discard}
        >
          {words.cancel}
        </button>
      )}
      {error && (
        <p role="alert" data-part="entry-error">
          {error}
        </p>
      )}
      <p data-heard role="status">
        {feedback}
      </p>
      {feedback && <p data-part="entry-feedback">{feedback}</p>}
    </form>
  );
}
