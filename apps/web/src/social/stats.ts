/**
 * This device's streak, bests and achievements, as last counted. Kept between starts so
 * the streak is on the page at once; counted again whenever the solves change. Works the
 * same signed out and offline.
 */
import {
  achievementName,
  liveStreak,
  type Streak,
  type Summary,
  shownAchievements,
} from "@cubehaus/social";
import type { SocialStats } from "@cubehaus/social/compute";

const kept = "cubehaus.social.v1";
const seenKey = "cubehaus.achievements.seen";

type Snapshot = {
  summary: Summary | null;
  streak: Streak;
  /** An achievement earned just now, to be said once; null when there is none. */
  fresh: string | null;
};

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Counted again at the next start. */
  }
}

export function createLocalStats(now = () => Date.now()) {
  const held = read<Summary>(kept);
  let snapshot: Snapshot = {
    summary: held,
    // A streak counted yesterday is read by today's date.
    streak: held ? liveStreak(held, now()) : { days: 0, today: false },
    fresh: null,
  };
  const listeners = new Set<() => void>();
  const publish = (patch: Partial<Snapshot>) => {
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  };
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => snapshot,
    set(stats: SocialStats) {
      write(kept, stats.summary);
      const ids = stats.earned.map(({ id }) => id);
      const seen = read<string[]>(seenKey);
      let fresh: string | null = null;
      if (seen) {
        const known = new Set(seen);
        const added = stats.earned.filter(({ id }) => !known.has(id));
        // Several at once (a barrier takes the slower ones with it): the furthest one.
        fresh = shownAchievements(added).at(-1)?.id ?? null;
        // A long history arriving at once (an import, a first sync) is not news, and a
        // person's first solves fall under several barriers at once: not said either.
        if (added.length > 6 || stats.summary.solves < 50) fresh = null;
      }
      // The first count marks what the history already holds, and says nothing.
      if (!seen || ids.some((id) => !seen.includes(id)))
        write(seenKey, [...new Set([...(seen ?? []), ...ids])]);
      publish({ summary: stats.summary, streak: stats.streak, fresh });
    },
    /** The achievement to say, taken once. */
    takeFresh(language: "en" | "ru"): string | null {
      const { fresh } = snapshot;
      if (!fresh) return null;
      snapshot = { ...snapshot, fresh: null };
      return achievementName(fresh, language);
    },
  };
}

export type LocalStats = ReturnType<typeof createLocalStats>;
