import {
  encodeStackmatPacket,
  type StackmatGen,
  type StackmatStatus,
} from "./stackmat-packet";

/**
 * A synthetic Stackmat line as a sound card hears it (research H, C3): 1200 baud
 * serial, inverted (the idle line is low, a start bit is high, a 1 bit is low), then
 * shaped by an impairment profile.
 */
export interface SignalProfile {
  sampleRate: number;
  /** Peak level of the clean square wave before shaping, 0–1. */
  amplitude?: number;
  /** Flip the whole signal, as many sound-card inputs do. */
  inverted?: boolean;
  /** Flip at this second, as a re-plugged adapter might. */
  flipAt?: number;
  /** Corner of the AC coupling, Hz; 0 keeps DC. */
  highpassHz?: number;
  /** Standard deviation of white noise, in the units of `amplitude`. */
  noise?: number;
  /** Mains hum: amplitude and frequency (50 or 60). */
  hum?: { amplitude: number; hz: number };
  /** The timer's clock error, as a fraction: 0.03 is 3 % fast. */
  baudError?: number;
  /** Gain multiplied in from this second on (a level change mid-stream). */
  gainStep?: { at: number; gain: number };
  /** Seed of the noise generator, so a test is repeatable. */
  seed?: number;
}

export interface ScheduledPacket {
  /** Seconds from the start of the signal. */
  at: number;
  status: StackmatStatus;
  timeMs: number;
  gen: StackmatGen;
  /** Flip one bit of the encoded bytes (byte index, bit index), to test the checksum. */
  corrupt?: [number, number];
}

export const BAUD = 1200;

/** Mulberry32: a small seeded generator, enough for noise. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Line levels (1 high, 0 low) of one byte: start, eight bits LSB first, stop. */
function byteLevels(byte: number): number[] {
  const levels = [1];
  for (let i = 0; i < 8; i++) levels.push((byte >> i) & 1 ? 0 : 1);
  levels.push(0);
  return levels;
}

export function synthesize(
  packets: readonly ScheduledPacket[],
  seconds: number,
  profile: SignalProfile,
): Float32Array {
  const {
    sampleRate,
    amplitude = 0.5,
    inverted = false,
    flipAt,
    highpassHz = 0,
    noise = 0,
    hum,
    baudError = 0,
    gainStep,
    seed = 1,
  } = profile;
  const length = Math.round(seconds * sampleRate);
  const line = new Float32Array(length);
  const bitSamples = sampleRate / (BAUD * (1 + baudError));
  for (const packet of packets) {
    const bytes = encodeStackmatPacket(packet);
    if (packet.corrupt) {
      const [index, bit] = packet.corrupt;
      bytes[index] = (bytes[index] ?? 0) ^ (1 << bit);
    }
    let bit = 0;
    const start = packet.at * sampleRate;
    for (const byte of bytes)
      for (const level of byteLevels(byte)) {
        if (level) {
          const from = Math.max(0, Math.round(start + bit * bitSamples));
          const to = Math.min(
            length,
            Math.round(start + (bit + 1) * bitSamples),
          );
          line.fill(1, from, to);
        }
        bit++;
      }
  }
  const next = random(seed);
  const gauss = () => {
    const u = Math.max(next(), 1e-12);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
  };
  // One-pole high-pass: y[n] = a (y[n-1] + x[n] - x[n-1]).
  const rc = highpassHz > 0 ? 1 / (2 * Math.PI * highpassHz) : 0;
  const a = rc > 0 ? rc / (rc + 1 / sampleRate) : 1;
  let lastIn = 0;
  let lastOut = 0;
  const out = new Float32Array(length);
  for (let n = 0; n < length; n++) {
    const t = n / sampleRate;
    let x = (line[n] ?? 0) * amplitude;
    if (rc > 0) {
      const y = a * (lastOut + x - lastIn);
      lastIn = x;
      lastOut = y;
      x = y;
    }
    let flip = inverted;
    if (flipAt !== undefined && t >= flipAt) flip = !flip;
    if (flip) x = -x;
    if (gainStep && t >= gainStep.at) x *= gainStep.gain;
    if (noise > 0) x += noise * gauss();
    if (hum) x += hum.amplitude * Math.sin(2 * Math.PI * hum.hz * t);
    out[n] = Math.max(-1, Math.min(1, x));
  }
  return out;
}

/**
 * The packets a timer sends during one solve: idle zeros, hands, ready, running at the
 * Gen 4 rate (one every 112 ms), the stopped time held, then reset. Times are in seconds
 * from the start of the signal; `solveMs` is what the display shows at the stop.
 */
export function solveScript(options: {
  gen: StackmatGen;
  solveMs: number;
  /** Seconds of idle before the hands go down. */
  lead?: number;
  /** Seconds the stopped time is held before reset; 0 keeps it to the end. */
  hold?: number;
  /** Seconds of reset zeros at the end. */
  tail?: number;
  /** "full": I C A space S; "plain": only I and space; "constant": always I. */
  headers?: "full" | "plain" | "constant";
  /** Indexes (in the returned order) of packets that never arrive. */
  drop?: readonly number[];
}): { packets: ScheduledPacket[]; seconds: number; startAt: number } {
  const {
    gen,
    solveMs,
    lead = 0.6,
    hold = 0.8,
    tail = 0.5,
    headers = "full",
  } = options;
  const period = 0.112;
  const status = (s: StackmatStatus): StackmatStatus =>
    headers === "full"
      ? s
      : headers === "constant"
        ? "I"
        : s === " "
          ? " "
          : "I";
  const packets: ScheduledPacket[] = [];
  let t = 0.05;
  const push = (s: StackmatStatus, timeMs: number) => {
    packets.push({ at: t, status: status(s), timeMs, gen });
    t += period;
  };
  while (t < lead) push("I", 0);
  for (let i = 0; i < 3; i++) push("C", 0);
  for (let i = 0; i < 4; i++) push("A", 0);
  const startAt = t;
  while ((t - startAt) * 1000 < solveMs)
    push(" ", Math.floor((t - startAt) * 1000));
  const stopAt = t;
  while (t < stopAt + hold) push("S", solveMs);
  const end = t + tail;
  if (hold > 0) while (t < end) push("I", 0);
  const drop = new Set(options.drop ?? []);
  return {
    packets: packets.filter((_, i) => !drop.has(i)),
    seconds: t + 0.1,
    startAt,
  };
}
