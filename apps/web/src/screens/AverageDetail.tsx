import type { Solve } from "@cubehaus/core";
import { parseStat, type StatId } from "@cubehaus/stats";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { AppState, AppView } from "../app-state";
import {
  copyStatWindow,
  describeStatWindow,
  formatStatWindow,
} from "../average-copy";
import { actionKey, type Keymap } from "../keys/keymap";
import type { Settings } from "../settings";
import type { Text } from "../text";
import { SolveWindow } from "./SolveWindow";
import "../design/average-detail.css";

const pageSize = 24;

export function AverageDetail({
  request,
  app,
  view,
  settings,
  keymap,
  words,
  onClose,
  onRepeat,
}: {
  request: { name: StatId; best: boolean; solve: Solve };
  app: AppState;
  /** With it, a line's time opens that solve in the solve window, over the list. */
  view?: AppView;
  settings: Pick<Settings, "language" | "precision">;
  keymap: Keymap;
  words: Text;
  onClose(): void;
  /** Solve again, from a solve opened here: the timer takes its scramble (App.tsx). */
  onRepeat?(): void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  // The solve open in its window: the time that was pressed, and what the timer showed.
  const [open, setOpen] = useState<{
    line: HTMLElement;
    before: string | undefined;
  } | null>(null);
  const repeating = useRef(false);
  const fallback = useRef<HTMLTextAreaElement>(null);
  const heading = useId();
  const [rows, setRows] = useState<readonly Solve[] | null>(null);
  const [first, setFirst] = useState(0);
  const [copy, setCopy] =
    useState<Awaited<ReturnType<typeof copyStatWindow>>>();
  const stat = useMemo(() => parseStat(request.name), [request.name]);
  const detail = useMemo(
    () =>
      rows && stat ? describeStatWindow(rows, stat, settings.precision) : null,
    [rows, stat, settings.precision],
  );
  const labels = words.averageDetail;

  useEffect(() => {
    const dialog = modal.current;
    dialog?.showModal();
    let active = true;
    void app.averageWindow(request.solve, request.name, request.best).then(
      (solves) => {
        if (active) setRows(solves);
      },
      () => {
        if (active) setRows([]);
      },
    );
    return () => {
      active = false;
      dialog?.close();
    };
  }, [app, request]);

  useEffect(() => {
    if (copy?.kind !== "fallback") return;
    fallback.current?.focus();
    fallback.current?.select();
  }, [copy]);

  function close() {
    modal.current?.close();
    onClose();
  }

  async function write() {
    if (!rows || !detail || !stat) return;
    const text = formatStatWindow(
      rows,
      stat,
      settings.language,
      settings.precision,
    );
    setCopy(
      await copyStatWindow(text, (value) =>
        navigator.clipboard.writeText(value),
      ),
    );
  }

  return (
    <dialog
      ref={modal}
      data-part="average-detail"
      data-no-timer
      aria-labelledby={heading}
      onCancel={(event) => {
        // The window over the list takes its own Escape.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      }}
      onKeyDown={(event) => {
        // The keys are the solve window's while it is open over the list.
        if (open) return;
        if (actionKey(keymap, "average.close", event)) {
          event.preventDefault();
          event.stopPropagation();
          close();
        } else if (
          actionKey(keymap, "average.copy", event) &&
          event.target !== fallback.current &&
          window.getSelection()?.isCollapsed !== false
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) void write();
        }
      }}
    >
      <section>
        <button type="button" data-action="dialog-close" onClick={close}>
          {words.backToTimer}
        </button>
        <h1 id={heading}>{detail?.title ?? request.name}</h1>
        <p data-heard role="status">
          {!detail
            ? rows
              ? labels.unavailable
              : labels.loading
            : copy?.kind === "copied"
              ? labels.copied
              : ""}
        </p>
        {!detail ? (
          <p>{rows ? labels.unavailable : labels.loading}</p>
        ) : copy?.kind === "fallback" ? (
          <label>
            {labels.fallback}
            <textarea
              ref={fallback}
              data-part="average-copy-text"
              readOnly
              value={copy.text}
            />
          </label>
        ) : (
          <>
            <button
              type="button"
              data-action="average-copy"
              onClick={() => void write()}
            >
              {labels.copy}
            </button>
            {copy?.kind === "copied" && <p>{labels.copied}</p>}
            <ol start={first + 1}>
              {detail.lines
                .slice(first, first + pageSize)
                .map((line, index) => (
                  <li
                    key={line.id}
                    data-solve-id={line.id}
                    data-dropped={line.dropped || undefined}
                    data-penalty={line.penalty}
                  >
                    <span aria-hidden="true">{first + index + 1}</span>
                    {view && !view.repeat ? (
                      <button
                        type="button"
                        data-action="average-solve"
                        aria-haspopup="dialog"
                        onClick={(click) => {
                          const pressed = click.currentTarget;
                          const before = view.shown?.solve.id;
                          void app
                            .showSolve(line.id)
                            .then(() => setOpen({ line: pressed, before }));
                        }}
                      >
                        {line.dropped ? `(${line.time})` : line.time}
                      </button>
                    ) : (
                      <span>{line.dropped ? `(${line.time})` : line.time}</span>
                    )}
                    <span>{line.scramble}</span>
                  </li>
                ))}
            </ol>
            {detail.lines.length > pageSize && (
              <nav aria-label={words.solveHistory}>
                <button
                  type="button"
                  disabled={first === 0}
                  onClick={() => setFirst(first - pageSize)}
                >
                  {labels.previous}
                </button>
                <button
                  type="button"
                  disabled={first + pageSize >= detail.lines.length}
                  onClick={() => setFirst(first + pageSize)}
                >
                  {labels.next}
                </button>
              </nav>
            )}
          </>
        )}
      </section>
      {open && view && (
        <SolveWindow
          app={app}
          view={view}
          words={words}
          opener={open.line}
          find={(id) =>
            modal.current?.querySelector<HTMLElement>(
              `li[data-solve-id="${CSS.escape(id)}"] button`,
            ) ?? null
          }
          onClose={() => {
            const { line, before } = open;
            setOpen(null);
            // Solve again: this list closes too, and the timer keeps that scramble.
            if (repeating.current) return;
            // The timer is left on what it showed before.
            void (before ? app.showSolve(before) : app.live());
            if (line.isConnected) line.focus({ preventScroll: true });
          }}
          onRepeat={
            onRepeat &&
            (() => {
              repeating.current = true;
              onRepeat();
            })
          }
        />
      )}
    </dialog>
  );
}
