import type { TimerInput, TimerPhase } from "@cubehaus/timer";
import type { KeyState } from "../keys/engine";
import { returnedByEscape, strayControl } from "./focus-intent";
import { isInteractive, isTyping } from "./target";

export const defaultHandCodes = ["ControlLeft", "ControlRight"] as const;

const MODIFIER = /^(Meta|OS|Control|Alt)(Left|Right)$/;

/** Quit and Close Window (Cmd on a Mac, Ctrl elsewhere): they stop a solve and still act. */
export function leaves(key: KeyboardEvent): boolean {
  return (
    (key.metaKey || key.ctrlKey) &&
    !key.altKey &&
    (key.code === "KeyQ" || key.code === "KeyW")
  );
}

export function bindKeyboard(
  target: EventTarget,
  dispatch: (input: TimerInput) => void,
  getPhase: () => TimerPhase,
  options?: {
    handle(key: KeyboardEvent, state: KeyState): boolean;
    modal?(): boolean;
    enabled?(): boolean;
    buttonMode?: boolean;
    /** Between attempts Enter activates even a control given focus back by Escape, or
     * one that this names whatever gave it the focus. */
    enterOnControl?: boolean | ((control: Element) => boolean);
    /** Another screen is over the timer: every key is that screen's. */
    asleep?(): boolean;
    inspecting?(): boolean;
    holding?(): boolean;
    startMode?: "space" | "two-hand";
    startCode?: string | null;
    handCodes?: readonly [string, string];
    holdMs?: number;
    onHands?(mask: number): void;
  },
): (() => void) & { reset(): void } {
  let heldCode: string | null = null;
  let hands = 0;
  let pair: { at: number; holdMs: number; released: boolean } | null = null;
  const handBit = (code: string) => {
    const [left, right] = options?.handCodes ?? defaultHandCodes;
    return left && code === left ? 1 : right && code === right ? 2 : 0;
  };
  const showHands = (mask: number) => {
    if (hands === mask) return;
    hands = mask;
    options?.onHands?.(mask);
  };
  const clearHands = () => {
    pair = null;
    showHands(0);
  };
  const down = (event: Event) => {
    const key = event as KeyboardEvent;
    if (options?.asleep?.()) return;
    const phase = getPhase();
    const running = phase === "running";
    if (key.defaultPrevented && !running) return;
    if (
      options?.buttonMode &&
      !options.modal?.() &&
      options.enabled?.() !== false &&
      key.code ===
        (options.startCode === undefined ? "Space" : options.startCode) &&
      !isInteractive(key.target) &&
      !key.metaKey &&
      !key.altKey &&
      !key.ctrlKey
    ) {
      key.preventDefault();
      if (!key.repeat) dispatch({ type: "activate", at: key.timeStamp });
      return;
    }
    // A fresh key marks the timer; Escape discards the attempt. Quit and Close Window stop
    // it and go on: the desktop app waits until the solve is written (desktop-quit.ts).
    if (running) {
      if (options?.buttonMode && key.code !== "Escape") return;
      if (!leaves(key)) key.preventDefault();
      if (!key.repeat) {
        clearHands();
        if (key.code === "Escape") {
          heldCode = null;
          dispatch({ type: "cancel", at: key.timeStamp });
        } else {
          heldCode = key.code;
          dispatch({ type: "press", at: key.timeStamp });
        }
      }
      return;
    }
    if (
      options?.enterOnControl &&
      key.key === "Enter" &&
      (phase === "idle" || phase === "stopped") &&
      key.target instanceof Element &&
      (typeof options.enterOnControl === "function"
        ? options.enterOnControl(key.target)
        : returnedByEscape(key.target)) &&
      key.target.closest("button, a[href]")
    )
      return;
    const modal = options?.modal?.();
    // A control a pointer pressed, or one a closing sheet gave the focus back to, does not
    // take Space or Enter: they are the timer's, and the focus goes to the timer's surface
    // so the control's own key up presses nothing (input/focus-intent.ts).
    const startKey =
      options?.startCode === undefined ? "Space" : options.startCode;
    const stray =
      !modal &&
      (key.code === "Space" || key.code === startKey || key.key === "Enter")
        ? strayControl(key.target)
        : null;
    if (stray) {
      if (key.key === "Enter") key.preventDefault();
      const surface = stray.closest<HTMLElement>("[data-timer-surface]");
      if (surface) surface.focus({ preventScroll: true });
      else stray.blur();
    }
    const interactive = !stray && isInteractive(key.target);
    const allowed = !modal && !interactive && options?.enabled?.() !== false;
    const twoHand = options?.startMode === "two-hand";
    const hand = twoHand ? handBit(key.code) : 0;
    if (hands !== 0 && (!hand || !allowed)) {
      if (pair) dispatch({ type: "cancel", at: key.timeStamp });
      clearHands();
    }
    const holding =
      phase === "holding" || phase === "ready" || options?.holding?.();
    const state: KeyState = modal
      ? "modal"
      : holding || phase === "inspecting" || options?.inspecting?.()
        ? "inspecting"
        : isTyping(key.target)
          ? "typing"
          : phase === "stopped"
            ? "stopped"
            : "idle";
    if (options?.handle(key, state)) {
      if (key.code === "Escape") heldCode = null;
      key.preventDefault();
      return;
    }
    if (!allowed) return;
    if (twoHand) {
      // A time a cube or a Stackmat stopped has no key to lift: this press moves on from it.
      if (!hand || heldCode !== null) return;
      key.preventDefault();
      if (!key.repeat && !(hands & hand) && !pair?.released) {
        showHands(hands | hand);
        if (hands === 3) {
          pair = {
            at: key.timeStamp,
            holdMs: options?.holdMs ?? 300,
            released: false,
          };
          dispatch({ type: "press", at: key.timeStamp });
        }
      }
      return;
    }
    const startCode =
      options?.startCode === undefined ? "Space" : options.startCode;
    if (key.repeat) {
      if (key.code === startCode) key.preventDefault();
      return;
    }
    if (!options && key.code === "Escape") {
      heldCode = null;
      key.preventDefault();
      dispatch({ type: "cancel", at: key.timeStamp });
      return;
    }
    if (MODIFIER.test(key.code)) {
      // On macOS the keyup of a key held together with Cmd may never arrive,
      // so a modifier ends the hold instead of leaving it waiting.
      if (holding) {
        heldCode = null;
        dispatch({ type: "cancel", at: key.timeStamp });
      }
      return;
    }
    if (key.metaKey || key.ctrlKey || key.altKey) return;
    if (heldCode !== null || key.code !== startCode) return;
    heldCode = key.code;
    key.preventDefault();
    dispatch({ type: "press", at: key.timeStamp });
  };
  const up = (event: Event) => {
    const key = event as KeyboardEvent;
    if (options?.asleep?.()) return;
    if (options?.startMode === "two-hand" && hands !== 0) {
      const hand = handBit(key.code);
      if (!(hands & hand)) return;
      key.preventDefault();
      showHands(hands & ~hand);
      if (!pair) return;
      if (options.modal?.() || options.enabled?.() === false) {
        clearHands();
        dispatch({ type: "cancel", at: key.timeStamp });
      } else if (hands === 0) {
        clearHands();
        dispatch({ type: "release", at: key.timeStamp });
      } else if (
        (getPhase() === "holding" || getPhase() === "ready") &&
        key.timeStamp - pair.at < pair.holdMs
      ) {
        clearHands();
        dispatch({ type: "release", at: key.timeStamp });
      } else pair.released = true;
      return;
    }
    if (heldCode === null) return;
    // macOS never says that a key held with Cmd was let go: Cmd's own release is the last
    // word on it, or the key that stopped the clock would hold the keyboard for good.
    const command = key.code === "MetaLeft" || key.code === "MetaRight";
    if (key.code !== heldCode && !command) return;
    heldCode = null;
    if (!command) key.preventDefault();
    dispatch({ type: "release", at: key.timeStamp });
  };
  const reset = () => {
    heldCode = null;
    clearHands();
  };
  const blur = (event: Event) => {
    reset();
    dispatch({ type: "blur", at: event.timeStamp });
  };
  target.addEventListener("keydown", down);
  target.addEventListener("keyup", up);
  target.addEventListener("blur", blur);
  const unbind = () => {
    reset();
    target.removeEventListener("keydown", down);
    target.removeEventListener("keyup", up);
    target.removeEventListener("blur", blur);
  };
  return Object.assign(unbind, { reset });
}
