import { useEffect } from "react";
import { holdEdges, wakeLockHost } from "../phone-app";
import { keepAwake } from "../wake-lock";

/**
 * The screen stays on while `on`. "Keep the screen on" in Settings is about a screen at
 * rest: nobody touches the glass during a solve, and a phone that locks itself in the middle
 * of one is wrong whatever was chosen there.
 */
export function useAwake(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    return keepAwake(wakeLockHost(), document);
  }, [on]);
}

/** An attempt under way: the screen stays on, and a sliding hand does not leave the app. */
export function useAttemptScreen(on: boolean): void {
  useAwake(on);
  useEffect(() => {
    if (!on) return;
    return holdEdges();
  }, [on]);
}
