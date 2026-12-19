import { expect, test, vi } from "vitest";
import { startGrab, takeGrab } from "./history-grab";

test("a late history sheet receives the interrupted opening", () => {
  const doc = new EventTarget();
  vi.stubGlobal("document", doc);
  try {
    const touch = (type: string, clientY: number) => {
      const finger = { identifier: 1, clientX: 10, clientY };
      return Object.assign(new Event(type), {
        changedTouches: [finger],
        touches: [finger],
      }) as unknown as TouchEvent;
    };
    startGrab(touch("touchstart", 620), () => {});
    doc.dispatchEvent(touch("touchmove", 540));
    doc.dispatchEvent(touch("touchmove", 270));
    doc.dispatchEvent(touch("touchcancel", 270));
    expect(takeGrab()).toMatchObject({ ended: true, cancelled: true });
  } finally {
    vi.unstubAllGlobals();
  }
});
