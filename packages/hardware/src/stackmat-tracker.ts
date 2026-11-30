import type { ExternalEvent } from "@cubehaus/timer";
import type { StackmatPacket } from "./stackmat-packet";

/**
 * Reads a Stackmat's state from its time digits (research H, A4 rule 6): running when the
 * time grows, stopped when one non-zero time repeats, reset at zero. The status byte is
 * only a hint for hands and ready: some timers send `I` all the time.
 */
const STOP_REPEATS = 3;
const SILENCE_MS = 1000;

type Mode = "unknown" | "zero" | "running" | "stopped";

export class StackmatTracker {
  private mode: Mode = "unknown";
  private last: number | null = null;
  private lastAt = -Infinity;
  private repeats = 0;
  private ready = false;
  private hands = "";
  private silent = true;

  packet(packet: StackmatPacket, at: number): ExternalEvent[] {
    const events: ExternalEvent[] = this.silence(at);
    this.silent = false;
    this.lastAt = at;
    const { timeMs, status } = packet;
    const previous = this.last;
    this.last = timeMs;
    if (timeMs === 0) {
      if (this.mode !== "zero") {
        this.mode = "zero";
        this.ready = false;
        this.hands = "";
        events.push({ type: "reset", at });
      }
      this.hint(status, at, events);
      return events;
    }
    if (previous !== null && timeMs > previous) {
      this.repeats = 1;
      if (this.mode !== "running" && this.mode !== "unknown") {
        this.mode = "running";
        events.push({ type: "running", at: at - timeMs });
      } else if (this.mode === "unknown") this.mode = "running";
      return events;
    }
    if (previous !== null && timeMs === previous) {
      this.repeats++;
      if (this.mode === "running" && this.repeats >= STOP_REPEATS) {
        this.mode = "stopped";
        events.push({ type: "stopped", timeMs, at });
      }
      return events;
    }
    // A time that went backwards or appeared from nowhere (memory recall, a glitch).
    this.mode = "unknown";
    this.repeats = 1;
    return events;
  }

  /** Called on a clock tick: a line quiet for a second is a lost link. */
  tick(at: number): ExternalEvent[] {
    return this.silence(at);
  }

  private silence(at: number): ExternalEvent[] {
    if (this.silent || at - this.lastAt < SILENCE_MS) return [];
    this.silent = true;
    this.mode = "unknown";
    this.last = null;
    this.repeats = 0;
    return [{ type: "disconnected", at }];
  }

  private hint(status: string, at: number, events: ExternalEvent[]) {
    if (status === "A") {
      if (!this.ready) events.push({ type: "ready", at });
      this.ready = true;
      return;
    }
    if (this.ready && status !== " ") {
      this.ready = false;
      events.push({ type: "unready", at });
    }
    const hands =
      status === "C" ? "LR" : status === "L" || status === "R" ? status : "";
    if (hands !== this.hands) {
      this.hands = hands;
      events.push({
        type: "hands",
        left: hands.includes("L"),
        right: hands.includes("R"),
        at,
      });
    }
  }
}
