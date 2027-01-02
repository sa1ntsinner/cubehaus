import type { Solve } from "@cubehaus/core";
import { expect, test } from "vitest";
import { createTimerController } from "../useTimer";
import { createScrambleHistory } from "./history";

/** A source that hands out the given scrambles in order, one per request, when told to. */
function scripted(values: string[]) {
  const asked: string[] = [];
  const waiting: Array<() => void> = [];
  let held = false;
  return {
    asked,
    hold() {
      held = true;
    },
    release() {
      held = false;
      for (const go of waiting.splice(0)) go();
    },
    source(key: string) {
      asked.push(key);
      const value = values.shift() ?? "?";
      return held
        ? new Promise<string>((resolve) => waiting.push(() => resolve(value)))
        : Promise.resolve(value);
    },
  };
}

test("back then forward reuses the same prepared scramble", async () => {
  const feed = scripted(["R", "U", "F", "L"]);
  const history = createScrambleHistory((key) => feed.source(key));
  history.reset("333");

  // The first previous has nothing to go back to.
  expect(await history.step(-1)).toBeNull();
  expect(await history.step(1)).toBe("R");
  expect(await history.step(1)).toBe("U");
  expect(await history.step(-1)).toBe("R");
  const solves: Solve[] = [];
  const timer = createTimerController({
    clock: () => ({ wall: 2000, perf: 1400 }),
    scramble: history.current,
    session: () => ({ id: "A", event: "333" }),
    onChange: () => {},
    onSolve: (solve) => solves.push(solve),
  });
  timer.dispatch({ type: "press", at: 0 });
  timer.dispatch({ type: "release", at: 400 });
  timer.dispatch({ type: "press", at: 1400 });
  expect(solves).toEqual([expect.objectContaining({ scramble: "R" })]);
  expect(await history.step(1)).toBe("U");
  expect(feed.asked).toEqual(["333", "333"]);
  expect(history.canStepBack()).toBe(true);

  // F is asked for 3×3, then the puzzle changes before it arrives: what 2×2 shows stays
  // 2×2's, and F waits in 3×3's history for when it comes back.
  feed.hold();
  const late = history.step(1);
  history.reset("222");
  expect(history.current()).toBeNull();
  expect(history.canStepBack()).toBe(false);
  const other = history.step(1);
  feed.release();
  expect(await other).toBe("L");
  expect(await late).toBeNull();
  expect(history.current()).toBe("L");
  history.reset("333");
  expect(history.current()).toBe("F");
  expect(await history.step(-1)).toBe("U");
});

test("each context keeps at most 32 scrambles and its own place", async () => {
  let n = 0;
  const history = createScrambleHistory(async (key) => `${key}-${++n}`);
  history.reset("a");
  for (let i = 0; i < 40; i++) await history.step(1);
  expect(history.current()).toBe("a-40");
  let back = 0;
  while ((await history.step(-1)) !== null) back++;
  expect(back).toBe(31);
  expect(history.current()).toBe("a-9");

  history.reset("b");
  expect(await history.step(1)).toBe("b-41");
  history.reset("a");
  expect(history.current()).toBe("a-9");
});

test("two quick steps forward wait for one request, and a failure leaves the place", async () => {
  let calls = 0;
  let fail = false;
  const history = createScrambleHistory(async () => {
    calls++;
    if (fail) throw new Error("no worker");
    return `s${calls}`;
  });
  history.reset("333");
  const [a, b] = await Promise.all([history.step(1), history.step(1)]);
  expect([a, b]).toEqual(["s1", "s1"]);
  expect(calls).toBe(1);
  fail = true;
  await expect(history.step(1)).rejects.toThrow("no worker");
  expect(history.current()).toBe("s1");
});

test("a late next scramble stays ahead after the user steps back", async () => {
  const feed = scripted(["R", "U", "F"]);
  const history = createScrambleHistory(feed.source);
  history.reset("333");
  await history.step(1);
  await history.step(1);
  feed.hold();
  const late = history.step(1);
  expect(await history.step(-1)).toBe("R");
  feed.release();
  expect(await late).toBeNull();
  expect(history.current()).toBe("R");
  expect(await history.step(1)).toBe("U");
  expect(await history.step(1)).toBe("F");
  expect(feed.asked).toHaveLength(3);
});

test("a scramble shown before is the one on show again, in its own context", async () => {
  const scrambles = createScrambleHistory(
    scripted(["a", "b", "c", "x"]).source,
  );
  scrambles.reset("two");
  await scrambles.step(1);
  await scrambles.step(1);
  await scrambles.step(1);
  scrambles.reset("three");
  await scrambles.step(1);
  scrambles.show("two", "b");
  expect(scrambles.current()).toBe("x");
  scrambles.reset("two");
  expect(scrambles.current()).toBe("b");
  // One long gone is the newest again.
  scrambles.show("two", "old");
  expect(scrambles.current()).toBe("old");
  expect(await scrambles.step(-1)).toBe("c");
});

test("a scramble already made is stepped to at once; one on its way keeps its turn", async () => {
  const feed = scripted(["R", "U"]);
  const made = ["F"];
  const history = createScrambleHistory(
    (key) => feed.source(key),
    () => made.shift() ?? null,
  );
  history.reset("333");
  expect(history.stepReady()).toBe("F");
  expect(history.current()).toBe("F");
  expect(history.stepReady()).toBeNull();
  expect(history.current()).toBe("F");
  feed.hold();
  const late = history.step(1);
  made.push("L");
  expect(history.stepReady()).toBeNull();
  feed.release();
  expect(await late).toBe("R");
  expect(await history.step(-1)).toBe("F");
  expect(history.stepReady()).toBe("R");
  expect(history.stepReady()).toBe("L");
});

