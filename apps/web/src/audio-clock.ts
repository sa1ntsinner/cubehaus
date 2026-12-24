/**
 * The audio clock against the page's own (`performance.now()`): which moment of an audio
 * context is heard at a given moment of the page. The slow turning trainer reads the beat
 * by it and the spoken inspection calls are placed by it.
 */

/** What of an `AudioContext` is read here. */
export type ClockedAudio = Pick<AudioContext, "currentTime"> &
  Partial<Pick<AudioContext, "outputLatency" | "baseLatency">> & {
    getOutputTimestamp?(): AudioTimestamp;
  };

/**
 * How far ahead of the page a stamp may be and still be believed: a browser may give the
 * moment its last buffer will play, which is at most some 4,096 frames away.
 */
const AHEAD_MS = 150;
/** A stamp this far ahead or less is on time: rounding, one frame. */
const NEAR_MS = 20;

/**
 * The context's time, in seconds, that is heard at `at` on the page's clock. The browser's
 * own stamp says it best: a frame, and when it left the speaker. That moment is past or
 * a buffer away, and one further in the future is not believed: WebKitGTK (GNOME Web) adds the
 * context's age to it, so after ten seconds of sound it is ten seconds off. Then, or
 * without a stamp, it is what the context plays now less the way to the speaker.
 */
export function heardAt(
  audio: ClockedAudio,
  at: number,
  now = performance.now(),
): number {
  const stamp = audio.getOutputTimestamp?.();
  const ahead = (stamp?.performanceTime ?? 0) - now;
  // Ahead by the context's own age is that fault, however young the context.
  const aged =
    ahead > NEAR_MS &&
    Math.abs(ahead - (stamp?.contextTime ?? 0) * 1000) <= NEAR_MS;
  if (stamp?.contextTime && stamp.performanceTime && ahead <= AHEAD_MS && !aged)
    return stamp.contextTime + (at - stamp.performanceTime) / 1000;
  const latency = audio.outputLatency || audio.baseLatency || 0;
  return audio.currentTime + (at - now) / 1000 - latency;
}
