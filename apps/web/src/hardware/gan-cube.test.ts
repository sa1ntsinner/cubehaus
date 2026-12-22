import {
  fromHex,
  GAN_CUBE_NOTIFY,
  GAN_CUBE_SERVICE,
  GAN_CUBE_WRITE,
  ganCipher,
  hex,
  parseGanCube,
} from "@cubehaus/hardware";
import { cube3x3x3 } from "cubing/puzzles";
import { afterEach, expect, test, vi } from "vitest";
import type { BleDevice } from "./bluetooth";
import { GanCapture, ganPattern, ganStream } from "./gan-cube";
import { attachCube, cubeAttempt } from "./smart-cube";

const mac = "02:00:00:00:EE:FE";
const cipher = ganCipher(mac);
const solved = "ed0e05000539700000091a2b3c4d";
function fake(
  id = "web-device",
  address: string | null = mac,
  initial = solved,
) {
  let receive = (_b: Uint8Array) => {};
  const send = (packet: string) =>
    receive(cipher.encrypt(fromHex(packet.padEnd(40, "0"))));
  let lose = () => {};
  let writing = false;
  const writes: string[] = [];
  const d: BleDevice = {
    id,
    name: "GANi4_EEFE",
    ganMac: address,
    advert: null,
    async notify(service, channel, on) {
      expect([service, channel]).toEqual([GAN_CUBE_SERVICE, GAN_CUBE_NOTIFY]);
      receive = on;
    },
    async write(service, channel, value) {
      expect([service, channel]).toEqual([GAN_CUBE_SERVICE, GAN_CUBE_WRITE]);
      if (writing) throw new Error("Overlapping writes");
      writing = true;
      const packet = hex(cipher.decrypt(value));
      writes.push(packet.slice(0, 10));
      if (packet.startsWith("dd0400ed")) send(initial);
      await Promise.resolve();
      writing = false;
    },
    onDisconnect(fn) {
      lose = fn;
    },
    disconnect: vi.fn(),
  };
  return { d, send, writes, drop: () => lose() };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("convert GAN slots and cubies, preserving twists and flips across a scramble", async () => {
  const puzzle = await cube3x3x3.kpuzzle();
  const state = ganPattern(puzzle, {
    kind: "state",
    serial: 17,
    corners: {
      pieces: [4, 1, 2, 0, 7, 5, 6, 3],
      orientation: [2, 0, 0, 1, 1, 0, 0, 2],
    },
    edges: {
      pieces: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
      orientation: Array(12).fill(0),
    },
  });
  expect(cubeAttempt(state, "R").read().phase).toBe("ready");
  const scrambled = parseGanCube(
    fromHex("ed0e0b00650bbab2a044d22b5891d75000000000"),
  );
  if (scrambled?.kind !== "state") throw new Error("Missing state");
  expect(
    ganPattern(puzzle, scrambled).isIdentical(state.applyAlg("F L B D U")),
  ).toBe(true);
});

test("Gen4 setup, two batched turns and a complete solve use the cube clock, and log only by request", async () => {
  const { d, send, writes, drop } = fake();
  const seen = vi.fn(),
    gyro = vi.fn(),
    info = vi.fn();
  const log = new GanCapture();
  const controller = new AbortController();
  const stream = ganStream(d, {
    onGyro: gyro,
    onInfo: info,
    log,
    requestMac: vi.fn(),
  });
  const link = await attachCube(stream, "R U", seen, controller.signal);
  await vi.waitFor(() =>
    expect(writes).toEqual(["dd0400ed00", "df03000000", "dd0400ef00"]),
  );
  expect(log.size).toBe(0);
  log.start();
  send("ef020055");
  send("fe020012");
  send("ec0a7fff0000800100001af0");
  expect(gyro).toHaveBeenCalledWith(
    expect.objectContaining({
      quaternion: { w: 1, x: 0, y: -1 / 32767, z: 0 },
      hostMs: expect.any(Number),
    }),
  );
  expect(info).toHaveBeenLastCalledWith({
    battery: 85,
    hardware: "1.2",
    gyroSupported: true,
  });
  send("0107680000000600200107a4000000070002");
  expect(seen).toHaveBeenLastCalledWith({ phase: "ready" });
  send("0107f4010000080042010790030000090060");
  expect(seen).toHaveBeenLastCalledWith({
    phase: "done",
    moves: ["U'", "R'"],
    ms: 412,
    offsets: [0, 412],
    timingQuality: "cube-clock",
  });
  log.stop();
  const text = log.file();
  expect(JSON.parse(text).packets[0].hex).toBe(
    hex(cipher.encrypt(fromHex("ef020055".padEnd(40, "0")))),
  );
  for (const privateText of [mac, d.name, d.id, "quaternion"])
    expect(text).not.toContain(privateText);
  drop();
  expect(seen).toHaveBeenLastCalledWith({ phase: "invalid" });
  link.disconnect();
  expect(d.disconnect).toHaveBeenCalledTimes(1);
});

test("cache a manual MAC only for the verified device and allow a new address after a bad one", async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    setItem: (k: string, v: string) => storage.set(k, v),
    getItem: (k: string) => storage.get(k),
    removeItem: (k: string) => storage.delete(k),
  });
  const requestMac = vi.fn(async () => mac);
  for (const id of ["one", "one", "two"]) {
    const { d } = fake(id, null);
    const stream = ganStream(d, { requestMac });
    await stream.getPattern();
    stream.disconnect();
  }
  expect(requestMac).toHaveBeenCalledTimes(2);
  expect(storage.size).toBe(2);
  vi.useFakeTimers();
  const { d } = fake("bad", null);
  const stream = ganStream(d, { requestMac: async () => "02:00:00:00:00:00" });
  const failed = expect(stream.getPattern()).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(9000);
  await failed;
  expect(storage.size).toBe(2);
  expect(d.disconnect).toHaveBeenCalledTimes(1);
});

