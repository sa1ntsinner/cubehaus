import type { ExternalEvent } from "@cubehaus/timer";
import { Aes128 } from "./aes";
import { crc16modbus } from "./crc";

/**
 * QiYi Smart Timer and QiYi Timer Bluetooth Adapter. Every fact here comes from research
 * H, B2 (the report restates them so no GPL code is opened); items marked there as not
 * verified are marked here too.
 *
 * Outer frame: the first notification or write of a message is 00, (inner length + 2),
 * 40, 00, then AES-128-ECB blocks under a fixed key of sixteen 0x77 bytes; each further
 * one starts with an index byte (1, 2, …), then blocks. The last block is padded with
 * 0x01. Inner message: send sequence (4 bytes, big-endian), ack sequence (4), command (2),
 * payload length (2), payload, CRC-16/MODBUS of all that, high byte first.
 */
export const QIYI_SERVICE = "0000fd50-0000-1000-8000-00805f9b34fb";
export const QIYI_WRITE = "00000001-0000-1001-8001-00805f9b07d0";
export const QIYI_NOTIFY = "00000002-0000-1001-8001-00805f9b07d0";
export const QIYI_COMPANY_ID = 0x0504;
export const QIYI_NAME = /^QY-(Timer|Adapter).*-([0-9A-Fa-f]{4})$/;

const KEY = new Array<number>(16).fill(0x77);
const HELLO_FIXED = [
  0x00, 0x00, 0x00, 0x00, 0x00, 0x21, 0x08, 0x00, 0x01, 0x05, 0x5a,
];
export const QIYI_HELLO = 0x0001;
export const QIYI_EVENT = 0x1003;

/**
 * The MAC a QiYi device's name implies: CC:A1:00:00:XX:XX for a timer, CC:A8:00:00:XX:XX
 * for the adapter. Confirmed on an adapter only [not verified for a timer].
 */
export function qiyiMacFromName(name: string): string | null {
  const match = QIYI_NAME.exec(name);
  if (!match) return null;
  const tail = (match[2] ?? "").toUpperCase();
  const prefix = match[1] === "Timer" ? "CC:A1" : "CC:A8";
  return `${prefix}:00:00:${tail.slice(0, 2)}:${tail.slice(2)}`;
}

/** The MAC from manufacturer data under company 0x0504: its first 6 bytes, reversed. */
export function qiyiMacFromAdvert(data: ArrayLike<number>): string | null {
  if (data.length < 6) return null;
  return Array.from(data)
    .slice(0, 6)
    .reverse()
    .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
    .join(":");
}

function macBytes(mac: string): number[] {
  const parts = mac.split(":").map((p) => Number.parseInt(p, 16));
  if (parts.length !== 6 || parts.some((p) => !(p >= 0 && p <= 255)))
    throw new Error(`Not a MAC address: ${mac}`);
  return parts;
}

export interface QiyiMessage {
  sendSeq: number;
  ackSeq: number;
  command: number;
  payload: number[];
}

const u32 = (n: number) => [
  (n >>> 24) & 255,
  (n >>> 16) & 255,
  (n >>> 8) & 255,
  n & 255,
];
const readU32 = (b: readonly number[], i: number) =>
  (((b[i] ?? 0) << 24) |
    ((b[i + 1] ?? 0) << 16) |
    ((b[i + 2] ?? 0) << 8) |
    (b[i + 3] ?? 0)) >>>
  0;

export function encodeInner(message: QiyiMessage): number[] {
  const body = [
    ...u32(message.sendSeq),
    ...u32(message.ackSeq),
    (message.command >> 8) & 255,
    message.command & 255,
    (message.payload.length >> 8) & 255,
    message.payload.length & 255,
    ...message.payload,
  ];
  const crc = crc16modbus(body);
  return [...body, crc >> 8, crc & 255];
}

export function decodeInner(bytes: readonly number[]): QiyiMessage | null {
  if (bytes.length < 14) return null;
  const length = ((bytes[10] ?? 0) << 8) | (bytes[11] ?? 0);
  const end = 12 + length;
  if (bytes.length < end + 2) return null;
  const crc = ((bytes[end] ?? 0) << 8) | (bytes[end + 1] ?? 0);
  if (crc16modbus(bytes.slice(0, end)) !== crc) return null;
  return {
    sendSeq: readU32(bytes, 0),
    ackSeq: readU32(bytes, 4),
    command: ((bytes[8] ?? 0) << 8) | (bytes[9] ?? 0),
    payload: bytes.slice(12, end),
  };
}

/**
 * Splits an inner message into BLE frames: a 4-byte header and one block in the first,
 * an index byte and one block in each next one (20 and 17 bytes, within the default MTU).
 */
export function encodeFrames(inner: readonly number[]): Uint8Array[] {
  const aes = new Aes128(KEY);
  const padded = [...inner];
  while (padded.length % 16 !== 0) padded.push(0x01);
  const frames: Uint8Array[] = [];
  for (let i = 0; i < padded.length; i += 16) {
    const block = Array.from(aes.encrypt(padded.slice(i, i + 16)));
    const head = i === 0 ? [0x00, inner.length + 2, 0x40, 0x00] : [i / 16];
    frames.push(Uint8Array.from([...head, ...block]));
  }
  return frames;
}

