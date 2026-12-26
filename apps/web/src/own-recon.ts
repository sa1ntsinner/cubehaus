/**
 * A reconstruction written for the person's own scramble (DESIGN.md section 8a, *Your
 * own scramble*): the scramble and the time as typed, and the steps. Until it has a time
 * it is a draft kept on this device, so a reload loses nothing; with a time it becomes
 * a solve of the session, entered by hand, and from then on is that solve's
 * reconstruction like any other. Nothing here knows of the DOM.
 */
import {
  type EventId,
  eventInfo,
  newId,
  parseTime,
  type Session,
  type Solve,
} from "@cubehaus/core";
import {
  guessCubeSize,
  type Reconstruction,
  readScramble,
} from "@cubehaus/cube";
import { reconSize } from "./recon";
import type { Text } from "./text";

export interface OwnDraft {
  /** The scramble as typed or pasted. */
  scramble: string;
  /** The time as typed; empty when there is none. */
  time: string;
  /** The reconstruction, as the editor keeps it. */
  text: string;
  /** The cube chosen by hand; null follows the scramble (and else the session). */
  size: number | null;
}

export const EMPTY_DRAFT: OwnDraft = {
  scramble: "",
  time: "",
  text: "",
  size: null,
};

const KEY = "cubehaus.recon.own";

export function readDraft(storage: Pick<Storage, "getItem"> | null): OwnDraft {
  try {
    const kept: unknown = JSON.parse(storage?.getItem(KEY) ?? "null");
    if (!kept || typeof kept !== "object") return EMPTY_DRAFT;
    const { scramble, time, text, size } = kept as Partial<OwnDraft>;
    return {
      scramble: typeof scramble === "string" ? scramble : "",
      time: typeof time === "string" ? time : "",
      text: typeof text === "string" ? text : "",
      size: typeof size === "number" && CUBES[size] ? size : null,
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

export function keepDraft(
  storage: Pick<Storage, "setItem" | "removeItem"> | null,
  draft: OwnDraft,
) {
  try {
    if (isEmpty(draft)) storage?.removeItem(KEY);
    else storage?.setItem(KEY, JSON.stringify(draft));
  } catch {
    // Kept while the window is open only.
  }
}

export const isEmpty = (draft: OwnDraft) =>
  draft.scramble.trim() === "" &&
  draft.time.trim() === "" &&
  draft.text.trim() === "" &&
  draft.size === null;

/** The plain event of each cube a reconstruction is written for. */
export const CUBES: Readonly<Record<number, EventId>> = {
  2: "222",
  3: "333",
  4: "444",
  5: "555",
  6: "666",
  7: "777",
};

/** The open session's cube, when its puzzle is one a reconstruction is written for. */
export function sessionSize(event: EventId | undefined): number | undefined {
  return event === undefined ? undefined : reconSize({ event, scramble: "R" });
}

/**
 * The event the solve is saved under: the open session's own when it is this cube (a
 * One-Handed session keeps its 3×3 solves One-Handed), else the cube's plain event.
 */
export function eventFor(size: number, session: EventId | undefined): EventId {
  return sessionSize(session) === size && session
    ? session
    : (CUBES[size] ?? "333");
}

/** The most words one line names; the rest turn red in the text all the same. */
const NAMED = 3;

/**
 * Which words of a reconstruction are no moves of its cube, in a sentence; null: none.
 * The word being written, which `caret` stands in or at the end of, is not judged yet: `/`
 * may become a comment and `3` a wide turn.
 */
export function notRead(
  recon: Reconstruction,
  words: Pick<Text, "own">,
  caret: number | null = null,
): string | null {
  const unread = new Set(
    recon.tokens.flatMap(({ kind, text, start, end }) =>
      kind === "invalid" && !(caret !== null && start < caret && caret <= end)
        ? text
        : [],
    ),
  );
  if (unread.size === 0) return null;
  return words.own.notMoves(
    [...unread].slice(0, NAMED),
    eventInfo(CUBES[recon.size] ?? "333").label,
  );
}

export type OwnTime =
  | { kind: "none" }
  | { kind: "time"; timeMs: number; plus2: number; dnf: boolean }
  | { kind: "invalid" };

export function readTime(time: string): OwnTime {
  if (time.trim() === "") return { kind: "none" };
  const read = parseTime(time);
  return "error" in read ? { kind: "invalid" } : { kind: "time", ...read };
}

/** Cubes whose scrambles the guess cannot tell apart while they are being typed. */
const FAMILY = [
  [2, 3],
  [4, 5],
  [6, 7],
];

/**
 * The cube a scramble is for: the open session's while the scramble could be its (a 3×3
 * scramble begins as a 2×2 one would), else what the scramble itself says.
 */
export function cubeFor(scramble: string, session: number | undefined): number {
  const guess = guessCubeSize(scramble);
  if (session === undefined) return guess ?? 3;
  if (guess === undefined) return session;
  const together = FAMILY.some(
    (family) => family.includes(guess) && family.includes(session),
  );
  return together ? session : guess;
}

/** Everything the window shows, read from the draft. */
export function ownState(draft: OwnDraft, session: EventId | undefined) {
  const size = draft.size ?? cubeFor(draft.scramble, sessionSize(session));
  const reading = readScramble(draft.scramble, size);
  const time = readTime(draft.time);
  return {
    size,
    event: eventFor(size, session),
    scramble: reading.scramble,
    invalid: reading.invalid,
    time,
  };
}

/**
 * The draft as a solve, for the screens that show one (the editor, its summary, Copy):
 * not stored until it is saved.
 */
export function draftSolve(
  draft: OwnDraft,
  session: Pick<Session, "id" | "event"> | null,
  startedAt: number,
  id = "own",
): Solve {
  const state = ownState(draft, session?.event);
  const time = state.time.kind === "time" ? state.time : null;
  return {
    id,
    sessionId: session?.id ?? "",
    event: state.event,
    input: "manual",
    scramble: state.scramble,
    startedAt,
    inspectionMs: null,
    comment: null,
    timeMs: time?.timeMs ?? 0,
    plus2: time?.plus2 ?? 0,
    dnf: time?.dnf ?? false,
    solution: draft.text === "" ? null : draft.text,
  };
}

export type SaveCheck = "ok" | "scramble" | "time" | "moves";

/**
 * What still keeps the draft from becoming a solve: a scramble that reads in full, a
 * time (a solve without one would count in the averages as nothing true), and moves.
 */
export function saveCheck(draft: OwnDraft, moves: number): SaveCheck {
  const state = ownState(draft, undefined);
  if (state.scramble === "" || state.invalid.length > 0) return "scramble";
  if (state.time.kind !== "time") return "time";
  if (moves === 0) return "moves";
  return "ok";
}

/** The solve the draft becomes, in the session given (whose puzzle it must be). */
export function ownSolve(
  draft: OwnDraft,
  session: Pick<Session, "id" | "event">,
  startedAt: number,
): Solve {
  return draftSolve(draft, session, startedAt, newId(startedAt));
}
