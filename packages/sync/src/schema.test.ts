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
