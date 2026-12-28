/** What a phone says, with Undo beside it, after the edit (App.tsx). */
export type UndoOfferKind =
  | "deleted"
  | "plus2"
  | "dnf"
  | "plus2-off"
  | "dnf-off"
  | "clean"
  | "split";

/** `Now`: what an undo works on, given when it is pressed (the history may have been reopened). */
export interface UndoEntry<Now = void> {
  label: string;
  deletedAt?: number;
  /** An edit to the solve on show, or a session divided, that a phone offers to undo, and when it was made. */
  offer?: { at: number; kind: Exclude<UndoOfferKind, "deleted"> };
  undo(now: Now): Promise<void>;
}

/** What a press of Undo finds when its turn comes. */
export interface UndoTurn<T extends { at: number }> {
  /** A solve let go with Escape, and when, while it can still come back. */
  lost: T | null;
  newestEditAt: number | undefined;
  bringBack(lost: T): void;
  undo(): Promise<unknown>;
}

/**
 * Undo, pressed: the newer of the last edit and the solve let go is taken back. A press
 * while another is being written waits for it, so each acts on what the one before left.
 */
export function createUndoPress<T extends { at: number }>(
  turn: () => UndoTurn<T> | null,
): () => void {
  let last: Promise<void> = Promise.resolve();
  let open = 0;
  // Brought back already, though the screen may not have been drawn since.
  let brought: T | null = null;
  const act = async () => {
    const now = turn();
    if (!now) return;
    const { lost } = now;
    if (lost && lost !== brought && (now.newestEditAt ?? 0) <= lost.at) {
      brought = lost;
      now.bringBack(lost);
    } else await now.undo();
  };
  return () => {
    const run = open > 0 ? last.then(act) : act();
    open += 1;
    last = run
      .catch((error) => console.error(error))
      .then(() => {
        open -= 1;
      });
  };
}

export function createUndoStack<Now = void>(limit = 50) {
  const entries: (UndoEntry<Now> & { pushedAt?: number })[] = [];
  let queue = Promise.resolve();
  return {
    push(entry: UndoEntry<Now>): void {
      if (limit <= 0) return;
      entries.push(Object.assign(entry, { pushedAt: performance.now() }));
      if (entries.length > limit) entries.shift();
    },
    /** Another history is open: nothing done to the one before can be taken back in it. */
    clear(): void {
      entries.length = 0;
    },
    /** The newest entry, the one Undo would take back. */
    get top(): UndoEntry<Now> | undefined {
      return entries.at(-1);
    },
    /** When the newest edit was made, whatever it was. */
    get newestAt(): number | undefined {
      return entries.at(-1)?.pushedAt;
    },
    get deletedAt() {
      return entries.at(-1)?.deletedAt;
    },
    /** The newest edit a phone offers to undo: a delete or a penalty. */
    get offer(): { at: number; kind: UndoOfferKind } | undefined {
      const entry = entries.at(-1);
      if (entry?.deletedAt !== undefined)
        return { at: entry.deletedAt, kind: "deleted" };
      return entry?.offer;
    },
    undo(now: Now, deletedAt?: number): Promise<string | null> {
      const next = queue.then(async () => {
        const entry = entries.at(-1);
        if (
          !entry ||
          (deletedAt !== undefined &&
            (entry.deletedAt ?? entry.offer?.at) !== deletedAt)
        )
          return null;
        await entry.undo(now);
        const index = entries.lastIndexOf(entry);
        if (index !== -1) entries.splice(index, 1);
        return entry.label;
      });
      queue = next.then(
        () => {},
        () => {},
      );
      return next;
    },
    get size() {
      return entries.length;
    },
  };
}
