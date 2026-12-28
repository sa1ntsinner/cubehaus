import { inPhoneApp } from "../phone-app";

/** Whether Bluetooth is there, and through what. */
export type BluetoothReach = "web" | "app" | "needsApp" | "unsupported";

export function bluetoothReach(): BluetoothReach {
  if (
    import.meta.env.VITE_TEST_HOOKS === "1" &&
    new URLSearchParams(location.search).get("hardware") === "sim"
  )
    return "web";
  if (inPhoneApp()) return "app";
  if ((navigator as { bluetooth?: unknown }).bluetooth) return "web";
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return ios ? "needsApp" : "unsupported";
}
