import {
  encodeFrames,
  encodeGanPacket,
  encodeInner,
  encodeQiyiEvent,
  GanState,
  QIYI_EVENT,
  type QiyiData,
} from "@cubehaus/hardware";
import { expect, test, vi } from "vitest";
import { type BleDevice, runDriver } from "./bluetooth";
import { linkState, listenLink, startLink, stopLink } from "./link";

async function connect(name: string) {
  let receive!: (bytes: Uint8Array) => void;
  let drop!: () => void;
  let seq = 0;
  function qiyi(data: QiyiData) {
    for (const frame of encodeFrames(
      encodeInner({
        sendSeq: ++seq,
        ackSeq: 0,
        command: QIYI_EVENT,
        payload: encodeQiyiEvent([data]),
      }),
    ))
      receive(frame);
  }
  const gan = name.startsWith("GAN");
  const idle = () =>
    gan
      ? receive(encodeGanPacket({ state: GanState.Idle, timeMs: 0 }))
      : qiyi({ kind: "state", state: "idle", timeMs: 0 });
  const run = () =>
    gan
      ? receive(encodeGanPacket({ state: GanState.Running }))
      : qiyi({ kind: "state", state: "running", timeMs: 20 });
  const stop = (counter: number, timeMs: number) =>
    gan
      ? receive(encodeGanPacket({ state: GanState.Stopped, timeMs }))
      : qiyi({ kind: "record", counter, timeMs, inspectionMs: 0 });
  const device: BleDevice = {
    name,
    advert: null,
    async notify(_service, _characteristic, on) {
      receive = on;
      if (!gan) qiyi({ kind: "battery", percent: 80 });
    },
    async write() {},
    onDisconnect(handler) {
      drop = handler;
    },
    disconnect() {
      drop();
    },
  };
  await startLink("bluetooth", async (signal) => {
    await runDriver(device, signal);
    return { stop: () => device.disconnect() };
  });
  expect(linkState().status).toBe("connected");
  return { idle, run, stop, drop };
}

test.each(["GAN Timer", "QY-Timer-1234"])(
  "%s ignores old notifications and repeated stops across reconnects",
  async (name) => {
    const times: number[] = [];
    const unsubscribe = listenLink((event) => {
      if (event.type === "stopped") times.push(event.timeMs);
    });
    try {
      let current = await connect(name);
      for (let i = 1; i <= 20; i++) {
        const old = current;
        old.idle();
        old.run();
        old.drop();
        old.stop(1, 2345);
        expect(linkState().status).toBe("lost");
        current = await connect(name);
        // The display may still show the interrupted attempt after wake.
        current.stop(1, 2345);
        current.idle();
        current.run();
        old.stop(3, 2345);
        old.drop();
        expect(linkState().lastStop).toBeNull();
        expect(linkState().status).toBe("connected");
        current.stop(2, 7000 + i);
        current.stop(2, 7000 + i);
        expect(linkState().lastStop).toBe(7000 + i);
      }
      expect(times).toEqual(Array.from({ length: 20 }, (_, i) => 7001 + i));
    } finally {
      unsubscribe();
      stopLink();
    }
  },
);

test("a timer that drops between two solves comes back by itself", async () => {
  vi.useFakeTimers();
  let receive!: (bytes: Uint8Array) => void;
  let drop!: () => void;
  let near = false;
  const reopen = vi.fn(async () => {
    if (!near) throw new Error("Out of reach");
  });
  const disconnect = vi.fn();
  const device: BleDevice = {
    name: "GAN Timer",
    advert: null,
    async notify(_service, _characteristic, on) {
      receive = on;
    },
    async write() {},
    onDisconnect(handler) {
      drop = handler;
    },
    reopen,
    disconnect,
  };
  const times: number[] = [];
  const unsubscribe = listenLink((event) => {
    if (event.type === "stopped") times.push(event.timeMs);
  });
  try {
    await startLink("bluetooth", async (signal) => {
      await runDriver(device, signal);
      return { stop: disconnect };
    });
    const old = receive;
    drop();
    expect(linkState().status).toBe("returning");
    await vi.advanceTimersByTimeAsync(2000);
    near = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(linkState().status).toBe("connected");
    old(encodeGanPacket({ state: GanState.Stopped, timeMs: 1111 }));
    receive(encodeGanPacket({ state: GanState.Idle, timeMs: 0 }));
    receive(encodeGanPacket({ state: GanState.Running }));
    receive(encodeGanPacket({ state: GanState.Stopped, timeMs: 9870 }));
    expect(times).toEqual([9870]);
    near = false;
    drop();
    await vi.advanceTimersByTimeAsync(21_000);
    expect(linkState().status).toBe("lost");
    expect(disconnect).toHaveBeenCalled();
    const calls = reopen.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(reopen).toHaveBeenCalledTimes(calls);
  } finally {
    unsubscribe();
    stopLink();
    vi.useRealTimers();
  }
});
