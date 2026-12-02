/**
 * The arithmetic of turning the cube in the hand (DESIGN.md section 12a): its attitude is
 * a unit quaternion, so there is no pole to lock at and no axis that flips when the cube
 * is upside down. Nothing here knows of the DOM.
 */

/** x, y, z, w. */
export type Quat = readonly [number, number, number, number];
/** A rotation, row by row: model space to the eye's. */
export type Mat3 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];
export type Vec3 = readonly [number, number, number];

export const IDENTITY: Quat = [0, 0, 0, 1];

export function normalize(q: Quat): Quat {
  const length = Math.hypot(q[0], q[1], q[2], q[3]);
  if (length === 0) return IDENTITY;
  return [q[0] / length, q[1] / length, q[2] / length, q[3] / length];
}

/** `a` after `b`: the rotation `b`, then `a`. */
export function multiply(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function aboutAxis(axis: Vec3, angle: number): Quat {
  const length = Math.hypot(axis[0], axis[1], axis[2]);
  if (length === 0 || angle === 0) return IDENTITY;
  const sin = Math.sin(angle / 2) / length;
  return [axis[0] * sin, axis[1] * sin, axis[2] * sin, Math.cos(angle / 2)];
}

export function toMatrix(q: Quat): Mat3 {
  const [x, y, z, w] = q;
  return [
    1 - 2 * (y * y + z * z),
    2 * (x * y - z * w),
    2 * (x * z + y * w),
    2 * (x * y + z * w),
    1 - 2 * (x * x + z * z),
    2 * (y * z - x * w),
    2 * (x * z - y * w),
    2 * (y * z + x * w),
    1 - 2 * (x * x + y * y),
  ];
}

/** The angle between two attitudes, 0…π. */
export function angleBetween(a: Quat, b: Quat): number {
  const dot = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(Math.min(1, dot));
}

/** From `a` to `b` the short way round, `t` of the way. */
export function slerp(a: Quat, b: Quat, t: number): Quat {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const sign = dot < 0 ? -1 : 1;
  dot *= sign;
  if (dot > 0.9995)
    return normalize([
      a[0] + (b[0] * sign - a[0]) * t,
      a[1] + (b[1] * sign - a[1]) * t,
      a[2] + (b[2] * sign - a[2]) * t,
      a[3] + (b[3] * sign - a[3]) * t,
    ]);
  const theta = Math.acos(dot);
  const from = Math.sin((1 - t) * theta) / Math.sin(theta);
  const to = (Math.sin(t * theta) / Math.sin(theta)) * sign;
  return [
    a[0] * from + b[0] * to,
    a[1] * from + b[1] * to,
    a[2] * from + b[2] * to,
    a[3] * from + b[3] * to,
  ];
}

/** Round the vertical by `yaw`, then tilted toward the eye by `pitch`. */
export function fromYawPitch(yaw: number, pitch: number): Quat {
  return multiply(aboutAxis([1, 0, 0], pitch), aboutAxis([0, 1, 0], yaw));
}

/** U, F and R in sight, as a cube is held. */
export const HOME: Quat = fromYawPitch(-0.6, 0.52);

/**
 * The cube rolled under a finger that moved `dx`, `dy` px on the screen (y down): about
 * the axis in the screen's plane square to the movement, so the near side goes where the
 * finger goes whatever way up the cube is. `reach` is the px that turn it one radian.
 */
export function rolled(q: Quat, dx: number, dy: number, reach: number): Quat {
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return q;
  return normalize(multiply(aboutAxis([dy, dx, 0], distance / reach), q));
}

/** The rotation about one of the cube's own axes (toward R, U, F), row by row. */
export function aboutCubeAxis(axis: 0 | 1 | 2, angle: number): Mat3 {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  if (axis === 0) return [1, 0, 0, 0, cos, -sin, 0, sin, cos];
  if (axis === 1) return [cos, 0, sin, 0, 1, 0, -sin, 0, cos];
  return [cos, -sin, 0, sin, cos, 0, 0, 0, 1];
}

export function apply(m: Mat3, v: Vec3): [number, number, number] {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

/** The inverse of a rotation applied to a vector. */
export function applyInverse(m: Mat3, v: Vec3): [number, number, number] {
  return [
    m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
    m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
    m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
  ];
}
