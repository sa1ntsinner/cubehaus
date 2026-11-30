import { parseStackmatPacket, type StackmatPacket } from "./stackmat-packet";

/**
 * Turns sound-card samples of a Stackmat line into packets (research H, A4). It looks
 * for edges, not levels, so AC coupling, DC offset and gain do not matter; it learns which
 * level is idle from each gap between packets, so either polarity works and a flip costs
 * one packet; and it frames strictly, so noise yields nothing rather than a wrong time.
 */
export interface DecodedPacket extends StackmatPacket {
  /** Index of the sample that ended the packet's last byte, counted from the start. */
  sample: number;
}

export interface DecoderHealth {
  packets: number;
  /** Byte runs between two gaps that were not a valid packet. */
  failures: number;
  /** "normal" when the idle line reads low, as the timer drives it. */
  polarity: "normal" | "inverted" | "unknown";
  /** Recent peak edge size, in sample units: a level meter for the wizard. */
  level: number;
}

const GAP_BITS = 14;

export class StackmatDecoder {
  private readonly bit: number;
  private readonly lag: number;
  private readonly history: Float32Array;
  private n = 0;
  private edgeLevel = 0;
  private noise = 0;
  private refractory = 0;
  private peak = 0;
  private level = 0;
  private lastEdge = 0;
  private idle: 0 | 1 | null = null;
  private inGap = false;
  /** Sample index of the current byte's start bit, or null while waiting for one. */
  private byteStart: number | null = null;
  private bits: number[] = [];
  private bytes: number[] = [];
  private broken = false;
  /** Byte runs in a row that were not packets: two mean the idle level is wrong. */
  private failing = 0;
  private readonly decay: number;
  private readonly noiseRate: number;
  readonly health: DecoderHealth = {
    packets: 0,
    failures: 0,
    polarity: "unknown",
    level: 0,
  };

  constructor(readonly sampleRate: number) {
    this.bit = sampleRate / 1200;
    this.lag = Math.max(2, Math.round(this.bit / 4));
    this.history = new Float32Array(this.lag);
    this.decay = Math.exp(-1 / (0.3 * sampleRate));
    this.noiseRate = 1 / (this.bit * 40);
  }

  push(samples: ArrayLike<number>): DecodedPacket[] {
    const out: DecodedPacket[] = [];
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i] ?? 0;
      const slot = this.n % this.lag;
      const d = x - (this.history[slot] ?? 0);
      this.history[slot] = x;
      this.edge(d);
      this.frame(out);
      this.n++;
    }
    this.health.level = this.edgeLevel;
    return out;
  }

  private edge(d: number) {
    const size = Math.abs(d);
    this.edgeLevel *= this.decay;
    if (this.refractory > 0) {
      this.refractory--;
      this.peak = Math.max(this.peak, size);
      if (this.refractory === 0)
        this.edgeLevel =
          this.edgeLevel === 0
            ? this.peak
            : 0.7 * this.edgeLevel + 0.3 * this.peak;
      return;
    }
    const threshold = Math.max(0.4 * this.edgeLevel, 6 * this.noise, 0.002);
    if (size > threshold && this.n >= this.lag) {
      this.level = d > 0 ? 1 : 0;
      this.lastEdge = this.n;
      this.refractory = this.lag + 1;
      this.peak = size;
      this.onEdge();
      return;
    }
    this.noise += (size - this.noise) * this.noiseRate;
  }

  private onEdge() {
    if (this.idle === null) return;
    this.inGap = false;
    if (this.byteStart === null && this.level !== this.idle)
      this.byteStart = this.n;
  }

  private frame(out: DecodedPacket[]) {
    if (this.byteStart !== null) {
      const at = this.n - this.byteStart;
      const index = this.bits.length + 1;
      if (at >= Math.round((index + 0.5) * this.bit)) {
        const one = this.level === this.idle ? 1 : 0;
        if (index <= 8) this.bits.push(one);
        else {
          // The stop bit must be idle; otherwise this was not a byte.
          if (one !== 1) this.broken = true;
          let byte = 0;
          for (let b = 0; b < 8; b++) byte |= (this.bits[b] ?? 0) << b;
          this.bytes.push(byte);
          if (this.bytes.length > 12) this.broken = true;
          this.bits = [];
          this.byteStart = null;
        }
      }
      return;
    }
    if (this.inGap || this.n - this.lastEdge < GAP_BITS * this.bit) return;
    this.inGap = true;
    if (this.bytes.length > 0) {
      const packet = this.broken ? null : parseStackmatPacket(this.bytes);
      if (packet) {
        this.health.packets++;
        this.failing = 0;
        out.push({
          ...packet,
          sample: this.n - Math.round(GAP_BITS * this.bit),
        });
      } else {
        this.health.failures++;
        this.failing++;
      }
    }
    // Learn the idle level from this gap only when none is known yet or packets stopped
    // decoding: a noise spike in a long silence must not turn a good line upside down.
    if (this.idle === null || this.failing >= 2) {
      const idle = this.level as 0 | 1;
      if (idle !== this.idle) this.failing = 0;
      this.idle = idle;
      this.health.polarity = idle === 0 ? "normal" : "inverted";
    }
    this.bytes = [];
    this.bits = [];
    this.broken = false;
  }
}
