/**
 * The streak, bests and achievements of everything on this device, read from the
 * database and counted there (in the database's worker on the web, so a long history
 * never holds the page).
 */
import { countedSeries, EVENTS } from "@cubehaus/core";
import {
  LEARNT_ATTEMPTS,
  type SocialStats,
  type SolveSeries,
  socialStats,
} from "@cubehaus/social/compute";
import type { Store } from "@cubehaus/storage";

export function createSocialReader(store: Store) {
  return {
    async read(now: number): Promise<SocialStats> {
      const sessions = await store.sessions.list();
      const series: SolveSeries[] = [];
      for (const { id: event, kind } of EVENTS) {
        const ids = sessions
          .filter((session) => session.event === event)
          .map((session) => session.id);
        if (ids.length === 0) continue;
        const read = await store.solves.scopedSeries({
          kind: "selection",
          ids,
          event,
        });
        if (read.values.length === 0) continue;
        series.push({
          event,
          kind,
          // Times count as the timer shows them, to hundredths.
          values: kind === "time" ? countedSeries(read.values, 2) : read.values,
          startedAt: read.startedAt,
        });
      }
      const learnt = async (set: string) => {
        const clean = new Map<string, number>();
        for (const attempt of await store.trainer.attempts(set))
          if (!attempt.missed)
            clean.set(attempt.caseId, (clean.get(attempt.caseId) ?? 0) + 1);
        return [...clean.values()].filter((n) => n >= LEARNT_ATTEMPTS).length;
      };
      return socialStats({
        series,
        trainer: { pll: await learnt("pll"), oll: await learnt("oll") },
        now,
      });
    },
  };
}

export type SocialReader = ReturnType<typeof createSocialReader>;
