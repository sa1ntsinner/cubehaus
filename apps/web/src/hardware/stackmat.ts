import { StackmatDecoder, StackmatTracker } from "@cubehaus/hardware";
import type { ExternalEvent } from "@cubehaus/timer";
import { emit, linkState, logSamples, update } from "./link";

const GAP_MS = 1000;
/** A page that stalled has its samples again well within this. */
const CATCH_UP_MS = 300;

/**
 * Samples from any audio source, in the order heard: decoded into packets, read as
 * timer states. `endAt` is the input clock (ms) at the last sample of the block.
 *
 * How long the line was quiet is counted in samples: when the page stalls, they wait and
 * then all come at once, late by the page's clock, with nothing missing among them.
 */
export function stackmatSink(sampleRate: number, signal: AbortSignal) {
  const decoder = new StackmatDecoder(sampleRate);
  const tracker = new StackmatTracker();
  let taken = 0;
  let reportedAt = -Infinity;
  const recent: number[] = [];
  /** How far the page's clock is ahead of the sound's own when nothing is late. */
  let usual: number | null = null;
  /** The sound came late, from then on; what it says waits until it is known why. */
  let doubt: { since: number; events: ExternalEvent[] } | null = null;
  /** The tracker counts in the sound's own time; the timer hears the input clock's. */
  const say = (events: ExternalEvent[], endAt: number) => {
    const ahead = endAt - (taken / sampleRate) * 1000;
    const heard = events.map((event) => ({ ...event, at: event.at + ahead }));
    if (doubt) doubt.events.push(...heard);
    else for (const event of heard) emit(event);
  };
  /**
   * Late by a second or more: either the page stalled, and the rest comes at once and
   * catches up, or the sound itself stood still (the phone was locked) and a part of it
   * is missing for good. Then the solve on the mat may be another one: a lost signal.
   */
  const settle = (endAt: number) => {
    const ahead = endAt - (taken / sampleRate) * 1000;
    usual ??= ahead;
    const late = ahead - usual;
    // The two clocks drift apart a little over hours.
    if (late < GAP_MS) {
      usual += late < 0 ? late : late * 0.01;
      const held = doubt?.events ?? [];
      doubt = null;
      for (const event of held) emit(event);
      return;
    }
    doubt ??= { since: endAt, events: [] };
    if (endAt - doubt.since < CATCH_UP_MS) return;
    doubt = null;
    usual = ahead;
    for (const event of tracker.lost(endAt)) emit(event);
  };
  return {
    /** The sound itself stopped coming (a phone call took the microphone). */
    lost(at: number) {
      if (signal.aborted) return;
      doubt = null;
      usual = null;
      for (const event of tracker.lost(at)) emit(event);
      if (linkState().status === "listening") update({ status: "lost" });
    },
    push(samples: Float32Array, endAt: number) {
      if (signal.aborted) return;
      logSamples(samples, sampleRate);
      taken += samples.length;
      settle(endAt);
      for (const packet of decoder.push(samples)) {
        recent.push(endAt);
        const heard = (packet.sample / sampleRate) * 1000;
        const { status } = linkState();
        if (status === "listening" || status === "lost")
          update({ status: "connected" });
        say(tracker.packet(packet, heard), endAt);
      }
      say(tracker.tick((taken / sampleRate) * 1000), endAt);
      const { packets, failures, polarity } = decoder.health;
      // Health is shown at most a few times a second.
      while ((recent[0] ?? Infinity) < endAt - 1000) recent.shift();
      if (endAt - reportedAt >= 500) {
        reportedAt = endAt;
        update({
          health: {
            packets,
            failures,
            polarity,
            packetsPerSecond: recent.length,
          },
        });
      }
    },
  };
}
