import type { PersonalAlgorithm, PersonalSet } from "@cubehaus/algs/base";
import type { Store } from "@cubehaus/storage";

type Settings = Store["settings"];
const prefix = "trainer.personal.";
// The base checks each addition; it is loaded only when one is saved or read whole, so
// the screens that only list the additions (ownEntries) stay light.
const base = () => import("@cubehaus/algs/base");

/**
 * Additions the database has not taken yet, one entry each under the setting it will be:
 * stored in the same input turn as the press on Keep, before the base that checks them is
 * loaded, and gone once they are written. They count as kept from then on (ownEntries),
 * so neither a page closed meanwhile nor a slow load leaves one out of its case.
 */
const PENDING = "cubehaus.pending-own.";
type Rows = ReadonlyMap<string, string>;

function note(rows: Rows): boolean {
  try {
    for (const [key, text] of rows) localStorage.setItem(PENDING + key, text);
    return true;
  } catch {
    drop(rows);
    return false;
  }
}

function drop(rows: Rows) {
  try {
    for (const key of rows.keys()) localStorage.removeItem(PENDING + key);
  } catch {
    // Written again under the same setting, which changes nothing.
  }
}

function pending(): Map<string, string> {
  const found = new Map<string, string>();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      const text = key?.startsWith(PENDING) && localStorage.getItem(key);
      if (key && text) found.set(key.slice(PENDING.length), text);
    }
  } catch {
    // The database's copy is all there is.
  }
  return found;
}

/** The addition a stored text holds; null for a removal or anything else. */
function additionOf(text: string): (OwnEntry & { addedAt: number }) | null {
  try {
    const r = JSON.parse(text);
    return typeof r?.set === "string" &&
      typeof r.caseId === "string" &&
      typeof r.moves === "string"
      ? {
          set: r.set,
          caseId: r.caseId,
          moves: r.moves,
          addedAt: Number(r.addedAt) || 0,
        }
      : null;
  } catch {
    return null;
  }
}
const isAddition = (text: string, { set, caseId, moves }: OwnEntry) => {
  const r = additionOf(text);
  return r?.set === set && r.caseId === caseId && r.moves === moves;
};

/**
 * One waiting addition into the database, under its own setting, and out of the journal.
 * Its key is of that one press on Keep: where the database has it already, what stands
 * there is the same or its removal, made here or on another device, always later than the
 * press. So it is only ever added, and never written over anything.
 */
async function land(store: Settings, key: string, text: string) {
  await store.add(key, text);
  drop(new Map([[key, text]]));
}

/**
 * What an earlier page closed on, as the history opens and before any account work: left
 * waiting, it would land in whatever history was open later. Each on its own: one that is
 * no addition goes, one the database refuses waits for the next start, and neither keeps
 * the others or the app waiting. The paste worker read each before Keep, and does again
 * wherever it is shown.
 */
export async function writeWaitingOwn(store: Settings): Promise<void> {
  for (const [key, text] of pending())
    if (!additionOf(text)) drop(new Map([[key, text]]));
    else await land(store, key, text).catch(() => undefined);
}

export async function savePersonal(
  store: Settings,
  set: PersonalSet,
  caseId: string,
  moves: string,
  addedAt: number,
) {
  const { personalAlgorithm } = await base();
  const record = await personalAlgorithm(set, caseId, moves, addedAt);
  await store.set(prefix + crypto.randomUUID(), JSON.stringify(record));
  return record;
}
export async function readPersonal(store: Settings) {
  const { personalAlgorithm } = await base();
  const records: PersonalAlgorithm[] = [];
  for (const { value } of await store.entries(prefix)) {
    try {
      const r = JSON.parse(value);
      records.push(
        await personalAlgorithm(r.set, r.caseId, r.moves, r.addedAt),
      );
    } catch {
      // A corrupt or newer record must not hide valid additions.
    }
  }
  return records.sort((a, b) => a.addedAt - b.addedAt);
}

