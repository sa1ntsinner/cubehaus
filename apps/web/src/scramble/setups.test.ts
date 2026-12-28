import { expect, test, vi } from "vitest";
import { createSetups, drawnUntil, keptFor } from "./setups";
import type { WorkerLike } from "./training-client";

/** A worker that numbers its scrambles, and fails when told to. */
function fake() {
  const asked: { set: string; moves: string; last?: string }[] = [];
  const state = { fails: false };
  const spawn = (): WorkerLike => {
    const self: WorkerLike = {
      onmessage: null,
      onerror: null,
      terminate() {},
      postMessage(message) {
        const { id, ask } = message as {
          id: number;
          ask: (typeof asked)[number];
        };
        asked.push(ask);
        const n = asked.length;
        const ok = !state.fails;
        queueMicrotask(() =>
          self.onmessage?.({
            data: ok
              ? { id, ok, value: `scramble ${n}` }
              : { id, ok, error: "no worker" },
          }),
        );
      },
    };
    return self;
  };
  return { asked, state, setups: createSetups(spawn) };
}
const T = { set: "pll", moves: "R U" };

test("a case asked for again is told which scramble it had last", async () => {
  const { asked, setups } = fake();
  expect(await setups.draw(T)).toBe("scramble 1");
  expect(await setups.draw(T)).toBe("scramble 2");
  expect(await setups.draw({ set: "oll", moves: "R U" })).toBe("scramble 3");
  expect(asked.map((ask) => ask.last)).toEqual([
    undefined,
    "scramble 1",
    undefined,
  ]);
});

test("one made ahead is given once, and then the next is drawn", async () => {
  const { asked, setups } = fake();
  setups.prepare(T);
  setups.prepare(T);
  expect(asked).toHaveLength(1);
  expect(await setups.draw(T)).toBe("scramble 1");
  expect(asked).toHaveLength(1);
  expect(await setups.draw(T)).toBe("scramble 2");
});

test("one made ahead is there at once when the case comes, and only once", async () => {
  const { setups } = fake();
  expect(setups.take(T)).toBeNull();
  setups.prepare(T);
  expect(setups.take(T)).toBeNull();
  await new Promise((done) => setTimeout(done, 0));
  expect(setups.take(T)).toBe("scramble 1");
  expect(setups.take(T)).toBeNull();
  expect(await setups.draw(T)).toBe("scramble 2");
});

test("one that could not be made ahead is asked for again when it is wanted", async () => {
  const { state, setups } = fake();
  state.fails = true;
  setups.prepare(T);
  await new Promise((done) => setTimeout(done, 0));
  state.fails = false;
  expect(await setups.draw(T)).toBe("scramble 2");
});

test("a failure is the caller's to hear: no other moves come in its place", async () => {
  const { state, setups } = fake();
  state.fails = true;
  await expect(setups.draw(T)).rejects.toThrow("no worker");
});

test("the worker is warmed once, and not when it is at work already", async () => {
  const cold = fake();
  cold.setups.warm();
  cold.setups.warm();
  expect(cold.asked).toHaveLength(1);
  const busy = fake();
  await busy.setups.draw(T);
  busy.setups.warm();
  expect(busy.asked).toHaveLength(1);
});

test("a worker that could not load is given up, and another one is asked", async () => {
  let spawned = 0;
  const setups = createSetups(() => {
    const broken = ++spawned < 3;
    const self: WorkerLike = {
      onmessage: null,
      onerror: null,
      terminate() {},
      postMessage(message) {
        const { id } = message as { id: number };
        queueMicrotask(() =>
          broken
            ? self.onerror?.({})
            : self.onmessage?.({ data: { id, ok: true, value: "R U F" } }),
        );
      },
    };
    return self;
  });
  await expect(setups.draw(T)).rejects.toThrow("Drill worker failed");
  // Asked until there is one, by whoever still wants it.
  expect(await drawnUntil(T, () => false, setups, 1)).toBe("R U F");
  expect(spawned).toBe(3);
  expect(await drawnUntil(T, () => true, setups, 1)).toBeNull();
});

test("a worker that answers that it failed, or not at all, is ended and another one asked", async () => {
  for (const silent of [false, true]) {
    let ended = 0;
    let spawned = 0;
    const setups = createSetups(() => {
      const broken = ++spawned < 3;
      const self: WorkerLike = {
        onmessage: null,
        onerror: null,
        terminate() {
          ended++;
        },
        postMessage(message) {
          const { id } = message as { id: number };
          if (broken && silent) return;
          queueMicrotask(() =>
            self.onmessage?.({
              data: broken
                ? { id, ok: false, error: "not loaded" }
                : { id, ok: true, value: "R U F" },
            }),
          );
        },
      };
      return self;
    }, 10);
    expect(await drawnUntil(T, () => false, setups, 1)).toBe("R U F");
    expect([spawned, ended]).toEqual([3, 2]);
  }
});

test("where no worker can make one, asking ends and is told", async () => {
  const { asked, state, setups } = fake();
  state.fails = true;
  await expect(drawnUntil(T, () => false, setups, 1)).rejects.toThrow(
    "No scramble could be made",
  );
  expect(asked).toHaveLength(3);
  state.fails = false;
  expect(await drawnUntil(T, () => false, setups, 1)).toBe("scramble 4");
});

test("a page loaded again finds its scramble once the person's own algorithm is read", () => {
  vi.stubGlobal("sessionStorage", {
    getItem: () => JSON.stringify({ name: "pll|R U2", scramble: "F R U" }),
    setItem() {},
    removeItem() {},
  });
  expect(keptFor(T, "a/0")).toBeNull();
  expect(keptFor({ set: "pll", moves: "R U2" }, "a/0")).toBe("F R U");
  expect(keptFor({ set: "pll", moves: "R U2" }, "a/0")).toBeNull();
  vi.unstubAllGlobals();
});

/** A worker that answers one request at a time, `takes` ms each, or never. */
function slow(takes: number) {
  let spawned = 0;
  const spawn = (): WorkerLike => {
    spawned++;
    let free = 0;
    const self: WorkerLike = {
      onmessage: null,
      onerror: null,
      terminate() {},
      postMessage(message) {
        const { id } = message as { id: number };
        if (takes === Number.POSITIVE_INFINITY) return;
        free = Math.max(free, Date.now()) + takes;
        setTimeout(
          () => self.onmessage?.({ data: { id, ok: true, value: "R U F" } }),
          free - Date.now(),
        );
      },
    };
    return self;
  };
  return { spawn, spawned: () => spawned };
}

test("a request that waits its turn is not taken for one the worker is silent about", async () => {
  vi.useFakeTimers();
  try {
    const { spawn, spawned } = slow(40);
    const setups = createSetups(spawn, 100);
    const all = Promise.all(
      ["R", "U", "F", "L", "D"].map((moves) =>
        setups.draw({ set: "pll", moves }),
      ),
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(await all).toHaveLength(5);
    expect(spawned()).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});
