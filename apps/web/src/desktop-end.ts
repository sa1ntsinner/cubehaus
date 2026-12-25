import { inDesktopApp } from "./db/native";

/**
 * The computer app has had its last version: cubehaus goes on at cubehaus.app and in the
 * phone apps. When the timer says so (DesktopEnd.tsx): only in the computer app, once a
 * start until its cross is pressed, then at most once a week, and never again once a
 * backup was saved. Settings › Data › About keeps the same words.
 */
export const DESKTOP_END = "desktop-end";
export const END_REST = 7 * 86_400_000;
const KEY = "cubehaus.desktop.end";

export type EndMarks = {
  /** When the cross was last pressed, if ever. */
  closedAt: number | null;
  /** Whether a backup was saved since the app began to say this. */
  saved: boolean;
};

export function endNow(marks: EndMarks, now: number): boolean {
  if (marks.saved) return false;
  return marks.closedAt === null || now - marks.closedAt >= END_REST;
}

/** On the screen: due, and nothing else going on (an attempt, a message, a window). */
export const endShown = (due: boolean, quiet: boolean) => due && !quiet;

/** Really there to be read: only then do the asks to sign in wait. */
export const endStands = (up: boolean, standing: string | null) =>
  up && standing === DESKTOP_END;

/** How long the timer is looked at for free ground before the notice goes to the foot. */
export const FOOT_AFTER = 1500;
/** By then it has been read, and how long it stays there untouched. */
export const FOOT_READ = 4000;
export const FOOT_STAY = 8_000;

/**
 * Its one turn a start in the row of the solve's actions, in a window with no free ground
 * for it. Any key or touch elsewhere ends it (DesktopEnd.tsx), and so does an
 * attempt, before it came too; cut off by another message
 * before it was read, it waits for the next rest.
 */
export type FootTurn = "waiting" | "shown" | "over";
export function footTurn(
  turn: FootTurn,
  /** Due, and nowhere on the screen to stand. */
  may: boolean,
  /** How long this has been so in this turn. */
  forMs: number,
  /** A hold, inspection or a solve: the row is the solve's from then on. */
  attempt = false,
): FootTurn {
  if (attempt) return "over";
  if (turn === "waiting") return may && forMs >= FOOT_AFTER ? "shown" : turn;
  if (turn === "shown") {
    if (forMs >= FOOT_STAY) return "over";
    if (!may) return forMs >= FOOT_READ ? "over" : "waiting";
  }
  return turn;
}

type Store = Pick<Storage, "getItem" | "setItem">;

export function readEndMarks(store: Store | null): EndMarks {
  try {
    const value = JSON.parse(store?.getItem(KEY) ?? "null") as {
      closedAt?: unknown;
      saved?: unknown;
    } | null;
    return {
      closedAt:
        typeof value?.closedAt === "number" && Number.isFinite(value.closedAt)
          ? value.closedAt
          : null,
      saved: value?.saved === true,
    };
  } catch {
    return { closedAt: null, saved: false };
  }
}

/** The notice of one start: whether it is due is settled once, then only ends. */
export function createDesktopEnd(
  desktop: boolean,
  store: () => Store | null,
  now: () => number = Date.now,
) {
  const read = () => {
    try {
      return readEndMarks(store());
    } catch {
      return readEndMarks(null);
    }
  };
  let due = desktop && endNow(read(), now());
  const listeners = new Set<() => void>();
  function end(change: Partial<EndMarks>) {
    if (!desktop) return;
    try {
      store()?.setItem(KEY, JSON.stringify({ ...read(), ...change }));
    } catch {
      /* A full or closed store: it is said again at the next start. */
    }
    due = false;
    for (const listener of listeners) listener();
  }
  return {
    due: () => due,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** The cross: not again in this start, nor for a week. */
    close: () => end({ closedAt: now() }),
    /** A backup file was saved: not again. */
    saved: () => end({ saved: true }),
  };
}

export const desktopEnd = createDesktopEnd(inDesktopApp(), () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
});
