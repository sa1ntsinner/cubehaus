/**
 * The slow turning trainer's metronome (DESIGN.md section 14c): a dry click, one per turn,
 * at a chosen number of turns per second. The ticks are placed on the audio clock a little
 * ahead (`ticksDue`), so a busy page neither drifts nor stutters; a timer only wakes the
 * scheduler. A new rate drops the ticks not yet heard and goes on one new interval after
 * the last one heard (`retime`), so there is no gap and no double tick. The click is noise
 * shaped into a short burst (`clickSamples`): no pitch, as every sound in the app
 * (section 16).
 */

/** Turns per second: the slowest and the fastest that can be chosen. */
export const MIN_RATE = 0.5;
export const MAX_RATE = 10;
/** The quick choices. */
export const QUICK_RATES = [2, 3, 4, 5] as const;
export const DEFAULT_RATE = 3;

const tenth = (value: number) => Math.round(value * 10) / 10;
const clamp = (value: number) => Math.min(MAX_RATE, Math.max(MIN_RATE, value));

/** A typed rate (a point or a comma), to a tenth and in range; null if it is not a number. */
export function parseRate(text: string): number | null {
  const cleaned = text.trim().replace(",", ".");
  if (!/^\d*\.?\d+$|^\d+\.$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? clamp(tenth(value)) : null;
}

/** A stored rate: a number of tenths within range, as `formatRate` writes it. */
export function isRate(value: string): value is string {
  const rate = Number(value);
  return (
    /^\d+(\.\d)?$/.test(value) &&
    rate >= MIN_RATE &&
    rate <= MAX_RATE &&
    formatRate(rate) === value
  );
}

/** Half a turn per second faster or slower, onto the half grid from a value between. */
export function stepRate(rate: number, direction: 1 | -1): number {
  const halves = rate * 2;
  const next =
    direction > 0
      ? Math.floor(halves + 1e-9) / 2 + 0.5
      : Math.ceil(halves - 1e-9) / 2 - 0.5;
  return clamp(next);
}

/** With a point, no trailing zero: `3`, `3.5`. */
export function formatRate(rate: number): string {
  return String(tenth(rate));
}

/**
 * The ticks to place now: from the next one not yet placed up to `ahead` seconds past
 * `now`, each `interval` after the one before. A tick more than `late` seconds past (the
 * page stalled) is skipped, not played in a burst; the beat keeps its grid.
 */
export function ticksDue({
  next,
  now,
  ahead,
  interval,
  late = 0.05,
}: {
  next: number;
  now: number;
  ahead: number;
  interval: number;
  late?: number;
}): { times: number[]; next: number } {
  let at = next;
  if (at < now - late) at += Math.ceil((now - late - at) / interval) * interval;
  const times: number[] = [];
  // Counted from where it starts, not added up, so a long run does not drift.
  const start = at;
  for (let k = 0; start + k * interval < now + ahead; k++)
    times.push(start + k * interval);
  return { times, next: start + times.length * interval };
}

/**
 * A new interval while running: ticks placed for later than `guard` past `now` are
 * dropped, and the next one comes an interval after the last one kept, or now if that is
 * already past.
 */
export function retime({
  scheduled,
  now,
  interval,
  guard,
}: {
  scheduled: readonly number[];
  now: number;
  interval: number;
  guard: number;
}): { keep: number[]; drop: number[]; next: number } {
  const keep = scheduled.filter((time) => time < now + guard);
  const drop = scheduled.filter((time) => time >= now + guard);
  const last = keep.at(-1);
  return {
    keep,
    drop,
    next: last === undefined ? now : Math.max(now, last + interval),
  };
}

/**
 * The click: noise through a broad band-pass round 3 kHz under a 0.3 ms rise and a fall of
 * a few milliseconds, 30 ms in all. The noise is fixed, so every click is the same.
 */
export function clickSamples(sampleRate: number): Float32Array<ArrayBuffer> {
  const length = Math.round(sampleRate * 0.03);
  const out = new Float32Array(length);
  // A biquad band-pass (constant peak gain), centre 3 kHz, Q 0.7: wide, so no tone.
  const w = (2 * Math.PI * 3000) / sampleRate;
  const alpha = Math.sin(w) / (2 * 0.7);
  const a0 = 1 + alpha;
  const b0 = alpha / a0;
  const b2 = -alpha / a0;
  const a1 = (-2 * Math.cos(w)) / a0;
  const a2 = (1 - alpha) / a0;
  let seed = 0x2545f491;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  let peak = 0;
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const x = (seed / 2 ** 32) * 2 - 1;
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    const t = i / sampleRate;
    const envelope = Math.min(1, t / 0.0003) * Math.exp(-t / 0.0045);
    out[i] = y * envelope;
    peak = Math.max(peak, Math.abs(out[i] as number));
  }
  if (peak > 0)
    for (let i = 0; i < length; i++) out[i] = (out[i] as number) * (0.9 / peak);
  return out;
}

