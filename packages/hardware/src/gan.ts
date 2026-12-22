import type { ExternalEvent } from "@cubehaus/timer";
import { crc16ccitt } from "./crc";

/**
 * GAN Smart Timer and GAN Halo Smart Timer (research H, B2). No encryption. A state
 * packet: FE, the count of bytes that follow, 01, state, [time: minutes, seconds,
 * milliseconds as 16-bit little-endian], CRC-16/CCITT-FALSE over the bytes from offset 2,
 * sent little-endian.
 */
export const GAN_SERVICE = "0000fff0-0000-1000-8000-00805f9b34fb";
export const GAN_STATE = "0000fff5-0000-1000-8000-00805f9b34fb";
export const GAN_TIMES = "0000fff2-0000-1000-8000-00805f9b34fb";
// A bare GAN prefix also selects cubes. Keep timer and Halo names explicit.
export const GAN_NAME_PREFIXES = ["GAN", "gan", "Gan"].flatMap((brand) =>
  [
    "-",
    " Timer",
    " Smart",
    " Halo",
    "Timer",
    "timer",
    "Halo",
    "halo",
    "_Timer",
    "_Halo",
  ].map((suffix) => brand + suffix),
);

export const GanState = {
  GetSet: 1,
  HandsOff: 2,
  Running: 3,
  Stopped: 4,
  Idle: 5,
  HandsOn: 6,
  Finished: 7,
} as const;
export type GanState = (typeof GanState)[keyof typeof GanState];

export interface GanPacket {
  state: GanState;
  /** Present on STOPPED and IDLE. */
  timeMs?: number;
}

export function encodeGanPacket(packet: GanPacket): Uint8Array {
  const body = [0x01, packet.state];
  if (packet.timeMs !== undefined) {
    const t = Math.floor(packet.timeMs);
    const ms = t % 1000;
    body.push(
      Math.floor(t / 60_000),
      Math.floor(t / 1000) % 60,
      ms & 0xff,
      ms >> 8,
    );
  }
  const crc = crc16ccitt(body);
  return Uint8Array.from([
    0xfe,
    body.length + 2,
    ...body,
    crc & 0xff,
    crc >> 8,
  ]);
}

export function parseGanPacket(data: ArrayLike<number>): GanPacket | null {
  const bytes = Array.from(data);
  if (bytes.length < 6 || bytes[0] !== 0xfe) return null;
  if (bytes[1] !== bytes.length - 2) return null;
  if (bytes[2] !== 0x01) return null;
  const body = bytes.slice(2, -2);
  const crc = (bytes.at(-2) ?? 0) | ((bytes.at(-1) ?? 0) << 8);
  if (crc16ccitt(body) !== crc) return null;
  const state = bytes[3] ?? 0;
  if (state < 1 || state > 7) return null;
  const known = state as GanState;
  if (body.length >= 6) {
    const [, , minutes = 0, seconds = 0, low = 0, high = 0] = body;
    const ms = low | (high << 8);
    if (seconds > 59 || ms > 999) return null;
    return { state: known, timeMs: minutes * 60_000 + seconds * 1000 + ms };
  }
  return { state: known };
}

/** What one GAN packet means for the app; FINISHED repeats STOPPED and says nothing. */
export function ganEvents(packet: GanPacket, at: number): ExternalEvent[] {
  switch (packet.state) {
    case GanState.HandsOn:
      return [{ type: "hands", left: true, right: true, at }];
    case GanState.HandsOff:
      return [{ type: "unready", at }];
    case GanState.GetSet:
      return [{ type: "ready", at }];
    case GanState.Running:
      return [{ type: "running", at }];
    case GanState.Stopped:
      return packet.timeMs === undefined
        ? []
        : [{ type: "stopped", timeMs: packet.timeMs, at }];
    case GanState.Idle:
      return [{ type: "reset", at }];
    case GanState.Finished:
      return [];
  }
}
