import { QIYI_COMPANY_ID } from "@cubehaus/hardware";
import { advertAddress, prefixes, type ScanKind } from "./ble-scan";
import type { BleDevice } from "./bluetooth";

/** CoreBluetooth in the Capacitor app, including QiYi manufacturer data. */
export async function nativeBluetooth(
  signal: AbortSignal,
  kind: ScanKind = "timer",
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
    () => reject(new DOMException("No device found", "NotFoundError")),
    20_000,
  );
  const cube = kind === "i4";
  let candidate: ScanResult | undefined;
  let ganMac: string | null = null;
  let fallback: ReturnType<typeof setTimeout> | undefined;
  let found: Awaited<typeof promise>;
  try {
    void BleClient.requestLEScan({ allowDuplicates: cube }, (result) => {
      if (candidate && result.device.deviceId !== candidate.device.deviceId)
        return;
      if (!candidate) {
        const name = result.localName ?? result.device.name ?? "";
        if (!prefixes[kind].some((prefix) => name.startsWith(prefix))) return;
        if (!cube) {
          resolve(result);
          return;
        }
        candidate = result;
        fallback = setTimeout(() => resolve(result), 3000);
      }
      ganMac ??= advertAddress(Object.entries(result.manufacturerData ?? {}));
      if (ganMac) resolve(candidate);
    }).catch(reject);
    found = await promise;
  } finally {
    clearTimeout(fallback);
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
    await BleClient.stopLEScan().catch(() => {});
  }

  signal.throwIfAborted();
  const { deviceId } = found.device;
  let onDisconnect: (() => void) | undefined;
  await BleClient.connect(deviceId, () => onDisconnect?.());
  if (signal.aborted) {
    await BleClient.disconnect(deviceId).catch(() => {});
    signal.throwIfAborted();
  }
  const advert = found.manufacturerData?.[QIYI_COMPANY_ID];
  let withResponse: boolean | undefined;
  let closed = false;
  return {
    id: deviceId,
    ganMac,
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
    async write(service, characteristic, value) {
      if (cube && withResponse === undefined) {
        const services = await BleClient.getServices(deviceId);
        const props = services
          .find((s) => s.uuid.toLowerCase() === service)
          ?.characteristics.find(
            (c) => c.uuid.toLowerCase() === characteristic,
          )?.properties;
        withResponse = props?.write ?? true;
      }
      if (withResponse)
        return BleClient.write(
          deviceId,
          service,
          characteristic,
          new DataView(value.buffer, value.byteOffset, value.byteLength),
        );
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
    async reopen() {
      await BleClient.connect(deviceId, () => onDisconnect?.());
      if (closed) {
        await BleClient.disconnect(deviceId).catch(() => {});
        throw new Error("Closed");
      }
    },
    disconnect() {
      closed = true;
      onDisconnect = undefined;
      void BleClient.disconnect(deviceId).catch(() => {});
    },
  };
}
