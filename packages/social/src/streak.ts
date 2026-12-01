/**
 * The streak: days in a row with at least one solve, by the person's own civil days.
 * Today without a solve does not end it until the day is over (the same rule as
 * Progress, packages/stats `practice`).
 */
const dayMs = 86_400_000;

export type Streak = {
  /** Days in the run still going; 0 when it has ended. */
  days: number;
  /** Whether today already has a solve. */
  today: boolean;
};

const dayBefore = (day: string) =>
  new Date(Date.parse(day) - dayMs).toISOString().slice(0, 10);

/** The civil date at a moment, for a clock `offset` minutes east of UTC. */
export function dayAt(ms: number, offset: number): string {
  return new Date(ms + offset * 60_000).toISOString().slice(0, 10);
}

/**
 * A published streak as it stands now. The owner's device said how long the run was and
 * the day it last grew; a viewer only has to see whether that day is still today or
 * yesterday on the owner's clock.
 */
export function liveStreak(
  published: { streak: number; last: string | null; off: number },
  now: number,
): Streak {
  if (!published.last || published.streak <= 0)
    return { days: 0, today: false };
  const today = dayAt(now, published.off);
  if (published.last >= today) return { days: published.streak, today: true };
  if (published.last === dayBefore(today))
    return { days: published.streak, today: false };
  return { days: 0, today: false };
}
