import type { PersonalAlgorithm, PersonalSet } from "@cubehaus/algs/base";
import type { Store } from "@cubehaus/storage";

type Settings = Store["settings"];
const prefix = "trainer.personal.";
// The base checks each addition; it is loaded only when one is saved or read whole, so
// the screens that only list the additions (ownEntries) stay light.
const base = () => import("@cubehaus/algs/base");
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
  const { personalAlgorithm } = await base();
  const records: PersonalAlgorithm[] = [];
  for (const { set, caseId, moves } of accepted)
    records.push(await personalAlgorithm(set, caseId, moves, addedAt));
  if (records.length)
    await store.setAll(
      Object.fromEntries(
        records.map((r) => [prefix + crypto.randomUUID(), JSON.stringify(r)]),
      ),
    );
  return records;
}

export type OwnEntry = Omit<PersonalAlgorithm, "addedAt">;

/**
 * The additions as they are stored, unchecked (the paste worker checks each against its
 * case when it is shown), oldest first, one per set, case and moves. A removed addition
 * is kept as `null`, so the removal syncs as any setting does.
 */
export async function ownEntries(store: Settings): Promise<OwnEntry[]> {
  const found: (OwnEntry & { addedAt: number })[] = [];
  for (const { value } of await store.entries(prefix)) {
    try {
      const r = JSON.parse(value);
      if (
        typeof r?.set === "string" &&
        typeof r.caseId === "string" &&
        typeof r.moves === "string"
      )
        found.push({
          set: r.set,
          caseId: r.caseId,
          moves: r.moves,
          addedAt: Number(r.addedAt) || 0,
        });
    } catch {
      // Not an addition this version can read.
    }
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
export async function removePersonal(
  store: Settings,
  { set, caseId, moves }: Omit<PersonalAlgorithm, "addedAt">,
) {
  const was: Record<string, string> = {};
  for (const { key, value } of await store.entries(prefix)) {
    try {
      const r = JSON.parse(value);
      if (r?.set === set && r.caseId === caseId && r.moves === moves)
        was[key] = value;
    } catch {
      // Not this one.
    }
  }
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
