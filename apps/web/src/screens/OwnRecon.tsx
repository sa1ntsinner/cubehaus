import { eventInfo, type Solve } from "@cubehaus/core";
import { countMoves, parseReconstruction } from "@cubehaus/cube";
import { holdingFaces } from "@cubehaus/cube/holding";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AppState, AppView } from "../app-state";
import { reducedMotion, SPRINGS, springCurve } from "../feel/spring";
import { actionKey } from "../keys/keymap";
import { typeLatin } from "../keys/latin";
import {
  CUBES,
  draftSolve,
  isEmpty,
  keepDraft,
  type OwnDraft,
  ownState,
  readDraft,
  saveCheck,
} from "../own-recon";
import { shareBlock } from "../recon";
import { Drawing, useDrawing } from "../scramble/Picture.tsx";
import type { Text } from "../text";
import { Choice } from "./Choice";
import { formatFileResult } from "./file-result";
import { eventMarks } from "./PuzzleGlyph";
import { ReconEditor, ReconSummary } from "./Reconstruction";
import { ShareButton } from "./ShareButton";
import { Moves } from "./Timer";
import { isSheet, useWindowShell } from "./window-shell";
import "../design/solve-window.css";
import "../design/own-recon.css";

const storage = (): Storage | null => {
  try {
    return localStorage;
  } catch {
    return null;
  }
};

/**
 * A reconstruction for the person's own scramble (DESIGN.md section 8a, *Your own
 * scramble*): the solve's window with nothing stored behind it yet. The scramble and the
 * time are typed where a solve shows them, the cube stands at the scramble as soon as it
 * reads, and the reconstruction is the same editor a timed solve has. Everything is kept
 * on the device as it is typed; `Add to session` makes it a solve, entered by hand.
 */
