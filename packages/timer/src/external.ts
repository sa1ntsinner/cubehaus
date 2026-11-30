/**
 * A timer outside the app (a Stackmat on the wire, a Bluetooth smart timer) reports what
 * it shows. Every driver turns its packets into these events; `at` is the input clock
 * (performance.now() in the app) when the event arrived.
 */
export type ExternalEvent =
  /** Hand contact, when the device reports it. */
  | { type: "hands"; left: boolean; right: boolean; at: number }
  /** Both hands held long enough: the light is green. */
  | { type: "ready"; at: number }
  /** The hands came off before the timer was ready. */
  | { type: "unready"; at: number }
  /** The timer started. `at` is the best estimate of the start on the input clock. */
  | { type: "running"; at: number }
  /**
   * The timer stopped and shows `timeMs`. `seq` is the device's own record number when
   * it has one (QiYi): the same record delivered twice carries the same number.
   */
  | { type: "stopped"; timeMs: number; at: number; seq?: number }
  /** The display went back to zero. */
  | { type: "reset"; at: number }
  /** The link went quiet or closed: nothing it said before this may end a solve. */
  | { type: "disconnected"; at: number };

type GuardPhase = "unarmed" | "armed" | "running" | "done";

export interface ExternalGuard {
  /** The event to act on, or null when it must be dropped. */
  accept(event: ExternalEvent): ExternalEvent | null;
  readonly phase: GuardPhase;
}

/**
 * One result per solve (research H, A4 rules 6–8). A stop counts only when this guard saw
 * the same solve start; nothing counts after a disconnect until the timer is reset (or
 * readied) in view; a record number already taken is never taken again; a stop that
 * repeats the last result without a start in between is dropped (memory recall, a
 * dropout, a resent packet).
 */
export function createExternalGuard(): ExternalGuard {
  let phase: GuardPhase = "unarmed";
  const seen = new Set<number>();
  return {
    get phase() {
      return phase;
    },
    accept(event) {
      switch (event.type) {
        case "disconnected":
          phase = "unarmed";
          return event;
        case "reset":
          phase = "armed";
          return event;
        case "ready":
          if (phase === "running") return null;
          phase = "armed";
          return event;
        case "hands":
        case "unready":
          return phase === "running" ? null : event;
        case "running":
          if (phase !== "armed") return null;
          phase = "running";
          return event;
        case "stopped": {
          if (event.seq !== undefined) {
            if (seen.has(event.seq)) return null;
            seen.add(event.seq);
          }
          if (phase !== "running") return null;
          phase = "done";
          return event;
        }
      }
    },
  };
}
