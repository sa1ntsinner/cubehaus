/** What a phone says, with Undo beside it, after the edit (App.tsx). */
export type UndoOfferKind =
  | "deleted"
  | "plus2"
  | "dnf"
  | "plus2-off"
  | "dnf-off"
  | "clean"
  | "split";

export interface UndoEntry {
  label: string;
  deletedAt?: number;
  /** An edit to the solve on show, or a session divided, that a phone offers to undo, and when it was made. */
  offer?: { at: number; kind: Exclude<UndoOfferKind, "deleted"> };
  undo(): Promise<void>;
}

export function createUndoStack(limit = 50) {
  const entries: UndoEntry[] = [];
  let queue = Promise.resolve();
  return {
    push(entry: UndoEntry): void {
      if (limit <= 0) return;
      entries.push(entry);
      if (entries.length > limit) entries.shift();
    },
    /** The newest entry, the one Undo would take back. */
    get top(): UndoEntry | undefined {
      return entries.at(-1);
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
    undo(deletedAt?: number): Promise<string | null> {
      const next = queue.then(async () => {
        const entry = entries.at(-1);
        if (
          !entry ||
          (deletedAt !== undefined &&
            (entry.deletedAt ?? entry.offer?.at) !== deletedAt)
        )
          return null;
        await entry.undo();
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
