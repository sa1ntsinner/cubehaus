import { type ReactNode, useEffect } from "react";
import type { AppState, AppView } from "../app-state";
import { fromGoal } from "./goal-return";
import { goalName } from "./plan";
import { useToday } from "./useToday";
import { todayWords } from "./words";

/**
 * A trainer opened from a goal of Today (DESIGN.md section 14d-1): the goal's own count
 * stands in the way back to it, `Today 37/100`, so the header holds one way out and not two.
 * Counted again each time an attempt is kept or marked. Null for any other trainer.
 */
export function useGoalCount(
  app: Pick<AppState, "watchAttempts">,
  view: AppView,
  route: string,
): { shown: ReactNode; read: string } | null {
  const from = fromGoal();
  const shown = from !== null && route.startsWith(from.trainer);
  const { model, reload } = useToday(view, {
    history: false,
    delay: 0,
    paused: !shown,
  });
  useEffect(() => {
    if (!shown) return;
    return app.watchAttempts(() => void reload());
  }, [app, shown, reload]);
  const goal = shown ? model?.goals.find((each) => each.id === from.id) : null;
  const done = goal ? model?.done.get(goal.id) : null;
  if (!goal || done === null || done === undefined) return null;
  const language = view.settings.language === "ru" ? "ru" : "en";
  const t = todayWords[language];
  return {
    read: t.goalBack(goalName(goal, t, language), done, goal.target),
    shown: (
      <span data-part="train-goal" data-done={done >= goal.target || undefined}>
        {done}/{goal.target}
      </span>
    ),
  };
}