test("a lost solve turn is requested, interpolated and delivered before the last move", async () => {
  const { d, send, writes } = fake();
  const seen = vi.fn();
  const ctl = new AbortController();
  await attachCube(
    ganStream(d, { requestMac: vi.fn() }),
    "R U F",
    seen,
    ctl.signal,
  );
  send("010764000000060020010796000000070002");
  send("0107c8000000080008");
  send("0107f4010000090048");
  send("0107900300000b0060");
  await vi.waitFor(() => expect(writes).toContain("d1040b0002"));
  expect(seen).toHaveBeenLastCalledWith({ phase: "running" });
  send("d1020bb3");
  expect(seen).toHaveBeenLastCalledWith({
    phase: "done",
    moves: ["F'", "U'", "R'"],
    ms: 412,
    offsets: [0, 362, 412],
    timingQuality: "cube-clock",
  });
  ctl.abort();
});
test("diagnostics cannot export a name suffix from firmware", () => {
  const log = new GanCapture();
  log.start();
  log.info({ model: "GANi4_EEFE", gyroSupported: true });
  expect(log.file()).not.toContain("EEFE");
});
test("an unresolved history gap ends the attempt without a later stop", async () => {
  const { d, send } = fake();
  const seen = vi.fn();
  const controller = new AbortController();
  await attachCube(
    ganStream(d, { requestMac: vi.fn() }),
    "R U",
    seen,
    controller.signal,
  );
  vi.useFakeTimers();
  send("010768000000070002");
  await vi.advanceTimersByTimeAsync(5000);
  expect(seen).toHaveBeenLastCalledWith({ phase: "invalid" });
  expect(d.disconnect).toHaveBeenCalledTimes(1);
});
test("only compare periodic positions at their matching serial and reject a conflicting snapshot", async () => {
  const { d, send } = fake();
  const seen = vi.fn();
  const ctl = new AbortController();
  await attachCube(
    ganStream(d, { requestMac: vi.fn() }),
    "R U",
    seen,
    ctl.signal,
  );
  send("010768000000060020");
  send(solved);
  send("ed0e0600850f740a04091dab3a4d0000");
  expect(seen).toHaveBeenLastCalledWith({ phase: "setup", next: "U" });
  send("ed0e0600298970000091822b3c4d0000");
  expect(seen).toHaveBeenLastCalledWith({ phase: "invalid" });
  ctl.abort();
});
test("an unchanged position with the firmware's spurious zero counter after serial 255 does not request history", async () => {
  const { d, send, writes } = fake("test", mac, "ed0eff000539700000091a2b3c4d");
  const ctl = new AbortController();
  await attachCube(
    ganStream(d, { requestMac: vi.fn() }),
    "R U",
    vi.fn(),
    ctl.signal,
  );
  send("ed0e00000539700000091a2b3c4d");
  await vi.waitFor(() => expect(writes.length).toBeGreaterThanOrEqual(3));
  expect(writes.some((w) => w.startsWith("d1"))).toBe(false);
  ctl.abort();
});
