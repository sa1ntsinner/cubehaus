import {
  ackFrames,
  encodeInner,
  GAN_CUBE_SERVICE,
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
import { advertAddress, prefixes, type ScanKind } from "./ble-scan";
import { emit, linkState, logPacket, type Transport, update } from "./link";
import { nativeBluetooth } from "./native-bluetooth";

/**
 * Bluetooth smart timers (research H, B2): GAN (Smart Timer, Halo) and QiYi (Smart Timer,
 * Timer Bluetooth Adapter). Chrome and Edge use Web Bluetooth; the iPhone app uses a Capacitor
 * CoreBluetooth bridge, as Safari has none.
 */
export interface BleDevice {
  name: string;
  id?: string;
  ganMac?: string | null;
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
  /** Connects again to a device that dropped, without asking the person. */
  reopen?(): Promise<void>;
  disconnect(): void;
}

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
  properties?: { write?: boolean; writeWithoutResponse?: boolean };
  writeValueWithResponse?(value: BufferSource): Promise<void>;
  startNotifications(): Promise<unknown>;
  writeValueWithoutResponse?(value: BufferSource): Promise<void>;
  writeValue(value: BufferSource): Promise<void>;
};
type WebDevice = EventTarget & {
  name?: string;
  id?: string;
  watchAdvertisements?(options: { signal: AbortSignal }): Promise<void>;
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

// Chrome may expose the chooser without the experimental advertisement API.
// Ignore empty adverts, and stop scanning before opening GATT.
async function watchAddress(device: WebDevice, signal: AbortSignal) {
  if (!device.watchAdvertisements) return null;
  const watch = new AbortController();
  let resolve!: (mac: string | null) => void;
  const promise = new Promise<string | null>((ok) => {
    resolve = ok;
  });
  const receive = (event: Event) => {
    const data = (event as Event & { manufacturerData?: Map<number, DataView> })
      .manufacturerData;
    const mac = data && advertAddress(data);
    if (mac) resolve(mac);
  };
  const stop = () => resolve(null);
  const timer = setTimeout(stop, 3000);
  device.addEventListener("advertisementreceived", receive);
  signal.addEventListener("abort", stop, { once: true });
  try {
    void device.watchAdvertisements({ signal: watch.signal }).catch(stop);
    return await promise;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    device.removeEventListener("advertisementreceived", receive);
    watch.abort();
  }
}

export async function webDevice(
  signal: AbortSignal,
  kind: ScanKind = "timer",
): Promise<BleDevice> {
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
  const cube = kind === "i4";
  const device = await bluetooth.requestDevice({
    filters: prefixes[kind].map((namePrefix) => ({ namePrefix })),
    optionalServices: cube ? [GAN_CUBE_SERVICE] : [GAN_SERVICE, QIYI_SERVICE],
    optionalManufacturerData: cube
      ? Array.from({ length: 256 }, (_, i) => (i << 8) | 1)
      : [QIYI_COMPANY_ID],
  });
  signal.throwIfAborted();
  if (!prefixes[kind].some((prefix) => device.name?.startsWith(prefix)))
    throw new Error("Wrong device");
  const ganMac = cube ? await watchAddress(device, signal) : null;
  signal.throwIfAborted();
  const gatt = device.gatt;
  if (!gatt) throw new Error("The device has no GATT server");
  let server = await gatt.connect();
  if (signal.aborted) {
    gatt.disconnect();
    signal.throwIfAborted();
  }
  const characteristic = async (service: string, uuid: string) =>
    (await server.getPrimaryService(service)).getCharacteristic(uuid);
  let listeners = new AbortController();
  let closed = false;
  let dropped: (() => void) | undefined;
  const watch = () => {
    if (dropped)
      device.addEventListener("gattserverdisconnected", dropped, {
        once: true,
        signal: listeners.signal,
      });
  };
  return {
    name: device.name ?? "",
    id: device.id ?? "",
    ganMac,
    advert: null,
    async notify(service, uuid, on) {
      const c = await characteristic(service, uuid);
      const { signal } = listeners;
      c.addEventListener(
        "characteristicvaluechanged",
        () => {
          const view = c.value;
          if (view && !signal.aborted)
            on(
              new Uint8Array(
                view.buffer,
                view.byteOffset,
                view.byteLength,
              ).slice(),
            );
        },
        { signal },
      );
      await c.startNotifications();
    },
    async write(service, uuid, value) {
      const c = await characteristic(service, uuid);
      const bytes = new Uint8Array(value);
      if (cube && c.properties?.write && c.writeValueWithResponse)
        return c.writeValueWithResponse(bytes);
      await (c.properties?.writeWithoutResponse && c.writeValueWithoutResponse
        ? c.writeValueWithoutResponse(bytes)
        : c.writeValue(bytes));
    },
    onDisconnect(handler) {
      dropped = handler;
      watch();
    },
    async reopen() {
      listeners.abort();
      const next = await gatt.connect();
      if (closed) {
        gatt.disconnect();
        throw new Error("Closed");
      }
      server = next;
      listeners = new AbortController();
      watch();
    },
    disconnect() {
      closed = true;
      listeners.abort();
      // Not only when it is up: a connection still being called back would come up later
      // and end the next one.
      gatt.disconnect();
    },
  };
}

/** How long a timer that dropped is called back before it is given up, as a cube is. */
const CALL_BACK_MS = 20_000;

/**
 * Starts the driver the device's name calls for. A second of bad radio is no reason to go
 * through Settings again between two solves: a timer that drops is called back by itself.
 */
export async function runDriver(
  device: BleDevice,
  signal: AbortSignal,
  macOverride?: string,
): Promise<void> {
  signal.throwIfAborted();
  update({ device: device.name || null, nearby: null });
  /** The connection now up; what an earlier one still says is not listened to. */
  let line = 0;
  let up = false;
  const subscribe = async () => {
    const mine = line;
    await drive(
      device,
      () => !signal.aborted && line === mine,
      signal,
      macOverride,
    );
    if (line !== mine) throw new Error("Disconnected");
    up = true;
  };
  device.onDisconnect(() => {
    line++;
    if (signal.aborted) return;
    emit({ type: "disconnected", at: performance.now() });
    if (up && device.reopen) {
      up = false;
      void callBack();
    } else if (linkState().status !== "returning") update({ status: "lost" });
  });
  async function callBack() {
    update({ status: "returning" });
    let over = false;
    const giveUp = setTimeout(() => {
      over = true;
      if (signal.aborted) return;
      line++;
      device.disconnect();
      update({ status: "lost" });
    }, CALL_BACK_MS);
    while (!over && !signal.aborted) {
      try {
        await device.reopen?.();
        if (over || signal.aborted) break;
        await subscribe();
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    clearTimeout(giveUp);
  }
  await subscribe();
}

/** One connection: subscribes, greets the timer and hands on what it says. */
async function drive(
  device: BleDevice,
  active: () => boolean,
  signal: AbortSignal,
  macOverride?: string,
): Promise<void> {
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
  another = false,
): Promise<Transport> {
  const reach = bluetoothReach();
  if (reach === "needsApp" || reach === "unsupported")
    throw Object.assign(new Error("No Bluetooth here"), {
      name: "NotSupportedError",
    });
  const device =
    reach === "app"
      ? await nativeBluetooth(signal, "timer", {
          begun: () => update({ status: "listening" }),
          another,
          ask: (list, choose) => {
            if (signal.aborted) return;
            update({
              nearby: {
                list,
                choose(id) {
                  update({ nearby: null, status: "returning" });
                  choose(id);
                },
              },
            });
          },
        })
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
