import type { EventId, Solve, TurnStream } from "@cubehaus/core";
import {
  type FaceLetter,
  HOLDINGS,
  holdingFaces,
} from "@cubehaus/cube/holding";
import type { TimerState } from "@cubehaus/timer";
import type { KPattern } from "cubing/kpuzzle";

import type { GanOptions } from "../hardware/gan-cube";
import {
  type CubeFeed,
  openCube,
  recordTurns,
  same,
  type TurnPacket,
  trackCube,
} from "../hardware/smart-cube";
import type { TimerController } from "../useTimer";
import { type CubePath, keyOf, pathFor } from "./cube-path";

type Context = {
  timer: TimerController;
  event: EventId;
  scramble: string | null;
  inspection: boolean;
  enabled: boolean;
};
/** What an exercise is told of the cube while it has it. */
export type Borrower = {
  move(turn: TurnPacket, position: KPattern): void;
  /** Another cube, or none; the radio gone for a moment (`away`), or back. */
  changed(feed: CubeFeed | null, away: boolean): void;
};
export type CubeStatus = {
  phase:
    | "off"
    | "connecting"
    | "inactive"
    | "setup"
    /** Scrambled, with inspection still to be started by the person. */
    | "matched"
    | "armed"
    | "running"
    /** The radio is gone in a solve: the person stops the clock. */
    | "interrupted"
    | "done"
    | "invalid";
  device?: TurnStream["device"];
  next?: string;
  correction?: readonly string[];
  /** The solve just timed lost its first or last turn: its time is the app's own. */
  estimated?: true;
};
const inverse = (move: string) =>
  move.endsWith("2") ? move : move.endsWith("'") ? move.charAt(0) : `${move}'`;
