import { afterEach, expect, test, vi } from "vitest";
import {
  attemptOn,
  attemptStage,
  justStopped,
  noteStop,
  onAttempt,
  setAttempt,
  settled,
} from "./attempt";

afterEach(() => {
  setAttempt("rest");
  noteStop(Number.NEGATIVE_INFINITY);
});

test("an attempt lasts from the press that begins it until the stop", () => {
  const at = (
    phase: Parameters<typeof attemptStage>[0]["phase"],
    holdStartedAt: number | null = null,
    inspectionStartedAt: number | null = null,
  ) => attemptStage({ phase, holdStartedAt, inspectionStartedAt });
  expect(at("idle")).toBe("rest");
  expect(at("idle", 5)).toBe("hold");
  expect(at("holding", 5)).toBe("hold");
  expect(at("inspecting", null, 5)).toBe("on");
  expect(at("holding", 9, 5)).toBe("on");
  // With no hold time a press is armed at once, and may still be a swipe of the time.
  expect(at("ready", 5)).toBe("hold");
  expect(at("ready", 9, 5)).toBe("on");
  expect(at("running")).toBe("on");
  expect(at("stopped", 5)).toBe("rest");
});

test("what waits to open ends once as an attempt begins, a swipe only when it is one for sure", () => {
  const press = vi.fn();
  const swipe = vi.fn();
  const stop = [onAttempt(press), onAttempt(swipe, "on")];
  setAttempt("hold");
  expect(attemptOn()).toBe(true);
  expect(attemptOn("on")).toBe(false);
  expect(press).toHaveBeenCalledTimes(1);
  expect(swipe).not.toHaveBeenCalled();
  setAttempt("on");
  setAttempt("on");
  expect(press).toHaveBeenCalledTimes(1);
  expect(swipe).toHaveBeenCalledTimes(1);
  setAttempt("rest");
  for (const off of stop) off();
  setAttempt("on");
  expect(press).toHaveBeenCalledTimes(1);
});

test("one that fails keeps neither the others nor the timer from going on", () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  const next = vi.fn();
  const failure = new Error("a menu that could not close");
  const stop = [
    onAttempt(() => {
      throw failure;
    }),
    onAttempt(next),
  ];
  expect(() => setAttempt("hold")).not.toThrow();
  expect(next).toHaveBeenCalledTimes(1);
  expect(attemptOn()).toBe(true);
  expect(said).toHaveBeenCalledWith(failure);
  for (const off of stop) off();
  said.mockRestore();
});

test("for a second after a stop no long press or pull begins; a press let go early leaves no wait", () => {
  setAttempt("on");
  expect(settled(9000)).toBe(false);
  noteStop(2000);
  setAttempt("rest");
  expect(attemptOn()).toBe(false);
  expect(justStopped(2999)).toBe(true);
  expect(settled(2999)).toBe(false);
  expect(justStopped(3000)).toBe(false);
  expect(settled(3000)).toBe(true);
  setAttempt("hold");
  expect(settled(5000)).toBe(false);
  setAttempt("rest");
  expect(settled(5101)).toBe(true);
});
