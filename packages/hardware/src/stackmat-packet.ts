/**
 * The Stackmat data packet (research H, A1). Gen 3: status, five digits (minutes, tens of
 * seconds, seconds, tenths, hundredths), checksum, LF, CR. Gen 4: the same with a sixth
 * digit, thousandths. Digits are ASCII; the checksum is 64 plus the sum of the digits.
 */
export type StackmatGen = 3 | 4;

/** I idle, C both hands, A ready, space running, S stopped, L left hand, R right hand. */
export const STACKMAT_STATUS = ["I", "C", "A", " ", "S", "L", "R"] as const;
export type StackmatStatus = (typeof STACKMAT_STATUS)[number];

export interface StackmatPacket {
  status: StackmatStatus;
  gen: StackmatGen;
  timeMs: number;
}

export const STACKMAT_MAX_MS = 9 * 60_000 + 59_999;

function digitsOf(timeMs: number, gen: StackmatGen): number[] {
  const clamped = Math.max(0, Math.min(STACKMAT_MAX_MS, Math.floor(timeMs)));
  const minutes = Math.floor(clamped / 60_000);
  const rest = clamped % 60_000;
  const seconds = Math.floor(rest / 1000);
  const ms = rest % 1000;
  const digits = [
    minutes,
    Math.floor(seconds / 10),
    seconds % 10,
    Math.floor(ms / 100),
    Math.floor(ms / 10) % 10,
  ];
  if (gen === 4) digits.push(ms % 10);
  return digits;
}

export function encodeStackmatPacket(packet: StackmatPacket): number[] {
  const digits = digitsOf(packet.timeMs, packet.gen);
  const checksum = 64 + digits.reduce((sum, d) => sum + d, 0);
  return [
    packet.status.charCodeAt(0),
    ...digits.map((d) => 48 + d),
    checksum,
    0x0a,
    0x0d,
  ];
}

/** A packet only when every rule holds: length, status, digits, checksum, LF CR, range. */
export function parseStackmatPacket(
  bytes: readonly number[],
): StackmatPacket | null {
  const gen = bytes.length === 9 ? 3 : bytes.length === 10 ? 4 : null;
  if (gen === null) return null;
  const status = String.fromCharCode(bytes[0] ?? 0);
  if (!(STACKMAT_STATUS as readonly string[]).includes(status)) return null;
  const count = gen === 3 ? 5 : 6;
  const digits: number[] = [];
  for (let i = 1; i <= count; i++) {
    const d = (bytes[i] ?? 0) - 48;
    if (d < 0 || d > 9) return null;
    digits.push(d);
  }
  if (bytes[count + 1] !== 64 + digits.reduce((sum, d) => sum + d, 0))
    return null;
  if (bytes[count + 2] !== 0x0a || bytes[count + 3] !== 0x0d) return null;
  const [minutes = 0, tens = 0, ones = 0, tenths = 0, hundredths = 0] = digits;
  if (tens > 5) return null;
  const thousandths = gen === 4 ? (digits[5] ?? 0) : 0;
  return {
    status: status as StackmatStatus,
    gen,
    timeMs:
      minutes * 60_000 +
      (tens * 10 + ones) * 1000 +
      tenths * 100 +
      hundredths * 10 +
      thousandths,
  };
}
