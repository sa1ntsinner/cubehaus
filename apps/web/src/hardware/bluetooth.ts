import {
  ackFrames,
  encodeInner,
  GAN_SERVICE,
  GAN_STATE,
  ganEvents,
  helloFrames,
  hex,
  parseGanPacket,
  parseQiyiEvent,
  QIYI_COMPANY_ID,
  QIYI_EVENT,
  QIYI_NOTIFY,
  QIYI_SERVICE,
  QIYI_WRITE,
  QiyiReassembler,
  qiyiEvents,
  qiyiMacFromAdvert,
  qiyiMacFromName,
} from "@cubehaus/hardware";
import { inPhoneApp } from "../phone-app";
import { emit, logPacket, type Transport, update } from "./link";
import { nativeBluetooth } from "./native-bluetooth";

/**
 * Bluetooth smart timers (research H, B2): GAN (Smart Timer, Halo) and QiYi (Smart Timer,
 * Timer Bluetooth Adapter). Chrome and Edge use Web Bluetooth; the iPhone app uses a Capacitor
 * CoreBluetooth bridge, as Safari has none.
 */
export interface BleDevice {
  name: string;
  /** QiYi's manufacturer data (company 0x0504), when the platform shows adverts. */
  advert: Uint8Array | null;
  notify(
    service: string,
    characteristic: string,
    on: (value: Uint8Array) => void,
  ): Promise<void>;
  write(
    service: string,
    characteristic: string,
    value: Uint8Array,
  ): Promise<void>;
  onDisconnect(handler: () => void): void;
  disconnect(): void;
}

export const NAME_PREFIXES = ["GAN", "gan", "Gan", "QY-Timer", "QY-Adapter"];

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

type WebCharacteristic = EventTarget & {
  value?: DataView;
  properties?: { writeWithoutResponse?: boolean };
  startNotifications(): Promise<unknown>;
  writeValueWithoutResponse?(value: BufferSource): Promise<void>;
  writeValue(value: BufferSource): Promise<void>;
};
type WebDevice = EventTarget & {
  name?: string;
  gatt?: {
    connected: boolean;
    connect(): Promise<{
      getPrimaryService(uuid: string): Promise<{
        getCharacteristic(uuid: string): Promise<WebCharacteristic>;
      }>;
    }>;
    disconnect(): void;
  };
};

async function webDevice(signal: AbortSignal): Promise<BleDevice> {
  const bluetooth = (
    navigator as {
      bluetooth?: {
        requestDevice(options: unknown): Promise<WebDevice>;
      };
    }
  ).bluetooth;
  if (!bluetooth)
    throw Object.assign(new Error("No Web Bluetooth"), {
      name: "NotSupportedError",
    });
  const device = await bluetooth.requestDevice({
    filters: NAME_PREFIXES.map((namePrefix) => ({ namePrefix })),
    optionalServices: [GAN_SERVICE, QIYI_SERVICE],
    optionalManufacturerData: [QIYI_COMPANY_ID],
  });
  signal.throwIfAborted();
  const gatt = device.gatt;
  if (!gatt) throw new Error("The device has no GATT server");
  const server = await gatt.connect();
  const characteristic = async (service: string, uuid: string) =>
    (await server.getPrimaryService(service)).getCharacteristic(uuid);
  let closed = false;
  return {
    name: device.name ?? "",
    advert: null,
    async notify(service, uuid, on) {
      const c = await characteristic(service, uuid);
      c.addEventListener("characteristicvaluechanged", () => {
        const view = c.value;
        if (view && !closed)
          on(
            new Uint8Array(
              view.buffer,
              view.byteOffset,
              view.byteLength,
            ).slice(),
          );
      });
      await c.startNotifications();
    },
    async write(service, uuid, value) {
      const c = await characteristic(service, uuid);
      const bytes = new Uint8Array(value);
      await (c.properties?.writeWithoutResponse && c.writeValueWithoutResponse
        ? c.writeValueWithoutResponse(bytes)
        : c.writeValue(bytes));
    },
    onDisconnect(handler) {
      device.addEventListener("gattserverdisconnected", handler);
    },
    disconnect() {
      closed = true;
      if (gatt.connected) gatt.disconnect();
    },
  };
}

