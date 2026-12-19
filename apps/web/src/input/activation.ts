import { useSyncExternalStore } from "react";

// Input preference belongs to this device. The button is always available to
// assistive technology even if the person cannot reach Settings initially.
const key = "cubehaus.timer-button";
let enabled = false;
try {
  enabled = globalThis.localStorage?.getItem(key) === "1";
} catch {}
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function useTimerButton() {
  return useSyncExternalStore(
    subscribe,
    () => enabled,
    () => false,
  );
}
export function setTimerButton(on: boolean) {
  enabled = on;
  try {
    globalThis.localStorage?.setItem(key, on ? "1" : "0");
  } catch {}
  for (const listener of listeners) listener();
}
