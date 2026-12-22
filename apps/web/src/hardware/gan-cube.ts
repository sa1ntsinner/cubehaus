// Gen4 over the same GATT interface as the timers. Protocol sources and
// MIT licence notice in packages/hardware/src/gan-cube.ts.
import {
  GAN_CUBE_NOTIFY,
  GAN_CUBE_SERVICE,
  GAN_CUBE_WRITE,
  type GanGyro,
  type GanInfo,
  type GanMove,
  GanMoves,
  type GanOrbit,
  type GanPosition,
  ganCipher,
  ganCommand,
  ganMac,
  hex,
  type PacketLogEntry,
  parseGanCube,
} from "@cubehaus/hardware";
import { KPattern, type KPuzzle } from "cubing/kpuzzle";
import { cube3x3x3 } from "cubing/puzzles";
import type { BleDevice } from "./bluetooth";
import type { Stream } from "./smart-cube";

type Details = GanInfo & { battery?: number; gyroSupported: boolean };
export type GanOptions = {
  requestMac: () => Promise<string>;
  onGyro?: (sample: GanGyro & { hostMs: number }) => void;
  onInfo?: (details: Details) => void;
  log?: GanCapture;
};

type Recording = {
  started: number;
  packets: PacketLogEntry[];
  recovered: number;
  details?: Details;
  source?: string;
};

// Keep debug traffic separate from practice files. No device ID, MAC, name
// suffix or decoded orientation samples. A new recording replaces the old one
// with its first packet: a connection that never got that far leaves it be.
export class GanCapture {
  private kept: Recording | undefined;
  private now: Recording | undefined;
  get size() {
    return this.kept?.packets.length ?? 0;
  }
  start() {
    this.now = { started: performance.now(), packets: [], recovered: 0 };
  }
  stop() {
    this.now = undefined;
  }
  address(source: "advert" | "saved" | "manual") {
    if (this.now) this.now.source = source;
  }
  info(details: Details) {
    if (!this.now) return;
    const { model, ...rest } = details;
    this.now.details = model === "GANi4" ? details : rest;
  }
  recovery() {
    if (this.now) this.now.recovered++;
  }
  record(dir: "in" | "out", bytes: Uint8Array, at: number) {
    if (!this.now) return;
    this.kept = this.now;
    this.now.packets.push({
      t: Math.round(at - this.now.started),
      dir,
      hex: hex(bytes),
    });
    if (this.size >= 20000) this.stop();
  }
  file() {
    const { source, details, recovered = 0, packets = [] } = this.kept ?? {};
    return JSON.stringify({
      format: "cubehaus-gan-gen4-v1",
      addressSource: source,
      details,
      recovered,
      packets,
    });
  }
}

// GAN uses Kociemba order. Remap both the slot and the cubie occupying it.
// cubing.js: URF UBR ULB UFL DFR DLF DBL DRB, UF UR UB UL DF DR DB DL FR FL BR BL.
function reorder(orbit: GanOrbit, order: number[]) {
  return {
    pieces: order.map((i) => order.indexOf(orbit.pieces[i] as number)),
    orientation: order.map((i) => orbit.orientation[i] as number),
  };
}
export function ganPattern(puzzle: KPuzzle, state: GanPosition) {
  return new KPattern(puzzle, {
    ...puzzle.defaultPattern().patternData,
    CORNERS: reorder(state.corners, [0, 3, 2, 1, 4, 5, 6, 7]),
    EDGES: reorder(state.edges, [1, 0, 3, 2, 5, 4, 7, 6, 8, 9, 11, 10]),
  });
}

function saved(key: string) {
  try {
    return key ? ganMac(localStorage.getItem(key) ?? "") : null;
  } catch {
    return null;
  }
}

/** How long a cube that dropped is called back before it counts as lost. */
const CALL_BACK_MS = 20_000;