export function OwnRecon({
  app,
  view,
  words,
  opener,
  onLeave,
  onClose,
  onSave,
}: {
  app: AppState;
  view: AppView;
  words: Text;
  opener: HTMLElement | null;
  onLeave?: (() => void) | undefined;
  onClose(): void;
  /** Makes the draft a solve; resolves once it is stored. */
  onSave(draft: OwnDraft): Promise<void>;
}) {
  const { leave, shell } = useWindowShell({
    opener,
    home: () => (opener?.isConnected ? opener : null),
    onLeave,
    onClose: () => onClose(),
  });
  const [draft, setDraft] = useState(() => readDraft(storage()));
  const latest = useRef(draft);
  const update = (change: Partial<OwnDraft>) => {
    const next = { ...latest.current, ...change };
    latest.current = next;
    keepDraft(storage(), next);
    setDraft(next);
  };
  const session = view.current;
  const precision = view.settings.precision;
  const state = ownState(draft, session?.event);
  const startedAt = useRef(Date.now());
  const solve = useMemo(
    () => draftSolve(draft, session ?? null, startedAt.current),
    [draft, session],
  );
  const moves = useMemo(
    () => countMoves(parseReconstruction(draft.text, state.size), "stm"),
    [draft.text, state.size],
  );
  const timed = state.time.kind === "time";
  const label = eventInfo(state.event).label;

  const [editing, setEditing] = useState(false);
  const [asked, setAsked] = useState<"time" | null>(null);
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  const [saving, setSaving] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const scrambleField = useRef<HTMLTextAreaElement>(null);
  const timeField = useRef<HTMLInputElement>(null);
  const [scrambleFocus, setScrambleFocus] = useState(false);
  const errorId = useId();
  const readable = state.scramble !== "" && state.invalid.length === 0;
  const reads = state.scramble !== "";

  // The window turns into the editor and back as the solve's window does: its size kept
  // on a wide screen, the sheet's edge travelling on a phone.
  const moved = useRef<{ height: number } | null>(null);
  const turn = (to: boolean) => {
    if (to && !reads) {
      scrambleField.current?.focus();
      return;
    }
    const dialog = box.current?.closest("dialog");
    if (dialog) {
      const height = dialog.getBoundingClientRect().height;
      moved.current = { height };
      dialog.style.height = to && !isSheet() ? `${height}px` : "";
    }
    setEditing(to);
  };
  useLayoutEffect(() => {
    const from = moved.current;
    moved.current = null;
    const dialog = box.current?.closest("dialog");
    if (!dialog) return;
    if (!editing) {
      dialog.style.height = "";
      if (from) box.current?.focus({ preventScroll: true });
    }
    if (!from || reducedMotion()) return;
    const curve = springCurve(SPRINGS.snappy);
    if (isSheet()) {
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
  }, [editing]);

  // Opened with nothing in it, the scramble is what comes first.
  useEffect(() => {
    if (latest.current.scramble.trim() === "")
      scrambleField.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  // The field is as tall as the scramble, up to a few lines.
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again when the text changes.
  useLayoutEffect(() => {
    const area = scrambleField.current;
    if (!area) return;
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight}px`;
  }, [draft.scramble, scrambleFocus, editing]);

  const head = `${timed ? `${formatFileResult(solve, precision)}  ` : ""}${label}`;
  const block = () =>
    shareBlock({
      head,
      scramble: state.scramble,
      text: draft.text,
      size: state.size,
      method: "cfop",
      metric: "stm",
      timeMs: solve.timeMs,
      language: words.language,
    });
  const copy = () => {
    navigator.clipboard.writeText(block()).then(
      () => setCopied("done"),
      () => setCopied("failed"),
    );
  };
  const save = () => {
    const check = saveCheck(latest.current, moves);
    if (check === "scramble") {
      scrambleField.current?.focus();
      return;
    }
    if (check === "time") {
      setAsked("time");
      timeField.current?.focus();
      return;
    }
    if (check === "moves") {
      turn(true);
      return;
    }
    if (saving) return;
    setSaving(true);
    void onSave(latest.current).then(
      () => {
        keepDraft(storage(), { scramble: "", time: "", text: "", size: null });
        leave();
      },
      () => setSaving(false),
    );
  };
  const clear = () => {
    update({ scramble: "", time: "", text: "", size: null });
    setAsked(null);
    // Shown again once the empty draft is drawn.
    requestAnimationFrame(() => scrambleField.current?.focus());
  };

  const keys = (key: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = key.target;
    if (
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLInputElement
    )
      return;
    if (actionKey(view.keymap, "solve.reconstruct", key)) {
      key.preventDefault();
      key.stopPropagation();
      turn(true);
    }
  };

  const timeWord =
    state.time.kind === "invalid"
      ? words.own.badTime
      : asked === "time" && !timed
        ? words.own.needTime
        : null;
  const cube = CUBES[state.size] ?? "333";
  const pictures = eventMarks(
    Object.values(CUBES),
    holdingFaces(view.settings.holding),
  );
  const puzzleMarks = Object.fromEntries(
    Object.entries(CUBES).map(([size, event]) => [size, pictures[event]]),
  );

  if (editing)
    return (
      <dialog
        {...shell}
        data-part="solve-window"
        data-own
        aria-label={words.own.title}
      >
        <div
          ref={box}
          data-part="solve-window-box"
          data-window-box
          data-mode="recon"
          data-no-sheet-pull
          tabIndex={-1}
        >
          <ReconEditor
            app={app}
            solve={solve}
            size={state.size}
            no={0}
            words={words}
            precision={precision}
            meta={
              <>
                <span data-part="solve-window-no">{label}</span>
                {timed && (
                  <span data-part="recon-result">
                    {formatFileResult(solve, precision)}
                  </span>
                )}
              </>
            }
            copyHead={head}
            onKeep={(text) => update({ text })}
            onBack={() => turn(false)}
            onClose={() => leave()}
          />
        </div>
      </dialog>
    );

  return (
    <dialog
      {...shell}
      data-part="solve-window"
      data-own
      aria-label={words.own.title}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the window's own keys, over its controls. */}
      <div
        ref={box}
        data-part="solve-window-box"
        data-window-box
        data-mode="own"
        tabIndex={-1}
        onKeyDown={keys}
      >
        <header data-part="solve-window-head">
          <p data-part="solve-window-meta">{words.own.title}</p>
          <button
            type="button"
            data-action="dialog-close"
            data-look="icon"
            aria-label={words.close}
            title={words.close}
            onClick={() => leave()}
          />
        </header>
        <div data-part="solve-window-body">
          <div data-part="own-scramble" data-event={cube}>
            {/* The moves in their colours once they read; the field while it is written. */}
            {readable && !scrambleFocus && (
              <button
                type="button"
                data-part="solve-window-scramble"
                data-action="own-scramble-edit"
                data-event={cube}
                aria-label={`${words.own.scramble}: ${state.scramble}`}
                onClick={() => {
                  setScrambleFocus(true);
                  requestAnimationFrame(() => scrambleField.current?.focus());
                }}
              >
                <Moves line={state.scramble} event={cube} upto={null} />
              </button>
            )}
            <textarea
              ref={scrambleField}
              data-part="own-scramble-field"
              data-shown={!readable || scrambleFocus || undefined}
              name="own-scramble"
              rows={1}
              aria-label={words.own.scramble}
              aria-invalid={state.invalid.length > 0 || undefined}
              aria-describedby={errorId}
              placeholder={words.own.scramble}
              spellCheck={false}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              enterKeyHint="next"
              maxLength={4000}
              value={draft.scramble}
              onFocus={() => setScrambleFocus(true)}
              onBlur={() => setScrambleFocus(false)}
              onChange={(change) =>
                update({ scramble: change.currentTarget.value })
              }
              onKeyDown={(key) => {
                typeLatin(key);
                // Enter goes on to the time: a scramble is one line of moves.
                if (key.key === "Enter" && !key.shiftKey) {
                  key.preventDefault();
                  timeField.current?.focus();
                }
              }}
            />
            <p data-part="own-scramble-note" id={errorId} role="status">
              {state.invalid.length > 0 &&
                words.own.notMoves(
                  state.invalid,
                  eventInfo(CUBES[state.size] ?? "333").label,
                )}
            </p>
          </div>
          <div data-part="solve-window-result">
            <input
              ref={timeField}
              data-part="own-time"
              name="own-time"
              aria-label={words.own.time}
              aria-invalid={state.time.kind === "invalid" || undefined}
              placeholder={`0${precision === 3 ? ".000" : ".00"}`}
              inputMode="decimal"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="done"
              maxLength={16}
              value={draft.time}
              onChange={(change) => {
                setAsked(null);
                update({ time: change.currentTarget.value });
              }}
              onKeyDown={(key) => {
                if (key.key === "Enter") {
                  key.preventDefault();
                  turn(true);
                }
              }}
            />
            <p data-part="own-time-note" role="status">
              {timeWord}
            </p>
            <p data-part="own-puzzle">
              <Choice
                value={state.size}
                aria-label={words.own.puzzle}
                data-look="menu"
                data-action="own-puzzle"
                marks={puzzleMarks}
                onChange={(value) => update({ size: Number(value) })}
              >
                {Object.entries(CUBES).map(([size, event]) => (
                  <option key={size} value={size}>
                    {eventInfo(event).label}
                  </option>
                ))}
              </Choice>
            </p>
          </div>
          <OwnPicture event={cube} scramble={readable ? state.scramble : ""} />
        </div>
        {(draft.text ?? "").trim() !== "" && (
          <div data-part="solve-window-notes">
            <ReconSummary
              solve={solve}
              size={state.size}
              words={words}
              precision={precision}
              onOpen={() => turn(true)}
            />
          </div>
        )}
        <div data-part="solve-window-actions">
          {(draft.text ?? "").trim() === "" && (
            <button
              type="button"
              data-action="recon-open"
              data-look="plate"
              aria-disabled={!reads || undefined}
              onClick={() => turn(true)}
            >
              {words.recon.title}
            </button>
          )}
          <button
            type="button"
            data-action="own-save"
            data-look="plate"
            data-waiting={
              saveCheck(draft, moves) !== "ok" || saving || undefined
            }
            title={session ? `${words.own.save}: ${session.name}` : undefined}
            onClick={save}
          >
            {words.own.save}
          </button>
          {moves > 0 && readable && (
            <button
              type="button"
              data-action="solve-copy"
              data-look="plate"
              data-size="compact"
              onClick={copy}
            >
              <span data-shown={copied === null || undefined}>
                {words.solveWindow.copy}
              </span>
              <span
                data-shown={copied !== null || undefined}
                aria-hidden="true"
              >
                {copied === "failed"
                  ? words.history.copyFailed
                  : words.history.copied}
              </span>
            </button>
          )}
          {moves > 0 && readable && (
            <ShareButton
              label={words.solveWindow.share}
              look={{ "data-look": "plate", "data-size": "compact" }}
              text={block}
            />
          )}
          {!isEmpty(draft) && (
            <button
              type="button"
              data-action="own-clear"
              data-look="plate"
              data-size="compact"
              data-tone="quiet"
              onClick={clear}
            >
              {words.own.clear}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}

/** The cube as the scramble leaves it; solved while there is no scramble yet. */
function OwnPicture({
  event,
  scramble,
}: {
  event: Solve["event"];
  scramble: string;
}) {
  const drawing = useDrawing(event, scramble);
  return (
    <div data-part="solve-window-picture" data-event={event}>
      {drawing && <Drawing drawing={drawing} scramble={scramble} />}
    </div>
  );
}
