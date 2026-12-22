import { expect, test } from "vitest";
import { GAN_NAME_PREFIXES } from "./gan";
import {
  GAN_I4_PREFIX,
  ganAdvertMac,
  ganCipher,
  ganCommand,
  ganMac,
  parseGanCube,
} from "./gan-cube";
import { fromHex, hex } from "./recording";

const mac = "02:00:00:00:EE:FE";
const packet = (s: string) => parseGanCube(fromHex(s.padEnd(40, "0")));

test("a timer and an i4 never match the same scan", () => {
  for (const name of [
    "GAN Timer",
    "GAN-Timer",
    "GAN Halo",
    "GanTimer",
    "gan-timer",
    "GAN Smart Timer",
  ]) {
    expect(GAN_NAME_PREFIXES.some((prefix) => name.startsWith(prefix))).toBe(
      true,
    );
    expect(name.startsWith(GAN_I4_PREFIX)).toBe(false);
  }
  for (const name of [
    "GANi4_EEFE",
    "GANi3_1234",
    "GANic_0000",
    "GAN12ui",
    "GAN251ui_1234",
  ]) {
    expect(GAN_NAME_PREFIXES.some((prefix) => name.startsWith(prefix))).toBe(
      false,
    );
    expect(name.startsWith(GAN_I4_PREFIX)).toBe(name === "GANi4_EEFE");
  }
});
test("the address comes from bytes 3..8 of company xx01, or a full typed MAC", () => {
  const advert = fromHex("000102feee00000002ff");
  expect(ganAdvertMac(0xff01, advert)).toBe(mac);
  expect(ganAdvertMac(0x0001, advert.slice(0, 8))).toBeNull();
  expect(ganAdvertMac(0x0100, advert)).toBeNull();
  expect(ganMac("02-00-00-00-ee-fe")).toBe(mac);
  expect(ganMac("02000000eefe")).toBe(mac);
  expect(ganMac("GANi4_EEFE")).toBeNull();
  expect(ganMac("bad02000000eefe")).toBeNull();
  expect(() => ganCipher("")).toThrow();
});
test("the MAC salts both CBC blocks modulo 255, including byte overflow", () => {
  // Independent AES-CBC vectors for the made-up address above.
  const cipher = ganCipher(mac);
  const facelets = ganCommand("state");
  expect(hex(cipher.encrypt(facelets))).toBe(
    "5494a50ead812a624add505308a4ee5d7d23226e",
  );
  expect(hex(facelets)).toBe("dd0400ed".padEnd(40, "0"));
  const bytes = fromHex("053d813acdddce81a15e7914aeafb9c8abfcd072");
  const plain = cipher.decrypt(bytes);
  expect(hex(plain)).toBe("010768000000fe00200107a4000000ff00420000");
  expect(cipher.encrypt(plain)).toEqual(bytes);
  expect(parseGanCube(plain)).toEqual({
    kind: "moves",
    moves: [
      { serial: 254, cubeMs: 104, move: "R" },
      { serial: 255, cubeMs: 164, move: "U'" },
    ],
  });
  expect(
    parseGanCube(ganCipher("02:00:00:00:00:00").decrypt(bytes)),
  ).toBeNull();
});
test("the final piece and its orientation follow from the other pieces", () => {
  expect(packet("ed0e05000539700000091a2b3c4d")).toEqual({
    kind: "state",
    serial: 5,
    corners: {
      pieces: [0, 1, 2, 3, 4, 5, 6, 7],
      orientation: Array(8).fill(0),
    },
    edges: {
      pieces: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      orientation: Array(12).fill(0),
    },
  });
  expect(packet("ed0e0500")).toBeNull();
  expect(packet("010700000000000003")).toBeNull();
  expect(packet("010700000000000082")).toBeNull();
  expect(parseGanCube(new Uint8Array(10))).toBeNull();
  expect(packet("ff0700")).toBeNull();
});
test("Gen4 telemetry, hardware parts, and history nibbles", () => {
  expect(packet("ec0a7fff0000800100001af0")).toEqual({
    kind: "gyro",
    quaternion: { w: 1, x: 0, y: -1 / 32767, z: 0 },
    velocity: { x: 1, y: -2, z: -7 },
  });
  expect(packet("ef020055")).toEqual({ kind: "battery", percent: 85 });
  expect(packet("fe020012")).toEqual({ kind: "info", hardware: "1.2" });
  expect(packet("fd02001c")).toEqual({ kind: "info", firmware: "1.12" });
  expect(packet("fc060047414e6934")).toEqual({ kind: "info", model: "GANi4" });
  expect(packet("fa0500ea070105")).toEqual({
    kind: "info",
    date: "2026-01-05",
  });
  expect(packet("ea00")).toEqual({ kind: "disconnect" });
  expect(packet("d10305a347")).toEqual({
    kind: "history",
    moves: [
      { serial: 5, move: "R" },
      { serial: 4, move: "U'" },
      { serial: 3, move: "B" },
      { serial: 2, move: "F'" },
    ],
  });
});