export function helloFrames(mac: string, sendSeq = 1): Uint8Array[] {
  return encodeFrames(
    encodeInner({
      sendSeq,
      ackSeq: 0,
      command: QIYI_HELLO,
      payload: [...HELLO_FIXED, ...macBytes(mac).reverse()],
    }),
  );
}

/**
 * The acknowledgement of a device message: command 0x1003 with one zero byte. Which of
 * the two sequence fields carries the device's number is [not verified]; this puts the
 * device's send sequence in both.
 */
export function ackFrames(deviceSeq: number): Uint8Array[] {
  return encodeFrames(
    encodeInner({
      sendSeq: deviceSeq,
      ackSeq: deviceSeq,
      command: QIYI_EVENT,
      payload: [0],
    }),
  );
}

/** Joins notifications into inner messages. Drops anything out of order or corrupt. */
export class QiyiReassembler {
  private readonly aes = new Aes128(KEY);
  private expected = 0;
  private blocks: number[] = [];
  private next = 1;
  failures = 0;

  push(frame: ArrayLike<number>): QiyiMessage | null {
    const bytes = Array.from(frame);
    if (bytes[0] === 0x00 && bytes[2] === 0x40 && bytes[3] === 0x00) {
      const total = (bytes[1] ?? 0) - 2;
      this.expected = Math.ceil(total / 16) * 16;
      this.blocks = [];
      this.next = 1;
      this.take(bytes.slice(4));
    } else if (this.expected > 0 && bytes[0] === this.next) {
      this.next++;
      this.take(bytes.slice(1));
    } else {
      if (this.expected > 0) this.failures++;
      this.expected = 0;
      return null;
    }
    if (this.blocks.length < this.expected) return null;
    this.expected = 0;
    const message = decodeInner(this.blocks);
    if (!message) this.failures++;
    return message;
  }

  private take(data: number[]) {
    for (let i = 0; i + 16 <= data.length; i += 16)
      this.blocks.push(...this.aes.decrypt(data.slice(i, i + 16)));
  }
}

export type QiyiState =
  | "idle"
  | "inspection"
  | "getSet"
  | "running"
  | "finished"
  | "stopped"
  | "disconnect";
const STATES: QiyiState[] = [
  "idle",
  "inspection",
  "getSet",
  "running",
  "finished",
  "stopped",
  "disconnect",
];

export type QiyiData =
  | { kind: "state"; state: QiyiState; timeMs: number }
  | { kind: "record"; counter: number; timeMs: number; inspectionMs: number }
  | { kind: "battery"; percent: number };

/**
 * Data points of an event (command 0x1003): id (1 byte), type (1), length (2, taken as
 * big-endian [not verified]), value. dp 4 type 4: state byte then time in ms. dp 1 type
 * 1, 12 bytes: record counter, solve time, inspection time. dp 3 type 2: probably the
 * battery [not verified].
 */
export function parseQiyiEvent(payload: readonly number[]): QiyiData[] {
  const out: QiyiData[] = [];
  let i = 0;
  while (i + 4 <= payload.length) {
    const dp = payload[i] ?? 0;
    const type = payload[i + 1] ?? 0;
    const length = ((payload[i + 2] ?? 0) << 8) | (payload[i + 3] ?? 0);
    const value = payload.slice(i + 4, i + 4 + length);
    if (value.length < length) break;
    if (dp === 4 && type === 4 && length >= 5) {
      const state = STATES[value[0] ?? 255];
      if (state) out.push({ kind: "state", state, timeMs: readU32(value, 1) });
    } else if (dp === 1 && type === 1 && length >= 12)
      out.push({
        kind: "record",
        counter: readU32(value, 0),
        timeMs: readU32(value, 4),
        inspectionMs: readU32(value, 8),
      });
    else if (dp === 3 && type === 2 && length >= 1)
      out.push({
        kind: "battery",
        percent: readU32([0, 0, 0, 0, ...value], value.length),
      });
    i += 4 + length;
  }
  return out;
}

export function encodeQiyiEvent(data: readonly QiyiData[]): number[] {
  const out: number[] = [];
  for (const d of data) {
    if (d.kind === "state")
      out.push(4, 4, 0, 5, STATES.indexOf(d.state), ...u32(d.timeMs));
    else if (d.kind === "record")
      out.push(
        1,
        1,
        0,
        12,
        ...u32(d.counter),
        ...u32(d.timeMs),
        ...u32(d.inspectionMs),
      );
    else out.push(3, 2, 0, 4, ...u32(d.percent));
  }
  return out;
}

/** What QiYi data means for the app. A record is the result; its counter guards repeats. */
export function qiyiEvents(data: QiyiData, at: number): ExternalEvent[] {
  if (data.kind === "record")
    return [{ type: "stopped", timeMs: data.timeMs, seq: data.counter, at }];
  if (data.kind !== "state") return [];
  switch (data.state) {
    case "idle":
      return [{ type: "reset", at }];
    case "getSet":
      return [{ type: "ready", at }];
    case "running":
      return [{ type: "running", at: at - data.timeMs }];
    case "disconnect":
      return [{ type: "disconnected", at }];
    default:
      return [];
  }
}
