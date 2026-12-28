import { type OwnCube, parseOwn } from "@cubehaus/gear/stored";
import type { Store } from "@cubehaus/storage";
import { useEffect, useState } from "react";
import type { AppView } from "../app-state";
import { storeOf } from "../goals/useToday";

/**
 * The person's main cube: a row of its own among the settings, so it goes to the account
 * and comes back from it as they do, and an older version of the app on another device,
 * which rewrites the one row it knows, cannot lose it.
 */
export const OWN_KEY = "gear.cube";

export const readOwn = async (
  settings: Pick<Store["settings"], "get">,
): Promise<OwnCube> => parseOwn(await settings.get(OWN_KEY));

/** Changes one thing in the row as it is now, whatever another tab did meanwhile. */
export async function changeOwn(
  settings: Pick<Store["settings"], "get" | "set">,
  change: (own: OwnCube) => OwnCube,
): Promise<OwnCube> {
  const next = change(await readOwn(settings));
  await settings.set(OWN_KEY, JSON.stringify(next));
  return next;
}

type Settings = Pick<Store["settings"], "get" | "set">;
type Change = (own: OwnCube) => OwnCube;

export interface Kept {
  /** Null until it is read. */
  own: OwnCube | null;
  /** A change is not in the database; it is written with the next one. */
  failed: boolean;
  /** The row could not be read: what is shown is empty, and may not be what is kept. */
  unread: boolean;
  /** A change is on its way to the database. */
  busy: boolean;
}

/**
 * One read or write after another. What is shown is the row with the changes that are not in
 * it yet: a read asked for during a write cannot bring the old value back, and a change that
 * could not be written is neither lost nor passed over in silence.
 */
export function keeper(show: (kept: Kept) => void) {
  let settings: Settings | null = null;
  let row: OwnCube | null = null;
  let waiting: Change[] = [];
  let failed = false;
  let unread = false;
  let writes = 0;
  let turn: Promise<unknown> = Promise.resolve();
  const tell = () =>
    show({
      own: row && waiting.reduce((own, change) => change(own), row),
      failed,
      unread,
      busy: writes > 0,
    });
  const next = (work: () => Promise<void>) => {
    turn = turn.then(work).then(tell);
  };
  const read = () =>
    next(async () => {
      if (!settings) return;
      try {
        row = await readOwn(settings);
        unread = false;
      } catch {
        unread = row === null || unread;
        row ??= {};
      }
    });
  return {
    /** Null: there is no database to be had. */
    open(from: Settings | null) {
      settings = from;
      if (from) read();
      else {
        row ??= {};
        tell();
      }
    },
    read,
    change(change: Change) {
      waiting = [...waiting, change];
      writes++;
      tell();
      next(async () => {
        const all = waiting;
        try {
          if (!settings) throw new Error("no database");
          if (all.length > 0)
            row = await changeOwn(settings, (own) =>
              all.reduce((was, each) => each(was), own),
            );
          waiting = waiting.slice(all.length);
          failed = false;
          unread = false;
        } catch {
          failed = true;
        }
        writes--;
      });
    },
    async settled() {
      for (let at = null as unknown; at !== turn; ) {
        at = turn;
        await turn;
      }
    },
  };
}

export function useOwn(view: AppView): Kept & { change(next: Change): void } {
  const settings = storeOf(view)?.settings;
  const opening = view.dbState === null;
  const [kept, setKept] = useState<Kept>({
    own: null,
    failed: false,
    unread: false,
    busy: false,
  });
  const [keep] = useState(() => keeper(setKept));
  useEffect(() => {
    if (settings) keep.open(settings);
    else if (!opening) keep.open(null);
  }, [keep, settings, opening]);
  // Rows from another device or tab come with a new view of the sessions.
  const { sessions } = view;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the sessions say when to read again.
  useEffect(() => keep.read(), [keep, sessions]);
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === "visible") keep.read();
    };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [keep]);
  return { ...kept, change: keep.change };
}
