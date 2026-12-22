import type { AnalysisRecord } from "@cubehaus/coach";
import { isCurrent } from "@cubehaus/coach/version";

// A disposable sidecar. The SQLite schema, backup and sync journal never
// see these stores. A ticket prevents a delayed worker in any tab from
// putting a row back after an edit, deletion or a newer request.
let opening: Promise<IDBDatabase> | undefined;
function database() {
  if (!opening) {
    const asked = new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("cubehaus-coach", 2);
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => {
        // Nothing here is worth carrying over: every row can be made again.
        for (const name of [...open.result.objectStoreNames])
          open.result.deleteObjectStore(name);
        open.result
          .createObjectStore("records", { keyPath: "solveId" })
          .createIndex("savedAt", "savedAt");
        open.result.createObjectStore("pending");
      };
      open.onsuccess = () => {
        const db = open.result;
        db.onversionchange = () => {
          db.close();
          forget();
        };
        db.onclose = forget;
        // Practice rows end with the page that made them. Take what a killed one left.
        const tx = db.transaction(["records", "pending"], "readwrite");
        const practice = IDBKeyRange.bound("practice:", "practice;");
        tx.objectStore("records").delete(practice);
        tx.objectStore("pending").delete(practice);
        resolve(db);
      };
    });
    const forget = () => {
      if (opening === asked) opening = undefined;
    };
    asked.catch(forget);
    opening = asked;
  }
  return opening;
}

async function transaction(
  run: (records: IDBObjectStore, pending: IDBObjectStore) => void,
) {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["records", "pending"], "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      run(tx.objectStore("records"), tx.objectStore("pending"));
    });
  } catch (error) {
    // The connection may be gone without a word (WebKit): the next use opens anew.
    opening = undefined;
    db.close();
    throw error;
  }
}

/** How long an answer may wait for storage before it is worked out without it. */
export const STORAGE_WAIT_MS = 300;
/** Storage that let one answer wait in vain is not waited for until it speaks again. */
let silent = false;

type Stored = AnalysisRecord & {
  solveId: string;
  key: string;
  savedAt: number;
};
/** The newest records kept: about 15 MB at the most. */
const MOST_STORED = 3000;

/** The stored record, or a ticket for the one to be made. */
async function look(solveId: string, key: string) {
  const ticket = crypto.randomUUID();
  let hit: Stored | undefined;
  await transaction((records, pending) => {
    const read = records.get(solveId);
    read.onsuccess = () => {
      const row: Stored | undefined = read.result;
      if (row?.key === key && isCurrent(row)) {
        hit = row;
        pending.delete(solveId);
      } else pending.put(ticket, solveId);
    };
  });
  silent = false;
  return { ticket, hit };
}

async function save(
  ticket: string,
  solveId: string,
  key: string,
  record: AnalysisRecord | null,
) {
  await transaction((records, pending) => {
    const check = pending.get(solveId);
    check.onsuccess = () => {
      if (check.result !== ticket) return;
      pending.delete(solveId);
      if (!record) return;
      records.put({ ...record, solveId, key, savedAt: Date.now() });
      const count = records.count();
      count.onsuccess = () => {
        let over = count.result - MOST_STORED;
        if (over <= 0) return;
        const oldest = records.index("savedAt").openCursor();
        oldest.onsuccess = () => {
          if (!oldest.result || over-- <= 0) return;
          oldest.result.delete();
          oldest.result.continue();
        };
      };
    };
  });
}

/**
 * The record for a solve: the stored one, or a new one, which is given out as soon as it
 * is made and stored on its own time. Storage that is refused (a private window), blocked
 * or slow only costs the reuse, never the advice.
 */
export async function localAnalysis(
  solveId: string,
  key: string,
  build: () => Promise<AnalysisRecord>,
): Promise<AnalysisRecord> {
  const looking = look(solveId, key);
  // It may fail long after the answer was given out.
  looking.catch(() => undefined);
  if (!silent) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        silent = true;
        resolve(null);
      }, STORAGE_WAIT_MS);
    });
    const found = await Promise.race([looking.catch(() => null), late]);
    clearTimeout(timer);
    if (found?.hit) return found.hit;
  }
  const keep = (record: AnalysisRecord | null) =>
    looking
      .then(({ ticket, hit }) =>
        hit ? undefined : save(ticket, solveId, key, record),
      )
      .catch(() => undefined);
  try {
    const record = await build();
    void keep(record);
    return record;
  } catch (error) {
    void keep(null);
    throw error;
  }
}

/** A bulk replacement (restore, sync) can remove arbitrary solve ids. */
export function discardRecords(ids?: readonly string[]) {
  return transaction((records, pending) => {
    if (!ids) {
      records.clear();
      pending.clear();
      return;
    }
    for (const id of ids) {
      records.delete(id);
      pending.delete(id);
    }
  }).catch(() => undefined);
}
