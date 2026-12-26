import { GAN_CUBE_SERVICE, GAN_CUBE_WRITE } from "@cubehaus/hardware";
import { afterEach, expect, test, vi } from "vitest";
import { webDevice } from "./bluetooth";
import { nativeBluetooth } from "./native-bluetooth";

const bytes = new Uint8Array([99, 0, 1, 2, 254, 238, 0, 0, 0, 2, 55]);
const data = new DataView(bytes.buffer, 1, 9);
const name = "GANi4_EEFE";
const mac = "02:00:00:00:EE:FE";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function radio(watch = true) {
  const channel = {
    properties: { write: true, writeWithoutResponse: true },
    writeValueWithResponse: vi.fn(),
    writeValueWithoutResponse: vi.fn(),
  };
  const gatt = {
    connected: true,
    disconnect: vi.fn(),
    connect: vi.fn(async () => ({
      getPrimaryService: async () => ({
        getCharacteristic: async () => channel,
      }),
    })),
  };
  const device = Object.assign(new EventTarget(), { name, id: "web-id", gatt });
  const send = (entries: [number, DataView][]) =>
    device.dispatchEvent(
      Object.assign(new Event("advertisementreceived"), {
        manufacturerData: new Map(entries),
      }),
    );
  let watcher: AbortSignal | undefined;
  if (watch)
    Object.assign(device, {
      watchAdvertisements: async ({ signal }: { signal: AbortSignal }) => {
        watcher = signal;
        send([]);
        send([[0x1234, data]]);
        send([[0xaa01, data]]);
      },
    });
  const requestDevice = vi.fn(
    async (_options: {
      filters: { namePrefix: string }[];
      optionalManufacturerData: number[];
    }) => device,
  );
  vi.stubGlobal("navigator", { bluetooth: { requestDevice } });
  return { requestDevice, channel, gatt, device, watcher: () => watcher };
}
test("Chrome asks only for the i4 and stops watching after the first usable advertisement", async () => {
  const r = radio();
  const d = await webDevice(new AbortController().signal, "i4");
  const options = r.requestDevice.mock.calls[0]?.[0];
  expect(options?.filters).toEqual([{ namePrefix: "GANi4_" }]);
  expect(options?.optionalManufacturerData).toHaveLength(256);
  expect(options?.optionalManufacturerData).toContain(0xff01);
  expect(d).toMatchObject({ id: "web-id", ganMac: mac });
  expect(r.watcher()?.aborted).toBe(true);
  await d.write(GAN_CUBE_SERVICE, GAN_CUBE_WRITE, bytes);
  expect(r.channel.writeValueWithResponse).toHaveBeenCalled();
  d.disconnect();
});
test("no experimental API still permits manual pairing, a timer chooser rejects the cube", async () => {
  const r = radio(false);
  const signal = new AbortController().signal;
  const d = await webDevice(signal, "i4");
  expect(d.ganMac).toBeFalsy();
  d.disconnect();
  await expect(webDevice(signal)).rejects.toThrow();
  expect(
    r.requestDevice.mock.calls[1]?.[0].filters.some((f) =>
      name.startsWith(f.namePrefix),
    ),
  ).toBe(false);
  expect(r.gatt.connect).toHaveBeenCalledTimes(1);
});

const ble = vi.hoisted(() => ({
  initialize: vi.fn(),
  connect: vi.fn(),
  disconnect: vi.fn(async () => {}),
  stopLEScan: vi.fn(async () => {}),
  requestLEScan: vi.fn(),
  getServices: vi.fn(),
  write: vi.fn(),
  writeWithoutResponse: vi.fn(),
}));
vi.mock("@capacitor-community/bluetooth-le", () => ({ BleClient: ble }));
test("CoreBluetooth retains the first matching peripheral across split advertisements", async () => {
  ble.requestLEScan.mockImplementation(async (_, scan) => {
    scan({ device: { deviceId: "timer", name: "GAN Timer" } });
    scan({ device: { deviceId: "iphone-id" }, localName: name });
    scan({
      device: { deviceId: "other", name },
      manufacturerData: { 1: data },
    });
    scan({
      device: { deviceId: "iphone-id" },
      manufacturerData: { 43521: data },
    });
  });
  ble.getServices.mockResolvedValue([
    {
      uuid: GAN_CUBE_SERVICE,
      characteristics: [
        {
          uuid: GAN_CUBE_WRITE,
          properties: { write: true, writeWithoutResponse: true },
        },
      ],
    },
  ]);
  const d = await nativeBluetooth(new AbortController().signal, "i4");
  expect(ble.requestLEScan.mock.calls[0]?.[0]).toMatchObject({
    allowDuplicates: true,
  });
  expect(ble.stopLEScan).toHaveBeenCalled();
  expect(d).toMatchObject({ name, id: "iphone-id", ganMac: mac });
  await d.write(GAN_CUBE_SERVICE, GAN_CUBE_WRITE, bytes);
  expect(ble.write).toHaveBeenCalled();
  d.disconnect();
});
test("two timers nearby: the app asks which one, and takes the one chosen", async () => {
  vi.useFakeTimers();
  ble.requestLEScan.mockImplementation(async (_, scan) => {
    scan({ device: { deviceId: "far", name: "GAN-1" }, rssi: -90 });
    scan({ device: { deviceId: "near", name: "GAN-2" }, rssi: -40 });
  });
  const begun = vi.fn();
  let list: string[] = [];
  let choose = (_: string) => {};
  const found = nativeBluetooth(new AbortController().signal, "timer", {
    begun,
    ask: (nearby, pick) => {
      list = nearby.map((each) => each.name);
      choose = pick;
    },
  });
  await vi.advanceTimersByTimeAsync(1500);
  expect(begun).toHaveBeenCalledOnce();
  expect(list).toEqual(["GAN-2", "GAN-1"]);
  // The search has ended; the person may take longer than it did.
  await vi.advanceTimersByTimeAsync(60_000);
  choose("far");
  await vi.advanceTimersByTimeAsync(0);
  expect(await found).toMatchObject({ id: "far", name: "GAN-1" });
});
test("the native timer scan skips nearby cubes", async () => {
  ble.requestLEScan.mockImplementation(async (_, scan) => {
    scan({ device: { deviceId: "cube", name } });
    scan({ device: { deviceId: "timer", name: "GAN Timer" } });
  });
  const d = await nativeBluetooth(new AbortController().signal);
  expect(d.name).toBe("GAN Timer");
  d.disconnect();
});
test("an explicit close releases the old device listener before reconnecting", async () => {
  const { device } = radio();
  const d = await webDevice(new AbortController().signal, "i4");
  const lost = vi.fn();
  d.onDisconnect(lost);
  d.disconnect();
  device.dispatchEvent(new Event("gattserverdisconnected"));
  expect(lost).not.toHaveBeenCalled();
});
