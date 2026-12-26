import {
  createExternalGuard,
  type ExternalEvent,
  type ExternalGuard,
} from "@cubehaus/timer";
import type { Nearby } from "./nearby";

/**
 * The one connection to a timer outside the app. A transport (the microphone input for a
 * Stackmat, Bluetooth for a smart timer, or the test simulator) feeds it; the guard keeps
 * one result per solve; the timer screen and the connect sheet listen.
 */
export type HardwareKind = "stackmat" | "bluetooth";
export type LinkStatus =
  | "off"
  | "asking"
  | "listening"
  | "connected"
  | "lost"
  /** The Bluetooth timer chosen is being connected, or one that dropped called back. */
  | "returning"
  | "denied"
  | "unsupported"
  | "needsApp"
  /** The Bluetooth chooser closed with no timer picked (none found, or cancelled). */
  | "notChosen"
  /** The phone app looked, and heard no timer. */
  | "notFound"
  /** Bluetooth is switched off on this phone. */
  | "radioOff"
  /** No microphone input to listen on (none, or the chosen one is gone). */
  | "noInput"
  /** A microphone is there but cannot be opened (another app holds it, or it failed). */
  | "busy"
  | "failed";

export interface LinkHealth {
  packets: number;
  packetsPerSecond: number;
  failures: number;
  polarity: "normal" | "inverted" | "unknown";
}

export interface LinkState {
  kind: HardwareKind | null;
  status: LinkStatus;
  device: string | null;
  health: LinkHealth | null;
  audio: {
    sampleRate: number;
    requested: Record<string, unknown>;
    actual: Record<string, unknown>;
  } | null;
  /** The last result the timer reported, for the connect sheet's test. */
  lastStop: number | null;
  /** Several timers answered: the names to choose from, nearest first. */
  nearby: { list: readonly Nearby[]; choose: (id: string) => void } | null;
}

export interface Transport {
  stop(): void;
}

type Listener = (event: ExternalEvent) => void;

let state: LinkState = {
  kind: null,
  status: "off",
  device: null,
  health: null,
  audio: null,
  lastStop: null,
  nearby: null,
};
let transport: Transport | null = null;
let opening: AbortController | null = null;
let guard: ExternalGuard = createExternalGuard();
const watchers = new Set<() => void>();
const listeners = new Set<Listener>();
/** Raw input kept for the capture page while it records. */
let tap: ((samples: Float32Array, sampleRate: number) => void) | null = null;
let packetTap:
  | ((dir: "in" | "out", bytes: Uint8Array, inner?: string) => void)
  | null = null;

export function linkState(): LinkState {
  return state;
}

export function watchLink(watch: () => void): () => void {
  watchers.add(watch);
  return () => watchers.delete(watch);
}

export function update(next: Partial<LinkState>) {
  state = { ...state, ...next };
  for (const watch of watchers) watch();
}

/** Every event the guard lets through, for the timer. */
export function listenLink(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emit(event: ExternalEvent) {
  const kept = guard.accept(event);
  if (!kept) return;
  if (kept.type === "stopped") update({ lastStop: kept.timeMs });
  if (kept.type === "disconnected" && state.status === "connected")
    update({ status: "lost" });
  else if (kept.type !== "disconnected" && state.status === "lost")
    update({ status: "connected" });
  for (const listener of listeners) listener(kept);
}

export function setTap(
  next: ((samples: Float32Array, sampleRate: number) => void) | null,
) {
  tap = next;
}

export function setPacketTap(
  next: ((dir: "in" | "out", bytes: Uint8Array, inner?: string) => void) | null,
) {
  packetTap = next;
}

export function logPacket(
  dir: "in" | "out",
  bytes: Uint8Array,
  inner?: string,
) {
  packetTap?.(dir, bytes, inner);
}

export function logSamples(samples: Float32Array, sampleRate: number) {
  tap?.(samples, sampleRate);
}

export function startLink(
  kind: HardwareKind,
  open: (signal: AbortSignal) => Promise<Transport>,
): Promise<void> {
  stopLink();
  guard = createExternalGuard();
  const controller = new AbortController();
  opening = controller;
  update({
    kind,
    status: "asking",
    device: null,
    health: null,
    audio: null,
    lastStop: null,
    nearby: null,
  });
  return open(controller.signal).then(
    (opened) => {
      if (controller.signal.aborted) {
        opened.stop();
        return;
      }
      transport = opened;
      if (state.status === "asking") update({ status: "listening" });
    },
    (error: unknown) => {
      if (controller.signal.aborted) return;
      update({ status: failureStatus(kind, error), nearby: null });
    },
  );
}

/** The words of the phone app's own search that heard nothing. */
export const NOT_HEARD = "No device found";

/**
 * What a failed connection says. Chrome's Bluetooth chooser closed without a timer is a
 * NotFoundError, as is a computer with Bluetooth switched off ("adapter not available");
 * a microphone the person refused is NotAllowedError; one another app holds is
 * NotReadableError. A browser that cannot capture audio at all is NotSupportedError.
 */
export function failureStatus(kind: HardwareKind, error: unknown): LinkStatus {
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotSupportedError") return "unsupported";
  if (kind === "bluetooth" && /turned off/i.test(message)) return "radioOff";
  if (name === "NotFoundError" && kind === "bluetooth")
    return /adapter/i.test(message)
      ? "failed"
      : message === NOT_HEARD
        ? "notFound"
        : "notChosen";
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return "noInput";
  if (
    kind === "stackmat" &&
    (name === "NotReadableError" || name === "AbortError")
  )
    return "busy";
  return "failed";
}

export function stopLink() {
  opening?.abort();
  opening = null;
  transport?.stop();
  transport = null;
  if (state.status !== "off") {
    emit({ type: "disconnected", at: performance.now() });
    update({
      status: "off",
      device: null,
      health: null,
      audio: null,
      lastStop: null,
      nearby: null,
    });
  }
}
