// Gen4 history and timing. Protocol sources and MIT notice in gan-cube.ts.
import type { GanCubePacket, GanTurn, HistoryRequest } from "./gan-cube";

export type GanTime = { cubeMs: number; hostMs: number | null };
export type GanMove = GanTurn & GanTime;
type Input =
  | Extract<GanCubePacket, { kind: "moves" | "history" }>
  | { kind: "state"; serial: number };
type Pending = GanTurn & { time: GanTime | null };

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

  receive(packet: Input, hostMs: number) {
    const moves: GanMove[] = [];
    const requests: HistoryRequest[] = [];
    if (this.last === undefined) {
      if (packet.kind === "state") this.last = packet.serial;
      return { moves, requests };
    }
    if (packet.kind === "state") {
      if (hostMs - this.lastArrival >= 500) this.advance(packet.serial);
    } else if (packet.kind === "moves") {
      for (const { serial, move, cubeMs } of packet.moves) {
        if (!this.advance(serial)) continue;
        this.lastArrival = hostMs;
        this.pending.set(serial, { serial, move, time: { cubeMs, hostMs } });
      }
    } else {
      for (const turn of packet.moves) {
        const delta = distance(this.last, turn.serial);
        if (delta > 0 && delta <= this.ahead && !this.pending.has(turn.serial))
          this.pending.set(turn.serial, { ...turn, time: null });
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
      for (const [i, { move, serial, time }] of batch.entries()) {
        const cubeMs = Math.round(start + step * (i + 1));
        moves.push({ move, serial, cubeMs, hostMs: time?.hostMs ?? null });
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
    return { moves, requests };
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

// Least squares of arrival on cube time. Centring removes the host epoch,
// and subtracting the first fitted turn cancels the intercept.
export function fitGanClock(samples: readonly GanTime[]) {
  const observed = samples.filter(
    (s): s is { cubeMs: number; hostMs: number } => s.hostMs !== null,
  );
  let slope = 1;
  if (observed.length >= 3) {
    const x = observed.reduce((sum, t) => sum + t.cubeMs, 0) / observed.length;
    const y = observed.reduce((sum, t) => sum + t.hostMs, 0) / observed.length;
    let covariance = 0,
      variance = 0;
    for (const { cubeMs, hostMs } of observed) {
      covariance += (cubeMs - x) * (hostMs - y);
      variance += (cubeMs - x) ** 2;
    }
    if (variance > 0 && covariance > 0) slope = covariance / variance;
  }
  // A quiet-state recovery can precede the very first live clock reading.
  // Anchor those leading estimates to that reading, never to device boot.
  const anchor = samples.findIndex((t) => t.hostMs !== null);
  const first =
    anchor > 0
      ? (samples[anchor]?.cubeMs ?? 0) - 50 * anchor
      : (samples[0]?.cubeMs ?? 0);
  return samples.map(({ cubeMs }, i) =>
    Math.round((i < anchor ? 50 * i : cubeMs - first) * slope),
  );
}
