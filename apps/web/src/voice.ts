// The judge's spoken calls during inspection (DESIGN.md section 16): recorded clips,
// each handed to the audio output a little ahead, to start at exactly 8 and 12 seconds on
// the inspection's own clock (the input events' timestamps, as the timer reads them).
// The output, not a timer, places the word; a timer only decides when to hand it over.
// Nothing plays once inspection is over, cancelled, or the page is hidden.

export type VoiceLanguage = "en" | "ru";
export type VoiceClip = `${VoiceLanguage}-${8 | 12}`;

export interface VoiceSink {
  /**
   * Start `clip` so its first word is heard at `at` (milliseconds on the performance
   * clock), or at once if that has just passed. Returns what stops it, or null when it
   * cannot play (no gesture yet, the clip not loaded).
   */
  play(clip: VoiceClip, at: number): (() => void) | null;
}

export interface VoiceClock {
  now(): number;
  hidden(): boolean;
  /** Run `run` in `ms`; returns what cancels it. */
  later(run: () => void, ms: number): () => void;
}

/** How far ahead a clip is handed over: more than a frame or a busy main thread, less than a cancel. */
export const VOICE_LEAD_MS = 400;
/** A word later than this is skipped: a judge's call at 8.4 s says something false. */
export const VOICE_LATE_MS = 150;

export function createVoiceCalls(sink: VoiceSink, clock: VoiceClock) {
  let pending: (() => void)[] = [];
  let playing: (() => void)[] = [];

  const stop = () => {
    for (const cancel of pending) cancel();
    pending = [];
    for (const silence of playing) {
      try {
        silence();
      } catch {
        /* A clip that has already ended. */
      }
    }
    playing = [];
  };

  return {
    /** Inspection began at `startedAt`: arrange the two calls in `language`. */
    start(startedAt: number, language: VoiceLanguage) {
      stop();
      for (const seconds of [8, 12] as const) {
        const due = startedAt + seconds * 1000;
        const cancel = clock.later(
          () => {
            pending = pending.filter((other) => other !== cancel);
            if (clock.hidden() || clock.now() > due + VOICE_LATE_MS) return;
            try {
              const silence = sink.play(`${language}-${seconds}`, due);
              if (silence) playing.push(silence);
            } catch {
              /* A call that cannot play is skipped. */
            }
          },
          Math.max(0, due - VOICE_LEAD_MS - clock.now()),
        );
        pending.push(cancel);
      }
    },
    /** The solve started, inspection was cancelled, or the page was hidden: silence at once. */
    stop,
  };
}

export function browserVoiceClock(): VoiceClock {
  return {
    now: () => performance.now(),
    hidden: () => document.hidden,
    later(run, ms) {
      const id = window.setTimeout(run, ms);
      return () => window.clearTimeout(id);
    },
  };
}