export async function savePersonalBatch(
  store: Settings,
  accepted: readonly Omit<PersonalAlgorithm, "addedAt">[],
  addedAt: number,
) {
  // Pressed again after a write that failed: the one that waits, not another copy.
  const waiting = [...pending()];
  const again = new Set<string>();
  const rows = new Map(
    accepted.map((each): [string, string] => {
      const found = waiting.find(([, text]) => isAddition(text, each));
      if (found) again.add(found[0]);
      return found ?? newRow(each, addedAt);
    }),
  );
  const noted = note(rows);
  const { personalAlgorithm } = await base();
  const records: PersonalAlgorithm[] = [];
  try {
    for (const { set, caseId, moves } of accepted)
      records.push(await personalAlgorithm(set, caseId, moves, addedAt));
  } catch (error) {
    // A line that is wrong goes. One whose case could not be loaded (a page on its way
    // out stops its loads too) waits for the next start.
    if (!(error instanceof TypeError)) drop(rows);
    throw error;
  }
  // One taken away while it was being checked is not brought back.
  const left = noted ? pending() : rows;
  for (const [key, text] of rows) {
    if (!left.has(key)) continue;
    await land(store, key, text);
    // The one that waited had been written and taken away since: this press is a new one.
    if (again.has(key) && (await store.get(key)) === "null") {
      const fresh = new Map([newRow(JSON.parse(text), addedAt)]);
      note(fresh);
      for (const row of fresh) await land(store, ...row);
    }
  }
  return records;
}

const newRow = (
  { set, caseId, moves }: OwnEntry,
  addedAt: number,
): [string, string] => [
  prefix + crypto.randomUUID(),
  JSON.stringify({ set, caseId, moves, addedAt }),
];

export type OwnEntry = Omit<PersonalAlgorithm, "addedAt">;

/**
 * The additions as they are stored, unchecked (the paste worker checks each against its
 * case when it is shown), oldest first, one per set, case and moves. A removed addition
 * is kept as `null`, so the removal syncs as any setting does. Those that wait for
 * their write are among them.
 */
export async function ownEntries(store: Settings): Promise<OwnEntry[]> {
  const found: (OwnEntry & { addedAt: number })[] = [];
  // Read before the database, so one that lands in between is in either.
  const waiting = pending();
  const stored = await store.entries(prefix);
  // The database has the last word on one it knows, a removal too.
  for (const { key } of stored)
    if (waiting.delete(key)) drop(new Map([[key, ""]]));
  for (const text of [
    ...stored.map(({ value }) => value),
    ...waiting.values(),
  ]) {
    const addition = additionOf(text);
    if (addition) found.push(addition);
  }
  found.sort((a, b) => a.addedAt - b.addedAt);
  const seen = new Set<string>();
  return found
    .filter((r) => {
      const id = `${r.set}/${r.caseId}/${r.moves}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .map(({ addedAt: _, ...r }) => r);
}

/**
 * Takes an addition away: every copy of the same set, case and moves. Returns what was
 * stored, for an undo (restorePersonal).
 */
export async function removePersonal(store: Settings, addition: OwnEntry) {
  const was: Record<string, string> = {};
  const waiting = pending();
  // Out of the waiting ones at once: the write under way then leaves it.
  for (const [key, text] of waiting) {
    if (!isAddition(text, addition)) continue;
    was[key] = text;
    drop(new Map([[key, text]]));
  }
  for (const { key, value } of await store.entries(prefix))
    if (isAddition(value, addition)) was[key] = value;
  const keys = Object.keys(was);
  if (keys.length)
    await store.setAll(Object.fromEntries(keys.map((key) => [key, "null"])));
  return was;
}

/** Puts back what removePersonal took away, under the same settings. */
export async function restorePersonal(
  store: Settings,
  was: Readonly<Record<string, string>>,
) {
  if (Object.keys(was).length) await store.setAll({ ...was });
}
