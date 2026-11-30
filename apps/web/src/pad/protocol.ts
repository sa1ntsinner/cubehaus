export const PAIR_IDLE_MS = 10 * 60_000;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function validCode(code: string): boolean {
  return /^[A-HJ-NP-Z2-9]{6}$/.test(code);
}

export function newCode(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) =>
    ALPHABET.charAt(byte & 31),
  ).join("");
}

export function newToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export type Role = "computer" | "phone";
/**
 * A live code. `computerLeft` is when the computer's last connection closed: a reload
 * comes back within seconds and clears it; a tab closed for good ends the code after
 * COMPUTER_GONE_MS, so the phone hears that instead of waiting for the idle limit.
 */
export type Pair = {
  computer: string;
  phone?: string;
  lastUsed: number;
  computerLeft?: number;
};
/** What a code leaves behind once it ends, so a phone can tell "ended" from "unknown". */
export type Ended = { endedAt: number };
export type Stored = Pair | Ended;
export const COMPUTER_GONE_MS = 60_000;
export const ENDED_KEPT_MS = 24 * 60 * 60_000;
/** Why a code refused a connection or ended one. */
export type Refusal = "unknown" | "ended" | "taken";

export function isPair(stored: Stored | undefined): stored is Pair {
  return !!stored && "computer" in stored;
}

/** When the code ends unless something happens first. */
export function deadline(pair: Pair): number {
  const idle = pair.lastUsed + PAIR_IDLE_MS;
  return pair.computerLeft === undefined
    ? idle
    : Math.min(idle, pair.computerLeft + COMPUTER_GONE_MS);
}

export function expired(pair: Pair, now: number): boolean {
  return now >= deadline(pair);
}

/**
 * Who may connect to a code. Only a computer opens one (`resume` false); a computer coming
 * back after a reload resumes its own. A phone takes the free place, or the place of a
 * phone that is no longer connected (the same person on a new tab), never a live one's.
 */
export function admit(
  stored: Stored | undefined,
  role: Role,
  token: string,
  now: number,
  resume = false,
  phoneOnline = false,
): Pair | Refusal {
  const opens = role === "computer" && !resume;
  if (!isPair(stored)) {
    if (opens) return { computer: token, lastUsed: now };
    return stored && now - stored.endedAt < ENDED_KEPT_MS ? "ended" : "unknown";
  }
  if (expired(stored, now))
    return opens ? { computer: token, lastUsed: now } : "ended";
  if (role === "computer") {
    if (stored.computer !== token) return "taken";
    const { computerLeft: _, ...back } = stored;
    return stored.computerLeft === undefined ? stored : back;
  }
  if (stored.phone === token) return stored;
  if (stored.phone && phoneOnline) return "taken";
  return { ...stored, phone: token, lastUsed: now };
}

export type Config = {
  holdMs: number;
  inspectionMs: 15000 | null;
  precision: 2 | 3;
};
export type ComputerMessage =
  | { type: "config"; config: Config | null }
  | { type: "ack"; seq: number }
  | { type: "cancel-inspection" }
  | { type: "end" };
export type PhoneMessage =
  | { type: "inspection"; elapsed: number | null }
  /** The phone's hold, so the computer shows the same holding and ready as keys. */
  | { type: "hold"; phase: "holding" | "ready" | "none" }
  | { type: "active" }
  | { type: "start"; seq: number }
  | {
      type: "stop";
      seq: number;
      attempt: number;
      timeMs: number;
      inspectionMs: number | null;
    }
  | { type: "discard"; seq: number; attempt: number }
  | { type: "penalty"; seq: number; attempt: number; action: "plus2" | "dnf" };
export type Presence = { type: "peer"; connected: boolean };
export const PAD_PROTOCOL = "cubehaus-pad";
/** The code is over; the close reason says "unknown" for a code that never existed. */
export const PAD_EXPIRED = 4000;
export const PAD_TAKEN = 4001;
export const PAD_REPLACED = 4002;

type Message = ComputerMessage | PhoneMessage;
const integer = (
  n: unknown,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
const duration = (n: unknown, min = 0) => integer(n, min, 24 * 60 * 60_000);
const fields = (record: object, count: number) =>
  Object.keys(record).length === count;

export function parseMessage(raw: unknown, role: "phone"): PhoneMessage | null;
export function parseMessage(
  raw: unknown,
  role: "computer",
): ComputerMessage | null;
export function parseMessage(raw: unknown, role: Role): Message | null;
export function parseMessage(raw: unknown, role: Role): Message | null {
  if (typeof raw !== "string" || raw.length > 512) return null;
  let message: Message;
  try {
    message = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!message || typeof message !== "object") return null;
  if (role === "computer") {
    if (
      (message.type === "cancel-inspection" || message.type === "end") &&
      fields(message, 1)
    )
      return message;
    if (message.type === "ack" && fields(message, 2) && integer(message.seq, 1))
      return message;
    if (message.type !== "config" || !fields(message, 2)) return null;
    const { config } = message;
    return config === null ||
      (config &&
        typeof config === "object" &&
        fields(config, 3) &&
        integer(config.holdMs, 0, 1000) &&
        (config.inspectionMs === null || config.inspectionMs === 15000) &&
        (config.precision === 2 || config.precision === 3))
      ? message
      : null;
  }
  if (message.type === "active") return fields(message, 1) ? message : null;
  if (message.type === "hold")
    return fields(message, 2) &&
      (message.phase === "holding" ||
        message.phase === "ready" ||
        message.phase === "none")
      ? message
      : null;
  if (message.type === "inspection")
    return fields(message, 2) &&
      (message.elapsed === null || duration(message.elapsed))
      ? message
      : null;
  if (!("seq" in message) || !integer(message.seq, 1)) return null;
  if (message.type === "start") return fields(message, 2) ? message : null;
  if (!("attempt" in message) || !integer(message.attempt, 1, message.seq - 1))
    return null;
  if (message.type === "discard") return fields(message, 3) ? message : null;
  if (message.type === "penalty")
    return fields(message, 4) &&
      (message.action === "plus2" || message.action === "dnf")
      ? message
      : null;
  if (
    message.type === "stop" &&
    fields(message, 5) &&
    duration(message.timeMs, 60) &&
    (message.inspectionMs === null || duration(message.inspectionMs))
  )
    return message;
  return null;
}
