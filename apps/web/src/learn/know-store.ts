import { type Store, UNDONE } from "@cubehaus/storage";
import { isKnow, type Know, type Said } from "./know";

type Settings = Store["settings"];

/**
 * The words tapped (know.ts): one setting a thing, `trainer.know.<set>/<id>`, so they are
 * in the backup and two devices merge word by word. A word shows at once; until the
 * database has it, it is also kept in localStorage, so a reload right after a tap does
 * not lose it (as Learn's algorithm choices are, db/alg-choices.ts).
 */
const PREFIX = "trainer.know.";
const PENDING = "cubehaus.pending-know.";

export const sayText = ({ as, at }: Said) => `${as} ${at}`;
export function readSaid(text: string | null): Said | null {
  const [as, at] = (text ?? "").split(" ");
  return isKnow(as) && Number.isFinite(Number(at))
    ? { as, at: Number(at) }
    : null;
}

function pending(): Map<string, string> {
  const found = new Map<string, string>();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      const value = key?.startsWith(PENDING) && localStorage.getItem(key);
      if (key && value) found.set(key.slice(PENDING.length), value);
    }
  } catch {
    // The database's copy is all there is.
  }
  return found;
}

async function flush(store: Settings, rows: ReadonlyMap<string, string>) {
  if (rows.size === 0) return;
  await store.setAll(
    Object.fromEntries([...rows].map(([key, text]) => [PREFIX + key, text])),
  );
  try {
    for (const [key, text] of rows)
      if (localStorage.getItem(PENDING + key) === text)
        localStorage.removeItem(PENDING + key);
  } catch {
    // Written again at the next read, which changes nothing.
  }
}

/** Every word tapped, by set and then by thing. */
export async function readWords(
  store: Settings,
): Promise<Map<string, Map<string, Said>>> {
  const waiting = pending();
  await flush(store, waiting).catch(() => undefined);
  const all = new Map<string, Map<string, Said>>();
  const put = (key: string, text: string) => {
    const cut = key.indexOf("/");
    const said = readSaid(text);
    if (cut < 1) return;
    const set = key.slice(0, cut);
    const words = all.get(set) ?? new Map<string, Said>();
    if (said) words.set(key.slice(cut + 1), said);
    all.set(set, words);
  };
  for (const { key, value } of await store.entries(PREFIX))
    put(key.slice(PREFIX.length), value);
  for (const [key, text] of waiting) put(key, text);
  return all;
}

/** One tap, for one thing or for a whole part. Null takes the word back (an undo). */
export function writeWords(
  store: Settings | null,
  set: string,
  words: ReadonlyMap<string, Said | null>,
): Promise<void> {
  const rows = new Map(
    [...words].map(([id, said]) => [
      `${set}/${id}`,
      said ? sayText(said) : "none",
    ]),
  );
  try {
    for (const [key, text] of rows) localStorage.setItem(PENDING + key, text);
  } catch {
    // Only a reload before the write below loses it.
  }
  return store ? flush(store, rows) : Promise.resolve();
}

export const saidNow = (as: Know): Said => ({ as, at: Date.now() });

/**
 * An answer taken back, by its attempt, or given again: a setting, in the backup and on
 * every device as the words are. The attempt stays stored; what reads the attempts leaves
 * it out (storage/undone.ts).
 */
export const writeUndone = async (
  store: Settings | null,
  id: string,
  undone: boolean,
): Promise<void> => {
  await store?.setAll({ [UNDONE + id]: undone ? "1" : "0" });
};
