import { formatAverage, type Solve } from "@cubehaus/core";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppView } from "../app-state";
import {
  type AdviceKind,
  adviceFor,
  adviceKey,
  parseShown,
  shownText,
} from "./advice";
import type { Goal } from "./model";
import type { TodayModel } from "./read";
import { storeOf } from "./useToday";
import { todayWords } from "./words";

type Advice = { kind: AdviceKind; goal: Goal; day: string };
type Asked = { at: number; event: string; sessionId: string; savedAt: number };

/**
 * The timer's advice (goals/advice.ts): asked after a solve is written, answered once the
 * day's counts have been read after it (useToday's read, a moment after the solves
 * change), and only at rest, so nothing of it runs while a solve is timed. A kind is
 * written to the day's synced setting once it has been on the screen (`seen`: a small window
 * may have no room for it): it is not said again that day, here or on another device. It
 * stands until closed or until the day ends.
 */
export function useDayAdvice(
  view: AppView,
  model: TodayModel | null,
  atRest: boolean,
): {
  advice: Advice | null;
  close: () => void;
  saved: (solve: Solve) => void;
  /** The advice is on the screen: it counts as said. */
  seen: () => void;
} {
  const store = storeOf(view);
  const [advice, setAdvice] = useState<Advice | null>(null);
  const asked = useRef<Asked | null>(null);
  const saved = useCallback((solve: Solve) => {
    asked.current = {
      at: solve.startedAt,
      event: solve.event,
      sessionId: solve.sessionId,
      savedAt: Date.now(),
    };
  }, []);
  const close = useCallback(() => setAdvice(null), []);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  // The rows and the session at the moment of answering, without answering again for them.
  const latest = useRef({ rows: view.rows, current: view.current });
  latest.current = { rows: view.rows, current: view.current };

  useEffect(() => {
    const ask = asked.current;
    if (!ask || !model || !store || !atRest || model.at < ask.savedAt) return;
    asked.current = null;
    // One at a time: what stands is closed first.
    if (advice) return;
    if (!model.goals.some((goal) => goal.bound === "max")) return;
    const { rows, current } = latest.current;
    const key = adviceKey(model.today);
    // If a solve has begun meanwhile it waits, hidden, for rest.
    void store.settings
      .get(key)
      .then((text) => {
        const found = adviceFor({
          goals: model.goals,
          today: model.today,
          done: model.done,
          solve: ask,
          sessionEvent: current?.event ?? ask.event,
          rows:
            current?.id === ask.sessionId
              ? rows.map((row) => ({ at: row.solve.startedAt, ao12: row.ao12 }))
              : [],
          shown: parseShown(text),
        });
        if (found && mounted.current) setAdvice({ ...found, day: model.today });
      })
      .catch(() => {});
  }, [model, store, atRest, advice]);

  // A new day: yesterday's advice has nothing to say.
  const today = model?.today;
  useEffect(() => {
    if (advice && today && advice.day !== today) setAdvice(null);
  }, [advice, today]);

  const seen = useCallback(() => {
    if (!store || !advice) return;
    const key = adviceKey(advice.day);
    void store.settings
      .get(key)
      .then((text) => {
        const shown = parseShown(text);
        if (shown.has(advice.kind)) return;
        return store.settings.set(key, shownText(shown.add(advice.kind)));
      })
      .catch(() => {});
  }, [store, advice]);

  return { advice, close, saved, seen };
}

/**
 * The advice in the status row (DESIGN.md section 14d): one line, the way to Trainers as a
 * plate, and a cross that closes it. It never takes the timer's keys: a pressed plate
 * gives Space back to the timer (input/keyboard.ts), and a finger on it times nothing.
 */
export function DayAdvice({
  advice,
  language,
  precision,
  onTrainers,
  onClose,
}: {
  advice: Advice;
  language: "en" | "ru";
  precision: 2 | 3;
  onTrainers: () => void;
  onClose: () => void;
}) {
  const t = todayWords[language].advice;
  const text =
    advice.kind === "ceiling"
      ? t.ceiling(advice.goal.target)
      : advice.kind === "night"
        ? t.night
        : t.ao12(formatAverage(advice.goal.ao12Ms ?? 0, { precision }));
  return (
    <p
      data-part="db-state"
      data-kind="advice"
      data-advice={advice.kind}
      data-no-timer
      role="status"
    >
      <span data-part="advice-text">{text}</span>
      <button
        type="button"
        data-action="advice-trainers"
        data-look="plate"
        data-size="compact"
        onClick={onTrainers}
      >
        {t.trainers}
      </button>
      <button
        type="button"
        data-action="advice-close"
        data-look="icon"
        aria-label={t.close}
        title={t.close}
        onClick={onClose}
      />
    </p>
  );
}
