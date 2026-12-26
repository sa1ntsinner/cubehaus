import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { chooseNearby, LISTEN_MS, rememberedTimer } from "./nearby";

type Found = { id: string; name: string; rssi: number };
const a: Found = { id: "a", name: "GAN-A", rssi: -80 };
const b: Found = { id: "b", name: "GAN-B", rssi: -40 };
beforeEach(() => {
  vi.useFakeTimers();
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function listen() {
  const taken: string[] = [];
  let shown: string[] = [];
  let choose = (_: string) => {};
  const near = chooseNearby<Found>(
    (found) => taken.push(found.id),
    (list, pick) => {
      shown = list.map(({ id }) => id);
      choose = pick;
    },
  );
  return {
    near,
    taken,
    shown: () => shown,
    choose: (id: string) => choose(id),
  };
}

test("a timer alone is taken by itself", () => {
  const { near, taken, shown } = listen();
  near.hear(a);
  near.hear(a);
  expect(taken).toEqual([]);
  vi.advanceTimersByTime(LISTEN_MS);
  expect(taken).toEqual(["a"]);
  expect(shown()).toEqual([]);
});

test("among several the person chooses, nearest first, and the choice is kept", () => {
  const first = listen();
  first.near.hear(a);
  first.near.hear(b);
  vi.advanceTimersByTime(LISTEN_MS);
  expect(first.taken).toEqual([]);
  expect(first.shown()).toEqual(["b", "a"]);
  first.near.hear({ id: "c", name: "GAN-C", rssi: -10 });
  // One that comes later joins the foot, and moves nothing under the finger.
  expect(first.shown()).toEqual(["b", "a", "c"]);
  first.choose("a");
  expect(first.taken).toEqual(["a"]);
  expect(rememberedTimer()).toBe("a");

  const second = listen();
  second.near.hear(b);
  second.near.hear(a);
  expect(second.taken).toEqual(["a"]);
});

test("the timer taken because it was alone is not kept as a choice", () => {
  const { near } = listen();
  near.hear(b);
  vi.advanceTimersByTime(LISTEN_MS);
  expect(rememberedTimer()).toBeNull();
});

test("a neighbour's timer alone is not taken for the one chosen before", () => {
  localStorage.setItem("cubehaus.bluetooth-timer", "mine");
  const { near, taken, shown } = listen();
  near.hear(b);
  vi.advanceTimersByTime(LISTEN_MS);
  expect(taken).toEqual([]);
  expect(shown()).toEqual(["b"]);
  // The person's own, woken a moment later, is taken by itself.
  near.hear({ id: "mine", name: "GAN-M", rssi: -60 });
  expect(taken).toEqual(["mine"]);
});
