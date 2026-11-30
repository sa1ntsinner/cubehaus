export type Value = string | number | null;
export type Fields = Record<string, Value>;
export type Cell = { stamp: string; value: Value };
export type State = Record<string, Cell | undefined>;
export type Edit = {
  stamp: string;
  fields: Fields;
  deleted?: number | null;
  /** The row left for good (the trash's 30 days ran out, a merge, a restore), not to the trash. */
  purge?: true;
};

/** How far ahead of the receiver's clock a stamp may run before it is refused. */
export const maxClockLead = 60 * 60 * 1000;

export function parts(stamp: string): [number, number, string] {
  const [ms, counter, device] = stamp.split(":");
  return [Number(ms), Number(counter), device ?? ""];
}

export function compare(a: string, b: string) {
  const [am, ac, ad] = parts(a);
  const [bm, bc, bd] = parts(b);
  return am - bm || ac - bc || (ad < bd ? -1 : ad > bd ? 1 : 0);
}

export function tick(now: number, device: string, previous = "0:0:") {
  const [ms, counter] = parts(previous);
  return now > ms ? `${now}:0:${device}` : `${ms}:${counter + 1}:${device}`;
}

/** The newest ordinary edit also carries an implicit restore. */
export function merge(state: State, edit: Edit): State {
  const result = { ...state };
  function put(field: string, value: Value) {
    const previous = result[field];
    if (!previous || compare(edit.stamp, previous.stamp) > 0)
      result[field] = { stamp: edit.stamp, value };
  }
  for (const [field, value] of Object.entries(edit.fields)) put(field, value);
  put("deleted", edit.deleted ?? null);
  put("purge", edit.deleted != null && edit.purge ? 1 : null);
  return result;
}

export function identicalSolves(a: Fields, b: Fields) {
  return (
    typeof a.started_at === "number" &&
    typeof b.started_at === "number" &&
    a.event === b.event &&
    a.time_ms === b.time_ms &&
    a.scramble === b.scramble &&
    Math.abs(a.started_at - b.started_at) <= 1000
  );
}
