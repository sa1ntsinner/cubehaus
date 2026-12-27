import { isCeiling, onDay } from "./model";
import type { TodayModel } from "./read";

/**
 * How today stands, for the timer's ring: goals asked for, reached, and the share done.
 * A ceiling is no work asked for: it is not among them and fills nothing; `over` says one
 * was gone past, and the ring then keeps its count instead of the tick.
 */
export function todayStanding(model: TodayModel | null): {
  all: number;
  reached: number;
  share: number;
  over: boolean;
} {
  if (!model || model.rest)
    return { all: 0, reached: 0, share: 0, over: false };
  const asked = model.goals.filter(
    (goal) => onDay(goal, model.today) && model.done.get(goal.id) !== null,
  );
  const over = asked.some(
    (goal) => isCeiling(goal) && (model.done.get(goal.id) ?? 0) > goal.target,
  );
  const goals = asked.filter((goal) => !isCeiling(goal));
  let share = 0;
  let reached = 0;
  for (const goal of goals) {
    const done = model.done.get(goal.id) ?? 0;
    share += Math.min(done / goal.target, 1);
    if (done >= goal.target) reached++;
  }
  return {
    all: goals.length,
    reached,
    share: goals.length ? share / goals.length : 0,
    over,
  };
}

/**
 * The timer's picture for Today (DESIGN.md section 14d), in the status line's family: a
 * sticker whose edge closes as the day's goals come, the number reached inside; whole
 * and with a tick in `pb` when every one is reached. With nothing asked for today it is
 * the tick alone in the sticker, the mark of a task (2026-12-12: no ring, no plus).
 */
export function TodayRing({
  share,
  all,
  reached,
  over = false,
}: {
  share: number;
  all: number;
  reached: number;
  over?: boolean;
}) {
  const done = all > 0 && reached === all && !over;
  // The sticker's edge, drawn from the middle of its top, clockwise.
  const edge =
    "M12 3.75h3.75a4.5 4.5 0 0 1 4.5 4.5v7.5a4.5 4.5 0 0 1-4.5 4.5h-7.5a4.5 4.5 0 0 1-4.5-4.5v-7.5a4.5 4.5 0 0 1 4.5-4.5z";
  const tick = "M8.5 12.25l2.4 2.4 4.6-4.9";
  return (
    <svg
      aria-hidden="true"
      data-part="nav-icon"
      data-today={all === 0 ? "none" : done ? "done" : "open"}
      width="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {all === 0 ? (
        <>
          <path d={edge} />
          <path d={tick} />
        </>
      ) : (
        <>
          <path d={edge} opacity="0.32" />
          <path
            data-part="today-arc"
            d={edge}
            pathLength={1}
            stroke={done ? "var(--pb)" : "currentColor"}
            strokeWidth="2"
            strokeDasharray={`${Math.max(share, 0.0001)} 1`}
            opacity={share > 0 ? 1 : 0}
          />
          {/* The goals reached so far sit inside, so the sticker reads as a count. */}
          {!done && (
            <text
              x="12"
              y="12"
              dy="0.36em"
              textAnchor="middle"
              fill="currentColor"
              stroke="none"
              fontSize="9"
              fontWeight="600"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {reached}
            </text>
          )}
          {done && <path d={tick} stroke="var(--pb)" strokeWidth="1.75" />}
        </>
      )}
    </svg>
  );
}
