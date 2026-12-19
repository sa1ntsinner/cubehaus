// The judge's calls during inspection, at 8 and 12 seconds (A3b3, A3b4).
// "tick" is one short burst of noise for 8 and two for 12: no pitch, so it
// reads as a mechanical click, not a chime. "voice" says the official words
// in the interface language from recorded clips (src/voice/, voice.ts), placed
// on the audio clock to start at exactly 8 and 12 seconds. On a phone the call
// also vibrates. Nothing sounds before the person has touched or pressed
// something (browsers require it), and a failure to play is ignored: a call is
// never worth an error.

import { cancelVibration, vibrate } from "./phone-app";
import {
  browserVoiceClock,
  createVoiceCalls,
  type VoiceClip,
  type VoiceClock,
  type VoiceLanguage,
  type VoiceSink,
} from "./voice";
import en8 from "./voice/en-8.mp3?no-inline";
import en12 from "./voice/en-12.mp3?no-inline";
import ru8 from "./voice/ru-8.mp3?no-inline";
import ru12 from "./voice/ru-12.mp3?no-inline";

export type CallMode = "off" | "tick" | "voice";

export interface CallOutputs {
  // Play `count` bursts of noise, each `ms` long, `gapMs` apart.
  noise?(count: number, ms: number, gapMs: number): void;
  // The spoken clips: each started to be heard at a given instant.
  voice?: VoiceSink;
  // Fetch and decode a language's clips ahead, so the first call is ready.
  load?(language: VoiceLanguage): void;
  cancelVibration?(): void;
  vibrate?(pattern: number[]): void;
}

export function createCaller(
  settings: () => {
    mode: CallMode;
    language: VoiceLanguage;
    vibration?: boolean;
  },
  outputs: CallOutputs,
  clock: () => VoiceClock = browserVoiceClock,
) {
  const voice = outputs.voice && createVoiceCalls(outputs.voice, clock());
  return {
    /** The machine's call at 8 or 12 s: the click and the vibration (the voice is already placed). */
    call(seconds: 8 | 12) {
      const { mode, vibration } = settings();
      if (mode === "off") return;
      try {
        if (mode === "tick") outputs.noise?.(seconds === 8 ? 1 : 2, 18, 70);
        if (vibration !== false)
          outputs.vibrate?.(seconds === 8 ? [25] : [25, 70, 25]);
      } catch {
        /* A call that cannot play is skipped. */
      }
    },
    /** Inspection began at `startedAt` (the input's timestamp): place the spoken calls. */
    inspect(startedAt: number) {
      const { mode, language } = settings();
      voice?.stop();
      if (mode === "voice") voice?.start(startedAt, language);
    },
    /** The solve started, inspection was cancelled, the page was hidden: nothing more is said. */
    quiet() {
      outputs.cancelVibration?.();
      voice?.stop();
    },
    /** With the voice chosen, have its clips ready before the first inspection. */
    prepare() {
      const { mode, language } = settings();
      if (mode !== "voice") return;
      try {
        outputs.load?.(language);
      } catch {
        /* Loaded at the next chance. */
      }
    },
  };
}

const clipUrls: Record<VoiceClip, string> = {
  "en-8": en8,
  "en-12": en12,
  "ru-8": ru8,
  "ru-12": ru12,
};

/** Clips are decoded at this rate; the output resamples if its own differs. */
const DECODE_RATE = 48_000;

/**
 * Where the first word starts in a decoded clip. The files start on the word, but a
 * decoder may keep the encoder's priming silence (an MP3's first frames): it is
 * skipped, so the word lands on time whichever decoder read the file.
 */
export function wordOffset(samples: Float32Array, sampleRate: number): number {
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  const threshold = peak / 316; // −50 dB under the clip's peak, as the files are cut
  for (let i = 0; i < samples.length; i++)
    if (Math.abs(samples[i] ?? 0) >= threshold)
      return Math.max(0, i - sampleRate / 1000) / sampleRate; // keep 1 ms before it
  return 0;
}

interface Decoded {
  buffer: AudioBuffer;
  offset: number;
}

