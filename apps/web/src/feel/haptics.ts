/**
 * Haptics on the moments that mean something (DESIGN.md section 16): the timer starting
 * and stopping, a new best, a toggle, a destructive action, a part pulled past the point
 * where letting go acts, a tile lifted. Only the iPhone app plays them, through UIKit's
 * own generators; a web page on iOS has none, and other phones keep their vibration for
 * the inspection calls alone (calls.ts). Every call returns at once: the bridge message
 * goes out after the caller's work, never in its way.
 */
import {
  callPhone,
  inPhoneApp,
  type NativeHaptic,
  setVibrationEnabled,
} from "../phone-app";

export type Haptic =
  | "start"
  | "stop"
  | "best"
  | "toggle"
  | "detent"
  | "step"
  | "lift"
  | "destroy";

/** Which feedback each moment plays. */
export const HAPTICS: Record<Haptic, NativeHaptic> = {
  // The hands leave the screen: a light tap says the clock runs.
  start: "light",
  // The hand comes down: a firmer one, the solve is done.
  stop: "medium",
  best: "success",
  toggle: "selection",
  detent: "rigid",
  // The finger passes onto the next move of the scramble: a light tap for each. The
  // picker's tick (`selection`) stood here first and was not felt under a sliding finger
  // on a real iPhone (owner, 2026-11-30); a light impact is the next stronger.
  step: "light",
  lift: "medium",
  destroy: "warning",
};

type Native = (style: NativeHaptic) => void;
let native: Native | null | undefined;
/** Settings › Timer › Vibration: off, nothing plays. */
let allowed = true;
let generation = 0;

export function allowHaptics(on: boolean): void {
  if (allowed === on) return;
  allowed = on;
  generation++;
  setVibrationEnabled(on);
}

/** Plays a moment's feedback in the phone app; nothing anywhere else. */
export function haptic(moment: Haptic): void {
  if (!allowed) return;
  if (native === undefined) native = inPhoneApp() ? send : null;
  if (!native) return;
  const play = native;
  const id = generation;
  queueMicrotask(() => {
    if (allowed && generation === id) play(HAPTICS[moment]);
  });
}

function send(style: NativeHaptic) {
  void callPhone("haptic", { style }).catch(() => {});
}

/**
 * Wakes the phone's engine for a moment that is about to come many times (a finger come
 * down on the scramble), so its first tap is not late or lost. Plays nothing.
 */
export function readyHaptic(moment: Haptic): void {
  if (!allowed || !inPhoneApp()) return;
  const style = HAPTICS[moment];
  const id = generation;
  queueMicrotask(
    () =>
      allowed &&
      generation === id &&
      void callPhone("haptic", { style, prepare: true }).catch(() => {}),
  );
}

/** For tests: plays through `play` instead of the app. */
export function playHapticsWith(play: Native | null): void {
  native = play;
}
