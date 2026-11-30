import { describe, expect, it } from "vitest";
import { accountRows } from "./export";
import type { Change } from "./schema";

const device = "0f5c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f";
const other = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const session: Change = {
  table: "session",
  key: ["s1"],
  stamp: `1000:0:${device}`,
  create: true,
  fields: {
    name: "3×3",
    event: "333",
    order_key: "a",
    archived: 0,
    created_at: 1000,
    folder_id: null,
  },
};
const solve = (id: string, ms: number): Change => ({
  table: "solve",
  key: [id],
  stamp: `${ms}:0:${device}`,
  create: true,
  fields: {
    session_id: "s1",
    event: "333",
    time_ms: 9876,
    plus2: 0,
    dnf: 0,
    scramble: "R U R' U'",
    started_at: ms,
    inspection_ms: null,
    comment: null,
    input: "timer",
    import_source: null,
    import_hash: null,
    moves: null,
    solution: null,
    cubes_solved: null,
    cubes_attempted: null,
    import_extra: null,
    cross_colour: null,
    splits: null,
  },
});

describe("account rows", () => {
  it("merges every change of the account into one row per key", () => {
    const rows = accountRows([
      session,
      solve("a", 2000),
      {
        table: "solve",
        key: ["a"],
        stamp: `3000:0:${other}`,
        fields: { comment: "smooth" },
      },
      {
        table: "solve",
        key: ["a"],
        stamp: `3000:0:${device}`,
        fields: { plus2: 1 },
      },
      {
        table: "setting",
        key: ["settings.global"],
        stamp: `3500:0:${device}`,
        fields: { value: "{}" },
      },
    ]);
    expect(rows.session).toEqual([
      {
        id: "s1",
        name: "3×3",
        event: "333",
        order_key: "a",
        archived: 0,
        created_at: 1000,
        folder_id: null,
        updated_at: 1000,
        deleted_at: null,
      },
    ]);
    expect(rows.solve).toHaveLength(1);
    expect(rows.solve[0]).toMatchObject({
      id: "a",
      comment: "smooth",
      plus2: 1,
      updated_at: 3000,
      deleted_at: null,
    });
    expect(rows.setting).toEqual([
      { key: "settings.global", value: "{}", updated_at: 3500 },
    ]);
  });

  it("keeps a row in the trash, and leaves out what is gone for good or never complete", () => {
    const rows = accountRows([
      session,
      solve("trash", 2000),
      {
        table: "solve",
        key: ["trash"],
        stamp: `2500:0:${device}`,
        fields: {},
        deleted: 2500,
      },
      solve("purged", 2100),
      {
        table: "solve",
        key: ["purged"],
        stamp: `2600:0:${device}`,
        fields: {},
        deleted: 2600,
        purge: true,
      },
      {
        table: "solve",
        key: ["partial"],
        stamp: `2700:0:${device}`,
        fields: { comment: "only this" },
      },
      {
        table: "setting",
        key: ["gone"],
        stamp: `2800:0:${device}`,
        fields: { value: "1" },
      },
      {
        table: "setting",
        key: ["gone"],
        stamp: `2900:0:${device}`,
        fields: {},
        deleted: 2900,
      },
    ]);
    expect(rows.solve.map((row) => [row.id, row.deleted_at])).toEqual([
      ["trash", 2500],
    ]);
    expect(rows.setting).toEqual([]);
  });

  it("orders rows by key whatever order the changes came in", () => {
    const rows = accountRows([solve("b", 2000), session, solve("a", 2100)]);
    expect(rows.solve.map((row) => row.id)).toEqual(["a", "b"]);
  });
});
