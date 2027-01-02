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

// v2: an average is over one session's solves. What v1 kept could hold averages of
// solves from two sessions, so only its streak is read, until the first count.
const kept = "cubehaus.social.v2";
const before = "cubehaus.social.v1";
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
  const streakOf = held ?? read<Summary>(before);
  // The first count under a new rule finds old results anew and drops ones that never
  // were: neither is news.
  let recount = !held;
  let snapshot: Snapshot = {
    summary: held,
    // A streak counted yesterday is read by today's date.
    streak: streakOf ? liveStreak(streakOf, now()) : { days: 0, today: false },
    fresh: null,
  };
  const listeners = new Set<() => void>();
  /** The achievement on show, or taken back while it was. */
  let said: string | null = null;
  let gone = false;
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
      // Marked afresh then, so a barrier an average of two sessions had taken is still
      // said on the day it truly falls.
      const seen = recount ? null : read<string[]>(seenKey);
      if (recount) {
        recount = false;
        try {
          localStorage.removeItem(before);
        } catch {}
      }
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
      // Said of a solve made a DNF or deleted since, it is taken back; undone, said again.
      if (said) {
        const holds = ids.includes(said);
        if (holds && gone) fresh ??= said;
        gone = !holds;
      }
      publish({ summary: stats.summary, streak: stats.streak, fresh });
    },
    /** The achievement to say, taken once. */
    takeFresh(language: "en" | "ru"): string | null {
      const { fresh } = snapshot;
      if (!fresh) return null;
      snapshot = { ...snapshot, fresh: null };
      said = fresh;
      gone = false;
      return achievementName(fresh, language);
    },
    /** Said and not so any more: null while what was said still holds. */
    takenBack: (language: "en" | "ru") =>
      said && gone ? achievementName(said, language) : null,
    /** Whether a message stands that the next count may take back: it is not to wait. */
    saying: () => said !== null && !gone,
    /** It has been read. */
    read() {
      if (!gone) said = null;
    },
  };
}

export type LocalStats = ReturnType<typeof createLocalStats>;
