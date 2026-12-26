import {
  decodeTurns,
  encodeTurns,
  type Rotation,
  type TurnStream,
} from "@cubehaus/core";
import { cubeState, isSolved } from "@cubehaus/cube";
import {
  clockRate,
  type GanGyro,
  type GanTime,
  ganOffsets,
} from "@cubehaus/hardware";
import type { KPattern } from "cubing/kpuzzle";
import { sleepTotal } from "../input/slept";
import { inPhoneApp } from "../phone-app";
import type { GanOptions } from "./gan-cube";
import { createGrip } from "./grip";

export type CubeReading =
  | { phase: "setup"; next?: string }
  | { phase: "ready" | "invalid" }
  /** `away`: the radio is gone and being called back, the solve goes on. */
  | { phase: "running"; away?: true }
  | {
      phase: "done";
      ms: number;
      turnStream?: string;
      timingQuality?: "cube-clock";
      moves: readonly string[];
      offsets: readonly number[];
    };

const faceTurn = /^[URFDLB]2?'?$/;
export function same(a: KPattern, b: KPattern) {
  return ["CORNERS", "EDGES"].every((key) => {
    const actual = a.patternData[key],
      target = b.patternData[key];
    return (
      actual &&
      target &&
      actual.pieces.length === target.pieces.length &&
      actual.pieces.every(
        (piece, i) =>
          piece === target.pieces[i] &&
          actual.orientation[i] === target.orientation[i],
      )
    );
  });
}

// A room has one fixed colour frame. Centre twists are immaterial on a 3×3.
export function cubeAttempt(initial: KPattern, scramble: string) {
  const solved = initial.kpuzzle.defaultPattern();
  if (
    !scramble
      .trim()
      .split(/\s+/)
      .every((token) => faceTurn.test(token))
  )
    throw new Error("Invalid 3x3 scramble");
  const target = solved.applyAlg(scramble);
  if (same(target, solved)) throw new Error("Empty scramble");
  let state = initial;
  let trace: string[] | undefined = same(initial, solved) ? [] : undefined;
  // Resolve the next turn from position so undoing a mistake restores guidance.
  const path: { pattern: KPattern; next: string }[] = [];
  let prefix = solved;
  for (const next of scramble.trim().split(/\s+/)) {
    path.push({ pattern: prefix, next });
    if (next.endsWith("2")) {
      for (const turn of [next.slice(0, 1), `${next.slice(0, 1)}'`])
        path.push({ pattern: prefix.applyMove(turn), next: turn });
    }
    prefix = prefix.applyMove(next);
  }
  function setup(): CubeReading {
    if (same(state, target)) return { phase: "ready" };
    const step = path.find(({ pattern }) => same(pattern, state));
    return step ? { phase: "setup", next: step.next } : { phase: "setup" };
  }
  let current: CubeReading = setup();
  const update = (reading: CubeReading) => {
    current = reading;
    return current;
  };
  let start: number | undefined;
  let previous = -Infinity;
  const moves: string[] = [];
  const offsets: number[] = [];
  return {
    read: () => current,
    position: () => trace?.join(" "),
    move(token: string, at: number, reported?: KPattern): CubeReading {
      if (current.phase === "done" || current.phase === "invalid")
        return current;
      if (
        !faceTurn.test(token) ||
        !Number.isFinite(at) ||
        at < previous ||
        moves.length >= 1000
      )
        return update({ phase: "invalid" });
      previous = at;
      state = state.applyMove(token);
      if (current.phase === "setup") {
        if (same(state, solved)) trace = [];
        else if (trace && trace.length < 120) trace.push(token);
        else trace = undefined;
      }
      if (reported && !same(state, reported))
        return update({ phase: "invalid" });
      if (current.phase === "setup") return update(setup());
      start ??= at;
      moves.push(token);
      offsets.push(Math.round(at - start));
      if (!same(state, solved)) return update({ phase: "running" });
      const ms = offsets.at(-1) ?? 0;
      current =
        ms > 0 ? { phase: "done", ms, moves, offsets } : { phase: "invalid" };
      return current;
    },
  };
}

