import { expect, test, vi } from "vitest";
import { openRadio } from "./native-radio";

test("a cube and a timer share one Bluetooth manager", async () => {
  const ble = {
    initialize: vi.fn(async () => {}),
    isEnabled: vi.fn(async () => true),
  };
  await openRadio(ble);
  await openRadio(ble);
  expect(ble.initialize).toHaveBeenCalledTimes(1);
});
test("a failed start is tried again, a refusal is said as one", async () => {
  const ble = {
    initialize: vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("BLE permission denied"))
      .mockResolvedValue(),
  };
  await expect(openRadio(ble)).rejects.toMatchObject({
    name: "NotAllowedError",
  });
  await openRadio(ble);
  expect(ble.initialize).toHaveBeenCalledTimes(2);
});
test("Bluetooth switched off is said at once, and switched on it goes on", async () => {
  let on = false;
  const ble = { initialize: async () => {}, isEnabled: async () => on };
  await expect(openRadio(ble)).rejects.toMatchObject({
    name: "InvalidStateError",
    message: "Bluetooth is turned off",
  });
  on = true;
  await openRadio(ble);
});
