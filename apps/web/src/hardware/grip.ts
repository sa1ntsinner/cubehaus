import type { GanGyro } from "@cubehaus/hardware";

type Quaternion = GanGyro["quaternion"];

// Compare consecutive settled grips in cube coordinates. Small changes
// follow the resting pose, so slow sensor drift never adds up to a turn.
export function createGrip() {
  let base: Quaternion | undefined;
  return {
    recentre() {
      base = undefined;
    },
    sample(q: Quaternion): string | undefined {
      const norm = Math.hypot(q.w, q.x, q.y, q.z);
      if (!Number.isFinite(norm) || norm < 0.5) return;
      const w = q.w / norm,
        x = q.x / norm,
        y = q.y / norm,
        z = q.z / norm;
      const next = { w, x, y, z };
      if (!base) {
        base = next;
        return;
      }
      const b = base;
      // conjugate(base) * sample. Antipodal quaternions mean the same grip.
      const scalar = b.w * w + b.x * x + b.y * y + b.z * z;
      const delta = {
        x: b.w * x - b.x * w - b.y * z + b.z * y,
        y: b.w * y + b.x * z - b.y * w - b.z * x,
        z: b.w * z - b.x * y + b.y * x - b.z * w,
      };
      if (Math.abs(scalar) > Math.cos(Math.PI / 90)) {
        base = next;
        return;
      }
      // Accept within 22.5 degrees of an axis-aligned quarter or half turn.
      const threshold = Math.cos(Math.PI / 16);
      for (const axis of ["x", "y", "z"] as const) {
        const component = delta[axis];
        if (Math.abs(component) > threshold) {
          base = next;
          return `${axis}2`;
        }
        if (
          (Math.abs(component) + Math.abs(scalar)) * Math.SQRT1_2 >
          threshold
        ) {
          base = next;
          return axis + (component * scalar < 0 ? "'" : "");
        }
      }
    },
  };
}
