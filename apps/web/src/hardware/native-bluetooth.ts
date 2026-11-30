import { QIYI_COMPANY_ID } from "@cubehaus/hardware";
import type { BleDevice } from "./bluetooth";

/** CoreBluetooth in the Capacitor app, including QiYi manufacturer data. */
export async function nativeBluetooth(
  namePrefixes: string[],
  signal: AbortSignal,
): Promise<BleDevice> {
  const { BleClient } = await import("@capacitor-community/bluetooth-le");
  try {
    await BleClient.initialize();
  } catch (error) {
    if (/denied|unauthori[sz]ed/i.test(String(error)))
      throw new DOMException("Bluetooth access denied", "NotAllowedError");
    throw error;
  }
  signal.throwIfAborted();
  type ScanResult = Parameters<
    Parameters<typeof BleClient.requestLEScan>[1]
  >[0];
  let resolve!: (result: ScanResult) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<ScanResult>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  const abort = () => reject(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(
    () => reject(new DOMException("No timer found", "NotFoundError")),
    20_000,
  );
  let found: Awaited<typeof promise>;
  try {
    // Scan results carry the advertisement; picking the first timer also works on iPad.
    void BleClient.requestLEScan({}, (result) => {
      const name = result.localName ?? result.device.name ?? "";
      if (namePrefixes.some((prefix) => name.startsWith(prefix)))
        resolve(result);
    }).catch(reject);
    found = await promise;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
    await BleClient.stopLEScan().catch(() => {});
  }

  signal.throwIfAborted();
  const { deviceId } = found.device;
  let onDisconnect: (() => void) | undefined;
  await BleClient.connect(deviceId, () => onDisconnect?.());
  const advert = found.manufacturerData?.[QIYI_COMPANY_ID];
  return {
    name: found.localName ?? found.device.name ?? "",
    advert: advert
      ? new Uint8Array(
          advert.buffer,
          advert.byteOffset,
          advert.byteLength,
        ).slice()
      : null,
    notify(service, characteristic, on) {
      return BleClient.startNotifications(
        deviceId,
        service,
        characteristic,
        (value) =>
          on(
            new Uint8Array(
              value.buffer,
              value.byteOffset,
              value.byteLength,
            ).slice(),
          ),
      );
    },
    write(service, characteristic, value) {
      return BleClient.writeWithoutResponse(
        deviceId,
        service,
        characteristic,
        new DataView(value.buffer, value.byteOffset, value.byteLength),
      );
    },
    onDisconnect(handler) {
      onDisconnect = handler;
    },
    disconnect() {
      onDisconnect = undefined;
      void BleClient.disconnect(deviceId).catch(() => {});
    },
  };
}
