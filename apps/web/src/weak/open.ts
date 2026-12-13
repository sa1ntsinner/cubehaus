import type { AppState } from "../app-state";
import { askFirstCase } from "../train-state";
import { presetChoice } from "../trainers/shared";
import { type Exercise, F2L_SETS } from "./spots";

/**
 * Opens an exercise (weak spots, a solve's mark): the training tools on, the trainer's
 * choices set before it opens, its first case asked for, then its address.
 */
export async function openExercise(
  app: AppState,
  exercise: Exercise,
): Promise<void> {
  if (!app.view.settings.algorithms) await app.setSetting("algorithms", true);
  const stored = app.storedSettings();
  for (const [key, value] of exercise.choices)
    await presetChoice(stored, key, value);
  if (exercise.first) askFirstCase(exercise.first.set, exercise.first.caseId);
  location.hash = exercise.route;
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
