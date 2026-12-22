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

// Keep debug traffic separate from practice files. No device ID, MAC, name
// suffix or decoded orientation samples. A new recording replaces the old one.
export class GanCapture {
  private packets: PacketLogEntry[] = [];
  private started: number | undefined;
  private details: Details | undefined;
  private recovered = 0;
  private source: string | undefined;
  get size() {
    return this.packets.length;
  }
  start() {
    this.packets = [];
    this.started = performance.now();
    this.details = undefined;
    this.source = undefined;
    this.recovered = 0;
  }
  stop() {
    this.started = undefined;
  }
  address(source: "advert" | "saved" | "manual") {
    if (this.started !== undefined) this.source = source;
  }
  info(details: Details) {
    if (this.started === undefined) return;
    const { model, ...rest } = details;
    this.details = model === "GANi4" ? details : rest;
  }
  recovery() {
    if (this.started !== undefined) this.recovered++;
  }
  record(dir: "in" | "out", bytes: Uint8Array, at: number) {
    if (this.started === undefined) return;
    this.packets.push({
      t: Math.round(at - this.started),
      dir,
      hex: hex(bytes),
    });
    if (this.size >= 20000) this.stop();
  }
  file() {
    return JSON.stringify({
      format: "cubehaus-gan-gen4-v1",
      addressSource: this.source,
      details: this.details,
      recovered: this.recovered,
      packets: this.packets,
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

export function ganStream(device: BleDevice, options: GanOptions): Stream {
  const events = new EventTarget();
  const key = device.id ? `cubehaus.gan.i4.${device.id}` : "";
  const queue = new GanMoves();
  const early: GanMove[] = [];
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
  function disconnect() {
    if (closed) return;
    closed = true;
    log?.stop();
    clearTimeout(handshake);
    clearTimeout(stalled);
    device.disconnect();
    fail(new Error("GAN disconnected"));
  }
  function lost() {
    if (closed) return;
    disconnect();
    events.dispatchEvent(new Event("disconnect"));
  }
  function deliver(turn: GanMove) {
    if (closed) return;
    if (turn.hostMs === null) log?.recovery();
    if (listen)
      listen({ latestAlgLeaf: turn.move, timeStamp: turn.cubeMs, gan: turn });
    else early.push(turn);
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
        .catch(lost);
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
      for (const turn of result.moves) {
        position = position?.applyMove(turn.move);
        serial = turn.serial;
        if (checkpoint?.serial === serial) {
          if (!position?.isIdentical(checkpoint.pattern))
            throw new Error("GAN history mismatch");
          checkpoint = undefined;
        }
        deliver(turn);
      }
    }
    await device.notify(GAN_CUBE_SERVICE, GAN_CUBE_NOTIFY, (bytes) => {
      try {
        receive(bytes);
      } catch {
        lost();
      }
    });
    send("state");
    send("hardware");
    send("battery");
  }

  device.onDisconnect(lost);
  return Object.assign(events, {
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
          gan: turn,
        });
    },
  });
}
