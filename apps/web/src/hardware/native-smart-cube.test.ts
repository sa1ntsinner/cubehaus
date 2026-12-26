import { expect, test, vi } from "vitest";
import { nativeGiiKer } from "./native-smart-cube";
import { attachCube } from "./smart-cube";

function driver() {
  const data = new Uint8Array([
    0x12, 0x34, 0x56, 0x78, 0x33, 0x33, 0x33, 0x33, 0x12, 0x34, 0x56, 0x78,
    0x9a, 0xbc, 0, 0, 0x51, 0, 0, 0,
  ]);
  let lost = () => {};
  let signal = (_v: DataView) => {};
  const ble = {
    initialize: async () => {},
    requestDevice: async () => ({ deviceId: "device", name: "GiC" }),
    connect: async (_id: string, onLost?: () => void) => {
      if (onLost) lost = onLost;
    },
    disconnect: vi.fn(async () => {}),
    read: async () => new DataView(data.buffer),
    startNotifications: async (
      _id: string,
      _service: string,
      _channel: string,
      cb: (v: DataView) => void,
    ) => {
      signal = cb;
    },
  };
  return {
    ble,
    data,
    lost: () => lost(),
    signal: () => signal(new DataView(data.buffer)),
  };
}
test("a native GiiKER delivers its position through cubing.js and drops a lost link", async () => {
  const { ble, lost, signal } = driver();
  const abort = new AbortController();
  const stream = await nativeGiiKer(abort.signal, ble);
  const seen = vi.fn();
  const link = await attachCube(stream, "R U", seen, abort.signal);
  expect(link.name).toBe("GiC");
  expect(seen).toHaveBeenCalledWith({ phase: "setup", next: "R" });
  signal();
  await Promise.resolve();
  lost();
  expect(seen).toHaveBeenLastCalledWith({ phase: "invalid" });
  abort.abort();
  expect(ble.disconnect).toHaveBeenCalledTimes(1);
});
test("the phone's own list of cubes speaks the app's language", async () => {
  const { ble } = driver();
  const setDisplayStrings = vi.fn(async () => {});
  vi.stubGlobal("document", { documentElement: { lang: "ru" } });
  try {
    await nativeGiiKer(new AbortController().signal, {
      ...ble,
      setDisplayStrings,
    });
  } finally {
    vi.unstubAllGlobals();
  }
  expect(setDisplayStrings).toHaveBeenCalledWith(
    expect.objectContaining({ cancel: "Отмена" }),
  );
});
test("unsupported initial packets disconnect without arming", async () => {
  const { ble, data } = driver();
  data[18] = 167;
  await expect(
    nativeGiiKer(new AbortController().signal, ble),
  ).rejects.toThrow();
  expect(ble.disconnect).toHaveBeenCalledTimes(1);
});
test("an unencrypted U face packet arms the timer on the native bridge", async () => {
  const { ble, data, signal } = driver();
  const abort = new AbortController();
  const stream = await nativeGiiKer(abort.signal, ble);
  const seen = vi.fn();
  await attachCube(stream, "U", seen, abort.signal);
  data.set([
    0x16, 0x24, 0x57, 0x38, 0x32, 0x23, 0x32, 0x23, 0x12, 0x64, 0x5b, 0x38,
    0x9a, 0x7c, 0x26, 0x20, 0x41,
  ]);
  signal();
  await Promise.resolve();
  await Promise.resolve();
  expect(seen).toHaveBeenLastCalledWith({ phase: "ready" });
  abort.abort();
});
