import { onDay } from "./model";
import type { TodayModel } from "./read";

/** How today stands, for the timer's ring: goals asked for, reached, and the share done. */
export function todayStanding(model: TodayModel | null): {
  all: number;
  reached: number;
  share: number;
} {
  if (!model || model.rest) return { all: 0, reached: 0, share: 0 };
  const goals = model.goals.filter(
    (goal) => onDay(goal, model.today) && model.done.get(goal.id) !== null,
  );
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
  };
}

/**
 * The timer's picture for Today (DESIGN.md section 14d), in the status line's family: a
 * ring that closes as the day's goals come, the number reached inside, whole and with a tick in `pb` when every one
 * is reached; with nothing asked for today, an open ring with a plus.
 */
export function TodayRing({
  share,
  all,
  reached,
}: {
  share: number;
  all: number;
  reached: number;
}) {
  const r = 8.25;
  const length = 2 * Math.PI * r;
  const done = all > 0 && reached === all;
  return (
    <svg
      aria-hidden="true"
      data-part="nav-icon"
      data-today={all === 0 ? "none" : done ? "done" : "open"}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {all === 0 ? (
        <>
          <circle cx="12" cy="12" r={r} />
          <path d="M12 8.75v6.5M8.75 12h6.5" />
        </>
      ) : (
        <>
          <circle cx="12" cy="12" r={r} opacity="0.32" />
          <circle
            data-part="today-arc"
            cx="12"
            cy="12"
            r={r}
            stroke={done ? "var(--pb)" : "currentColor"}
            strokeWidth="2"
            strokeDasharray={`${Math.max(share, 0.0001) * length} ${length}`}
            transform="rotate(-90 12 12)"
            opacity={share > 0 ? 1 : 0}
          />
          {/* The goals reached so far sit inside, so the ring reads as a count and never
              as a spinner. */}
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
          {done && (
            <path
              d="M8.5 12.25l2.4 2.4 4.6-4.9"
              stroke="var(--pb)"
              strokeWidth="1.75"
            />
          )}
        </>
      )}
    </svg>
  );
}
