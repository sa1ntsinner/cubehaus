export type Draft = {
  ms: number;
  penalty?: boolean;
  moves?: readonly string[];
  offsets?: readonly number[];
};
type StoragePort = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const day = 86400000;
export function roomMemory(
  owner: string,
  storage: () => StoragePort = () => localStorage,
) {
  const drafts = new Map<string, string>();
  const lastKey = `cubehaus.room.last.${owner}`;
  const draftKey = (id: string, seat: number) =>
    `cubehaus.room.draft.${id}.${seat}`;
  function remove(key: string) {
    drafts.delete(key);
    try {
      storage().removeItem(key);
    } catch {}
  }
  function get(key: string, allowExpired = false) {
    try {
      const raw = drafts.get(key) ?? storage().getItem(key);
      if (!raw) return;
      const item = JSON.parse(raw);
      if (
        Number.isFinite(item.expires) &&
        (allowExpired || item.expires > Date.now())
      )
        return item;
      remove(key);
    } catch {}
  }
  function put(key: string, value: object, expires = Date.now() + day) {
    try {
      const raw = JSON.stringify({ ...value, expires });
      if (key !== lastKey) drafts.set(key, raw);
      storage().setItem(key, raw);
    } catch {}
  }
  function last(): string | undefined {
    const id = get(lastKey)?.id;
    if (typeof id === "string" && /^[a-f0-9]{32}$/.test(id)) return id;
  }
  return {
    last,
    remember(id: string, expires?: number) {
      if (last() !== id || (expires && get(lastKey)?.expires !== expires))
        put(lastKey, { id }, expires);
    },
    forget(id: string) {
      if (last() === id) remove(lastKey);
    },
    save(
      id: string,
      seat: number,
      round: number,
      value: Draft,
      expires?: number,
    ) {
      put(draftKey(id, seat), { round, value }, expires);
    },
    read(
      id: string,
      seat: number,
      round: number,
      allowExpired = false,
    ): Draft | undefined {
      const item = get(draftKey(id, seat), allowExpired);
      const value = item?.value;
      if (
        item?.round !== round ||
        !Number.isInteger(value?.ms) ||
        value.ms <= 0 ||
        value.ms > day
      )
        return;
      if (
        value.moves !== undefined &&
        (!Array.isArray(value.moves) ||
          value.moves.length > 1000 ||
          !value.moves.every(
            (m: unknown) => typeof m === "string" && /^[URFDLB]2?'?$/.test(m),
          ))
      )
        return;
      if (
        value.offsets !== undefined &&
        (!Array.isArray(value.offsets) || !value.offsets.every(Number.isFinite))
      )
        return;
      return value;
    },
    clear(id: string, seat: number) {
      remove(draftKey(id, seat));
    },
  };
}
export function clearExpired(
  port?: Pick<Storage, "length" | "key" | "getItem" | "removeItem">,
) {
  try {
    const storage = port ?? localStorage;
    for (let i = storage.length - 1; i >= 0; i--) {
      const key = storage.key(i);
      if (!key || !/^cubehaus\.room\.(pending|draft|last)\./.test(key))
        continue;
      try {
        const expires = JSON.parse(storage.getItem(key) ?? "null")?.expires;
        if (!Number.isFinite(expires) || expires <= Date.now())
          storage.removeItem(key);
      } catch {
        storage.removeItem(key);
      }
    }
  } catch {}
}
