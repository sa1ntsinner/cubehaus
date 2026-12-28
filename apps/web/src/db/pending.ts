import { isEventId, type Solve } from "@cubehaus/core";

/** Where unsaved solves live: "stored" survives a crash, "memory" does not. */
export type JournalDurability = "stored" | "memory";

/**
 * One deleted before it was ever stored keeps when: it goes into the trash, not away. One
 * changed while it waited says so: were its row there already, writing it would do nothing.
 */
export type WaitingSolve = Solve & {
  deletedAt?: number;
  edited?: true;
  under?: SolveOwner;
};

/**
 * Whose a waiting solve is: the account it was timed under, and the history it was timed
 * in when that history was this account's, or nobody was signed in. It is written there
 * and nowhere else, so what one person timed never goes up with another's.
 */
export interface SolveOwner {
  account?: string;
  history?: string;
}

/** What the name of every waiting solve in this browser's storage begins with. */
export const PREFIX = "cubehaus.pending.";

export interface PendingJournal {
  add(solve: WaitingSolve): void;
  confirm(id: string): void;
  /** One as it stands now: another tab may have written or changed it. */
  get(id: string): WaitingSolve | undefined;
  /** Pending solves, oldest first (by start time, then ID). */
  all(): WaitingSolve[];
  durability(): JournalDurability;
  /** Whether this tab alone has the solve: storage refused it. */
  unstored(id: string): boolean;
}

export type JournalStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem" | "key" | "length"
>;

/** A Storage-shaped map for tests and test-hook builds. */
export function memoryStorage(entries?: Iterable<[string, string]>) {
  const map = new Map(entries);
  return {
    map,
    get length() {
      return map.size;
    },
    key: (index: number) => [...map.keys()][index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  } satisfies JournalStorage & { map: Map<string, string> };
}

export function isPendingSolve(value: unknown): value is WaitingSolve {
  if (!value || typeof value !== "object") return false;
  const s = value as Record<string, unknown>;
  return (
    (s.deletedAt === undefined || Number.isSafeInteger(s.deletedAt)) &&
    (s.under === undefined || (typeof s.under === "object" && !!s.under)) &&
    typeof s.id === "string" &&
    typeof s.sessionId === "string" &&
    typeof s.event === "string" &&
    isEventId(s.event) &&
    typeof s.timeMs === "number" &&
    Number.isSafeInteger(s.timeMs) &&
    s.timeMs >= 0 &&
    typeof s.plus2 === "number" &&
    Number.isSafeInteger(s.plus2) &&
    s.plus2 >= 0 &&
    typeof s.dnf === "boolean" &&
    typeof s.scramble === "string" &&
    typeof s.startedAt === "number" &&
    Number.isSafeInteger(s.startedAt) &&
    (s.inspectionMs === null ||
      (typeof s.inspectionMs === "number" &&
        Number.isFinite(s.inspectionMs))) &&
    (s.turnStream === undefined || typeof s.turnStream === "string") &&
    (s.comment === null || typeof s.comment === "string") &&
    [
      "keyboard",
      "touch",
      "manual",
      "imported",
      "stackmat",
      "bluetooth",
      "smart-cube",
    ].includes(String(s.input))
  );
}

function parse(raw: string | null): WaitingSolve | null {
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return isPendingSolve(value) ? value : null;
  } catch {
    return null;
  }
}

const byStart = (a: Solve, b: Solve) =>
  a.startedAt - b.startedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * One storage entry per pending solve (`<prefix><id>`). A tab only ever writes or
 * removes its own solve's entry, so two tabs cannot overwrite each other's pending
 * solves the way a shared array read-modify-write could. The array kept under
 * `legacyKey` by earlier versions is copied into per-solve entries and removed only
 * once every entry is stored; text that does not parse is left untouched.
 */
export function createPendingJournal(
  storage: JournalStorage,
  { prefix = PREFIX, legacyKey = "cubehaus.pending" } = {},
): PendingJournal {
  // Writes storage refused: a solve to keep (or null: a confirmation to apply).
  const unsaved = new Map<string, WaitingSolve | null>();

  // Keep the tab's own writes available during transient enumeration/read errors.
  const local = new Map<string, WaitingSolve>();

  function tryStore(solve: WaitingSolve): boolean {
    try {
      storage.setItem(prefix + solve.id, JSON.stringify(solve));
      local.set(solve.id, solve);
      return true;
    } catch {
      return false;
    }
  }

  function importLegacy() {
    let raw: string | null;
    try {
      raw = storage.getItem(legacyKey);
    } catch {
      return;
    }
    if (raw === null) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return; // Keep unreadable bytes for recovery; never erase them.
    }
    if (!Array.isArray(parsed)) return;
    let complete = true;
    for (const item of parsed) {
      if (!isPendingSolve(item)) continue;
      let present: string | null = null;
      try {
        present = storage.getItem(prefix + item.id);
      } catch {
        complete = false;
        continue;
      }
      if (present === null && !tryStore(item)) {
        complete = false;
        unsaved.set(item.id, item);
      }
    }
    if (complete) {
      try {
        storage.removeItem(legacyKey);
      } catch {
        /* Importing again later is idempotent. */
      }
    }
  }

  function retryUnsaved() {
    for (const [id, solve] of unsaved) {
      if (solve) {
        if (tryStore(solve)) unsaved.delete(id);
      } else {
        try {
          storage.removeItem(prefix + id);
          unsaved.delete(id);
        } catch {
          /* Still refused: keep the confirmation pending. */
        }
      }
    }
  }

  function stored(): Map<string, WaitingSolve> {
    const found = new Map(local);
    let length = 0;
    try {
      length = storage.length;
    } catch {
      return found;
    }
    const keys = new Set([...local.keys()].map((id) => prefix + id));
    for (let i = 0; i < length; i++) {
      try {
        const key = storage.key(i);
        if (key?.startsWith(prefix)) keys.add(key);
      } catch {
        /* Skip an unreadable slot. */
      }
    }
    for (const key of keys) {
      let raw: string | null = null;
      try {
        raw = storage.getItem(key);
      } catch {
        continue;
      }
      if (raw === null) {
        // A different tab has confirmed the write.
        const id = key.slice(prefix.length);
        local.delete(id);
        found.delete(id);
        continue;
      }
      const solve = parse(raw);
      if (solve && key === prefix + solve.id) found.set(solve.id, solve);
    }
    return found;
  }

  importLegacy();

  return {
    add(solve) {
      const copy = { ...solve };
      unsaved.delete(copy.id);
      if (!tryStore(copy)) unsaved.set(copy.id, copy);
    },
    confirm(id) {
      local.delete(id);
      unsaved.delete(id);
      try {
        storage.removeItem(prefix + id);
      } catch {
        unsaved.set(id, null);
      }
    },
    get(id) {
      const mine = unsaved.get(id);
      if (mine !== undefined) return mine ? { ...mine } : undefined;
      let raw: string | null;
      try {
        raw = storage.getItem(prefix + id);
      } catch {
        const known = local.get(id);
        return known && { ...known };
      }
      return parse(raw) ?? undefined;
    },
    all() {
      importLegacy();
      retryUnsaved();
      const merged = stored();
      for (const [id, solve] of unsaved) {
        if (solve) merged.set(id, solve);
        else merged.delete(id);
      }
      return [...merged.values()].sort(byStart).map((solve) => ({ ...solve }));
    },
    unstored: (id) => !!unsaved.get(id),
    durability() {
      for (const solve of unsaved.values()) if (solve) return "memory";
      return "stored";
    },
  };
}
