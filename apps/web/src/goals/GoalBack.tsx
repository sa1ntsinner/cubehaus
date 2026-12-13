import { useEffect } from "react";
import type { AppState, AppView } from "../app-state";
import { fromGoal } from "./goal-return";
import { goalName } from "./plan";
import { useToday } from "./useToday";
import { todayWords } from "./words";

/**
 * A trainer opened from a goal of Today (DESIGN.md section 14d-1): the goal's own count in
 * the trainer's header, `37/100`, a compact plate back to Today. Counted again each time
 * an attempt is kept or marked.
 */
export function GoalBack({
  app,
  view,
  route,
}: {
  app: Pick<AppState, "watchAttempts">;
  view: AppView;
  route: string;
}) {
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
  return (
    <a
      href="#/today"
      data-action="train-goal"
      data-look="plate"
      data-size="compact"
      data-done={done >= goal.target || undefined}
      aria-label={t.goalBack(goalName(goal, t, language), done, goal.target)}
    >
      {done}/{goal.target}
    </a>
  );
}
