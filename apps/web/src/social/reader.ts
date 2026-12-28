/**
 * The streak, bests and achievements of everything on this device, read from the
 * database and counted there (in the database's worker on the web, so a long history
 * never holds the page).
 */
import { EVENTS } from "@cubehaus/core";
import {
  LEARNT_ATTEMPTS,
  type SocialStats,
  type SolveSeries,
  socialStats,
} from "@cubehaus/social/compute";
import type { Store } from "@cubehaus/storage";
import { readEvent, solvesOfKind } from "../event-solves";

export function createSocialReader(store: Store) {
  return {
    async read(now: number): Promise<SocialStats> {
      const sessions = await store.sessions.list();
      const series: SolveSeries[] = [];
      for (const { id: event, kind } of EVENTS) {
        if (!sessions.some((session) => session.event === event)) continue;
        // Every solve is practice: it counts in the days and the solves. The bests are of
        // the sessions that count for records.
        const all = await readEvent(store, sessions, event, true);
        if (all.values.length === 0) continue;
        const read = await readEvent(store, sessions, event);
        const { values, startedAt, session, averages } = solvesOfKind(
          read,
          event,
        );
        series.push({
          event,
          kind,
          values,
          startedAt,
          session,
          averages,
          practised: all.startedAt,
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
