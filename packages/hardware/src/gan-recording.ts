import type { GanCubePacket, GanGyro, GanInfo } from "./gan-cube";
import { type GanMove, GanMoves } from "./gan-moves";

type Quaternion = GanGyro["quaternion"];
type Sample = { ms: number } & (
  | { quaternion: Quaternion }
  | { recentre: true }
);

// The relative rotation is conjugate(previous) * current, in sensor axes.
// Compare with both signs of each unit quaternion. A 22.5° cone keeps
// neighbouring grips disjoint even during a fast transition.
function change(b: Quaternion, q: Quaternion) {
  const { w, x, y, z } = q;
  const scalar = b.w * w + b.x * x + b.y * y + b.z * z;
  if (Math.abs(scalar) > Math.cos(Math.PI / 90)) return "";
  const vector = [
    b.w * x - b.x * w - b.y * z + b.z * y,
    b.w * y - b.y * w - b.z * x + b.x * z,
    b.w * z - b.z * w - b.x * y + b.y * x,
  ];
  for (const [i, v] of vector.entries()) {
    const axis = "xyz".charAt(i);
    const threshold = Math.cos(Math.PI / 16);
    if (Math.abs(v) > threshold) return `${axis}2`;
    if ((Math.abs(scalar) + Math.abs(v)) * Math.SQRT1_2 > threshold)
      return axis + (v * scalar < 0 ? "'" : "");
  }
}

export function gripChanges(samples: readonly Sample[]) {
  const rotations: { move: string; ms: number }[] = [];
  const steady: { from: number; to: number }[] = [];
  let base: Quaternion | undefined;
  let settled = false;
  let previous = -Infinity;
  let pending: { move: string; ms: number } | undefined;
  for (const sample of samples) {
    const { ms } = sample;
    if ("recentre" in sample || ms - previous > 250) {
      base = undefined;
      pending = undefined;
      if ("recentre" in sample) continue;
    }
    const { w, x, y, z } = sample.quaternion;
    const length = Math.hypot(w, x, y, z);
    if (!Number.isFinite(length) || length < 0.5) continue;
    const current = {
      w: w / length,
      x: x / length,
      y: y / length,
      z: z / length,
    };
    const move = base && change(base, current);
    if (!base || move === "") {
      if (base && settled) {
        const last = steady.at(-1);
        if (last?.to === previous) last.to = ms;
        else steady.push({ from: previous, to: ms });
      }
      base = current;
      pending = undefined;
    } else if (move && pending?.move === move) {
      rotations.push(pending);
      base = current;
      pending = undefined;
    } else {
      pending = move ? { move, ms } : undefined;
    }
    settled = base === current;
    previous = ms;
  }
  return { rotations, steady };
}

type LogPacket =
  | GanCubePacket
  | { kind: "state"; serial: number }
  | { kind: "recentre" };

/** Replay decoded notifications from a single connection, including the
 * initial state. Keep the samples available for another interpretation. */
export function ganTurnLog(
  entries: readonly { hostMs: number; packet: LogPacket }[],
) {
  const stream = new GanMoves();
  const turns: GanMove[] = [];
  const notifications: number[] = [];
  const samples: Sample[] = [];
  const details: GanInfo = {};
  for (const [id, { packet, hostMs }] of entries.entries()) {
    switch (packet.kind) {
      case "moves":
      case "history":
      case "state": {
        const batch = stream.receive(packet, hostMs, id);
        turns.push(...batch.moves);
        notifications.push(...batch.notifications);
        break;
      }
      case "gyro":
        samples.push({ ms: hostMs, quaternion: packet.quaternion });
        break;
      case "recentre":
        samples.push({ ms: hostMs, recentre: true });
        break;
      case "info": {
        const { kind: _, ...info } = packet;
        Object.assign(details, info);
      }
    }
  }
  const first = turns[0]?.cubeMs ?? 0;
  const live = turns.find((t) => t.hostMs !== null);
  const origin = live ? (live.hostMs ?? 0) - (live.cubeMs - first) : 0;
  const gyro = samples.map((s) => ({ ...s, ms: s.ms - origin }));
  const { rotations, steady } = gripChanges(gyro);
  const recoveredIndices = turns.flatMap((t, i) =>
    t.hostMs === null ? [i] : [],
  );
  return {
    turns,
    gyro,
    details,
    device: "gan-i4" as const,
    clock: "cube-clock" as const,
    moves: turns.map((t) => t.move),
    offsets: turns.map((t) => t.cubeMs - first),
    recovered: recoveredIndices.length,
    rotations,
    observations: { notifications, recoveredIndices, steady },
  };
}
