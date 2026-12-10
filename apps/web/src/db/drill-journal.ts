/**
 * A change to the trainer's drills, kept until the database has it.
 *
 * Ticking a case shows the tick at once, and the write goes to the database's worker
 * (after the scheduler has made a card for it). A page that leaves in that moment (a
 * reload, a closed tab, the app swiped away) takes the worker with it, and the tick the
 * person saw would be gone. So the change is written here first, synchronously, and
 * removed once the database has it; whatever is still here when a page next reads the
 * drills is written then.
 *
 * Writing a change twice does nothing the second time (a case already in stays in, one
 * already out stays out), so a change another open tab is still writing may be repeated
 * here without harm. Only a tab that ticks and unticks one case within the same moment
 * another tab starts could see the older of the two win.
 */
import type { Store } from "@cubehaus/storage";

export type DrillChange = {
  set: string;
  added: string[];
  removed: string[];
};

type DrillStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem" | "key" | "length"
>;

const PREFIX = "cubehaus.drill.";
/** Changes this page is writing itself: not for the replay. */
const own = new Set<string>();
let counter = 0;

function storage(): DrillStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

function parse(raw: string | null): DrillChange | null {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    return typeof value.set === "string" &&
      strings(value.added) &&
      strings(value.removed)
      ? { set: value.set, added: value.added, removed: value.removed }
      : null;
  } catch {
    return null;
  }
}

/** Notes a change before its write; the key takes it out again. */
export function noteDrillChange(
  change: DrillChange,
  into: DrillStorage | null = storage(),
): string {
  // Sorts by time across pages, and never repeats within one.
  const key = `${PREFIX}${Date.now().toString().padStart(15, "0")}.${counter++}.${Math.random().toString(36).slice(2, 8)}`;
  own.add(key);
  try {
    into?.setItem(key, JSON.stringify(change));
  } catch {
    /* Storage refused: the write itself still goes on. */
  }
  return key;
}

export function drillChangeWritten(
  key: string,
  from: DrillStorage | null = storage(),
) {
  own.delete(key);
  try {
    from?.removeItem(key);
  } catch {
    /* Writing it again later changes nothing. */
  }
}

/** Changes left by pages that went before their write ended, oldest first. */
export function leftDrillChanges(
  from: DrillStorage | null = storage(),
): { key: string; change: DrillChange }[] {
  const found: { key: string; change: DrillChange }[] = [];
  if (!from) return found;
  const keys: string[] = [];
  try {
    for (let i = 0; i < from.length; i++) {
      const key = from.key(i);
      if (key?.startsWith(PREFIX) && !own.has(key)) keys.push(key);
    }
  } catch {
    return found;
  }
  for (const key of keys.sort()) {
    let change: DrillChange | null = null;
    try {
      change = parse(from.getItem(key));
    } catch {
      continue;
    }
    if (change) found.push({ key, change });
    else drillChangeWritten(key, from);
  }
  return found;
}

const replays = new WeakMap<object, Promise<void>>();

/**
 * Writes what earlier pages left, once per open database. Everything that reads the
 * drills waits for it first. A change that cannot be written stays for the next page.
 */
export function replayDrillChanges(
  trainer: Store["trainer"],
  from: DrillStorage | null = storage(),
): Promise<void> {
  let replay = replays.get(trainer);
  if (!replay) {
    replay = (async () => {
      for (const { key, change } of leftDrillChanges(from)) {
        try {
          const now = Date.now();
          // Loaded here: the timer reads the drills without the trainer's code.
          const { newCard } = await import("@cubehaus/algs/trainer");
          const cards = await Promise.all(
            change.added.map(async (caseId) => ({
              caseId,
              ...(await newCard(caseId, now)),
            })),
          );
          await trainer.setCaseMembership(change.set, cards, change.removed);
          drillChangeWritten(key, from);
        } catch {
          /* Kept for the next page. */
        }
      }
    })();
    replays.set(trainer, replay);
  }
  return replay;
}

/**
 * One change to the drills written as Algorithms writes it (screens/Train.tsx): noted
 * here first, each added case given its first card, then the membership in one write.
 * The timer's F2L case sheet uses it, so a case added there is in Mine everywhere.
 */
export async function writeDrillChange(
  trainer: Store["trainer"],
  change: DrillChange,
  into: DrillStorage | null = storage(),
): Promise<void> {
  const noted = noteDrillChange(change, into);
  const now = Date.now();
  const { newCard } = await import("@cubehaus/algs/trainer");
  const cards = await Promise.all(
    change.added.map(async (caseId) => ({
      caseId,
      ...(await newCard(caseId, now)),
    })),
  );
  await trainer.setCaseMembership(change.set, cards, change.removed);
  drillChangeWritten(noted, into);
}