/** How often the scheduler wakes, and how far ahead it places ticks. */
const WAKE_MS = 25;
const AHEAD_S = 0.3;
/** A tick this close is already on its way to the speaker: kept on a change of rate. */
const GUARD_S = 0.02;
/** The first tick comes this long after the press, unless the start says otherwise. */
const LEAD_S = 0.06;
/** A count-in's clicks, against a run's: the same click, quieter. */
const SOFT_GAIN = 0.15;
const LOUD_GAIN = 0.5;
/** How long the audio may take to start before the beat runs without it. */
const RESUME_WAIT_MS = 800;

export type StopReason = "hidden" | "interrupted";

export type StartOptions = {
  /** A count-in: the same beat, quieter, before the run itself. */
  soft?: boolean;
  /**
   * Seconds from now to the first tick (0.06 by default). 0 when the audio is already
   * awake and the first tick is the press itself (slow turning's release).
   */
  lead?: number;
};

export type Metronome = {
  /** Starts at `rate`; call it in the press's handler, where the audio may be started. */
  start(rate: number, options?: StartOptions): void;
  /**
   * Wakes the audio ahead of a start, inside a press's handler (WebKit lets audio start
   * only there), so the start that follows can place its first tick at once.
   */
  prime(): void;
  /** Whether the audio is awake now. */
  awake(): boolean;
  setRate(rate: number): void;
  stop(): void;
  /** Ends it for good (the screen is gone). */
  close(): void;
  /** Whether a run has begun (after the audio started, or did not). */
  begun(): boolean;
  /** The run's clock, as heard: seconds. */
  heard(): number;
  /** Every tick placed in this run, in seconds on the run's clock. */
  ticks(): readonly number[];
  /** `audio` when the clicks sound, `silent` when the beat runs without them. */
  clock(): "audio" | "silent" | null;
};

type Pending = { time: number; source: AudioBufferSourceNode };

/**
 * The browser's metronome. The audio context is made at the first press (one made before
 * it starts suspended) and resumed at every start. The context going to `suspended` or
 * `interrupted` while it runs (a call, another app taking the audio) and the page going
 * to the background stop the run, so no silent beat goes on; `onStop` says so.
 */
