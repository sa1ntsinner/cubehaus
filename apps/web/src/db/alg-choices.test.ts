import type { Store } from "@cubehaus/storage";
import { afterEach, expect, test, vi } from "vitest";
import { readAlgChoices, writeAlgChoice } from "./alg-choices";
import { memoryStorage } from "./pending";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const key = "pll/pll-T";
/** Since when the case has its algorithm: what an older build reads as well. */
const since = (choices: Record<string, string>) => {
  const at = choices[`since/${key}`]?.split(" ")[0];
  return at ? Number(at) : undefined;
};

/** The one row the choices are kept in; `deaf` loses every write, as a reload does. */
function settings(row: { value: string | null; deaf?: boolean }) {
  return {
    get: async () => row.value,
    set: async (_: string, value: string) => {
      if (row.deaf) throw new Error("gone");
      row.value = value;
    },
  } as unknown as Store["settings"];
}

test("a choice is stored with the time it was made, also when it is saved only later", async () => {
  vi.stubGlobal("localStorage", memoryStorage());
  vi.useFakeTimers({ now: 5000, toFake: ["Date"] });
  const row = { value: JSON.stringify({ [key]: "A B" }), deaf: true };
  writeAlgChoice(settings(row), key, "C D");
  await readAlgChoices(settings(row));
  expect(JSON.parse(row.value)).toEqual({ [key]: "A B" });
  // Opened again an hour later.
  vi.setSystemTime(3_605_000);
  row.deaf = false;
  const choices = await readAlgChoices(settings(row));
  expect([choices[key], since(choices)]).toEqual(["C D", 5000]);
  expect(since(JSON.parse(row.value))).toBe(5000);
  // Back to the first one listed: no choice, and a time of its own.
  vi.setSystemTime(4_000_000);
  writeAlgChoice(settings(row), key, null);
  const back = await readAlgChoices(settings(row));
  expect([back[key], since(back)]).toEqual([undefined, 4_000_000]);
});

test("a choice an older build left waiting is kept, its time not known", async () => {
  vi.stubGlobal(
    "localStorage",
    memoryStorage([[`cubehaus.pending-alg.${key}`, '"C D"']]),
  );
  const choices = await readAlgChoices(settings({ value: null }));
  expect([choices[key], since(choices)]).toEqual(["C D", undefined]);
});
