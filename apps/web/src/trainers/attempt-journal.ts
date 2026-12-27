import type { TrainerAttempt } from "@cubehaus/storage";

/**
 * Answers the database has not taken yet, one entry each: written in the same turn as the
 * answer and gone once it is stored, so a page closed right after an answer keeps it.
 */
const PREFIX = "cubehaus.pending-attempt.";
type Kept = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem" | "key" | "length"
>;

export const isKeptAttempt = (key: string | null): boolean =>
  key?.startsWith(PREFIX) ?? false;

const storage = (): Kept | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export function keepAttempt(attempt: TrainerAttempt, kept = storage()): void {
  try {
    kept?.setItem(PREFIX + attempt.id, JSON.stringify(attempt));
  } catch {
    // The database still takes it; only a page closed before that loses it.
  }
}

export function dropAttempt(id: string, kept = storage()): void {
  try {
    kept?.removeItem(PREFIX + id);
  } catch {
    // Found in the database by its id the next time, and dropped then.
  }
}

/** The answers of one log still waiting, the oldest first. */
export function waitingAttempts(
  setId: string,
  kept = storage(),
): TrainerAttempt[] {
  const found: TrainerAttempt[] = [];
  try {
    for (let i = 0; i < (kept?.length ?? 0); i++) {
      const key = kept?.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const value = JSON.parse(kept?.getItem(key) ?? "null") as unknown;
      if (
        value &&
        typeof value === "object" &&
        (value as TrainerAttempt).setId === setId &&
        typeof (value as TrainerAttempt).at === "number"
      )
        found.push(value as TrainerAttempt);
    }
  } catch {
    // What could be read is enough.
  }
  return found.sort((a, b) => a.at - b.at);
}
