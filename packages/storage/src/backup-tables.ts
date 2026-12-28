import { activityColumns } from "./activity";
import { SCHEMA_VERSION } from "./migrations";

// Apart from what writes and reads a backup: the page asks for the list as it starts.

/** A table's primary key columns and every column, in the order rows are written. */
export type Table = { key: readonly string[]; columns: readonly string[] };

/**
 * Tables in dependency order, per schema the reader understands. A migration that adds
 * an authoritative table or column adds it here (backup.test.ts compares this with the
 * live schema).
 */
const folder: Table = {
  key: ["id"],
  columns: [
    "id",
    "name",
    "order_key",
    "collapsed",
    "created_at",
    "updated_at",
    "deleted_at",
  ],
};
const session: Table = {
  key: ["id"],
  columns: [
    "id",
    "name",
    "event",
    "order_key",
    "folder_id",
    "archived",
    "created_at",
    "updated_at",
    "deleted_at",
  ],
};
const solveV3: Table = {
  key: ["id"],
  columns: [
    "id",
    "session_id",
    "event",
    "time_ms",
    "plus2",
    "dnf",
    "scramble",
    "started_at",
    "inspection_ms",
    "comment",
    "input",
    "import_source",
    "import_hash",
    "moves",
    "solution",
    "cubes_solved",
    "cubes_attempted",
    "updated_at",
    "deleted_at",
  ],
};
const setting: Table = {
  key: ["key"],
  columns: ["key", "value", "updated_at"],
};

export const manifest: Record<number, readonly [string, Table][]> = {
  3: [
    ["folder", folder],
    ["session", session],
    ["solve", solveV3],
    ["setting", setting],
  ],
  4: [
    ["folder", folder],
    ["session", session],
    ["solve", { ...solveV3, columns: [...solveV3.columns, "import_extra"] }],
    [
      "import_session",
      {
        key: ["source", "source_scope", "source_key"],
        columns: [
          "source",
          "source_scope",
          "source_key",
          "session_id",
          "source_meta",
          "updated_at",
        ],
      },
    ],
    ["setting", setting],
  ],
};
// 5 adds the ledger of what the trash purged for good.
manifest[5] = [
  ...(manifest[4] ?? []).slice(0, 4),
  ["import_seen", { key: ["source", "hash"], columns: ["source", "hash"] }],
  ["setting", setting],
];

// 6 adds further attempts on a solve's scramble, after the solves they belong to.
manifest[6] = [
  ...(manifest[5] ?? []).slice(0, 3),
  [
    "solve_repeat",
    {
      key: ["id"],
      columns: [
        "id",
        "solve_id",
        "time_ms",
        "plus2",
        "dnf",
        "started_at",
        "inspection_ms",
        "comment",
        "input",
        "updated_at",
        "deleted_at",
      ],
    },
  ],
  ...(manifest[5] ?? []).slice(3),
];

// 7 adds the algorithm trainer's cases and attempts, which refer to nothing else.
manifest[7] = [
  ...(manifest[6] ?? []),
  [
    "trainer_case",
    {
      key: ["set_id", "case_id"],
      columns: [
        "set_id",
        "case_id",
        "card",
        "due_at",
        "added_at",
        "updated_at",
        "removed_at",
      ],
    },
  ],
  [
    "trainer_attempt",
    {
      key: ["id"],
      columns: [
        "id",
        "set_id",
        "case_id",
        "mode",
        "auf",
        "scramble",
        "recog_ms",
        "exec_ms",
        "missed",
        "grade",
        "at",
        "updated_at",
      ],
    },
  ],
];

// 8 marks how a trainer attempt's recognition was timed (split).
manifest[8] = (manifest[7] ?? []).map(([name, table]) =>
  name === "trainer_attempt"
    ? [name, { ...table, columns: [...table.columns, "split"] }]
    : [name, table],
);

// 9 adds the colour a solve's cross was built on.
manifest[9] = (manifest[8] ?? []).map(([name, table]) =>
  name === "solve"
    ? [name, { ...table, columns: [...table.columns, "cross_colour"] }]
    : [name, table],
);

manifest[10] = (manifest[9] ?? []).map(([name, table]) =>
  name === "solve" || name === "solve_repeat"
    ? [name, { ...table, columns: [...table.columns, "splits"] }]
    : [name, table],
);

manifest[11] = [
  ...(manifest[10] ?? []),
  ["activity", { key: ["id"], columns: activityColumns }],
];

manifest[12] = (manifest[11] ?? []).map(([name, table]) =>
  name === "solve" || name === "solve_repeat"
    ? [name, { ...table, columns: [...table.columns, "turn_stream"] }]
    : [name, table],
);

export function backupTables(
  schema = SCHEMA_VERSION,
): readonly [string, Table][] {
  const tables = manifest[schema];
  if (!tables) throw new Error(`No backup manifest for schema ${schema}`);
  return tables;
}