// The browser's outputs. The audio context is made on the first gesture
// (`unlock`), since a context made earlier starts suspended. The clips are decoded
// before that, on an offline context, which needs no gesture.
export function browserCallOutputs(): CallOutputs & { unlock(): void } {
  let unlocked = false;
  let context: AudioContext | undefined;
  let noiseBuffer: AudioBuffer | undefined;
  const clips = new Map<VoiceClip, Promise<Decoded | undefined>>();
  const ready = new Map<VoiceClip, Decoded>();

  const decode = (clip: VoiceClip) => {
    let loading = clips.get(clip);
    if (!loading) {
      loading = fetch(clipUrls[clip])
        .then((response) => {
          if (!response.ok) throw new Error(`${response.status}`);
          return response.arrayBuffer();
        })
        .then((bytes) =>
          new OfflineAudioContext(1, 1, DECODE_RATE).decodeAudioData(bytes),
        )
        .then((buffer) => {
          const decoded = {
            buffer,
            offset: wordOffset(buffer.getChannelData(0), buffer.sampleRate),
          };
          ready.set(clip, decoded);
          return decoded;
        })
        .catch(() => {
          // Offline before the clip was ever cached, say: try again next time.
          clips.delete(clip);
          return undefined;
        });
      clips.set(clip, loading);
    }
    return loading;
  };

  /** The context's time at which a sample is heard at `at` on the performance clock. */
  const contextTimeFor = (audio: AudioContext, at: number) => {
    const stamp = audio.getOutputTimestamp?.();
    if (stamp?.contextTime && stamp.performanceTime)
      return stamp.contextTime + (at - stamp.performanceTime) / 1000;
    const latency = audio.outputLatency || audio.baseLatency || 0;
    return audio.currentTime + (at - performance.now()) / 1000 - latency;
  };

  return {
    unlock() {
      unlocked = true;
      try {
        // iOS: an ambient sound, as Web Audio is there by default: it mixes with music
        // the person plays and keeps quiet when the silent switch is on.
        const session = (
          navigator as Navigator & { audioSession?: { type: string } }
        ).audioSession;
        if (session && session.type === "auto") session.type = "ambient";
        context ??= new AudioContext();
        if (context.state === "suspended")
          void context.resume().catch(() => {});
        if (!noiseBuffer) {
          noiseBuffer = context.createBuffer(
            1,
            context.sampleRate / 10,
            context.sampleRate,
          );
          const data = noiseBuffer.getChannelData(0);
          for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        }
      } catch {
        context = undefined;
      }
    },
    noise(count, ms, gapMs) {
      if (!context || !noiseBuffer || context.state !== "running") return;
      for (let i = 0; i < count; i++) {
        const at = context.currentTime + (i * (ms + gapMs)) / 1000;
        const source = context.createBufferSource();
        const gain = context.createGain();
        source.buffer = noiseBuffer;
        // A sharp attack and a fast fall: a click, not a hiss.
        gain.gain.setValueAtTime(0.35, at);
        gain.gain.exponentialRampToValueAtTime(0.001, at + ms / 1000);
        source.connect(gain).connect(context.destination);
        source.start(at);
        source.stop(at + ms / 1000);
      }
    },
    load(language) {
      void decode(`${language}-8`);
      void decode(`${language}-12`);
    },
    voice: {
      play(clip, at) {
        const audio = context;
        const decoded = ready.get(clip);
        if (!unlocked || !audio || audio.state !== "running" || !decoded) {
          if (!decoded) void decode(clip);
          return null;
        }
        const source = audio.createBufferSource();
        source.buffer = decoded.buffer;
        source.connect(audio.destination);
        // A moment already past starts the clip at once, from its first word.
        source.start(
          Math.max(audio.currentTime, contextTimeFor(audio, at)),
          decoded.offset,
        );
        return () => {
          source.stop();
          source.disconnect();
        };
      },
    },
    cancelVibration,
    vibrate(pattern) {
      if (unlocked) vibrate(pattern);
    },
  };
}
