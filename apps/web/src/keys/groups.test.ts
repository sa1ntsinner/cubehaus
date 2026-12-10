import { describe, expect, it } from "vitest";
import { groupOf, groupRows, isRare } from "./groups";

const entry = (id: string, keys: string[]) => ({
  id,
  title: { en: id, ru: id },
  keys,
});

describe("groupRows", () => {
  it("puts commands in their groups, in the groups' order", () => {
    const groups = groupRows([
      entry("solve.dnf", ["KeyD"]),
      entry("timer.start", ["Space"]),
    ]);
    expect(groups.map((g) => g.id)).toEqual(["timing", "after"]);
    expect(groups[0]?.rows[0]?.title.en).toBe("Start · any key stops");
  });

  it("joins a pair on one row only when both have keys", () => {
    const both = groupRows([
      entry("solve.earlier", ["ArrowUp"]),
      entry("solve.later", ["ArrowDown"]),
    ]);
    expect(both[0]?.rows).toHaveLength(1);
    expect(both[0]?.rows[0]?.bindings).toEqual(["ArrowUp", "ArrowDown"]);
    const one = groupRows([
      entry("solve.earlier", ["ArrowUp"]),
      entry("solve.later", []),
    ]);
    expect(one[0]?.rows).toHaveLength(2);
  });

  it("joins sessions 1–9 while each is on ⌥ and its digit", () => {
    const sessions = Array.from({ length: 9 }, (_, i) =>
      entry(`session.${i + 1}`, [`Alt+Digit${i + 1}`]),
    );
    const joined = groupRows(sessions);
    expect(joined[0]?.rows).toHaveLength(1);
    expect(joined[0]?.rows[0]?.bindings).toEqual(["Alt+Digit1-9"]);
    const moved = sessions.with(2, entry("session.3", ["KeyQ"]));
    expect(groupRows(moved)[0]?.rows).toHaveLength(9);
  });

  it("puts a screen's own keys first, in a group with no name", () => {
    const groups = groupRows([
      entry("solve.dnf", ["KeyD"]),
      entry("trainer.next", ["KeyN"]),
    ]);
    expect(groups[0]).toMatchObject({ id: null, title: null });
    expect(groupOf("trainer.next")).toBeNull();
  });

  it("puts the marks and the F2L case with what is done after a solve", () => {
    for (const id of ["solve.mark.cross", "solve.mark.clear", "solve.f2lCase"])
      expect(groupOf(id)).toBe("after");
    expect(isRare("solve.mark.f2l")).toBe(false);
  });

  it("keeps the rare ones apart", () => {
    expect(isRare("solve.copy")).toBe(true);
    expect(isRare("solve.dnf")).toBe(false);
  });
});
