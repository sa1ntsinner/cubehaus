import type { Correction } from "@cubehaus/coach";
import type { Store } from "@cubehaus/storage";

type Settings = Store["settings"];
const setting = "coach.corrections";
/** The latest are kept: one for each kind of step and the turns it was read from. */
const MOST = 500;
const writes = new WeakMap<Settings, Promise<unknown>>();

function parsed(text: string | null): Correction[] {
  try {
    const rows: unknown = JSON.parse(text ?? "[]");
    return Array.isArray(rows)
      ? rows.filter(
          (row): row is Correction =>
            typeof row?.kind === "string" &&
            typeof row.observed === "string" &&
            typeof row.played === "string" &&
            (row.moves === null || typeof row.moves === "string") &&
            (row.caseId === null || typeof row.caseId === "string"),
        )
      : [];
  } catch {
    return [];
  }
}

/** What the person said a step of a solve was, oldest first (packages/coach). */
export const readCorrections = async (store: Settings) =>
  parsed(await store.get(setting));

const same = (a: Correction, b: Pick<Correction, "kind" | "observed">) =>
  a.kind === b.kind && a.observed === b.observed;

function change(store: Settings, edit: (rows: Correction[]) => Correction[]) {
  const run = async () => {
    const rows = edit(await readCorrections(store));
    await store.set(setting, JSON.stringify(rows.slice(-MOST)));
  };
  const task = (writes.get(store) ?? Promise.resolve()).then(run, run);
  writes.set(store, task);
  return task;
}

/** A second word about the same turns takes the place of the first. */
export const addCorrection = (store: Settings, correction: Correction) =>
  change(store, (rows) => [
    ...rows.filter((row) => !same(row, correction)),
    correction,
  ]);

export const removeCorrection = (
  store: Settings,
  correction: Pick<Correction, "kind" | "observed">,
) => change(store, (rows) => rows.filter((row) => !same(row, correction)));
