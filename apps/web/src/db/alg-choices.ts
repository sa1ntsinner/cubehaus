import type { Store } from "@cubehaus/storage";
import { parseChoices } from "../train-state";

type Settings = Store["settings"];
const setting = "trainer.algs";
const prefix = "cubehaus.pending-alg.";
const writes = new WeakMap<Settings, Promise<Record<string, string>>>();

/**
 * Learn shows a choice immediately. Keep the edit until the worker has saved it,
 * so a reload can replay it onto the latest choices in the database.
 */
export function writeAlgChoice(
  store: Settings,
  key: string,
  moves: string | null,
): void {
  const raw = JSON.stringify(moves);
  try {
    localStorage.setItem(prefix + key, raw);
  } catch {
    // The database can still save the edit when localStorage is unavailable.
    void readAlgChoices(store, [key, raw]).catch(() => undefined);
    return;
  }
  void readAlgChoices(store).catch(() => undefined);
}

export function readAlgChoices(
  store: Settings,
  edit?: [key: string, value: string],
): Promise<Record<string, string>> {
  const read = async () => {
    const choices = parseChoices(await store.get(setting));
    const pending = new Map(edit ? [edit] : []);
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(prefix)) continue;
        const raw = localStorage.getItem(key);
        const caseKey = key.slice(prefix.length);
        if (raw !== null && caseKey.includes("/")) pending.set(caseKey, raw);
      }
    } catch {
      // Use the edits already read and the database's copy.
    }

    for (const [key, raw] of pending) {
      let moves: unknown;
      try {
        moves = JSON.parse(raw);
      } catch {
        continue;
      }
      if (moves === null) delete choices[key];
      else if (typeof moves === "string") choices[key] = moves;
    }
    if (pending.size) {
      try {
        await store.set(setting, JSON.stringify(choices));
        for (const [key, raw] of pending) {
          if (localStorage.getItem(prefix + key) === raw)
            localStorage.removeItem(prefix + key);
        }
      } catch {
        // Keep the edits for the next read if the database could not save them.
      }
    }
    return choices;
  };
  const task = (writes.get(store) ?? Promise.resolve()).then(read, read);
  writes.set(store, task);
  return task;
}
