import type { Store } from "@cubehaus/storage";
import { useState } from "react";
import type { App } from "./read";

/**
 * Which groups of Practice are folded (DESIGN.md section 14c). Only what the person
 * folded or opened is kept, by the group's id, so a group nobody touched follows the
 * default of the day. It is a setting like the others beside it: it is in the backup and
 * goes where they go.
 */
const KEY = "practice.folds";
export type Folds = Readonly<Record<string, boolean>>;

export function parseFolds(json: string | null | undefined): Folds {
  try {
    const value: unknown = JSON.parse(json ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, boolean] => typeof entry[1] === "boolean",
      ),
    );
  } catch {
    return {};
  }
}

/** What was pressed while the page lives: it is right before the database has it. */
const pressed = new WeakMap<Store["settings"], Folds>();

export async function readFolds(app: App): Promise<Folds> {
  const stored = app.storedSettings();
  if (!stored) return {};
  return parseFolds(await stored.get(KEY).catch(() => null));
}

/** The groups as they stand, and the press that folds or opens one. */
export function useFolds(
  app: App,
  read: Folds,
): { folds: Folds; fold(id: string, to: boolean): void } {
  const stored = app.storedSettings();
  const [own, setOwn] = useState<Folds>({});
  const folds = { ...read, ...(stored && pressed.get(stored)), ...own };
  return {
    folds,
    fold(id, to) {
      setOwn((was) => ({ ...was, [id]: to }));
      if (!stored) return;
      const next = { ...folds, [id]: to };
      pressed.set(stored, next);
      void stored.set(KEY, JSON.stringify(next)).catch(() => undefined);
    },
  };
}
