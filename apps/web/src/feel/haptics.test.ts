import { expect, test, vi } from "vitest";
import { allowHaptics, haptic, playHapticsWith } from "./haptics";

test("muting revokes queued feedback even on an immediate re-enable", async () => {
  const play = vi.fn();
  playHapticsWith(play);
  try {
    haptic("start");
    allowHaptics(false);
    haptic("stop");
    allowHaptics(true);
    haptic("toggle");
    await Promise.resolve();
    expect(play.mock.calls).toEqual([["selection"]]);
  } finally {
    playHapticsWith(null);
    allowHaptics(true);
  }
});

test("inspection from any trainer respects device mute even without a per-caller setting", async () => {
  const { vibrate } = await import("../phone-app");
  const pulse = vi.fn();
  vi.stubGlobal("navigator", { vibrate: pulse });
  try {
    allowHaptics(false);
    vibrate([25, 70, 25]);
    expect(pulse).not.toHaveBeenCalled();
  } finally {
    allowHaptics(true);
    vi.unstubAllGlobals();
  }
});
