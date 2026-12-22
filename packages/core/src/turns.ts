// One printable sextet per turn, followed by its unsigned millisecond delta
// in little-endian groups of five bits (bit 5 means another group follows).
const alphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const devices = ["other", "gan-i4", "giiker"] as const;
/**
 * What the times are worth. `estimated`: the first or the last turn came without its own
 * time, so the app's clock gave the result. `interrupted`: the turns stop before the end
 * of the solve, as the connection was lost or the person stopped the clock.
 */
const qualities = [undefined, "interrupted", "estimated"] as const;
const tokens = (faces: string) =>
  Array.from(faces).flatMap((f) => [f, `${f}'`, `${f}2`]);
const faces = tokens("URFDLB"),
  axes = tokens("xyz");

export type Rotation = { move: string; ms: number };
export type TurnStream = {
  device: (typeof devices)[number];
  clock: "cube-clock" | "arrival";
  quality?: "interrupted" | "estimated";
  recovered: number;
  moves: readonly string[];
  offsets: readonly number[];
  rotations: readonly Rotation[];
};

export function encodeTurns(stream: TurnStream): string {
  let text = "1";
  function put(n: number) {
    if (!Number.isSafeInteger(n) || n < 0 || n > 0xffffffff)
      throw new RangeError("Invalid turn value");
    while (n >= 32) {
      text += alphabet[32 + (n & 31)];
      n >>>= 5;
    }
    text += alphabet[n];
  }
  const { moves, offsets, rotations, recovered } = stream;
  if (
    !moves.length ||
    moves.length > 1000 ||
    moves.length !== offsets.length ||
    offsets[0] !== 0 ||
    recovered > moves.length ||
    rotations.length > 1000
  )
    throw new RangeError("Invalid turn sequence");
  put(devices.indexOf(stream.device));
  put(
    (stream.clock === "cube-clock" ? 1 : 0) +
      2 * qualities.indexOf(stream.quality),
  );
  put(recovered);
  put(moves.length);
  put(rotations.length);
  let last = 0;
  for (const [i, move] of moves.entries()) {
    put(faces.indexOf(move.replace(/2'$/, "2")));
    const ms = offsets[i] ?? Number.NaN;
    put(ms - last);
    last = ms;
  }
  const end = last;
  last = 0;
  for (const { move, ms } of rotations) {
    if (ms > end) throw new RangeError("Late rotation");
    put(axes.indexOf(move));
    put(ms - last);
    last = ms;
  }
  return text;
}

export function decodeTurns(text: unknown): TurnStream | null {
  if (typeof text !== "string" || text[0] !== "1" || text.length > 16032)
    return null;
  const data = text;
  let pos = 1;
  function read() {
    let n = 0;
    for (let factor = 1; factor <= 2 ** 30; factor *= 32) {
      const digit = alphabet.indexOf(data[pos++] ?? "!");
      if (digit < 0) break;
      n += (digit & 31) * factor;
      if (digit < 32 && n <= 0xffffffff && (factor === 1 || digit > 0))
        return n;
      if (digit < 32) break;
    }
    throw new RangeError("Invalid turn data");
  }
  try {
    const device = devices[read()],
      timing = read(),
      recovered = read(),
      count = read(),
      spins = read();
    if (
      !device ||
      timing >= 2 * qualities.length ||
      count < 1 ||
      count > 1000 ||
      recovered > count ||
      spins > 1000
    )
      return null;
    const moves: string[] = [],
      offsets: number[] = [],
      rotations: Rotation[] = [];
    let ms = 0;
    for (let i = 0; i < count; i++) {
      const move = faces[read()];
      if (!move) return null;
      moves.push(move);
      ms += read();
      offsets.push(ms);
    }
    const end = ms;
    ms = 0;
    for (let i = 0; i < spins; i++) {
      const move = axes[read()];
      if (!move) return null;
      ms += read();
      rotations.push({ move, ms });
    }
    if (ms > end || offsets[0] !== 0 || pos !== text.length) return null;
    const quality = qualities[timing >> 1];
    return {
      device,
      clock: timing & 1 ? "cube-clock" : "arrival",
      ...(quality ? { quality } : {}),
      recovered,
      moves,
      offsets,
      rotations,
    };
  } catch {
    return null;
  }
}
