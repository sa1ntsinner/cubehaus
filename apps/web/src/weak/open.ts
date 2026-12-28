import type { AppState } from "../app-state";

import { openStack } from "../navigation";
import { beginExercise } from "../trainers/exercise";
import { type Exercise, F2L_SETS } from "./spots";

/**
 * Opens an exercise (of a solve's mark, or the one advised after it): the training tools on, the trainer's
 * choices set before it opens, its case pinned, then its address.
 */
export async function openExercise(
  app: AppState,
  exercise: Exercise,
): Promise<void> {
  if (!app.view.settings.algorithms) await app.setSetting("algorithms", true);
  beginExercise(exercise.route, exercise.choices, exercise.first);
  // The solve window may still be stepping off its history entry.
  openStack([exercise.route]);
}

/** How many cases each F2L slot set has in Mine; empty without a database. */
export async function f2lMine(app: AppState): Promise<Record<string, number>> {
  const trainer = app.trainer();
  if (!trainer) return {};
  const counts = await Promise.all(
    F2L_SETS.map(
      async (set) => [set, (await trainer.cases(set)).length] as const,
    ),
  );
  return Object.fromEntries(counts);
}
