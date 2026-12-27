import type { JournalStorage } from "./pending";

/**
 * Comments the history has not taken yet, one entry a solve. Stored in the same input turn
 * as the edit, before any database work, and gone once it is written: words typed into a
 * history that then fails are written when it opens again.
 */
export type Note = { id: string; text: string | null; repeat?: boolean };

export interface NoteJournal {
  add(note: Note): void;
  /** Written: gone, unless other words for the same solve came after it. */
  confirm(note: Note): void;
  get(id: string): Note | undefined;
  all(): Note[];
}

function parse(raw: string | null, id: string): Note | undefined {
  if (raw === null) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    if (
      value &&
      typeof value === "object" &&
      "repeat" in value &&
      value.repeat === true &&
      "text" in value &&
      (value.text === null || typeof value.text === "string")
    )
      return { id, text: value.text, repeat: true };
    return value === null || typeof value === "string"
      ? { id, text: value }
      : undefined;
  } catch {
    return undefined;
  }
}

export function createNoteJournal(
  storage: JournalStorage,
  prefix = "cubehaus.pending-note.",
): NoteJournal {
  // What storage refused stays in the tab.
  const local = new Map<string, Note>();
  const get = (id: string) => {
    const kept = local.get(id);
    if (kept) return kept;
    try {
      return parse(storage.getItem(prefix + id), id);
    } catch {
      return undefined;
    }
  };
  return {
    add(note) {
      local.set(note.id, note);
      try {
        storage.setItem(
          prefix + note.id,
          JSON.stringify(
            note.repeat ? { repeat: true, text: note.text } : note.text,
          ),
        );
        local.delete(note.id);
      } catch {
        /* Kept in the tab. */
      }
    },
    confirm(note) {
      if (get(note.id)?.text !== note.text) return;
      local.delete(note.id);
      try {
        storage.removeItem(prefix + note.id);
      } catch {
        /* Writing the same words again later changes nothing. */
      }
    },
    get,
    all() {
      const ids = new Set(local.keys());
      try {
        for (let i = 0; i < storage.length; i++) {
          const key = storage.key(i);
          if (key?.startsWith(prefix)) ids.add(key.slice(prefix.length));
        }
      } catch {
        /* What could be read is enough. */
      }
      return [...ids].flatMap((id) => get(id) ?? []);
    },
  };
}
