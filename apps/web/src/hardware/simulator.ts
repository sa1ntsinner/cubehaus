import {
  encodeGanPacket,
  GanState,
  solveScript,
  synthesize,
} from "@cubehaus/hardware";
import { type BleDevice, runDriver } from "./bluetooth";
import type { Transport } from "./link";
import { stackmatSink } from "./stackmat";

/**
 * Test builds only (VITE_TEST_HOOKS): a timer that plays synthetic signals through the
 * same decoder and driver code a real one goes through. `window.cubehausTimerSim` lets a
 * test start a solve; the app opens it in place of the microphone or Bluetooth when the
 * page was opened with `?hardware=sim`.
 */
export interface TimerSimulator {
  /** A Stackmat solve showing `solveMs` at the stop, played in real time. */
  stackmatSolve(solveMs: number, gen?: 3 | 4): void;
  /** A GAN solve: hands on, ready, running, stopped with `solveMs`, reset later. */
  ganSolve(solveMs: number): void;
}

const RATE = 48_000;

export function simulatorWanted(): boolean {
  return (
    import.meta.env.VITE_TEST_HOOKS === "1" &&
    new URLSearchParams(location.search).get("hardware") === "sim"
  );
}

function idle(): Float32Array {
  return synthesize([{ at: 0.01, status: "I", timeMs: 0, gen: 4 }], 0.112, {
    sampleRate: RATE,
    amplitude: 0.3,
    noise: 0.003,
  });
}

export async function openStackmatSimulator(
  signal: AbortSignal,
): Promise<Transport> {
  const sink = stackmatSink(RATE, signal);
  const queue: Float32Array[] = [];
  let current = idle();
  let offset = 0;
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    let wanted = Math.round(((now - last) / 1000) * RATE);
    last = now;
    while (wanted > 0) {
      if (offset >= current.length) {
        current = queue.shift() ?? idle();
        offset = 0;
      }
      const take = Math.min(wanted, current.length - offset);
      const block = current.subarray(offset, offset + take);
      offset += take;
      wanted -= take;
      sink.push(block, now - (wanted / RATE) * 1000);
    }
  }, 20);
  expose({
    stackmatSolve(solveMs, gen = 4) {
      const script = solveScript({
        gen,
        solveMs,
        lead: 0.3,
        hold: 0.8,
        tail: 0.3,
      });
      queue.push(
        synthesize(script.packets, script.seconds, {
          sampleRate: RATE,
          amplitude: 0.3,
          noise: 0.003,
          inverted: true,
        }),
      );
    },
    ganSolve() {},
  });
  return { stop: () => clearInterval(timer) };
}

export async function openBluetoothSimulator(
  signal: AbortSignal,
): Promise<Transport> {
  let notify: ((value: Uint8Array) => void) | null = null;
  const device: BleDevice = {
    name: "GAN-sim",
    advert: null,
    async notify(_service, _characteristic, on) {
      notify = on;
    },
    async write() {},
    onDisconnect() {},
    disconnect() {
      notify = null;
    },
  };
  await runDriver(device, signal);
  const timers: ReturnType<typeof setTimeout>[] = [];
  const send = (delay: number, state: GanState, timeMs?: number) =>
    timers.push(
      setTimeout(
        () =>
          notify?.(
            encodeGanPacket(
              timeMs === undefined ? { state } : { state, timeMs },
            ),
          ),
        delay,
      ),
    );
  expose({
    stackmatSolve() {},
    ganSolve(solveMs) {
      send(0, GanState.HandsOn);
      send(450, GanState.GetSet);
      send(700, GanState.Running);
      send(700 + solveMs, GanState.Stopped, solveMs);
      send(900 + solveMs, GanState.Finished);
      send(1200 + solveMs, GanState.Idle);
    },
  });
  return {
    stop() {
      for (const t of timers) clearTimeout(t);
      device.disconnect();
    },
  };
}

function expose(sim: TimerSimulator) {
  (window as { cubehausTimerSim?: TimerSimulator }).cubehausTimerSim = sim;
}
