import type { Store } from "@cubehaus/storage";
import { changedNow, parseChoices } from "../train-state";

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
  // With the time of the change: it may reach the database only after a reload.
  const raw = JSON.stringify([moves, Date.now()]);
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
    let choices = parseChoices(await store.get(setting));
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
      let kept: unknown;
      try {
        kept = JSON.parse(raw);
      } catch {
        continue;
      }
      // An older build kept the moves alone.
      const [moves, at] = Array.isArray(kept) ? kept : [kept];
      const next = { ...choices };
      if (moves === null) delete next[key];
      else if (typeof moves === "string") next[key] = moves;
      choices =
        typeof at === "number" ? changedNow(choices, next, key, at) : next;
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