export type Stream = EventTarget & {
  name(): string | undefined;
  tag?: TurnStream["device"];
  oriented?(): boolean;
  gyroListener?(listen: (sample: GanGyro & { hostMs: number }) => void): void;
  disconnect(): void;
  getPattern(): Promise<KPattern>;
  addAlgLeafListener(
    listener: (event: {
      latestAlgLeaf: { toString(): string };
      timeStamp: number;
      arrival?: number;
      recovered?: boolean;
      gan?: GanTime;
      pattern?: KPattern;
    }) => void,
  ): void;
  stopTrackingMoves?(): void;
};

export type TurnPacket = {
  move: string;
  at: number;
  host: number;
  /** How long the device had slept by then, which `host` does not know. */
  asleep?: number;
  clock?: GanTime;
  recovered: boolean;
};
type Consumer = {
  move(packet: TurnPacket, position: KPattern): void;
  rotate(move: string, at: number): void;
  lost(): void;
  aborted?(): void;
  /** The radio is gone and being called back; the turns missed may still come. */
  paused?(): void;
  resumed?(): void;
};
export type CubeFeed = Awaited<ReturnType<typeof trackCube>>;

// A single notification subscription follows the physical position even
// between attempts. Practice can hand this connection back to the timer.
export async function trackCube(device: Stream, signal: AbortSignal) {
  let closed = false;
  let consumer: Consumer | undefined;
  const grip = createGrip();
  const clock = clockRate();
  // The clock turns arrive by stands still while a locked phone sleeps.
  const slept = sleepTotal();
  const paused = () => !closed && consumer?.paused?.();
  const resumed = () => !closed && consumer?.resumed?.();
  function disconnect() {
    if (closed) return;
    closed = true;
    slept.stop();
    signal.removeEventListener("abort", abort);
    device.removeEventListener("disconnect", lost);
    device.removeEventListener("paused", paused);
    device.removeEventListener("resumed", resumed);
    try {
      device.stopTrackingMoves?.();
    } finally {
      device.disconnect();
    }
  }
  function lost() {
    if (closed) return;
    disconnect();
    consumer?.lost();
  }
  function abort() {
    disconnect();
    consumer?.aborted?.();
  }
  signal.addEventListener("abort", abort, { once: true });
  device.addEventListener("disconnect", lost);
  device.addEventListener("paused", paused);
  device.addEventListener("resumed", resumed);
  try {
    signal.throwIfAborted();
    let position = await device.getPattern();
    signal.throwIfAborted();
    if (closed) throw new Error("Disconnected");
    let previous = -Infinity;
    device.gyroListener?.(({ quaternion, hostMs }) => {
      if (closed) return;
      const move = grip.sample(quaternion);
      if (move) consumer?.rotate(move, hostMs);
    });
    device.addAlgLeafListener((event) => {
      if (closed) return;
      const move = event.latestAlgLeaf.toString().replace(/2'$/, "2"),
        asleep = slept.read(),
        // A cube's own clock went on.
        at = event.timeStamp + (event.gan ? 0 : asleep);
      const host = event.arrival ?? event.gan?.hostMs ?? event.timeStamp;
      if (
        !faceTurn.test(move) ||
        !Number.isFinite(at) ||
        !Number.isFinite(host) ||
        at < previous
      ) {
        lost();
        return;
      }
      previous = at;
      position = position.applyMove(move);
      if (event.pattern && !same(position, event.pattern)) {
        lost();
        return;
      }
      if (event.gan) clock.add(event.gan);
      consumer?.move(
        {
          move,
          at,
          host,
          asleep,
          ...(event.gan ? { clock: event.gan } : {}),
          recovered: event.recovered ?? event.gan?.hostMs === null,
        },
        position,
      );
    });
    return {
      tag:
        device.tag ??
        (device.name()?.startsWith("Gi")
          ? ("giiker" as const)
          : ("other" as const)),
      position: () => position,
      oriented: () => device.oriented?.() ?? false,
      rate: () => clock.rate,
      recentre: grip.recentre,
      disconnect,
      listen(next: Consumer) {
        consumer = next;
        if (closed) next.lost();
      },
    };
  } catch (error) {
    disconnect();
    throw error;
  }
}

/**
 * The turns of one attempt and the official time they give, the same on the main timer
 * and in the practice room. The time runs from the first turn to the last by the cube's
 * clock, at the rate that clock keeps beside the app's (`clockRate`); a cube without a
 * clock is timed by when its turns arrive. A first or last turn that came without its
 * own time is not guessed at: the app's clock decides, from when it learned of the first
 * to when it learned of the last, and the solve is marked `estimated`.
 */
export function recordTurns(
  device: TurnStream["device"],
  rate: () => number = () => 1,
) {
  const turns: TurnPacket[] = [],
    moves: string[] = [],
    rotations: Rotation[] = [];
  function timed() {
    const first = turns[0],
      last = turns.at(-1);
    if (!first || !last) return { ms: 0, offsets: [] };
    const clocks = turns.flatMap((turn) => turn.clock ?? []);
    const offsets = clocks.length
      ? ganOffsets(clocks, rate())
      : turns.map((turn) => Math.round(turn.at - first.at));
    const ms = offsets.at(-1) as number;
    if (!first.recovered && !last.recovered) return { ms, offsets };
    // Never less than the turns that did come with a time.
    const late = Math.max(
      0,
      Math.round(
        last.host + (last.asleep ?? 0) - first.host - (first.asleep ?? 0),
      ) - ms,
    );
    return {
      ms: ms + late,
      offsets: offsets.map((offset, i) =>
        i === turns.length - 1 || (i > 0 && first.recovered && !last.recovered)
          ? offset + late
          : offset,
      ),
      quality: "estimated" as const,
    };
  }
  return {
    add(turn: TurnPacket, move = turn.move) {
      if (turns.length >= 1000) return false;
      if (turns[0] && !!turn.clock !== !!turns[0].clock) return false;
      turns.push(turn);
      moves.push(move);
      return true;
    },
    rotate(move: string, at: number) {
      const [first] = turns;
      if (!first || rotations.length >= 1000) return;
      const ms = Math.round(at - first.host);
      if (ms >= (rotations.at(-1)?.ms ?? 0)) rotations.push({ move, ms });
    },
    timed,
    /** `whole` once the last turn solved the cube. */
    stream(whole: boolean) {
      if (!turns.length) return;
      const { ms, offsets, quality } = timed();
      return encodeTurns({
        device,
        clock: turns[0]?.clock ? "cube-clock" : "arrival",
        ...(whole
          ? quality
            ? { quality }
            : {}
          : { quality: "interrupted" as const }),
        recovered: turns.filter((turn) => turn.recovered).length,
        moves,
        offsets,
        rotations: rotations.filter((r) => r.ms <= ms),
      });
    },
  };
}

export async function attachCube(
  device: Stream,
  scramble: string,
  onReading: (value: CubeReading) => void,
  signal: AbortSignal,
) {
  const feed = await trackCube(device, signal);
  let trace = recordTurns(feed.tag, feed.rate);
  // Turns missed while the radio was gone. The end of a solve among them has no time.
  let missed = false;
  try {
    let run = cubeAttempt(feed.position(), scramble);
    feed.listen({
      lost: () => onReading({ phase: "invalid" }),
      paused() {
        missed = true;
        // Only a running solve is worth waiting for: elsewhere the loss is said at once.
        if (run.read().phase === "running") {
          onReading({ phase: "running", away: true });
          return;
        }
        feed.disconnect();
        onReading({ phase: "invalid" });
      },
      resumed() {
        if (run.read().phase === "running") onReading({ phase: "running" });
      },
      rotate: (move, at) => trace.rotate(move, at),
      move(turn, position) {
        const before = run.read().phase;
        if (!turn.recovered) missed = false;
        if (before === "ready" || before === "running") trace.add(turn);
        const next = run.move(turn.move, turn.at, position);
        if (
          next.phase === "invalid" ||
          (next.phase === "done" && before !== "done" && missed)
        ) {
          feed.disconnect();
          onReading({ phase: "invalid" });
          return;
        }
        if (next.phase === "done" && before !== "done") {
          const { ms, offsets, quality } = trace.timed();
          const turnStream = trace.stream(true);
          onReading({
            ...next,
            ms,
            offsets,
            ...(turnStream ? { turnStream } : {}),
            // A time the app's clock decided is never called the cube's.
            ...(turn.clock && !quality
              ? { timingQuality: "cube-clock" as const }
              : {}),
          });
        } else if (next.phase !== before || next.phase === "setup")
          onReading(next);
      },
    });
    onReading(run.read());
    return {
      feed,
      position: () => run.position(),
      refresh() {
        if (run.read().phase === "setup") onReading(run.read());
      },
      name: device.name() ?? "3×3",
      disconnect: feed.disconnect,
      reset(next: string) {
        trace = recordTurns(feed.tag, feed.rate);
        missed = false;
        run = cubeAttempt(feed.position(), next);
        onReading(run.read());
      },
    };
  } catch (error) {
    feed.disconnect();
    throw error;
  }
}

export async function openCube(
  signal: AbortSignal,
  gan?: GanOptions,
): Promise<Stream> {
  if (gan) {
    const [{ ganStream }, { webDevice }, { nativeBluetooth }] =
      await Promise.all([
        import("./gan-cube"),
        import("./bluetooth"),
        import("./native-bluetooth"),
      ]);
    signal.throwIfAborted();
    const device = await (inPhoneApp() ? nativeBluetooth : webDevice)(
      signal,
      "i4",
    );
    return ganStream(device, gan);
  }
  if (inPhoneApp()) {
    const [{ nativeGiiKer }, { BleClient }] = await Promise.all([
      import("./native-smart-cube"),
      import("@capacitor-community/bluetooth-le"),
    ]);
    return nativeGiiKer(signal, BleClient);
  }
  const { connectSmartPuzzle } = await import("cubing/bluetooth");
  signal.throwIfAborted();
  return connectSmartPuzzle();
}

export async function connectCube(
  scramble: string,
  onReading: (value: CubeReading) => void,
  signal: AbortSignal,
  gan?: GanOptions,
) {
  return attachCube(await openCube(signal, gan), scramble, onReading, signal);
}

/**
 * The turns of a solve for its analysis, or nothing where they are not the whole of it:
 * what was typed for the solve, or its scramble, is then all there is to speak of.
 */
export function traceFor({
  scramble,
  turnStream,
}: {
  scramble: string;
  turnStream?: string | undefined;
}): import("@cubehaus/coach").Trace | null {
  const stream = decodeTurns(turnStream);
  if (!stream || !turnStream || stream.moves.length < 2) return null;
  const ms = stream.offsets.at(-1);
  if (
    !ms ||
    stream.quality === "interrupted" ||
    !scramble
      .trim()
      .split(/\s+/)
      .every((move) => faceTurn.test(move)) ||
    !isSolved(cubeState(3, `${scramble} ${stream.moves.join(" ")}`))
  )
    return null;
  return {
    scramble,
    moves: stream.moves,
    offsets: stream.offsets,
    ms,
    turnStream,
    ...(stream.clock === "cube-clock" && !stream.quality
      ? { timingQuality: stream.clock }
      : {}),
  };
}
