import type { SetupAsk } from "@cubehaus/algs/random-setup";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { channel, startWorker, type WorkerLike } from "./training-client";

/**
 * The moves that bring a cube to a case, wherever the app shows them: an ordinary random
 * scramble that leaves the case (packages/algs, random-setup.ts), drawn anew each time and
 * made in the scramble worker, off the page's thread. The page says how the case is made
 * and never shows that; until the scramble is there it says that it is on its way.
 */
export type Setups = {
  /** A scramble to the case, never the one it had last. */
  draw(ask: SetupAsk): Promise<string>;
  /** The one made ahead, if it is there already. */
  take(ask: SetupAsk): string | null;
  /** One made before it is asked for, so that a case that comes next is there at once. */
  prepare(ask: SetupAsk): void;
  /** The worker and its solver's tables, before the first case is met. */
  warm(): void;
};

const nameOf = ({ set, moves, open }: SetupAsk) =>
  [set, moves, ...(open ?? [])].join("|");

/** A scramble takes well under a second; the rest is a slow phone loading the worker. */
const LIMIT_MS = 15_000;

export function createSetups(
  spawn: () => WorkerLike,
  limitMs = LIMIT_MS,
): Setups {
  const worker = channel(spawn, limitMs);
  const last = new Map<string, string>();
  const ready = new Map<string, Promise<string>>();
  /** Those of them that are made. */
  const there = new Map<string, string>();
  let warmed = false;
  const make = async (ask: SetupAsk) => {
    warmed = true;
    const name = nameOf(ask);
    const before = last.get(name);
    const made = (await worker.send({
      type: "setup",
      ask: { ...ask, ...(before ? { last: before } : {}) },
    })) as string;
    last.set(name, made);
    return made;
  };
  return {
    draw(ask) {
      const name = nameOf(ask);
      const waiting = ready.get(name);
      ready.delete(name);
      there.delete(name);
      return waiting ?? make(ask);
    },
    take(ask) {
      const name = nameOf(ask);
      const made = there.get(name) ?? null;
      if (made !== null) {
        ready.delete(name);
        there.delete(name);
      }
      return made;
    },
    prepare(ask) {
      const name = nameOf(ask);
      if (ready.has(name)) return;
      const made = make(ask);
      ready.set(name, made);
      made.then(
        (scramble) => {
          if (ready.get(name) === made) there.set(name, scramble);
        },
        () => {
          // One that could not be made is asked for again when it is wanted.
          if (ready.get(name) === made) ready.delete(name);
        },
      );
    },
    warm() {
      if (warmed) return;
      warmed = true;
      const ask = { set: "cross", moves: "R" };
      // Only for what it leaves in the worker; a failure is told by the first real one.
      void worker.send({ type: "setup", ask }).catch(() => undefined);
    },
  };
}

let shared: Setups | undefined;
export const setups = (): Setups => {
  shared ??= createSetups(startWorker);
  return shared;
};

/** Begun when the page has nothing else to do, so it never holds up the first paint. */
export function useWarmSetups() {
  useEffect(() => {
    const warm = () => setups().warm();
    if (!("requestIdleCallback" in window)) {
      const later = setTimeout(warm, 300);
      return () => clearTimeout(later);
    }
    const later = requestIdleCallback(warm, { timeout: 2000 });
    return () => cancelIdleCallback(later);
  }, []);
}

/**
 * The set-up on the screen when the page was left, for the page loaded again: the cube in
 * the hands may be scrambled with it already.
 */
const KEPT = "cubehaus.setup-now";
type Kept = { name: string; scramble: string };
const readKept = (): Kept | null => {
  try {
    const found = JSON.parse(sessionStorage.getItem(KEPT) ?? "null");
    return typeof found?.name === "string" && typeof found.scramble === "string"
      ? found
      : null;
  } catch {
    return null;
  }
};
const keep = (kept: Kept | null) => {
  try {
    if (kept) sessionStorage.setItem(KEPT, JSON.stringify(kept));
    else sessionStorage.removeItem(KEPT);
  } catch {
    // Without it a page loaded again gives another scramble.
  }
};
let left: Kept | null | undefined;
/** Where it was looked for first and was not found. */
let sought: string | null = null;
/**
 * The kept scramble, for the case it was made for. A person's own algorithms are read a
 * moment after the page opens, and until then the case is asked for in other moves: it is
 * looked for again as long as the same set and visit ask.
 */
export function keptFor(ask: SetupAsk, visit: string): string | null {
  if (left === undefined) left = readKept();
  if (!left) return null;
  if (left.name === nameOf(ask)) {
    const { scramble } = left;
    left = null;
    return scramble;
  }
  const place = `${visit}/${ask.set}`;
  sought ??= place;
  if (sought !== place) left = null;
  return null;
}
/** The try was answered: its scramble is over. */
export const setupUsed = () => {
  left = null;
  keep(null);
};

const RETRY_MS = 1500;
/** Each on a worker of its own; the last failure is told to the person. */
const TRIES = 3;
/**
 * A scramble, asked for again when none came, each time after a longer wait; null when it
 * is not wanted any more. It throws when the last try has failed too.
 */
export async function drawnUntil(
  ask: SetupAsk,
  gone: () => boolean,
  from: Pick<Setups, "draw"> = setups(),
  wait = RETRY_MS,
): Promise<string | null> {
  for (let tries = 1; ; tries++) {
    const made = await from.draw(ask).catch(() => null);
    if (gone()) return null;
    if (made !== null) return made;
    if (tries === TRIES) throw new Error("No scramble could be made");
    await new Promise((resolve) =>
      setTimeout(resolve, wait * 2 ** (tries - 1)),
    );
    if (gone()) return null;
  }
}
/**
 * The scramble for the case on the screen, or null while it is on its way. `visit` names
 * the time the case is met: another visit, another scramble. `again` is there once none
 * could be made, and asks anew.
 */
export function useSetup(
  ask: SetupAsk | null,
  visit: string,
): { scramble: string | null; again: (() => void) | null } {
  const name = ask ? nameOf(ask) : "";
  const key = `${visit}/${name}`;
  const [made, setMade] = useState<{ key: string; scramble: string } | null>(
    null,
  );
  const [failed, setFailed] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const now = useRef(ask);
  now.current = ask;
  // Before the paint: one made ahead comes with the case, and the first key finds it there.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a round is one more asking.
  useLayoutEffect(() => {
    if (!name) return;
    // A case come back to is asked for anew: what failed before is over.
    setFailed(null);
    let stale = false;
    const show = (scramble: string) => {
      if (stale) return;
      keep({ name, scramble });
      setMade({ key, scramble });
    };
    const kept = keptFor(now.current as SetupAsk, visit);
    if (kept !== null) {
      show(kept);
      return;
    }
    const ahead = setups().take(now.current as SetupAsk);
    if (ahead !== null) {
      show(ahead);
      return;
    }
    void drawnUntil(now.current as SetupAsk, () => stale).then(
      (scramble) => {
        if (scramble !== null) show(scramble);
      },
      () => {
        if (!stale) setFailed(key);
      },
    );
    return () => {
      stale = true;
    };
  }, [key, name, round]);
  return {
    scramble: made?.key === key ? made.scramble : null,
    again: failed === key ? () => setRound((n) => n + 1) : null,
  };
}
