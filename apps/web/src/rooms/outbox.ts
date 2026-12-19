export type Submission = {
  rawMs?: number;
  penalty?: boolean;
  receipt?: string;
  round: number;
  ms: number;
  moves?: readonly string[];
};
// Seats are immutable for the room lifetime. Only reconcile after an authenticated read.
export function outbox(
  id: string,
  storage: () => Pick<Storage, "getItem" | "setItem" | "removeItem"> = () =>
    localStorage,
) {
  const memory = new Map<number, { item: Submission; expires: number }>();
  const key = (seat: number) => `cubehaus.room.pending.${id}.${seat}`;
  function clear(seat: number) {
    memory.delete(seat);
    try {
      storage().removeItem(key(seat));
    } catch {}
  }
  function save(
    seat: number,
    item: Submission,
    expires = Date.now() + 86400000,
  ) {
    memory.set(seat, { item, expires });
    try {
      storage().setItem(key(seat), JSON.stringify({ ...item, expires }));
    } catch {}
  }
  function check(
    seat: number,
    round: number,
    times: readonly number[],
    conflict?: (item: Submission, recorded: number) => void,
    receipts?: readonly (string | null)[],
    expiresAt = Infinity,
  ): Submission | undefined {
    const cached = memory.get(seat);
    if (Math.min(expiresAt, cached?.expires ?? Infinity) <= Date.now()) {
      clear(seat);
      return;
    }
    let item = cached?.item;
    if (!item) {
      try {
        const raw = storage().getItem(key(seat));
        if (!raw) return;
        const { expires, ...stored } = JSON.parse(raw);
        if (!Number.isFinite(expires) || expires <= Date.now()) {
          clear(seat);
          return;
        }
        const { round, ms, rawMs, penalty, receipt, moves } = stored;
        item = {
          round,
          ms,
          ...(rawMs === undefined ? {} : { rawMs, penalty }),
          ...(receipt ? { receipt } : {}),
          ...(moves ? { moves } : {}),
        };
      } catch {
        return;
      }
    }
    if (
      item.round === round &&
      round >= 0 &&
      times.length === round &&
      Number.isInteger(item.ms) &&
      item.ms >= 0
    )
      return item;
    const recorded = times[item.round];
    const receipt = receipts?.[item.round];
    if (
      recorded !== undefined &&
      (recorded !== item.ms ||
        (receipt && item.receipt && receipt !== item.receipt)) &&
      Number.isInteger(item.ms)
    )
      conflict?.(item, recorded);
    clear(seat);
  }
  return { save, check, clear };
}
