import { afterEach, expect, test, vi } from "vitest";
import {
  attemptOn,
  attemptStage,
  joinStop,
  justStopped,
  noteLift,
  noteStop,
  onAttempt,
  quietAfterStop,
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

test("the moment after a stop lasts until every finger that made it has lifted", () => {
  noteStop(1000, 1);
  joinStop(2);
  // Still on the glass, however long.
  expect(justStopped(2600)).toBe(true);
  noteLift(1100, 1);
  expect(justStopped(2600)).toBe(true);
  noteLift(2600, 2);
  expect(justStopped(3599)).toBe(true);
  expect(justStopped(3600)).toBe(false);
  // A finger that had no part in it changes nothing.
  noteLift(9000, 7);
  expect(justStopped(9001)).toBe(false);
  // An end that never comes does not shut things for good.
  noteStop(20_000, 3);
  expect(justStopped(29_999)).toBe(true);
  expect(justStopped(30_000)).toBe(false);
});

/** A screen of its own, with the clock stopped on it by a pointer. */
function stoppedScreen(pointerType: string) {
  const target = new EventTarget();
  const emit = (
    type: string,
    at: number,
    pointerId = 1,
    kind = pointerType,
    fields: Record<string, unknown> = {},
  ) => {
    const event = new Event(type, { cancelable: true });
    for (const [key, value] of Object.entries({
      timeStamp: at,
      pointerId,
      pointerType: kind,
      detail: 1,
      ...fields,
    }))
      Object.defineProperty(event, key, { value });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  quietAfterStop({ timeStamp: 1000, pointerId: 1, pointerType }, target);
  /** A whole press: whether its click was dropped. */
  const tap = (at: number, pointerId = 1, isPrimary = false) => {
    emit("pointerdown", at, pointerId, pointerType, { isPrimary });
    emit("pointerup", at + 40, pointerId);
    return emit("click", at + 45, pointerId);
  };
  return { emit, tap };
}

test("what stops a clock by hand presses nothing, nor does the other hand; a mouse's next press counts", () => {
  const touch = stoppedScreen("touch");
  touch.emit("pointerup", 1100);
  expect(touch.emit("click", 1105)).toBe(true);
  expect(touch.tap(1150, 2)).toBe(true);
  // Impatient presses do not put the end off.
  expect(touch.tap(1550, 1)).toBe(true);
  expect(touch.tap(1700, 1)).toBe(false);

  const mouse = stoppedScreen("mouse");
  mouse.emit("pointerup", 1050);
  expect(mouse.emit("click", 1050)).toBe(true);
  expect(mouse.tap(1150)).toBe(false);
});

test("a thumb that stays on the clock it stopped rests from its lift", () => {
  const { emit, tap } = stoppedScreen("touch");
  expect(tap(1700, 2)).toBe(true);
  emit("pointerup", 2000);
  expect(tap(2300, 2)).toBe(true);
  expect(tap(2600, 2)).toBe(false);
});

test("a lift that went to the clock no longer in the page shuts nothing", () => {
  for (const after of [700, 2000, 5000]) {
    const { tap } = stoppedScreen("touch");
    expect(tap(1000 + after, 2, true)).toBe(false);
  }
  // The usual rest stays.
  const { tap } = stoppedScreen("touch");
  expect(tap(1300, 2, true)).toBe(true);
  expect(tap(1520, 3, true)).toBe(false);
});

test("a lift told by the touch events alone starts the rest", () => {
  const { emit, tap } = stoppedScreen("touch");
  emit("touchend", 1800, 1, "touch", { touches: [{}] });
  expect(tap(1900, 2)).toBe(true);
  emit("touchend", 2000, 1, "touch", { touches: [] });
  expect(tap(2400, 2)).toBe(true);
  expect(tap(2520, 2)).toBe(false);
});

test("a tap dropped during the rest does not put its end off", () => {
  for (const at of [1590, 1700, 1800]) {
    const { emit, tap } = stoppedScreen("touch");
    emit("pointerup", 1080);
    expect(tap(1300, 2, true)).toBe(true);
    expect(tap(at, 3, true)).toBe(false);
  }
});
