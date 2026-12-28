import type { Store } from "@cubehaus/storage";
import type { ProgressReader } from "../progress-worker";
import { createSocialReader } from "../social/reader";
import type { DbState } from "./open";

/** Charts read here whose points and solves may still be asked for. */
const CHARTS = 12;

/**
 * An open history as the screens have it: `store` has the solves in it that still wait
 * (db/waiting-solves.ts). The readers in the database's worker know nothing of those, so
 * while there are any the same reading is done here.
 */
export function shownDb<Open extends Extract<DbState, { store: Store }>>(
  open: Open,
  store: Store,
  waits: () => boolean,
): Open {
  const { progress, social } = open;
  return {
    ...open,
    store,
    ...(progress && { progress: progressOver(progress, store, waits) }),
    ...(social && {
      social: {
        read: (now: number) =>
          (waits() ? createSocialReader(store) : social).read(now),
      },
    }),
  };
}

function progressOver(
  worker: ProgressReader,
  store: Store,
  waits: () => boolean,
): ProgressReader {
  let made: Promise<ProgressReader> | undefined;
  const here = () => {
    // Its code comes with Progress, not with the timer.
    made ??= import("../progress-worker").then(({ createProgressReader }) =>
      createProgressReader(store),
    );
    made.catch(() => {
      made = undefined;
    });
    return made;
  };
  const reader = async () => (waits() ? here() : worker);
  /** The charts read here; every other one is the worker's. */
  const charts = new Set<string>();
  const of = async (key: string) => (charts.has(key) ? here() : worker);
  return {
    counts: async (revision) => (await reader()).counts(revision),
    async readProgress(scope, options) {
      const from = await reader();
      const model = await from.readProgress(scope, options);
      charts.delete(model.key);
      if (from !== worker) {
        charts.add(model.key);
        for (const key of charts) {
          if (charts.size <= CHARTS) break;
          charts.delete(key);
        }
      }
      return model;
    },
    coach: async (key) => (await of(key)).coach(key),
    stopCoach: async (key) => (await of(key)).stopCoach(key),
    solves: async (key, index) => (await of(key)).solves(key, index),
    point: async (key, ...where) => (await of(key)).point(key, ...where),
  };
}
