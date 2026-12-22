/*!
 * GAN Gen4 protocol and timing (including gan-moves.ts and the BLE adapter).
 * Derived from afedotov/gan-web-bluetooth: src/gan-cube-definitions.ts,
 * gan-cube-encrypter.ts, gan-cube-protocol.ts, gan-smart-cube.ts and utils.ts,
 * and poliva/smartcube-web-bluetooth: src/gan-cube-protocol.ts,
 * gan-gen234-packet-validate.ts and gatt-characteristic-write.ts.
 *
 * MIT License
 *
 * Copyright (c) Pau Oliva, https://github.com/poliva
 * Copyright (c) Andy Fedotov, https://github.com/afedotov
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import { Aes128 } from "./aes";
import { fromHex, hex } from "./recording";

export const GAN_I4_PREFIX = "GANi4_";
export const GAN_CUBE_SERVICE = "00000010-0000-fff7-fff6-fff5fff4fff0";
export const GAN_CUBE_WRITE = "0000fff5-0000-1000-8000-00805f9b34fb";
export const GAN_CUBE_NOTIFY = "0000fff6-0000-1000-8000-00805f9b34fb";

export function ganMac(value: string): string | null {
  const raw = value.trim();
  if (!/^(?:[\da-f]{12}|(?:[\da-f]{2}[:-]){5}[\da-f]{2})$/i.test(raw))
    return null;
  return (
    raw
      .toUpperCase()
      .match(/[\dA-F]{2}/g)
      ?.join(":") ?? null
  );
}
export function ganAdvertMac(company: number, data: Uint8Array) {
  return (company & 255) === 1 && data.length >= 9
    ? ganMac(hex(data.slice(3, 9).reverse()))
    : null;
}

export function ganCipher(address: string) {
  const mac = ganMac(address);
  if (!mac) throw new Error("Invalid GAN address");
  const salt = fromHex(mac).reverse();
  const salted = (bytes: string) =>
    fromHex(bytes).map((b, i) => (b + (salt[i] ?? 0)) % 255);
  const aes = new Aes128(salted("01024228319116072005185442111253"));
  const iv = salted("11033228210176272095781432120243");
  const xor = (block: Uint8Array) => block.map((b, i) => b ^ (iv[i] ?? 0));
  // Two overlapping blocks, each with a fresh IV. Undo the tail first.
  function transform(input: Uint8Array, decrypt: boolean) {
    if (input.length !== 20) throw new Error("Invalid GAN packet length");
    const result = new Uint8Array(input);
    for (const offset of decrypt ? [4, 0] : [0, 4]) {
      const block = result.subarray(offset, offset + 16);
      result.set(
        decrypt ? xor(aes.decrypt(block)) : aes.encrypt(xor(block)),
        offset,
      );
    }
    return result;
  }
  return {
    encrypt: (data: Uint8Array) => transform(data, false),
    decrypt: (data: Uint8Array) => transform(data, true),
  };
}

export type HistoryRequest = { serial: number; count: number };
export function ganCommand(
  request: "state" | "battery" | "hardware" | HistoryRequest,
) {
  const packet = new Uint8Array(20);
  if (typeof request !== "string")
    packet.set([0xd1, 4, request.serial, 0, request.count, 0]);
  else if (request === "hardware") packet.set([0xdf, 3]);
  else packet.set([0xdd, 4, 0, request === "state" ? 0xed : 0xef]);
  return packet;
}

export type GanTurn = { serial: number; move: string };
export type GanOrbit = { pieces: number[]; orientation: number[] };
export type GanPosition = {
  kind: "state";
  serial: number;
  corners: GanOrbit;
  edges: GanOrbit;
};
export type GanInfo = {
  model?: string;
  firmware?: string;
  hardware?: string;
  date?: string;
};
export type GanGyro = {
  kind: "gyro";
  quaternion: { w: number; x: number; y: number; z: number };
  velocity: { x: number; y: number; z: number };
};
export type GanCubePacket =
  | { kind: "moves"; moves: (GanTurn & { cubeMs: number })[] }
  | { kind: "history"; moves: GanTurn[] }
  | GanPosition
  | GanGyro
  | ({ kind: "info" } & GanInfo)
  | { kind: "battery"; percent: number }
  | { kind: "disconnect" };

// The last cubie is implicit. Reject impossible positions before accepting a MAC.
function orbit(
  bits: (start: number, width: number) => number,
  n: number,
  at: number,
  width: number,
  orientAt: number,
  base: number,
): GanOrbit | null {
  const pieces = Array.from({ length: n - 1 }, (_, i) =>
    bits(at + i * width, width),
  );
  const orientation = pieces.map((_, i) =>
    bits(orientAt + i * (base - 1), base - 1),
  );
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  pieces.push((n * (n - 1)) / 2 - sum(pieces));
  orientation.push((base - (sum(orientation) % base)) % base);
  if (
    new Set(pieces).size !== n ||
    pieces.some((p) => p < 0 || p >= n) ||
    orientation.some((o) => o >= base)
  )
    return null;
  return { pieces, orientation };
}

function parity({ pieces }: GanOrbit) {
  let odd = false;
  for (const [i, piece] of pieces.entries())
    for (const other of pieces.slice(i + 1)) if (piece > other) odd = !odd;
  return odd;
}

export function parseGanCube(bytes: Uint8Array): GanCubePacket | null {
  if (bytes.length !== 20) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const byte = (offset: number) => view.getUint8(offset);
  const len = byte(1);
  if (len > 18) return null;
  const bits = (start: number, width: number) => {
    const word = view.getUint16(start >> 3);
    return (word >>> (16 - (start & 7) - width)) & ((1 << width) - 1);
  };
  const serial = byte(2);
  switch (byte(0)) {
    case 1: {
      const moves = [];
      for (let at = 0; at + 9 <= bytes.length && byte(at) === 1; at += 9) {
        const turn = byte(at + 8);
        const face = "URFDLB"[[2, 32, 8, 1, 16, 4].indexOf(turn & 63)];
        if (byte(at + 1) !== 7 || !face || turn >= 128) return null;
        moves.push({
          serial: byte(at + 6),
          cubeMs: view.getUint32(at + 2, true),
          move: face + (turn & 64 ? "'" : ""),
        });
      }
      return { kind: "moves", moves };
    }
    case 0xd1: {
      const count = (len - 1) * 2;
      if (count <= 0 || count > serial + 1 || !(serial & 1)) return null;
      const moves = [];
      for (let i = 0; i < count; i++) {
        const code = (byte(3 + (i >> 1)) >> (i & 1 ? 0 : 4)) & 15;
        const face = "DUBFLR"[code >> 1];
        if (!face) return null;
        moves.push({ serial: serial - i, move: face + (code & 1 ? "'" : "") });
      }
      return { kind: "history", moves };
    }
    case 0xed: {
      if (len !== 14) return null;
      const corners = orbit(bits, 8, 32, 3, 53, 3),
        edges = orbit(bits, 12, 69, 4, 113, 2);
      if (!corners || !edges || parity(corners) !== parity(edges)) return null;
      return { kind: "state", serial, corners, edges };
    }
    case 0xec: {
      if (len !== 10) return null;
      const signed = (n: number, sign: number) =>
        (n & sign ? -1 : 1) * (n & (sign - 1));
      const q = (at: number) => signed(view.getUint16(at), 32768) / 32767;
      const v = (at: number) => signed(bits(at, 4), 8);
      return {
        kind: "gyro",
        quaternion: { w: q(2), x: q(4), y: q(6), z: q(8) },
        velocity: { x: v(80), y: v(84), z: v(88) },
      };
    }
    case 0xef:
      return len >= 1 && byte(len + 1) <= 100
        ? { kind: "battery", percent: byte(len + 1) }
        : null;
    case 0xfa: {
      if (len !== 5) return null;
      const two = (i: number) => String(byte(i)).padStart(2, "0");
      return {
        kind: "info",
        date: `${view.getUint16(3, true)}-${two(5)}-${two(6)}`,
      };
    }
    case 0xfc: {
      const model = String.fromCharCode(...bytes.slice(3, len + 2)).replace(
        /\0+$/,
        "",
      );
      return /^[ -~]+$/.test(model) ? { kind: "info", model } : null;
    }
    case 0xfd:
    case 0xfe: {
      if (len !== 2) return null;
      const version = `${byte(3) >> 4}.${byte(3) & 15}`;
      return byte(0) === 0xfd
        ? { kind: "info", firmware: version }
        : { kind: "info", hardware: version };
    }
    case 0xea:
      return { kind: "disconnect" };
    default:
      return null;
  }
}
