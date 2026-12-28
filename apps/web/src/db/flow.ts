import type { Session, Solve } from "@cubehaus/core";
import type { Store } from "@cubehaus/storage";
import { sessionOrder, tree } from "../session-order";
import { text } from "../text";
import { DroppedWriteError } from "./client";
import type { PendingJournal, WaitingSolve } from "./pending";

export const currentSessionKey = "session.current";
export const previousSessionKey = "session.previous";

/** The session the app makes on its own; an import removes it while it is untouched. */
export function createDefaultSession(store: Store): Promise<Session> {
  return store.sessions.create(
    { name: text.defaultSession, event: "333" },
    { starter: true },
  );
}

/** A waiting solve the history refuses for what is in it: it stays in the journal. */
export class RefusedSolveError extends Error {}

/**
 * A write the device had no room for: what is stored already can still be read. A browser
 * out of its quota fails the file's write; a read that fails is a fault of the file.
 */
export function noRoom(error: unknown): boolean {
  return /SQLITE_FULL|database or disk is full|SQLITE_IOERR_(WRITE|FSYNC|DIR_FSYNC|TRUNCATE)|QuotaExceeded/i.test(
    String(error),
  );
}

export async function loadSessions(store: Store) {
  const [list, folders] = await Promise.all([
    store.sessions.list(),
    store.folders.list(),
  ]);
  // List order: the top level by key, each folder's sessions in place of the folder.
  const sessions = sessionOrder(tree(list, folders));
  const [id, previous] = await Promise.all([
    store.settings.get(currentSessionKey),
    store.settings.get(previousSessionKey),
  ]);
  // The session open last, else the first the list shows; with none to show, a new one.
  let current =
    sessions.find((session) => session.id === id) ??
    sessions.find(({ archived }) => !archived);
  if (!current) {
    current = await createDefaultSession(store);
    sessions.push(current);
  }
  return {
    sessions,
    folders,
    current,
    /** As stored, whether or not they still stand: what need not be written again. */
    stored: { current: id, previous },
    previous:
      previous !== current.id &&
      sessions.some((session) => session.id === previous)
        ? previous
        : null,
  };
}

export async function flushPending(
  journal: PendingJournal,
  resolve: (solve: WaitingSolve) => Promise<WaitingSolve>,
  save: (solve: WaitingSolve) => Promise<void>,
  /** The stored solve made what another tab made of it while it was being written. */
  amend: (
    from: WaitingSolve,
    to: WaitingSolve,
  ) => Promise<void> = async () => {},
  /**
   * For a history that lives in memory only: the solves written to it. They stay in the
   * journal, which outlives the tab, and go into the stored history when it opens again.
   */
  inMemory?: Set<string>,
): Promise<Solve | null> {
  // One solve that cannot be written stays in the journal and does not hold the others.
  let failed: { error: unknown } | undefined;
  for (const { id } of journal.all()) {
    if (inMemory?.has(id)) continue;
    // As it is now, not as it was when the first of them was written: another tab shares
    // the journal, and may have written this one or changed it.
    const pending = journal.get(id);
    if (!pending) continue;
    let solve = pending;
    try {
      solve = await resolve(pending);
      // The session it goes to in memory is not one of the stored history's.
      if (!inMemory && solve.sessionId !== pending.sessionId) {
        const now = journal.get(id);
        if (!now) continue;
        solve = { ...now, sessionId: solve.sessionId };
        journal.add(solve);
      }
      await save(solve);
      if (inMemory) inMemory.add(id);
      else {
        if (solve.edited) await amend(solve, solve);
        for (;;) {
          const now = journal.get(id);
          if (!now || JSON.stringify(now) === JSON.stringify(solve)) break;
          await amend(solve, now);
          solve = now;
        }
        journal.confirm(id);
      }
    } catch (error) {
      if (error instanceof DroppedWriteError) return solve;
      if (!(error instanceof RefusedSolveError)) failed ??= { error };
    }
  }
  if (failed) throw failed.error;
  return null;
}
