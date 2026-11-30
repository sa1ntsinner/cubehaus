import { StackmatDecoder, StackmatTracker } from "@cubehaus/hardware";
import { emit, linkState, logSamples, update } from "./link";

/**
 * Samples from any audio source, in the order heard: decoded into packets, read as
 * timer states. `endAt` is the input clock (ms) at the last sample of the block.
 */
export function stackmatSink(sampleRate: number, signal: AbortSignal) {
  const decoder = new StackmatDecoder(sampleRate);
  const tracker = new StackmatTracker();
  let taken = 0;
  let reportedAt = -Infinity;
  const recent: number[] = [];
  return {
    push(samples: Float32Array, endAt: number) {
      if (signal.aborted) return;
      logSamples(samples, sampleRate);
      taken += samples.length;
      for (const packet of decoder.push(samples)) {
        recent.push(endAt);
        const at = endAt - ((taken - packet.sample) / sampleRate) * 1000;
        const { status } = linkState();
        if (status === "listening" || status === "lost")
          update({ status: "connected" });
        for (const event of tracker.packet(packet, at)) emit(event);
      }
      for (const event of tracker.tick(endAt)) emit(event);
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
