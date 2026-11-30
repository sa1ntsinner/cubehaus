import { describe, expect, it } from "vitest";
import { identicalSolves, merge, tick } from "./model";

describe("sync ordering", () => {
  const base = {
    stamp: "1000:0:a",
    fields: { comment: null, plus2: 0 },
    deleted: null,
  };
  it("advances past a fast peer even after the local clock moves backward", () => {
    expect(tick(5, "b", "9000:9:a")).toBe("9000:10:b");
    expect(tick(5, "b", "9000:10:b")).toBe("9000:11:b");
  });
  it("preserves independent edits, regardless of delivery order", () => {
    const comment = { stamp: "1001:0:b", fields: { comment: "smooth" } };
    const penalty = { stamp: "1001:0:a", fields: { plus2: 1 } };
    expect(merge(merge(merge({}, base), comment), penalty)).toEqual(
      merge(merge(merge({}, base), penalty), comment),
    );
    expect(merge(merge(merge({}, base), comment), penalty).comment?.value).toBe(
      "smooth",
    );
    expect(merge(merge(merge({}, base), comment), penalty).plus2?.value).toBe(
      1,
    );
  });
  it("keeps a delete over earlier edits and restores on a later edit", () => {
    const deleted = merge(merge({}, base), {
      stamp: "2000:0:a",
      fields: {},
      deleted: 2000,
    });
    expect(
      merge(deleted, { stamp: "1999:0:b", fields: { comment: "old" } }).deleted
        ?.value,
    ).toBe(2000);
    expect(
      merge(deleted, { stamp: "2000:1:b", fields: { comment: "new" } }).deleted
        ?.value,
    ).toBeNull();
    expect(
      merge(merge({}, { stamp: "2000:1:b", fields: { comment: "new" } }), {
        stamp: "2000:0:a",
        fields: {},
        deleted: 2000,
      }).deleted?.value,
    ).toBeNull();
  });
  it("matches equal solves at most one second apart", () => {
    const a = {
      event: "333",
      time_ms: 1234,
      scramble: "R U",
      started_at: 1000,
    };
    expect(identicalSolves(a, { ...a, started_at: 2000 })).toBe(true);
    expect(identicalSolves(a, { ...a, started_at: 2001 })).toBe(false);
    expect(identicalSolves(a, { ...a, scramble: "R F" })).toBe(false);
  });
});