/** Starts the driver the device's name calls for. */
export async function runDriver(
  device: BleDevice,
  signal: AbortSignal,
  macOverride?: string,
): Promise<void> {
  signal.throwIfAborted();
  update({ device: device.name || null });
  let disconnected = false;
  device.onDisconnect(() => {
    disconnected = true;
    if (!signal.aborted) {
      emit({ type: "disconnected", at: performance.now() });
      update({ status: "lost" });
    }
  });
  const active = () => !signal.aborted && !disconnected;
  if (device.name.startsWith("QY-")) {
    const mac =
      macOverride ||
      (device.advert && qiyiMacFromAdvert(device.advert)) ||
      qiyiMacFromName(device.name);
    if (!mac) throw new Error("No address for this timer");
    const join = new QiyiReassembler();
    let writes = Promise.resolve();
    const send = (frames: Uint8Array[], logged = frames) => {
      writes = writes.then(async () => {
        for (const [index, frame] of frames.entries()) {
          if (!active()) return;
          const entry = logged[index];
          if (entry) logPacket("out", entry);
          await device.write(QIYI_SERVICE, QIYI_WRITE, frame);
        }
      });
      return writes;
    };
    let reply!: () => void;
    let reject!: (reason: unknown) => void;
    const first = new Promise<void>((ok, fail) => {
      reply = ok;
      reject = fail;
    });
    const timeout = setTimeout(
      () => reject(new Error("No reply from timer")),
      8000,
    );
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    // The reply can time out while notification setup or a write is still pending.
    void first.catch(() => {});
    try {
      await device.notify(QIYI_SERVICE, QIYI_NOTIFY, (value) => {
        if (!active()) return;
        const message = join.push(value);
        logPacket("in", value, message ? hex(encodeInner(message)) : undefined);
        if (!message) return;
        reply();
        if (message.command !== QIYI_EVENT) return;
        const at = performance.now();
        const data = parseQiyiEvent(message.payload);
        for (const each of data) {
          if (each.kind === "record")
            void send(ackFrames(message.sendSeq)).catch(() => {
              if (active()) {
                emit({ type: "disconnected", at: performance.now() });
                update({ status: "lost" });
                disconnected = true;
                device.disconnect();
              }
            });
          for (const event of qiyiEvents(each, at)) emit(event);
        }
      });
      // The address in the hello is encrypted, so redact it before it reaches the log.
      await send(helloFrames(mac), helloFrames("00:00:00:00:00:00"));
      await first;
      if (active()) update({ status: "connected" });
    } finally {
      signal.removeEventListener("abort", abort);
      clearTimeout(timeout);
    }
    return;
  }
  await device.notify(GAN_SERVICE, GAN_STATE, (value) => {
    if (!active()) return;
    logPacket("in", value);
    const packet = parseGanPacket(value);
    if (!packet) return;
    for (const event of ganEvents(packet, performance.now())) emit(event);
  });
  if (active()) update({ status: "connected" });
}

export async function openBluetooth(
  signal: AbortSignal,
  mac?: string,
): Promise<Transport> {
  const reach = bluetoothReach();
  if (reach === "needsApp" || reach === "unsupported")
    throw Object.assign(new Error("No Bluetooth here"), {
      name: "NotSupportedError",
    });
  const device =
    reach === "app"
      ? await nativeBluetooth(NAME_PREFIXES, signal)
      : await webDevice(signal);
  const disconnect = () => device.disconnect();
  signal.addEventListener("abort", disconnect, { once: true });
  try {
    await runDriver(device, signal, mac);
  } catch (error) {
    disconnect();
    signal.removeEventListener("abort", disconnect);
    throw error;
  }
  return {
    stop() {
      signal.removeEventListener("abort", disconnect);
      disconnect();
    },
  };
}
