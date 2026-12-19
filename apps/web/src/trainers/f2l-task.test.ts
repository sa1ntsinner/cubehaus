import { loadPairs } from "@cubehaus/algs/base";
import { crossSolved } from "@cubehaus/cube/pieces";
import { expect, it, vi } from "vitest";
import { makeTask } from "./F2l";
import { HANDS, keyholeWin, SLOT_ORDER } from "./f2l-base";

const chance = vi.hoisted(() => vi.fn(() => 0.999));
vi.mock("./shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./shared")>()),
  chance,
}));

it("can draw a plain insertion even when every draw points to an open-only case", async () => {
  chance.mockReturnValue(0.999);
  const pairs = await loadPairs();
  const task = await makeTask("free", pairs, SLOT_ORDER, 3, "fast", "wins", []);
  if (task?.ask.kind !== "free") throw Error("missing free slot task");
  expect(pairs.options(task.ask.slot, task.state, [])[0]?.caseId).toBe(
    task.ask.caseId,
  );
});

it("finds a winning keyhole even if random draws repeat the same miss", async () => {
  const pairs = await loadPairs();
  for (const style of HANDS) {
    for (const slots of [SLOT_ORDER, ...SLOT_ORDER.map((slot) => [slot])]) {
      chance.mockReturnValue(slots === SLOT_ORDER ? 0 : 0.999);
      const task = await makeTask(
        "keyhole",
        pairs,
        slots,
        3,
        style,
        "wins",
        [],
      );
      if (task?.ask.kind !== "keyhole")
        throw Error(`missing keyhole for ${slots} ${style}`);
      const { slot, free, caseId } = task.ask;
      expect(slots).toContain(slot);
      expect(crossSolved(task.state)).toBe(true);
      const win = keyholeWin(pairs, task.state, slot, free, style);
      expect(win?.plain.caseId).toBe(caseId);
      expect(win?.saved).toBeGreaterThan(0);
    }
  }
});
