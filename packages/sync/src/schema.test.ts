import { describe, expect, it } from "vitest";
import { maxClockLead, merge } from "./model";
import { maxText, validChange } from "./schema";

const device = "b51affa0-83db-4f01-a4d7-dfaca24c1371";
const now = 1_800_000_000_000;
const change = {
  table: "solve",
  key: ["a"],
  stamp: `${now}:0:${device}`,
  fields: { comment: "smooth" },
};

describe("what the server takes", () => {
  it("refuses a table that is not a plain name", () => {
    expect(validChange(change, device, now)).toBe(true);
    expect(validChange({ ...change, table: ["solve"] }, device, now)).toBe(
      false,
    );
    expect(validChange({ ...change, table: "toString" }, device, now)).toBe(
      false,
    );
  });

  it("refuses text past the size cap and values of the wrong type", () => {
    const at = (fields: object) =>
      validChange({ ...change, fields }, device, now);
    expect(at({ comment: "x".repeat(maxText) })).toBe(true);
    expect(at({ comment: "x".repeat(maxText + 1) })).toBe(false);
    expect(at({ time_ms: "1234" })).toBe(false);
    expect(at({ comment: 5 })).toBe(false);
    expect(at({ scramble: null })).toBe(false);
    expect(at({ inspection_ms: null })).toBe(true);
  });

  it.each(["solve", "solve_repeat"])(
    "rejects %s edits that cannot be stored on another device",
    (table) => {
      const accepts = (fields: object) =>
        validChange({ ...change, table, fields }, device, now);
      expect(accepts({ time_ms: 0, plus2: 2, dnf: 1 })).toBe(true);
      expect(accepts({ time_ms: -1 })).toBe(false);
      expect(accepts({ plus2: -1 })).toBe(false);
      expect(accepts({ dnf: 2 })).toBe(false);
    },
  );

  it("only takes cross colours and trainer fields the database accepts", () => {
    const accepts = (fields: object, table = "trainer_attempt") =>
      validChange({ ...change, table, fields }, device, now);
    expect(accepts({ cross_colour: "blue" }, "solve")).toBe(true);
    expect(accepts({ cross_colour: null }, "solve")).toBe(true);
    expect(accepts({ cross_colour: "purple" }, "solve")).toBe(false);
    expect(
      accepts({
        mode: "picture",
        auf: 3,
        recog_ms: null,
        exec_ms: 0,
        missed: 1,
        grade: "again",
        split: 0,
      }),
    ).toBe(true);
    for (const fields of [
      { mode: "unknown" },
      { auf: 4 },
      { recog_ms: -1 },
      { exec_ms: -1 },
      { missed: 2 },
      { grade: "unknown" },
      { split: -1 },
    ])
      expect(accepts(fields)).toBe(false);
  });

  it("refuses stamps from a clock far ahead of the server's", () => {
    const ahead = (ms: number) =>
      validChange({ ...change, stamp: `${ms}:0:${device}` }, device, now);
    expect(ahead(now + maxClockLead)).toBe(true);
    expect(ahead(now + maxClockLead + 1)).toBe(false);
    expect(ahead(9_000_000_000_000)).toBe(false);
  });

  it("takes a purge only together with a delete", () => {
    expect(
      validChange(
        { ...change, fields: {}, deleted: now, purge: true },
        device,
        now,
      ),
    ).toBe(true);
    expect(validChange({ ...change, purge: true }, device, now)).toBe(false);
    expect(
      validChange({ ...change, deleted: now, purge: 1 }, device, now),
    ).toBe(false);
  });
});

describe("purges", () => {
  it("keep the row gone against an older edit and give way to a newer one", () => {
    const base = merge({}, { stamp: "1:0:a", fields: { comment: null } });
    const purged = merge(base, {
      stamp: "3:0:a",
      fields: {},
      deleted: 3,
      purge: true,
    });
    const older = merge(purged, { stamp: "2:0:b", fields: { comment: "x" } });
    expect(older.deleted?.value).toBe(3);
    expect(older.purge?.value).toBe(1);
    const newer = merge(purged, { stamp: "4:0:b", fields: { comment: "x" } });
    expect(newer.deleted?.value).toBeNull();
    expect(newer.purge?.value).toBeNull();
  });
});