export function createCubeInput() {
  let feed: CubeFeed | undefined, context: Context | undefined;
  let connection: AbortController | undefined;
  let path: CubePath | null = null;
  let exact = false;
  let frame = holdingFaces("UF");
  let armed: TurnPacket | undefined;
  let trace: ReturnType<typeof recordTurns> | undefined;
  let completed: string | undefined;
  let status: CubeStatus = { phase: "off" };
  let inspecting = false;
  /** The cube has been on the way to the scramble, so its wrong turns can be named. */
  let met = false;
  /** Turns came late after a lost connection: when the solve ended is not known. */
  let missed = false;
  let estimated: true | undefined;
  let correction: string[] = [];
  const listeners = new Set<() => void>();
  /** An exercise that reads the cube meanwhile (trainers/cube-task.ts); the timer waits. */
  let borrower: Borrower | null = null;
  /** Those under it: a screen seen beneath the swipe that may or may not leave it. */
  const under: Borrower[] = [];
  /** A turn of the cube by the letter it has on the screen, however the cube is held. */
  const shown = (move: string) =>
    frame[move.charAt(0) as FaceLetter] + move.slice(1);
  function publish(phase: CubeStatus["phase"], next?: string) {
    status = {
      phase,
      ...(feed ? { device: feed.tag } : {}),
      ...(next ? { next: shown(next) } : {}),
      ...(correction.length ? { correction: correction.map(shown) } : {}),
      ...(estimated ? { estimated } : {}),
    };
    for (const listener of listeners) listener();
  }
  const tell = (away = false) => borrower?.changed(feed ?? null, away);
  function cancel() {
    const timer = context?.timer;
    if (inspecting && timer?.state.phase === "inspecting")
      timer.dispatch({ type: "cancel", at: 0 }, "smart-cube");
    inspecting = false;
  }
  function disconnect(invalid = false) {
    const old = feed;
    feed = undefined;
    old?.disconnect();
    connection?.abort();
    connection = undefined;
    cancel();
    armed = undefined;
    path = null;
    correction = [];
    tell();
    // The clock runs on, whoever started it, and the turns so far are kept with it.
    if (context?.timer.runningInput && (trace || completed)) {
      publish(completed ? "done" : "interrupted");
      return;
    }
    trace = undefined;
    publish(invalid ? "invalid" : "off");
  }
  function guide(position: KPattern, turn?: TurnPacket) {
    if (!context || !path) return;
    const step = path.get(keyOf(position));
    if (!step) {
      if (turn && met) {
        if (correction[0] === turn.move) correction.shift();
        else correction.unshift(inverse(turn.move));
      }
      publish("setup");
      return;
    }
    correction = [];
    met = true;
    frame = step.frame;
    if (step.next !== null) {
      publish("setup", step.next);
      return;
    }
    const { timer, inspection } = context;
    // Inspection needs an actual event timestamp. A reset on the target
    // (for example Escape during inspection) must not waive it.
    if (inspection && !turn && timer.state.inspectionStartedAt === null) {
      publish("matched");
      return;
    }
    armed = turn;
    publish("armed");
    if (
      inspection &&
      turn &&
      timer.state.holdStartedAt === null &&
      (timer.state.phase === "idle" || timer.state.phase === "stopped")
    ) {
      inspecting = true;
      timer.dispatch({ type: "activate", at: turn.host }, "smart-cube");
    }
  }
  function reset() {
    path = null;
    trace = undefined;
    armed = undefined;
    correction = [];
    met = false;
    missed = false;
    estimated = undefined;
    frame = holdingFaces("UF");
    if (!feed) return;
    const scramble = context?.scramble?.trim().replaceAll("2'", "2");
    if (
      context?.enabled &&
      (context.event === "333" || context.event === "333oh") &&
      scramble &&
      scramble.length <= 500 &&
      scramble.split(/\s+/).every((t) => /^[URFDLB][2']?$/.test(t))
    ) {
      exact = feed.oriented();
      path = pathFor(
        feed.position().kpuzzle.defaultPattern(),
        scramble,
        exact ? ["UF"] : HOLDINGS,
      );
    }
    if (path) guide(feed.position());
    else publish("inactive");
  }
  function move(turn: TurnPacket, position: KPattern) {
    if (!feed || !context || !path) return;
    const { timer } = context;
    if (status.phase === "done" && timer.runningInput) return;
    if (
      status.phase === "setup" ||
      status.phase === "matched" ||
      status.phase === "done"
    ) {
      if (!exact && feed.oriented()) {
        exact = true;
        path = pathFor(
          position.kpuzzle.defaultPattern(),
          context.scramble ?? "",
          ["UF"],
        );
      }
      guide(position, turn);
      return;
    }
    if (status.phase === "armed" && !timer.runningInput) {
      if (!exact && feed.oriented() && (frame.U !== "U" || frame.F !== "F")) {
        cancel();
        reset();
        return;
      }
      if (!context.enabled || timer.state.holdStartedAt !== null) {
        reset();
        return;
      }
      const inspectionMs =
        inspecting && armed?.clock && turn.clock
          ? Math.max(0, Math.floor(turn.at - armed.at))
          : undefined;
      timer.dispatch(
        {
          type: "deviceStart",
          at: turn.host,
          ...(inspectionMs !== undefined ? { inspectionMs } : {}),
        },
        "smart-cube",
      );
      if (!timer.runningInput) {
        reset();
        return;
      }
    }
    if (!trace) return;
    if (!turn.recovered) missed = false;
    if (!trace.add(turn, shown(turn.move))) {
      disconnect(true);
      return;
    }
    if (!same(position, position.kpuzzle.defaultPattern())) return;
    // The person can stop a separate timer later, even after the radio drops.
    const { ms, quality } = trace.timed();
    completed = trace.stream(true);
    trace = undefined;
    if (quality === "estimated" && timer.runningInput === "smart-cube")
      estimated = true;
    publish("done");
    // A solve that ended while the radio was gone ends when the person says so.
    if (timer.runningInput === "smart-cube" && !missed)
      timer.dispatch(
        { type: "deviceStop", at: turn.host, timeMs: ms },
        "smart-cube",
      );
  }
  function adopt(next: CubeFeed) {
    if (feed) disconnect();
    feed = next;
    reset();
    tell();
    next.listen({
      move(turn, position) {
        if (borrower) borrower.move(turn, position);
        else move(turn, position);
      },
      rotate: (m, at) => trace?.rotate(m, at),
      lost: () => disconnect(true),
      aborted: () => disconnect(),
      paused() {
        tell(true);
        missed = true;
        publish(trace ? "interrupted" : "connecting");
      },
      resumed() {
        tell();
        if (trace) publish("running");
        else if (status.phase === "connecting") reset();
      },
    });
  }
  return {
    adopt(next: CubeFeed) {
      if (connection) disconnect();
      adopt(next);
    },
    disconnect: () => disconnect(),
    recentre: () => feed?.recentre(),
    async connect(signal: AbortSignal, options?: GanOptions) {
      disconnect();
      signal.throwIfAborted();
      const pending = new AbortController();
      connection = pending;
      signal.addEventListener("abort", () => disconnect(), {
        once: true,
        signal: pending.signal,
      });
      publish("connecting");
      try {
        const device = await openCube(pending.signal, options);
        const next = await trackCube(device, pending.signal);
        pending.signal.throwIfAborted();
        adopt(next);
      } catch (error) {
        if (connection === pending) disconnect(true);
        throw error;
      }
    },
    read: () => status,
    /**
     * Lends the cube to an exercise until the returned function is called: its turns go
     * there and not to the timer, whose scramble is not on screen. The connection stays.
     */
    lend(to: Borrower): () => void {
      if (borrower) under.push(borrower);
      borrower = to;
      to.changed(feed ?? null, false);
      return () => {
        if (borrower !== to) {
          const at = under.indexOf(to);
          if (at >= 0) under.splice(at, 1);
          return;
        }
        to.changed(null, false);
        borrower = under.pop() ?? null;
        // It missed the turns made meanwhile, so it looks at the cube anew.
        if (borrower) {
          borrower.changed(null, false);
          borrower.changed(feed ?? null, false);
        } else reset();
      };
    },
    correction: () => status.correction ?? [],
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    detach(timer: TimerController) {
      if (context?.timer !== timer) return;
      context = undefined;
      inspecting = false;
      completed = undefined;
      reset();
    },
    configure(next: Context) {
      const previous = context;
      context = next;
      if (
        previous?.timer === next.timer &&
        previous.scramble === next.scramble &&
        previous.event === next.event &&
        previous.enabled === next.enabled &&
        previous.inspection === next.inspection
      )
        return;
      if (next.timer.runningInput && (trace || completed)) return;
      // A window over the timer does not end an inspection, for a cube as for a key.
      if (
        previous?.timer !== next.timer ||
        previous.scramble !== next.scramble ||
        previous.event !== next.event ||
        previous.inspection !== next.inspection
      )
        cancel();
      reset();
    },
    changed(next: TimerState, previous: TimerState) {
      if (next.phase === "idle") {
        completed = undefined;
        // The solve was dropped by the person, after its cube was.
        if (!feed && trace) {
          trace = undefined;
          publish("off");
        }
      }
      if (!feed || !path) return;
      if (next.phase === "running" && previous.phase !== "running") {
        inspecting = false;
        correction = [];
        // Turns from any other position would not be this scramble's solve.
        const start = path.get(keyOf(feed.position()));
        const ready = status.phase === "armed" || status.phase === "matched";
        if (!ready && start?.next !== null) return;
        trace = recordTurns(feed.tag, feed.rate);
        publish("running");
      } else if (
        next.inspectionStartedAt !== null &&
        previous.inspectionStartedAt === null &&
        status.phase === "matched"
      ) {
        publish("armed");
      } else if (
        next.phase === "idle" &&
        (previous.phase === "running" || previous.inspectionStartedAt !== null)
      ) {
        inspecting = false;
        reset();
      }
    },
    record(solve: Solve): Solve {
      const turnStream = completed ?? trace?.stream(false);
      completed = undefined;
      trace = undefined;
      if (!feed) publish("off");
      if (feed && path && status.phase !== "done") publish("done");
      return turnStream ? { ...solve, turnStream } : solve;
    },
  };
}
export const timerCube = createCubeInput();
