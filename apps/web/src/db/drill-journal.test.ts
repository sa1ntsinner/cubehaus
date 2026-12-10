import type { Store } from "@cubehaus/storage";
import { expect, test } from "vitest";
import {
  type DrillChange,
  drillChangeWritten,
  leftDrillChanges,
  noteDrillChange,
  replayDrillChanges,
  writeDrillChange,
} from "./drill-journal";
import { memoryStorage } from "./pending";

const change: DrillChange = { set: "pll", added: ["pll-t"], removed: [] };

/** What a page that left before its write ended leaves behind. */
function left(
  storage: ReturnType<typeof memoryStorage>,
  key: string,
  value = change,
) {
  storage.setItem(`cubehaus.drill.${key}`, JSON.stringify(value));
}

function trainer() {
  const writes: unknown[] = [];
  const store = {
    setCaseMembership: async (
      set: string,
      added: readonly { caseId: string }[],
      removed: readonly string[],
    ) => {
      writes.push({ set, added: added.map((a) => a.caseId), removed });
    },
  } as unknown as Store["trainer"];
  return { store, writes };
}

test("a change this page is writing is not replayed; once written it is gone", () => {
  const storage = memoryStorage();
  const key = noteDrillChange(change, storage);
  expect(storage.map.size).toBe(1);
  expect(leftDrillChanges(storage)).toEqual([]);
  drillChangeWritten(key, storage);
  expect(storage.map.size).toBe(0);
});

test("changes left by an earlier page are written oldest first, then removed", async () => {
  const storage = memoryStorage();
  left(storage, "000001700000002.0.b", {
    set: "pll",
    added: [],
    removed: ["pll-t"],
  });
  left(storage, "000001700000001.0.a");
  const { store, writes } = trainer();
  await replayDrillChanges(store, storage);
  expect(writes).toEqual([
    { set: "pll", added: ["pll-t"], removed: [] },
    { set: "pll", added: [], removed: ["pll-t"] },
  ]);
  expect(storage.map.size).toBe(0);
  // Once per open database.
  left(storage, "000001700000003.0.c");
  await replayDrillChanges(store, storage);
  expect(writes).toHaveLength(2);
});

test("a change the database refuses stays for the next page; unreadable text goes", async () => {
  const storage = memoryStorage();
  left(storage, "000001700000001.0.a");
  storage.setItem("cubehaus.drill.broken", "{");
  const store = {
    setCaseMembership: async () => {
      throw new Error("no");
    },
  } as unknown as Store["trainer"];
  await replayDrillChanges(store, storage);
  expect([...storage.map.keys()]).toEqual([
    "cubehaus.drill.000001700000001.0.a",
  ]);
});

test("a change written from the timer goes in as Algorithms writes it and leaves no note", async () => {
  const storage = memoryStorage();
  const { store, writes } = trainer();
  await writeDrillChange(
    store,
    { set: "f2l", added: ["f2l-1"], removed: [] },
    storage,
  );
  expect(writes).toEqual([{ set: "f2l", added: ["f2l-1"], removed: [] }]);
  expect(storage.map.size).toBe(0);
  await writeDrillChange(
    store,
    { set: "f2l-left", added: [], removed: ["f2l-left-1"] },
    storage,
  );
  expect(writes[1]).toEqual({
    set: "f2l-left",
    added: [],
    removed: ["f2l-left-1"],
  });
});