export function createMetronome({
  muted,
  onStop,
}: {
  /** No sound at all (a test build): the beat runs on the audio clock all the same. */
  muted: boolean;
  onStop(reason: StopReason): void;
}): Metronome {
  let context: AudioContext | null = null;
  let output: GainNode | null = null;
  let softOutput: GainNode | null = null;
  let soft = false;
  let lead = LEAD_S;
  let click: AudioBuffer | null = null;
  let wanted = false;
  let mode: "audio" | "silent" | null = null;
  let rate = DEFAULT_RATE;
  let next = 0;
  let times: number[] = [];
  let pending: Pending[] = [];
  let timer: ReturnType<typeof setInterval> | undefined;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  let run = 0;

  const silentNow = () => performance.now() / 1000;
  const now = () =>
    mode === "audio" && context ? context.currentTime : silentNow();

  const heard = () => {
    if (mode !== "audio" || !context) return silentNow();
    const stamp = context.getOutputTimestamp?.();
    if (stamp?.contextTime && stamp.performanceTime)
      return (
        stamp.contextTime + (performance.now() - stamp.performanceTime) / 1000
      );
    return (
      context.currentTime - (context.outputLatency || context.baseLatency || 0)
    );
  };

  const play = (time: number) => {
    if (mode !== "audio" || !context || !click || !output) return;
    const source = context.createBufferSource();
    source.buffer = click;
    source.connect(soft && softOutput ? softOutput : output);
    source.start(time);
    const entry = { time, source };
    pending.push(entry);
    source.onended = () => {
      source.disconnect();
      pending = pending.filter((each) => each !== entry);
    };
  };

  const pump = () => {
    const due = ticksDue({
      next,
      now: now(),
      ahead: AHEAD_S,
      interval: 1 / rate,
    });
    for (const time of due.times) {
      times.push(time);
      play(time);
    }
    next = due.next;
  };

  const begin = (as: "audio" | "silent") => {
    mode = as;
    times = [];
    next = now() + lead;
    pump();
    timer = setInterval(pump, WAKE_MS);
  };

  /**
   * iOS: a metronome the person started is heard with the silent switch on (decided
   * 2026-12-07: a phone is on silent most of the day, and a mute beat reads as broken), so
   * a run plays as `playback`. Between runs the page is `ambient` again, as the inspection
   * calls are (calls.ts): quiet under the switch, mixed with the person's music.
   */
  const session = (kind: "playback" | "ambient") => {
    try {
      const found = (
        navigator as Navigator & { audioSession?: { type: string } }
      ).audioSession;
      if (found && found.type !== kind) found.type = kind;
    } catch {
      // No say over it here: the sound plays as the system decides.
    }
  };

  const halt = (keepSession = false) => {
    if (wanted && !keepSession) session("ambient");
    wanted = false;
    run++;
    clearInterval(timer);
    clearTimeout(waiting);
    timer = undefined;
    waiting = undefined;
    const at = context?.currentTime ?? 0;
    for (const { time, source } of pending)
      if (time > at) {
        source.onended = null;
        source.stop();
        source.disconnect();
      }
    pending = pending.filter(({ time }) => time <= at);
  };

  const onState = () => {
    if (!wanted || mode !== "audio" || !context) return;
    if (context.state !== "running") {
      halt();
      onStop("interrupted");
    }
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden" && wanted) {
      halt();
      onStop("hidden");
    }
  };
  document.addEventListener("visibilitychange", onVisibility);

  const audio = (): AudioContext | null => {
    if (context) return context;
    try {
      context = new AudioContext({ latencyHint: "interactive" });
      output = context.createGain();
      output.gain.value = muted ? 0 : LOUD_GAIN;
      output.connect(context.destination);
      softOutput = context.createGain();
      softOutput.gain.value = muted ? 0 : SOFT_GAIN;
      softOutput.connect(context.destination);
      const samples = clickSamples(context.sampleRate);
      click = context.createBuffer(1, samples.length, context.sampleRate);
      click.copyToChannel(samples, 0);
      context.addEventListener("statechange", onState);
    } catch {
      context = null;
    }
    return context;
  };

  return {
    start(next, options = {}) {
      // A run straight after its count-in keeps the playback session it already has.
      halt(true);
      wanted = true;
      session("playback");
      mode = null;
      rate = next;
      soft = options.soft === true;
      lead = options.lead ?? LEAD_S;
      const ours = run;
      const ctx = audio();
      if (!ctx) {
        begin("silent");
        return;
      }
      if (ctx.state === "running") {
        begin("audio");
        return;
      }
      // Asked for inside the press, as WebKit wants; the beat waits for it a moment.
      const resumed = ctx.resume();
      const settle = (ok: boolean) => {
        if (run !== ours || !wanted || mode !== null) return;
        clearTimeout(waiting);
        begin(ok && ctx.state === "running" ? "audio" : "silent");
      };
      resumed.then(
        () => settle(true),
        () => settle(false),
      );
      waiting = setTimeout(() => settle(false), RESUME_WAIT_MS);
    },
    prime() {
      const ctx = audio();
      if (!ctx || ctx.state === "running") return;
      // A sleep asked for after the last run must not undo this wake.
      if (!wanted) run++;
      void ctx.resume().catch(() => {});
    },
    awake: () => context?.state === "running",
    setRate(value) {
      rate = value;
      if (!wanted || mode === null) return;
      const at = now();
      const changed = retime({
        scheduled: times,
        now: at,
        interval: 1 / rate,
        guard: GUARD_S,
      });
      for (const { time, source } of pending)
        if (changed.drop.includes(time)) {
          source.onended = null;
          source.stop();
          source.disconnect();
        }
      pending = pending.filter(({ time }) => !changed.drop.includes(time));
      times = changed.keep;
      next = changed.next;
      pump();
    },
    stop() {
      halt();
      soft = false;
      // The context sleeps between runs (it costs power on a phone); the next start
      // wakes it inside its press.
      const ctx = context;
      const ours = run;
      setTimeout(() => {
        if (run === ours && !wanted && ctx?.state === "running")
          void ctx.suspend().catch(() => {});
      }, 200);
    },
    close() {
      halt();
      document.removeEventListener("visibilitychange", onVisibility);
      context?.removeEventListener("statechange", onState);
      void context?.close().catch(() => {});
      context = null;
    },
    begun: () => wanted && mode !== null,
    heard,
    ticks: () => times,
    clock: () => mode,
  };
}
