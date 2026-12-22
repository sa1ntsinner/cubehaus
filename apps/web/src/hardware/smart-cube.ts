import { fitGanClock, type GanTime } from "@cubehaus/hardware";
import type { KPattern } from "cubing/kpuzzle";
import { inPhoneApp } from "../phone-app";
import type { GanOptions } from "./gan-cube";

export type CubeReading =
  | { phase: "setup"; next?: string }
  | { phase: "ready" | "running" | "invalid" }
  | {
      phase: "done";
      ms: number;
      timingQuality?: "cube-clock";
      moves: readonly string[];
      offsets: readonly number[];
    };

const faceTurn = /^[URFDLB]2?'?$/;
function same(a: KPattern, b: KPattern) {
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
  const samples: GanTime[] = [];
  return {
    read: () => current,
    position: () => trace?.join(" "),
    move(
      token: string,
      at: number,
      reported?: KPattern,
      gan?: GanTime,
    ): CubeReading {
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
      if (gan) samples.push(gan);
      offsets.push(Math.round(at - start));
      if (!same(state, solved)) return update({ phase: "running" });
      const fitted =
        samples.length === moves.length ? fitGanClock(samples) : undefined;
      const ms = (fitted ?? offsets).at(-1) ?? 0;
      current =
        ms > 0
          ? {
              phase: "done",
              ms,
              moves,
              offsets: fitted ?? offsets,
              ...(fitted ? { timingQuality: "cube-clock" as const } : {}),
            }
          : { phase: "invalid" };
      return current;
    },
  };
}

export type Stream = EventTarget & {
  name(): string | undefined;
  disconnect(): void;
  getPattern(): Promise<KPattern>;
  addAlgLeafListener(
    listener: (event: {
      latestAlgLeaf: { toString(): string };
      timeStamp: number;
      gan?: GanTime;
      pattern?: KPattern;
    }) => void,
  ): void;
  stopTrackingMoves?(): void;
};

export async function attachCube(
  device: Stream,
  scramble: string,
  onReading: (value: CubeReading) => void,
  signal: AbortSignal,
) {
  let closed = false;
  const lost = () => {
    if (closed) return;
    disconnect();
    onReading({ phase: "invalid" });
  };
  function disconnect() {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", disconnect);
    device.removeEventListener("disconnect", lost);
    try {
      device.stopTrackingMoves?.();
    } finally {
      device.disconnect();
    }
  }
  signal.addEventListener("abort", disconnect, { once: true });
  device.addEventListener("disconnect", lost);
  try {
    signal.throwIfAborted();
    let position = await device.getPattern();
    signal.throwIfAborted();
    if (closed) throw new Error("Disconnected");
    let run = cubeAttempt(position, scramble);
    device.addAlgLeafListener((event) => {
      if (closed) return;
      const token = event.latestAlgLeaf.toString();
      const before = run.read().phase;
      const next = run.move(token, event.timeStamp, event.pattern, event.gan);
      if (next.phase === "invalid" || !faceTurn.test(token)) {
        lost();
        return;
      }
      position = event.pattern ?? position.applyMove(token);
      if (next.phase !== before || next.phase === "setup") onReading(next);
    });
    onReading(run.read());
    return {
      position: () => run.position(),
      refresh() {
        if (!closed && run.read().phase === "setup") onReading(run.read());
      },
      name: device.name() ?? "3×3",
      disconnect,
      reset(next: string) {
        if (closed) return;
        run = cubeAttempt(position, next);
        onReading(run.read());
      },
    };
  } catch (error) {
    disconnect();
    throw error;
  }
}

export async function connectCube(
  scramble: string,
  onReading: (value: CubeReading) => void,
  signal: AbortSignal,
  gan?: GanOptions,
) {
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
    return attachCube(ganStream(device, gan), scramble, onReading, signal);
  }
  if (inPhoneApp()) {
    const [{ nativeGiiKer }, { BleClient }] = await Promise.all([
      import("./native-smart-cube"),
      import("@capacitor-community/bluetooth-le"),
    ]);
    return attachCube(
      await nativeGiiKer(signal, BleClient),
      scramble,
      onReading,
      signal,
    );
  }
  const { connectSmartPuzzle } = await import("cubing/bluetooth");
  signal.throwIfAborted();
  return attachCube(await connectSmartPuzzle(), scramble, onReading, signal);
}
