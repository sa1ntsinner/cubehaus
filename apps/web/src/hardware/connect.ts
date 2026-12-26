import { openStackmat } from "./audio";
import { openBluetooth } from "./bluetooth";
import { type HardwareKind, startLink, stopLink } from "./link";

/** Opens the chosen timer; test builds can swap in the simulator (simulator.ts). */
export async function connectHardware(
  kind: HardwareKind,
  options: { deviceId?: string; mac?: string; another?: boolean } = {},
): Promise<void> {
  if (import.meta.env.VITE_TEST_HOOKS === "1") {
    const sim = await import("./simulator");
    if (sim.simulatorWanted())
      return startLink(
        kind,
        kind === "stackmat"
          ? sim.openStackmatSimulator
          : sim.openBluetoothSimulator,
      );
  }
  return startLink(
    kind,
    kind === "stackmat"
      ? (signal) => openStackmat(signal, options.deviceId)
      : (signal) => openBluetooth(signal, options.mac, options.another),
  );
}

export function disconnectHardware() {
  stopLink();
}
