import type { TrainerAttempt } from "@cubehaus/storage";
import { expect, test } from "vitest";
import { dropAttempt, keepAttempt, waitingAttempts } from "./attempt-journal";

function storage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}
const answer = (id: string, setId: string, at: number) =>
  ({ id, setId, at }) as TrainerAttempt;

test("an answer waits until the database has it, with its own log and in its order", () => {
  const kept = storage();
  keepAttempt(answer("b", "pll", 2), kept);
  keepAttempt(answer("a", "pll", 1), kept);
  keepAttempt(answer("c", "oll", 3), kept);
  expect(waitingAttempts("pll", kept).map(({ id }) => id)).toEqual(["a", "b"]);
  dropAttempt("a", kept);
  expect(waitingAttempts("pll", kept).map(({ id }) => id)).toEqual(["b"]);
});
