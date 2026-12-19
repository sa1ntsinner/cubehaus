import type { SourceDecision, SourcePlan } from "@cubehaus/sync/choice";
import {
  type KeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { sheetExitMs } from "../feel/sheet";
import { type Device, deviceKind, devicePlatform } from "./client";
import { DeviceIcon } from "./DeviceIcon";
import { sourceWords, span } from "./source-words";
import { decision, initialTicks, outcome, sourceRows } from "./sources";
import "./source-sheet.css";

const reduced = () =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A number that rolls to its new value (220 ms), from wherever it stands. */
function useRolling(target: number) {
  const [shown, setShown] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    if (reduced() || current.current === target) {
      current.current = target;
      setShown(target);
      return;
    }
    const from = current.current;
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 220);
      const eased = 1 - (1 - t) ** 3;
      current.current = Math.round(from + (target - from) * eased);
      setShown(current.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}

/**
 * Which devices' solves to keep. One sheet: the devices with a tick each,
 * one live line with the outcome, one main action. Ticked devices are kept and merged; the
 * solves only unticked ones had go to the 30-day trash. Nothing is deleted here.
 */
export function SourceSheet({
  plan,
  devices,
  language,
  onConfirm,
  onCancel,
  onClosed,
}: {
  plan: SourcePlan;
  devices: readonly Device[];
  language: "en" | "ru";
  onConfirm(decision: SourceDecision): Promise<void>;
  onCancel(): Promise<void> | void;
  /** After the sheet has left. */
  onClosed(): void;
}) {
  const words = sourceWords(language);
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const rows = useMemo(
    () => sourceRows(plan, devices, deviceKind()),
    [plan, devices],
  );
  const [ticked, setTicked] = useState(() =>
    plan.mode === "first"
      ? new Set(rows.map((row) => row.key))
      : initialTicks(rows),
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [keepSimilar, keep] = useState(true);
  const similar =
    plan.mode === "first" ? rows.reduce((n, row) => n + row.shared, 0) : 0;
  const result = outcome(
    plan.mode,
    similar && keepSimilar ? rows.map((row) => ({ ...row, shared: 0 })) : rows,
    ticked,
  );
  const kept = useRolling(result.kept);
  const trash = useRolling(result.trash);
  const back = useRolling(result.back);
  const none = result.ticked === 0;

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    element?.querySelector("input")?.focus();
  }, []);

  function leave() {
    setLeaving(true);
    window.setTimeout(onClosed, reduced() ? 0 : sheetExitMs());
  }
  async function confirm() {
    if (busy || none) return;
    if (plan.mode === "later" && !result.changed) return leave();
    setBusy(true);
    setFailed(false);
    try {
      await onConfirm({
        ...decision(plan.mode, rows, ticked),
        ...(similar ? { keepSimilar } : {}),
      });
      leave();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  async function cancel() {
    if (busy) return;
    setBusy(true);
    try {
      await onCancel();
    } finally {
      leave();
    }
  }
  function keys(event: KeyboardEvent) {
    dialog.current?.setAttribute("data-keys", "");
    if (event.key === "Escape") {
      // Settings closes on Escape too: the sheet answers it and keeps it to itself.
      event.preventDefault();
      event.stopPropagation();
      void cancel();
      return;
    }
    if (event.key !== "Enter" || event.target instanceof HTMLButtonElement)
      return;
    event.preventDefault();
    event.stopPropagation();
    void confirm();
  }

  const here = devicePlatform();
  const hereName =
    here === "iPhone" ||
    here === "iPad" ||
    here === "Mac" ||
    here === "Windows PC"
      ? words[here]
      : words.here[deviceKind()];
  const main =
    plan.mode === "later"
      ? result.changed
        ? words.apply
        : words.done
      : result.ticked > 1
        ? words.merge
        : words.keep;
  const line = none ? words.none : words.outcome(kept, trash, back);

  return (
    <dialog
      ref={dialog}
      data-part="source-sheet"
      data-leaving={leaving || undefined}
      data-no-timer
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        void cancel();
      }}
    >
      <form
        onKeyDown={keys}
        onSubmit={(event) => {
          event.preventDefault();
          void confirm();
        }}
      >
        <h2 id={title}>{words.title}</h2>
        <ul data-part="source-list">
          {rows.map((row) => {
            const on = ticked.has(row.key);
            const name = row.current
              ? hereName
              : row.kind === "earlier"
                ? words.earlier
                : (row.name ?? "");
            const live = row.solves > 0;
            const count = live
              ? words.solves(row.solves)
              : words.inTrash(row.trashed);
            const when = live ? span(row.first, row.last, language) : "";
            return (
              <li key={row.key}>
                <label data-part="source-row" data-off={!on || undefined}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={busy}
                    aria-label={[name, count, when].filter(Boolean).join(", ")}
                    onChange={() =>
                      setTicked((previous) => {
                        const next = new Set(previous);
                        if (next.has(row.key)) next.delete(row.key);
                        else next.add(row.key);
                        return next;
                      })
                    }
                  />
                  <svg
                    aria-hidden="true"
                    data-part="source-check"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="3.75" y="3.75" width="16.5" height="16.5" rx="4" />
                    <path pathLength="1" d="m7.75 12.25 2.75 2.75 5.75-6" />
                  </svg>
                  <DeviceIcon kind={row.kind} />
                  <span data-part="source-name" title={name}>
                    {name}
                  </span>
                  <span
                    data-part="source-count"
                    data-trash={!live || undefined}
                    aria-hidden="true"
                  >
                    {live
                      ? words.number(row.solves)
                      : words.inTrash(row.trashed)}
                  </span>
                  <span data-part="source-span" aria-hidden="true">
                    {when}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        {similar > 0 && (
          <label>
            <input
              type="checkbox"
              checked={keepSimilar}
              disabled={busy}
              onChange={(event) => keep(event.target.checked)}
            />
            {language === "ru"
              ? `Сохранить обе попытки в похожих парах (${similar}). Совпали дисциплина, время и скрамбл, старт в пределах секунды.`
              : `Keep both solves in similar pairs (${similar}). Same event, time and scramble, started within one second.`}
          </label>
        )}
        <p
          data-part="source-outcome"
          data-none={none || undefined}
          aria-hidden="true"
        >
          {line}
        </p>
        <p data-part="source-live" role="status" aria-live="polite">
          {none
            ? words.none
            : words.outcome(result.kept, result.trash, result.back)}
        </p>
        {failed && (
          <p data-part="source-failed" role="alert">
            {words.failed}
          </p>
        )}
        <div data-part="source-actions">
          <button
            type="submit"
            data-action="source-confirm"
            aria-disabled={none || busy || undefined}
          >
            {main}
          </button>
          <button
            type="button"
            data-action="source-cancel"
            onClick={() => void cancel()}
          >
            {words.cancel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
