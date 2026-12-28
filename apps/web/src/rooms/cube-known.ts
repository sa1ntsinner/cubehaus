import { bluetoothReach } from "../hardware/reach";

/** Whether a smart cube has been connected on this device: the timer's session menu then leads to it. */
const KEY = "cubehaus.smart-cube";

export function cubeKnown(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}
export function noteCube(): void {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    // Without storage the way to it stays in Settings.
  }
}

/** Whether solving with a smart cube is offered: one was connected, or Bluetooth is there. */
export function cubeReach(): boolean {
  if (import.meta.env.VITE_SMART_CUBE === "0") return false;
  return cubeKnown() || /^(web|app)$/.test(bluetoothReach());
}