export function ganStream(device: BleDevice, options: GanOptions): Stream {
  const events = new EventTarget();
  const key = device.id ? `cubehaus.gan.i4.${device.id}` : "";
  const queue = new GanMoves();
  let gyro: GanOptions["onGyro"];
  const early: (GanMove & { arrival: number })[] = [];
  let listen: Parameters<Stream["addAlgLeafListener"]>[0] | undefined;
  let details: Details = { gyroSupported: false };
  let closed = false;
  let position: KPattern | undefined;
  let serial: number | undefined;
  let checkpoint: { serial: number; pattern: KPattern } | undefined;
  let fail: (err: Error) => void = () => {};
  let handshake: ReturnType<typeof setTimeout> | undefined;
  let stalled: ReturnType<typeof setTimeout> | undefined;
  const log = options.log;
  /** Subscribes and asks for the position; set once the cube's address is known. */
  let begin: (() => Promise<void>) | undefined;
  let paused = false;
  let calling: ReturnType<typeof setTimeout> | undefined;
  function disconnect() {
    if (closed) return;
    closed = true;
    log?.stop();
    clearTimeout(handshake);
    clearTimeout(stalled);
    clearTimeout(calling);
    device.disconnect();
    fail(new Error("GAN disconnected"));
  }
  function lost() {
    if (closed) return;
    disconnect();
    events.dispatchEvent(new Event("disconnect"));
  }
  // The cube keeps its last turns, so a short gap in the radio loses none of them.
  function dropped() {
    if (closed) return;
    if (!position || !device.reopen || !begin) {
      lost();
      return;
    }
    clearTimeout(stalled);
    stalled = undefined;
    if (paused) return;
    paused = true;
    calling = setTimeout(lost, CALL_BACK_MS);
    events.dispatchEvent(new Event("paused"));
    void callBack();
  }
  const pause = (ms: number) =>
    new Promise<void>((resolve) => {
      const go = () => {
        clearTimeout(timer);
        events.removeEventListener("resumed", go);
        resolve();
      };
      const timer = setTimeout(go, ms);
      events.addEventListener("resumed", go);
    });
  async function callBack() {
    while (paused && !closed) {
      try {
        await device.reopen?.();
        queue.resume();
        await begin?.();
        // Its position says what was missed. If that does not come, start over.
        await pause(3000);
      } catch {
        await pause(500);
      }
    }
  }
  function deliver(turn: GanMove, arrival: number) {
    if (closed) return;
    if (turn.hostMs === null) log?.recovery();
    if (listen)
      listen({
        latestAlgLeaf: turn.move,
        timeStamp: turn.cubeMs,
        arrival,
        gan: turn,
      });
    else early.push({ ...turn, arrival });
  }
  function report(update: Partial<Details>) {
    details = { ...details, ...update };
    log?.info(details);
    options.onInfo?.(details);
  }

  async function start(resolve: (pattern: KPattern) => void) {
    const puzzle = await cube3x3x3.kpuzzle();
    if (closed) return;
    const remembered = saved(key);
    const source = device.ganMac ? "advert" : remembered ? "saved" : "manual";
    log?.address(source);
    const mac = ganMac(
      device.ganMac ?? remembered ?? (await options.requestMac()),
    );
    if (closed) return;
    if (!mac) throw new Error("Invalid GAN address");
    const address = mac;
    const cipher = ganCipher(address);
    handshake = setTimeout(() => {
      // Never trap the user behind a stale cached address.
      if (source === "saved") {
        try {
          localStorage.removeItem(key);
        } catch {
          /* Storage may be disabled. */
        }
      }
      lost();
    }, 8000);

    // History can be requested while initial writes are still in flight.
    let writes = Promise.resolve();
    function send(request: Parameters<typeof ganCommand>[0]) {
      writes = writes
        .then(async () => {
          if (closed) return;
          const bytes = cipher.encrypt(ganCommand(request));
          log?.record("out", bytes, performance.now());
          await device.write(GAN_CUBE_SERVICE, GAN_CUBE_WRITE, bytes);
        })
        .catch(dropped);
    }
    let requested = -Infinity;
    function receive(bytes: Uint8Array) {
      if (closed) return;
      const hostMs = performance.now();
      log?.record("in", bytes, hostMs);
      if (bytes.length !== 20) return;
      const packet = parseGanCube(cipher.decrypt(bytes));
      if (!packet) return;
      switch (packet.kind) {
        case "disconnect":
          lost();
          return;
        case "info": {
          const { kind: _, ...info } = packet;
          report(info);
          return;
        }
        case "battery":
          report({ battery: packet.percent });
          return;
        case "gyro":
          if (!details.gyroSupported) report({ gyroSupported: true });
          gyro?.({ ...packet, hostMs });
          options.onGyro?.({ ...packet, hostMs });
          return;
      }
      // Compare only like serials. A periodic snapshot can lag live turns
      // or arrive before the history needed to replay its last turn.
      if (packet.kind === "state") {
        const pattern = ganPattern(puzzle, packet);
        if (position && serial !== undefined) {
          const same = pattern.isIdentical(position);
          if (packet.serial === serial && !same)
            throw new Error("GAN position mismatch");
          // Some firmware reports 0 on the unchanged position at 255.
          if (serial === 255 && packet.serial === 0 && same) return;
          const distance = (packet.serial - serial) & 255;
          if (distance > 0 && distance <= 16)
            checkpoint = { serial: packet.serial, pattern };
        } else {
          position = pattern;
          serial = packet.serial;
          clearTimeout(handshake);
          if (key) {
            try {
              localStorage.setItem(key, address);
            } catch {
              /* Pairing also works without storage. */
            }
          }
          resolve(pattern);
        }
      }
      const result = queue.receive(packet, hostMs);
      if (result.requests.length) {
        stalled ??= setTimeout(lost, 4000);
        if (hostMs - requested >= 300) {
          requested = hostMs;
          for (const request of result.requests) send(request);
        }
      } else {
        clearTimeout(stalled);
        stalled = undefined;
        requested = -Infinity;
      }
      const back = paused && packet.kind !== "moves" && !result.requests.length;
      for (const turn of result.moves) {
        position = position?.applyMove(turn.move);
        serial = turn.serial;
        if (checkpoint?.serial === serial) {
          if (!position?.isIdentical(checkpoint.pattern))
            throw new Error("GAN history mismatch");
          checkpoint = undefined;
        }
        deliver(turn, hostMs);
      }
      if (back && !closed) {
        paused = false;
        clearTimeout(calling);
        events.dispatchEvent(new Event("resumed"));
      }
    }
    const open = async () => {
      await device.notify(GAN_CUBE_SERVICE, GAN_CUBE_NOTIFY, (bytes) => {
        try {
          receive(bytes);
        } catch {
          lost();
        }
      });
      send("state");
    };
    begin = open;
    await open();
    send("hardware");
    send("battery");
  }

  device.onDisconnect(dropped);
  return Object.assign(events, {
    tag: "gan-i4" as const,
    oriented: () => details.gyroSupported,
    gyroListener(fn: GanOptions["onGyro"]) {
      gyro = fn;
    },
    name: () => device.name,
    disconnect,
    getPattern() {
      return new Promise<KPattern>((resolve, reject) => {
        fail = reject;
        if (closed) {
          reject(new Error("GAN disconnected"));
          return;
        }
        void start(resolve).catch((error) => {
          reject(error);
          disconnect();
        });
      });
    },
    addAlgLeafListener(listener: Parameters<Stream["addAlgLeafListener"]>[0]) {
      listen = listener;
      for (const turn of early.splice(0))
        listener({
          latestAlgLeaf: turn.move,
          timeStamp: turn.cubeMs,
          arrival: turn.arrival,
          gan: turn,
        });
    },
  });
}
