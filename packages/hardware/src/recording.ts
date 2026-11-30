/**
 * The recording format testers send (research H, C2): raw input as a mono 16-bit WAV with
 * a JSON sidecar, or a Bluetooth packet log. Exports carry no device name or MAC: those are
 * replaced with placeholders before anything leaves the page.
 */
export interface RecordingSidecar {
  format: "cubehaus-recording";
  version: 1;
  kind: "audio" | "bluetooth";
  /** CC0-1.0: the tester agreed when pressing export. */
  license: "CC0-1.0";
  sampleRate?: number;
  /** The constraints asked for and the settings the track reported back. */
  requested?: Record<string, unknown>;
  actual?: Record<string, unknown>;
  device?: string;
  timer: string;
  generation?: string;
  mode?: "2-pad" | "4-pad" | "";
  cable: string;
  platform: string;
  /** Times the tester read off the timer's display, in order. */
  displayed: string[];
  /** What the decoder made of it while recording. */
  decoded: { timeMs: number; at: number }[];
}

export interface PacketLogEntry {
  /** Milliseconds since the log started. */
  t: number;
  dir: "in" | "out";
  /** Hex of the raw bytes. */
  hex: string;
  /** The decrypted inner message for QiYi, when it decoded. */
  inner?: string;
}

export const hex = (bytes: ArrayLike<number>) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export function fromHex(text: string): Uint8Array {
  const clean = text.replace(/[^0-9a-f]/gi, "");
  const out = new Uint8Array(clean.length >> 1);
  for (let i = 0; i < out.length; i++)
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** Device names and MAC addresses in a log or sidecar become placeholders. */
export function scrub(text: string): string {
  return text
    .replace(/\b([0-9A-F]{2}:){5}[0-9A-F]{2}\b/gi, "00:00:00:00:00:00")
    .replace(/\b(QY-(?:Timer|Adapter)[^"\s]*-)[0-9A-F]{4}\b/gi, "$10000")
    .replace(/\b(GAN[^"\s]*?)[-_ ]?[0-9A-F]{4,}\b/g, "$1");
}

export function encodeWav(
  samples: ArrayLike<number>,
  sampleRate: number,
): Uint8Array {
  const data = samples.length * 2;
  const out = new Uint8Array(44 + data);
  const view = new DataView(out.buffer);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i);
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + data, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, data, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return out;
}

/** Reads a mono or stereo 16-bit PCM WAV (the first channel). */
export function decodeWav(bytes: Uint8Array): {
  samples: Float32Array;
  sampleRate: number;
} {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) =>
    String.fromCharCode(...bytes.subarray(at, at + 4));
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("Not a WAV file");
  let at = 12;
  let rate = 0;
  let channels = 1;
  let bits = 16;
  while (at + 8 <= bytes.length) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    if (id === "fmt ") {
      channels = view.getUint16(at + 10, true);
      rate = view.getUint32(at + 12, true);
      bits = view.getUint16(at + 22, true);
    } else if (id === "data") {
      if (bits !== 16) throw new Error("Only 16-bit WAV");
      const frames = Math.floor(size / (2 * channels));
      const samples = new Float32Array(frames);
      for (let i = 0; i < frames; i++)
        samples[i] = view.getInt16(at + 8 + i * 2 * channels, true) / 32768;
      return { samples, sampleRate: rate };
    }
    at += 8 + size + (size & 1);
  }
  throw new Error("WAV has no data");
}