test("steps taken while a scramble is on its way go past places that are made when they are come back to", async () => {
  const feed = scripted(["R", "U", "F", "L"]);
  const history = createScrambleHistory(feed.source);
  history.reset("444");
  await history.step(1);
  feed.hold();
  const late = history.step(1);
  history.further();
  history.further();
  feed.release();
  // The one scramble there is time for is the one the hand stops at.
  expect(await late).toBe("U");
  expect(history.current()).toBe("U");
  expect(feed.asked).toHaveLength(2);
  // Three steps on, three steps back, each to a scramble of its own.
  expect(await history.step(-1)).toBe("F");
  expect(await history.step(-1)).toBe("L");
  expect(await history.step(-1)).toBe("R");
  expect(await history.step(-1)).toBeNull();
  // Made once, they stay.
  expect(await history.step(1)).toBe("L");
  expect(history.stepReady()).toBe("F");
  expect(history.stepReady()).toBe("U");
  expect(feed.asked).toHaveLength(4);
});

test("a quick way back over places not made yet makes one scramble at a time, for the place it has come to", async () => {
  const feed = scripted(["R", "U", "F", "L"]);
  const history = createScrambleHistory(feed.source);
  history.reset("444");
  await history.step(1);
  feed.hold();
  const late = history.step(1);
  for (let i = 0; i < 4; i++) history.further();
  feed.release();
  await late;
  feed.hold();
  const back = [history.step(-1), history.step(-1), history.step(-1)];
  expect(feed.asked).toHaveLength(3);
  expect(history.hasNext()).toBe(false);
  expect(history.stepReady()).toBeNull();
  feed.release();
  expect((await Promise.all(back)).at(-1)).toBe("F");
  expect(history.current()).toBe("F");
  // On again from there while the next place is being made.
  feed.hold();
  const on = history.step(1);
  history.further();
  history.further();
  feed.release();
  expect(await on).toBe("U");
});

test("a step back or another puzzle forgets the steps that waited", async () => {
  const feed = scripted(["R", "U", "F", "L"]);
  const history = createScrambleHistory(feed.source);
  history.reset("444");
  await history.step(1);
  await history.step(1);
  feed.hold();
  const late = history.step(1);
  history.further();
  expect(await history.step(-1)).toBe("R");
  feed.release();
  expect(await late).toBeNull();
  expect(await history.step(1)).toBe("U");
  expect(await history.step(1)).toBe("F");
  expect(feed.asked).toHaveLength(3);
});

test("every step on counts, also over places passed before and on beyond them", async () => {
  const feed = scripted(["a", "b", "c", "d", "e", "f", "g", "h"]);
  const history = createScrambleHistory(feed.source);
  history.reset("444");
  await history.step(1);
  // Three quick ones on, two back, four quick ones on.
  feed.hold();
  const on = history.step(1);
  history.further();
  history.further();
  feed.release();
  expect(await on).toBe("b");
  feed.hold();
  void history.step(-1);
  void history.step(-1);
  const last = history.step(1);
  history.further();
  history.further();
  history.further();
  feed.release();
  const stop = await last;
  // A scramble not seen before, five places on from the first.
  expect(["a", "b"]).not.toContain(stop);
  expect(history.current()).toBe(stop);
  expect(history.hasNext()).toBe(false);
  // None is owed to the next one.
  const next = await history.step(1);
  const met = [next, stop];
  for (;;) {
    const back = await history.step(-1);
    if (back === null) break;
    if (back !== stop) met.push(back);
  }
  expect(met).toHaveLength(7);
  expect(new Set(met).size).toBe(7);
  expect(met[3]).toBe("b");
});

test("the places passed over are made while the hand rests, the nearest first", async () => {
  const feed = scripted(["R", "U", "F", "L", "D"]);
  const history = createScrambleHistory(feed.source);
  history.reset("444");
  await history.step(1);
  expect(await history.fill()).toBe(false);
  feed.hold();
  const on = history.step(1);
  history.further();
  history.further();
  feed.release();
  await on;
  expect(await history.fill()).toBe(true);
  expect(feed.asked).toHaveLength(3);
  expect(await history.fill()).toBe(false);
  expect(await history.fill()).toBe(false);
  // Each step back finds its scramble there.
  void history.step(-1);
  expect(history.current()).toBe("F");
  void history.step(-1);
  expect(history.current()).toBe("L");
  expect(feed.asked).toHaveLength(4);
});

test("a step on takes the scramble that was being made for a place passed over", async () => {
  const feed = scripted(["R", "U", "F", "L"]);
  const history = createScrambleHistory(feed.source);
  history.reset("444");
  await history.step(1);
  feed.hold();
  const on = history.step(1);
  history.further();
  feed.release();
  await on;
  feed.hold();
  const filled = history.fill();
  const next = history.step(1);
  expect(feed.asked).toHaveLength(3);
  feed.release();
  expect(await next).toBe("F");
  // The place still waits for one of its own.
  expect(await filled).toBe(true);
});
