import { compare, merge, parts, type State, type Value } from "./model";
import {
  activityClearedKey,
  type Change,
  type Table,
  tableNames,
  tables,
} from "./schema";

export type Row = Record<string, Value>;

/**
 * Every row the account holds, as a device stores it: all of the account's changes merged
 * per field, with `updated_at` from the newest edit and the tombstone where the table has
 * one. A row in the trash stays; one removed for good, deleted from a table without a
 * trash, or never sent whole is left out, as a device would leave it out. So is an
 * activity stretch that started before the record was deleted on every device.
 */
export function accountRows(changes: Iterable<Change>): Record<Table, Row[]> {
  const states = new Map<
    string,
    { table: Table; key: string[]; state: State }
  >();
  for (const change of changes) {
    if (!Object.hasOwn(tables, change.table)) continue;
    const id = JSON.stringify([change.table, change.key]);
    const entry = states.get(id) ?? {
      table: change.table,
      key: change.key,
      state: {},
    };
    entry.state = merge(entry.state, change);
    states.set(id, entry);
  }
  const rows = Object.fromEntries(
    tableNames.map((name) => [name, [] as { id: string; row: Row }[]]),
  ) as Record<Table, { id: string; row: Row }[]>;
  for (const [id, { table, key, state }] of states) {
    const { keys, fields, tombstone } = tables[table];
    const deleted = state.deleted?.value ?? null;
    if (state.purge?.value === 1) continue;
    if (deleted !== null && !tombstone) continue;
    if (fields.some((field) => state[field] === undefined)) continue;
    const row: Row = {};
    keys.forEach((name, i) => {
      row[name] = key[i] ?? null;
    });
    for (const field of fields) row[field] = state[field]?.value ?? null;
    const latest = Object.values(state).reduce(
      (newest, cell) =>
        cell && compare(cell.stamp, newest) > 0 ? cell.stamp : newest,
      "0:0:",
    );
    row.updated_at = parts(latest)[0];
    if (tombstone) row[tombstone] = deleted;
    rows[table].push({ id, row });
  }
  const mark = Number(
    rows.setting.find(({ row }) => row.key === activityClearedKey)?.row.value,
  );
  if (Number.isFinite(mark) && mark > 0)
    rows.activity = rows.activity.filter(
      ({ row }) => Number(row.started_at) >= mark,
    );
  return Object.fromEntries(
    tableNames.map((name) => [
      name,
      rows[name]
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map(({ row }) => row),
    ]),
  ) as Record<Table, Row[]>;
}
