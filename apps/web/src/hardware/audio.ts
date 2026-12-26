// A separate chunk, never inlined as a data: URL, which the desktop CSP would refuse.

import { listenAsWell } from "../audio-session";
import { watchSleep } from "../input/slept";
import workletUrl from "./capture-worklet.js?worker&url";
import { emit, type Transport, update } from "./link";
import { stackmatSink } from "./stackmat";

/**
 * A Stackmat through the microphone input: no echo cancellation, noise suppression or
 * gain control, as those reshape the signal (research H, A3). The samples go to the page
 * untouched and are decoded there.
 */
export const AUDIO_CONSTRAINTS = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: 1,
} as const;

/** No sample in this many looks, this far apart: the sound has stopped coming. */
const MISSED = 4;
const WATCH_MS = 300;

export async function openStackmat(
  signal: AbortSignal,
  deviceId?: string,
): Promise<Transport> {
  if (!navigator.mediaDevices?.getUserMedia) {
    const error = new Error("No microphone access here");
    error.name = "NotSupportedError";
    throw error;
  }
  const requested = deviceId
    ? { ...AUDIO_CONSTRAINTS, deviceId: { exact: deviceId } }
    : AUDIO_CONSTRAINTS;
  // Said before the microphone is asked for: a page that only plays cannot listen.
  const quiet = listenAsWell();
  const context = new AudioContext({ latencyHint: "interactive" });
  let stream: MediaStream | undefined;
  // Resume in the click handler that opens the microphone permission prompt.
  const resumed = context.resume();
  void resumed.catch(() => {});
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: requested });
    signal.throwIfAborted();
    const track = stream.getAudioTracks()[0];
    const sourceRate = track?.getSettings().sampleRate;
    await context.audioWorklet.addModule(workletUrl);
    await resumed;
    signal.throwIfAborted();
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, "cubehaus-capture", {
      numberOfInputs: 1,
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: "explicit",
    });
    const sink = stackmatSink(context.sampleRate, signal);
    let missed = 0;
    node.port.onmessage = ({
      data,
    }: MessageEvent<{ samples: Float32Array }>) => {
      missed = 0;
      sink.push(data.samples, performance.now());
    };
    // A call or Siri takes the microphone while the page stays in sight: no sample comes,
    // so nothing else would say so. Counted in turns of the page, not by its clock: after a
    // stall the samples that waited come before the next one.
    const watch = setInterval(() => {
      if (document.hidden || ++missed !== MISSED) return;
      sink.lost(performance.now());
      wake();
    }, WATCH_MS);
    source.connect(node);
    // iOS suspends or interrupts the context in the background, and Firefox can leave
    // it suspended: wake it when the page is shown again.
    const wake = () => {
      if (document.visibilityState === "visible" && context.state !== "running")
        void context.resume().catch(() => {});
    };
    document.addEventListener("visibilitychange", wake);
    // Asleep, both clocks stood still, and what the mat did meanwhile was not heard.
    const awake = watchSleep(() => sink.lost(performance.now()));
    context.addEventListener("statechange", wake);
    track?.addEventListener("unmute", wake);
    track?.addEventListener("ended", () => {
      if (!signal.aborted) {
        emit({ type: "disconnected", at: performance.now() });
        update({ status: "lost" });
      }
    });
    update({
      device: track?.label || null,
      audio: {
        sampleRate: context.sampleRate,
        requested: AUDIO_CONSTRAINTS,
        actual: {
          ...trackSettings(stream),
          ...(sourceRate && { sampleRate: sourceRate }),
        },
      },
    });
    return {
      stop() {
        clearInterval(watch);
        awake();
        document.removeEventListener("visibilitychange", wake);
        context.removeEventListener("statechange", wake);
        track?.removeEventListener("unmute", wake);
        node.port.onmessage = null;
        node.port.close();
        source.disconnect();
        node.disconnect();
        // Stopping every track is what lets go of the microphone.
        for (const t of stream?.getTracks() ?? []) t.stop();
        void context.close().catch(() => {});
        quiet();
      },
    };
  } catch (error) {
    for (const t of stream?.getTracks() ?? []) t.stop();
    void context.close().catch(() => {});
    quiet();
    throw await withoutInput(error);
  }
}

/**
 * Some browsers refuse capture with NotSupportedError when there is simply no input to
 * capture from. With no audio input listed at all, say that instead of blaming the browser.
 */
async function withoutInput(error: unknown): Promise<unknown> {
  if (!(error instanceof Error) || error.name !== "NotSupportedError")
    return error;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    if (devices.some((device) => device.kind === "audioinput")) return error;
  } catch {
    return error;
  }
  const missing = new Error("No audio input");
  missing.name = "NotFoundError";
  return missing;
}

/** The track's settings as the browser applied them, for the capture sidecar. */
export function trackSettings(stream: MediaStream): Record<string, unknown> {
  const settings = stream.getAudioTracks()[0]?.getSettings() ?? {};
  return { ...settings, deviceId: undefined, groupId: undefined };
}
