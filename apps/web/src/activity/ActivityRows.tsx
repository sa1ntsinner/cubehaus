import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Switch } from "../screens/Switch";
import type { ActivityRecorder } from "./recorder";

const words = {
  en: {
    record: "Record activity",
    history: "Recorded activity",
    remove: "Delete",
    ask: "Delete all recorded activity, on every device?",
    cancel: "Cancel",
    removed: "Activity deleted.",
    failed: "Couldn’t change it. Try again.",
  },
  ru: {
    record: "Записывать активность",
    history: "Записанная активность",
    remove: "Удалить",
    ask: "Удалить всю записанную активность на всех устройствах?",
    cancel: "Отмена",
    removed: "Активность удалена.",
    failed: "Не получилось. Попробуйте ещё раз.",
  },
};

/**
 * Settings › Data: the switch that stops the activity record (activity/recorder.ts) and,
 * once it is off, the offer to delete what was recorded. Rows of the Data list.
 */
export function ActivityRows({
  recorder,
  language,
  disabled,
}: {
  recorder: ActivityRecorder;
  language: "en" | "ru";
  disabled?: boolean;
}) {
  const t = words[language];
  const enabled = useSyncExternalStore(recorder.subscribe, recorder.enabled);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<"removed" | "failed" | null>(null);
  // The question's answers go away with it: the keyboard goes back to Delete.
  const removeButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (busy || !refocus.current) return;
    refocus.current = false;
    removeButton.current?.focus({ preventScroll: true });
  });

  async function change(work: () => Promise<void>, done: typeof result = null) {
    setBusy(true);
    setResult(null);
    try {
      await work();
      setAsking(false);
      setResult(done);
    } catch {
      setResult("failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <li data-setting="activity">
        <label htmlFor="setting-activity">{t.record}</label>
        <Switch
          id="setting-activity"
          checked={enabled !== false}
          disabled={disabled || enabled === null}
          // Busy, it stays a focusable control: a disabled one would drop the focus.
          aria-disabled={busy || undefined}
          onChange={(on) => {
            if (!busy) void change(() => recorder.setEnabled(on));
          }}
        />
      </li>
      {enabled === false && (
        <li data-setting="activity-delete">
          <span id="setting-activity-delete">{t.history}</span>
          <button
            ref={removeButton}
            type="button"
            data-action="activity-delete"
            data-look="plate"
            data-size="compact"
            data-tone="quiet"
            aria-describedby="setting-activity-delete"
            aria-expanded={asking}
            disabled={disabled || busy}
            onClick={() => {
              setResult(null);
              setAsking(true);
            }}
          >
            {t.remove}
          </button>
        </li>
      )}
      {enabled === false && asking && (
        <li data-part="data-under">
          <p data-part="backup-confirm" data-for="activity-delete">
            <span>{t.ask}</span>
            <span data-part="row-actions">
              <button
                type="button"
                data-action="activity-delete-cancel"
                data-look="plate"
                data-size="compact"
                disabled={busy}
                onClick={() => {
                  refocus.current = true;
                  setAsking(false);
                }}
              >
                {t.cancel}
              </button>
              <button
                type="button"
                data-action="activity-delete-confirm"
                data-look="plate"
                data-size="compact"
                data-tone="danger"
                disabled={busy}
                onClick={() => {
                  refocus.current = true;
                  void change(recorder.clear, "removed");
                }}
              >
                {t.remove}
              </button>
            </span>
          </p>
        </li>
      )}
      {result && (
        <li data-part="data-under">
          <p data-part="data-result" data-from="activity" role="status">
            {t[result]}
          </p>
        </li>
      )}
    </>
  );
}
