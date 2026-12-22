// Gen4 history and timing. Protocol sources and MIT notice in gan-cube.ts.
import type { GanCubePacket, GanTurn, HistoryRequest } from "./gan-cube";

export type GanTime = { cubeMs: number; hostMs: number | null };
export type GanMove = GanTurn & GanTime;
type Input =
  | Extract<GanCubePacket, { kind: "moves" | "history" }>
  | { kind: "state"; serial: number };
type Pending = GanTurn & { notification: number; time: GanTime | null };

const distance = (from: number, to: number) => (to - from) & 255;

// History runs backwards from an odd serial in pairs. A request past zero
// would return phantom D turns on some firmware.
function windows(first: number, last: number): HistoryRequest[] {
  if (first > last) return [...windows(first, 255), ...windows(0, last)];
  const serial = last | 1;
  return [{ serial, count: serial - (first & ~1) + 1 }];
}

export class GanMoves {
  private last: number | undefined;
  private ahead = 0;
  private pending = new Map<number, Pending>();
  private lastArrival = -Infinity;
  private previous: number | undefined;
  private clock: number | undefined;

  /** After a lost connection the next position tells at once what was missed. */
  resume() {
    this.lastArrival = -Infinity;
  }

  receive(packet: Input, hostMs: number, notification = 0) {
    const notifications: number[] = [];
    const moves: GanMove[] = [];
    const requests: HistoryRequest[] = [];
    if (this.last === undefined) {
      if (packet.kind === "state") this.last = packet.serial;
      return { moves, requests, notifications };
    }
    if (packet.kind === "state") {
      if (hostMs - this.lastArrival >= 500) this.advance(packet.serial);
    } else if (packet.kind === "moves") {
      for (const { serial, move, cubeMs } of packet.moves) {
        if (!this.advance(serial)) continue;
        this.lastArrival = hostMs;
        this.pending.set(serial, {
          serial,
          move,
          notification,
          time: { cubeMs, hostMs },
        });
      }
    } else {
      for (const turn of packet.moves) {
        const delta = distance(this.last, turn.serial);
        if (delta > 0 && delta <= this.ahead && !this.pending.has(turn.serial))
          this.pending.set(turn.serial, { ...turn, notification, time: null });
      }
    }
    // Hold recovered moves until their next real timestamp is known, unless
    // the periodic position itself supplied the end of the gap.
    while (this.ahead > 0) {
      const batch: Pending[] = [];
      for (let i = 1; i <= this.ahead; i++) {
        const item = this.pending.get((this.last + i) & 255);
        if (!item) break;
        batch.push(item);
        if (item.time) break;
      }
      const end = batch.at(-1)?.time;
      if (!end && batch.length !== this.ahead) break;
      const next = end ? this.unwrap(end.cubeMs) : undefined;
      const step =
        next !== undefined && this.previous !== undefined
          ? Math.min(50, (next - this.previous) / batch.length)
          : 50;
      const start =
        next !== undefined
          ? next - step * batch.length
          : (this.previous ?? -50);
      for (const [i, { move, serial, time, notification }] of batch.entries()) {
        const cubeMs = Math.round(start + step * (i + 1));
        moves.push({ move, serial, cubeMs, hostMs: time?.hostMs ?? null });
        notifications.push(notification);
        this.previous = cubeMs;
        this.pending.delete(serial);
        this.last = serial;
        this.ahead--;
      }
    }
    if (this.ahead) {
      let first = 1,
        last = this.ahead;
      while (this.pending.has((this.last + first) & 255)) first++;
      while (this.pending.has((this.last + last) & 255)) last--;
      requests.push(
        ...windows((this.last + first) & 255, (this.last + last) & 255),
      );
    }
    return { moves, requests, notifications };
  }

  private advance(serial: number) {
    if (this.last === undefined) return false;
    const delta = distance(this.last, serial);
    if (delta === 0 || delta >= 128) return false;
    if (delta > 16) throw new Error("Unrecoverable GAN move gap");
    this.ahead = Math.max(this.ahead, delta);
    return true;
  }

  private unwrap(raw: number) {
    if (this.clock === undefined) this.clock = raw;
    else {
      const delta = (raw - this.clock) >>> 0;
      if (delta >= 0x80000000) throw new Error("GAN clock went backwards");
      this.clock += delta;
    }
    return Math.max(this.clock, this.previous ?? -Infinity);
  }
}

/** Less than this says more about radio delays than about the cube's clock. */
const LEAST_SPAN_MS = 5000;
const LEAST_TURNS = 10;
/** A crystal is never this far out: something else happened to the clock. */
const MOST_DRIFT = 0.02;

/**
 * How many of the app's milliseconds one of the cube's lasts: least squares of arrival on
 * cube time over every turn of the connection, scrambling included, as a single solve is
 * too short to tell drift from radio delays.
 */
export function clockRate() {
  let n = 0,
    x = 0,
    y = 0,
    covariance = 0,
    variance = 0,
    from = 0,
    to = 0;
  return {
    add({ cubeMs, hostMs }: GanTime) {
      if (hostMs === null) return;
      if (!n) from = cubeMs;
      to = cubeMs;
      n++;
      const dx = cubeMs - x;
      x += dx / n;
      y += (hostMs - y) / n;
      covariance += dx * (hostMs - y);
      variance += dx * (cubeMs - x);
    },
    get rate() {
      if (n < LEAST_TURNS || to - from < LEAST_SPAN_MS) return 1;
      const rate = covariance / variance;
      return Math.abs(rate - 1) <= MOST_DRIFT ? rate : 1;
    },
  };
}

/** The turns' times from the first, on the app's clock. */
export function ganOffsets(samples: readonly GanTime[], rate: number) {
  // A quiet-state recovery can precede the very first live clock reading.
  // Anchor those leading estimates to that reading, never to device boot.
  const anchor = samples.findIndex((t) => t.hostMs !== null);
  const first =
    anchor > 0
      ? (samples[anchor]?.cubeMs ?? 0) - 50 * anchor
      : (samples[0]?.cubeMs ?? 0);
  return samples.map(({ cubeMs }, i) =>
    Math.round((i < anchor ? 50 * i : cubeMs - first) * rate),
  );
}
