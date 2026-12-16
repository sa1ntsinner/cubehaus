import {
  type PersonalAlgorithm,
  type PersonalSet,
  personalAlgorithm,
} from "@cubehaus/algs/base";
import type { Store } from "@cubehaus/storage";

type Settings = Store["settings"];
const prefix = "trainer.personal.";
export async function savePersonal(
  store: Settings,
  set: PersonalSet,
  caseId: string,
  moves: string,
  addedAt: number,
) {
  const record = await personalAlgorithm(set, caseId, moves, addedAt);
  await store.set(prefix + crypto.randomUUID(), JSON.stringify(record));
  return record;
}
export async function readPersonal(store: Settings) {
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
