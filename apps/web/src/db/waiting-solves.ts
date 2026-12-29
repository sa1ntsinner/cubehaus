import {
  effectiveMs,
  eventInfo,
  readComment,
  resultValue,
  type Solve,
} from "@cubehaus/core";
import {
  KEPT_OUT,
  type MergeReceipt,
  MoveError,
  type Store,
  sessionRecordsKey,
  type TrashEntry,
  trashMs,
} from "@cubehaus/storage";
import { noRoom } from "./flow";
import type { PendingJournal, WaitingSolve } from "./pending";
import { withWaitingSeries } from "./waiting-series";

type Place = { startedAt: number; id: string };
const byStart = (a: Place, b: Place) =>
  a.startedAt - b.startedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * The store with the solves that are not in it yet. They are read with the stored ones, so
 * a list, an average or a step from one solve to the next is right with them, and what is
 * done to one is done in the journal: an UPDATE of a row that is not stored changes nothing
 * and says nothing, so a penalty, a comment or a delete was lost while the screen said it
 * was done.
 *
 * `inMemory`: the history lives in this tab only and holds the solves too. Both are
 * changed, so that what was edited goes into the stored history as it was left.
 */
export function withWaiting(
  store: Store,
  journal: PendingJournal,
  {
    inMemory,
    shown,
    visible,
    belongs,
    placed,
    onChange,
  }: {
    inMemory: () => boolean;
    /** The waiting solves that are on show. */
    shown: () => Iterable<Solve>;
    belongs: (solve: WaitingSolve) => boolean;
    visible: (solve: WaitingSolve) => boolean;
    placed: (solve: WaitingSolve) => WaitingSolve;
    onChange: (solve: WaitingSolve) => void;
  },
): Store {
  const { solves, repeats, sessions, trash, goals } = store;
  /** Those of a session, oldest first. */
  const waitingIn = (sessionId: string) =>
    [...shown()].filter((solve) => solve.sessionId === sessionId).sort(byStart);
  /** Those started in a span. */
  const started = (from: number, to: number) =>
    [...shown()].filter(({ startedAt }) => startedAt >= from && startedAt < to);
  const put = (change: WaitingSolve, stored = false) => {
    const solve: WaitingSolve = { ...change, edited: true };
    journal.add(solve);
    if (!stored) onChange(solve);
  };
  /**
   * Changes the journal's solves among `ids`; `rest` is for the store. The journal comes
   * first, in one go: another tab may write a solve at any moment in between.
   */
  async function change(
    ids: readonly string[],
    edit: (solve: WaitingSolve) => WaitingSolve,
    rest: (ids: readonly string[]) => Promise<void>,
  ) {
    const before = ids.flatMap((id) => journal.get(id) ?? []);
    for (const solve of before) put(edit(solve));
    const waiting = new Set(before.map(({ id }) => id));
    const stored = inMemory() ? ids : ids.filter((id) => !waiting.has(id));
    if (!stored.length) return;
    try {
      await rest(stored);
    } catch (error) {
      // All of them or none.
      for (const solve of before) if (journal.get(solve.id)) put(solve);
      throw error;
    }
  }
  const deleted = (solve: WaitingSolve) => ({
    ...solve,
    deletedAt: Date.now(),
  });
  const kept = ({ deletedAt: _, ...solve }: WaitingSolve) => solve;
  const worded = (solve: WaitingSolve, packed: string | null) => {
    const { mark: _, ...rest } = solve;
    const { comment, mark } = readComment(packed);
    return { ...rest, comment, ...(mark ? { mark } : {}) };
  };

  // Deleted solves have already left the visible rows. Apply the same
  // account and session rules to their journal entries.
  async function waitingTrash(at: number): Promise<TrashEntry[]> {
    const waiting = journal
      .all()
      .filter(
        (s) =>
          s.deletedAt !== undefined && s.repeatOf === undefined && visible(s),
      );
    if (!waiting.length) return [];
    const names = new Map((await sessions.list()).map((s) => [s.id, s.name]));
    const entries: TrashEntry[] = [];
    for (const item of waiting) {
      const { deletedAt, under: _, edited: __, ...solve } = placed(item);
      const sessionName = names.get(solve.sessionId);
      if (
        deletedAt === undefined ||
        deletedAt <= at - trashMs ||
        sessionName === undefined
      )
        continue;
      entries.push({
        kind: "solve",
        id: solve.id,
        solve,
        sessionName,
        deletedAt,
        expiresAt: deletedAt + trashMs,
      });
    }
    return entries;
  }

  const page: Store["solves"]["page"] = async (sessionId, options) => {
    const { limit, before, atOrBefore, offset = 0 } = options;
    const waiting = waitingIn(sessionId).filter(
      (solve) =>
        (!before || byStart(solve, before) < 0) &&
        (atOrBefore === undefined || solve.startedAt <= atOrBefore),
    );
    if (!waiting.length) return solves.page(sessionId, options);
    // The stored rows that can stand among the ones asked for, whatever waits above them.
    const skipped = Math.max(0, offset - waiting.length);
    const rows = await solves.page(sessionId, {
      ...options,
      offset: skipped,
      limit: limit + waiting.length,
    });
    return [...rows, ...waiting]
      .sort((a, b) => byStart(b, a))
      .slice(offset - skipped, offset - skipped + limit);
  };

  // Whatever is not named here is the store's own.
  const over = <T extends object>(base: T, own: Partial<T>): T =>
    Object.assign(Object.create(base), own);
  /** Where the waiting solves of merged sessions came from, for the undo. */
  const merged = new WeakMap<MergeReceipt, { id: string; from: string }[]>();
  return over(store, {
    sessions: over(sessions, {
      async switchRows() {
        const rows = await sessions.switchRows();
        return rows.map((row) => {
          const waiting = waitingIn(row.id).at(-1);
          return waiting && (!row.last || byStart(row.last, waiting) < 0)
            ? { ...row, last: waiting }
            : row;
        });
      },
      async merge(sourceIds, targetId) {
        const receipt = await sessions.merge(sourceIds, targetId);
        if (inMemory()) return receipt;
        const sources = new Set(receipt.sources);
        const moved = journal
          .all()
          .filter(({ sessionId }) => sources.has(sessionId));
        for (const solve of moved) put({ ...solve, sessionId: targetId });
        merged.set(
          receipt,
          moved.map(({ id, sessionId }) => ({ id, from: sessionId })),
        );
        return receipt;
      },
      async undoMerge(receipt) {
        await sessions.undoMerge(receipt);
        for (const { id, from } of merged.get(receipt) ?? []) {
          const solve = journal.get(id);
          if (solve) {
            if (solve.sessionId === receipt.targetId)
              put({ ...solve, sessionId: from });
          } else if ((await solves.get(id))?.sessionId === receipt.targetId)
            await solves.move([id], from);
        }
      },
    }),
    trash: over(trash, {
      async list(at) {
        const stored = await trash.list(at);
        if (inMemory()) return stored;
        const waiting = await waitingTrash(at);
        if (!waiting.length) return stored;
        const ids = new Set(
          stored.filter((e) => e.kind === "solve").map((e) => e.id),
        );
        let solves = 0;
        return [...stored, ...waiting.filter((e) => !ids.has(e.id))]
          .sort(
            (a, b) =>
              b.deletedAt - a.deletedAt ||
              (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
          )
          .filter((e) => e.kind === "session" || ++solves <= 500);
      },
      async purge(entries, at) {
        const waiting = await waitingTrash(at);
        const selected =
          entries === "all"
            ? null
            : new Set(
                entries.filter((e) => e.kind === "solve").map((e) => e.id),
              );
        if (!waiting.length) return trash.purge(entries, at);
        const stored = await trash.list(at);
        const copies = new Set(
          stored.filter((e) => e.kind === "solve").map((e) => e.id),
        );
        // A page can close after the insert but before confirmation. A journal
        // delete alone would leave that live row outside the stored purge.
        const live: string[] = [];
        for (const { id, deletedAt } of waiting) {
          if (selected && !selected.has(id)) continue;
          if (copies.has(id) || !(await solves.get(id))) continue;
          const current = journal.get(id);
          if (current?.deletedAt !== deletedAt || !belongs(current)) continue;
          live.push(id);
          copies.add(id);
        }
        // An unrelated stored row must not turn a journal-only purge into
        // a disk write. For a mixed selection keep any refused copies intact.
        const journalOnly = new Set(
          waiting.filter((e) => !copies.has(e.id)).map((e) => e.id),
        );
        const needsWrite =
          entries === "all"
            ? stored.length > 0 || live.length > 0
            : entries.some(
                (e) => e.kind === "session" || !journalOnly.has(e.id),
              );
        let count = 0;
        let refused: unknown;
        try {
          if (live.length) await solves.removeAll(live);
          if (needsWrite) count = await trash.purge(entries, at);
        } catch (error) {
          if (!noRoom(error)) throw error;
          refused = error;
        }
        const attempts = journal.all().filter((s) => s.repeatOf !== undefined);
        for (const { id, deletedAt } of waiting) {
          if (selected && !selected.has(id)) continue;
          const current = journal.get(id);
          if (current?.deletedAt !== deletedAt || !visible(current)) continue;
          if (refused && copies.has(id)) continue;
          // An attempt made under another account must survive its own way.
          for (const attempt of attempts)
            if (
              attempt.repeatOf === id &&
              visible(attempt) &&
              belongs(attempt) === belongs(current)
            )
              journal.confirm(attempt.id);
          journal.confirm(id);
          if (!copies.has(id)) count++;
        }
        if (refused && !count) throw refused;
        return count;
      },
      async restore(kind, id) {
        const solve = kind === "solve" ? journal.get(id) : undefined;
        if (!solve) return trash.restore(kind, id);
        if (solve.deletedAt === undefined || !visible(solve)) return;
        // Restore the durable copy first. Until it succeeds the journal must
        // still say deleted. A live copy needs no second row in waitingRoom.
        let stored = false;
        if (belongs(solve)) {
          const rows = await trash.list(Date.now());
          // A full page may omit an older stored copy.
          if (
            rows.length >= 500 ||
            rows.some((e) => e.kind === "solve" && e.id === id)
          )
            await trash.restore(kind, id);
          stored = !!(await solves.get(id));
        }
        const current = journal.get(id);
        if (current?.deletedAt === solve.deletedAt && visible(current))
          put(kept(current), stored);
      },
    }),
    goals: over(goals, {
      async solves(from, to) {
        const stored = await goals.solves(from, to);
        const waiting = started(from, to);
        if (!waiting.length) return stored;
        return [
          ...stored,
          ...waiting.map(({ startedAt, event, inspectionMs }) => ({
            at: startedAt,
            event,
            inspectionMs,
          })),
        ].sort((a, b) => a.at - b.at);
      },
      async marks(from, to) {
        const stored = await goals.marks(from, to);
        const marked = started(from, to).filter(({ mark }) => mark);
        const out = new Set<string>();
        for (const id of new Set(marked.map(({ sessionId }) => sessionId)))
          if ((await store.settings.get(sessionRecordsKey(id))) === KEPT_OUT)
            out.add(id);
        return [
          ...stored,
          ...marked.flatMap(({ startedAt, mark, sessionId }) =>
            mark && !out.has(sessionId) ? [{ startedAt, mark }] : [],
          ),
        ].sort((a, b) => a.startedAt - b.startedAt);
      },
    }),
    solves: over(solves, {
      ...withWaitingSeries(store, shown),
      setPenalty: (id, penalty) =>
        change(
          [id],
          (solve) => ({ ...solve, plus2: penalty.plus2, dnf: penalty.dnf }),
          () => solves.setPenalty(id, penalty),
        ),
      setComment: (id, comment) =>
        change(
          [id],
          (solve) => worded(solve, comment),
          () => solves.setComment(id, comment),
        ),
      setReconstruction: (id, solution, comment) =>
        change(
          [id],
          (solve) => ({
            ...(comment === undefined ? solve : worded(solve, comment)),
            solution,
          }),
          () => solves.setReconstruction(id, solution, comment),
        ),
      remove: (id) => change([id], deleted, () => solves.remove(id)),
      restore: (id) => change([id], kept, () => solves.restore(id)),
      removeAll: (ids) =>
        change(ids, deleted, (rest) => solves.removeAll(rest)),
      restoreAll: (ids) => change(ids, kept, (rest) => solves.restoreAll(rest)),
      async move(ids, to) {
        const asked = [...new Set(ids)];
        const waiting = inMemory()
          ? []
          : asked.filter((id) => journal.get(id) !== undefined);
        if (!waiting.length) return solves.move(ids, to);
        const target = (await sessions.list()).find(({ id }) => id === to);
        if (!target) throw new MoveError("destination");
        if (waiting.some((id) => journal.get(id)?.event !== target.event))
          throw new MoveError("event");
        const moved = await solves.move(
          asked.filter((id) => !waiting.includes(id)),
          to,
        );
        for (const id of waiting) {
          const solve = journal.get(id);
          if (!solve) {
            // Another tab has written it in the meantime.
            moved.push(...(await solves.move([id], to)));
          } else if (solve.sessionId !== to) {
            moved.push({ id, from: solve.sessionId });
            put({ ...solve, sessionId: to });
          }
        }
        return moved;
      },
      get: async (id) =>
        [...shown()].find((solve) => solve.id === id) ?? solves.get(id),
      page,
      count: async (sessionId) =>
        (await solves.count(sessionId)) + waitingIn(sessionId).length,
      async progressCounts() {
        const counts = { ...(await solves.progressCounts()) };
        for (const { sessionId } of shown())
          counts[sessionId] = (counts[sessionId] ?? 0) + 1;
        return counts;
      },
      async getStatWindow(sessionId, end, n) {
        if (!waitingIn(sessionId).length || !Number.isSafeInteger(n) || n < 1)
          return solves.getStatWindow(sessionId, end, n);
        const newest = (
          await page(sessionId, { limit: n, atOrBefore: end.startedAt })
        ).find(({ id }) => id === end.id);
        const last =
          newest ??
          [...shown()].find(({ id }) => id === end.id) ??
          (await solves.get(end.id));
        if (last?.sessionId !== sessionId || last.startedAt !== end.startedAt)
          return [];
        const older =
          n > 1 ? await page(sessionId, { limit: n - 1, before: end }) : [];
        return [...older.reverse(), last];
      },
      async near(sessionId, from, step) {
        const next = await solves.near(sessionId, from, step);
        return [
          ...waitingIn(sessionId).filter(
            (solve) => byStart(solve, from) * step > 0,
          ),
          ...(next ? [next] : []),
        ].sort((a, b) => byStart(a, b) * step)[0];
      },
      async ids(sessionId, a, b) {
        const [low, high] = byStart(a, b) <= 0 ? [a, b] : [b, a];
        return [
          ...(await solves.ids(sessionId, a, b)),
          ...waitingIn(sessionId)
            .filter(
              (solve) => byStart(solve, low) >= 0 && byStart(solve, high) <= 0,
            )
            .map(({ id }) => id),
        ];
      },
      async series(sessionId) {
        const stored = await solves.series(sessionId);
        const waiting = waitingIn(sessionId);
        if (!waiting.length) return stored;
        // No two solves are timed at one moment; were they, the stored one comes first.
        const all = [
          ...Array.from(stored.values, (value, i) => ({
            value,
            startedAt: stored.startedAt[i] ?? 0,
          })),
          ...waiting.map((solve) => ({
            value:
              eventInfo(solve.event).kind === "time"
                ? effectiveMs(solve)
                : resultValue(solve),
            startedAt: solve.startedAt,
          })),
        ].sort((a, b) => a.startedAt - b.startedAt);
        return {
          values: Float64Array.from(all, ({ value }) => value),
          startedAt: Float64Array.from(all, ({ startedAt }) => startedAt),
        };
      },
    }),
    repeats: over(repeats, {
      list: async (rootId) =>
        [
          ...(await repeats.list(rootId)),
          ...(inMemory()
            ? []
            : journal
                .all()
                .filter(
                  (solve) =>
                    solve.repeatOf === rootId && solve.deletedAt === undefined,
                )),
        ].sort(byStart),
      setPenalty: (id, penalty) =>
        change(
          [id],
          (solve) => ({ ...solve, plus2: penalty.plus2, dnf: penalty.dnf }),
          () => repeats.setPenalty(id, penalty),
        ),
      setComment: (id, comment) =>
        change(
          [id],
          (solve) => ({ ...solve, comment }),
          () => repeats.setComment(id, comment),
        ),
      remove: (id) => change([id], deleted, () => repeats.remove(id)),
      restore: (id) => change([id], kept, () => repeats.restore(id)),
    }),
  });
}
