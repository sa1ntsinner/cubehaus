/**
 * Keeping a browser's history from vanishing unseen (DESIGN.md section 17).
 *
 * What the browsers do: Safari (iOS and macOS) deletes all of a site's script-written
 * storage, this database and localStorage alike, after 7 days of use without a visit,
 * unless the site is on the Home Screen (or the Dock); Chrome and Firefox may evict a
 * "best-effort" origin under storage pressure, which `navigator.storage.persist()`
 * prevents once granted; a private window keeps nothing. The phone and desktop apps keep
 * their own copies (Documents, the backup folder) and need none of this.
 *
 * So, on the web only: persistence is asked for once there are solves to keep (Firefox
 * asks the person, and a first visit is the wrong moment); while the history is at risk
 * and large, one quiet line now and then offers a copy; on an iPhone or iPad outside the
 * Home Screen, one hint, once, says how to keep it. A wipe is said when it can be known:
 * Chrome's eviction empties the database but not localStorage, so a count left there
 * against an empty database means the solves went. Safari's deletion takes both at once:
 * that one looks like a first visit and cannot be told apart from it.
 */

export const DAY_MS = 86_400_000;
/** Solves before the copy is offered: enough history that losing it would hurt. */
export const COPY_SOLVES = 100;
/** Solves before the Home Screen hint: the person has started using the timer. */
export const HOME_SOLVES = 25;
/** Days between offers of a copy, and how long a saved copy counts as recent. */
export const COPY_DAYS = 14;

export type SafetyLine = "copy" | "home";

export interface SafetyFacts {
  /** The browser granted persistent storage (`navigator.storage.persisted()`). */
  persisted: boolean;
  /** iPhone or iPad: every browser there is WebKit with Safari's 7-day rule. */
  ios: boolean;
  /** Safari on a Mac, which deletes the same way. */
  safari: boolean;
  /** Opened from the Home Screen or the Dock, where the 7-day rule does not apply. */
  standalone: boolean;
  /** Live solves in the history. */
  solves: number;
  now: number;
  /** When a backup file was last saved here, if ever. */
  savedAt: number | null;
  /** When the copy was last offered, if ever. */
  offeredAt: number | null;
  /** The Home Screen hint was given on this device. */
  homeSaid: boolean;
}

/**
 * What is worth the person's attention, the first one first. At most one is said: the
 * next only where the screen has no room for the one before it.
 */
export function safetyLines(facts: SafetyFacts): SafetyLine[] {
  const { ios, safari, standalone, solves, now } = facts;
  const due: SafetyLine[] = [];
  if (ios && !standalone && !facts.homeSaid && solves >= HOME_SOLVES)
    due.push("home");
  // Safari's 7-day rule holds even where persistence was granted.
  const atRisk = !facts.persisted || ((ios || safari) && !standalone);
  const since = (at: number | null) =>
    at === null || now - at >= COPY_DAYS * DAY_MS;
  if (
    atRisk &&
    solves >= COPY_SOLVES &&
    since(facts.savedAt) &&
    since(facts.offeredAt)
  )
    due.push("copy");
  return due;
}

/**
 * The database came back empty where this device last counted solves. Solves the person
 * deleted wait in the trash for 30 days, and an evicted database has no trash either, so
 * anything in the trash means the person emptied the history: the count is taken a moment
 * after a change, and a reload in that moment left the old count behind.
 */
export function wasWiped(
  lastCount: number | null,
  solves: number,
  trashed = 0,
): boolean {
  return lastCount !== null && lastCount > 0 && solves === 0 && trashed === 0;
}

/** How long a start that came a month after the one before keeps the trash. */
const DOUBT_DAYS = 7;

/**
 * Whether the trash may let go of what is 30 days old. A clock that has jumped ahead makes
 * all of it look that old, so after a start a month or more behind the last one it keeps
 * everything for a week: time to see the wrong date and set it right. `doubt` is when that
 * week began; it is handed back to be kept, or null.
 */
export function mayEmptyTrash(
  lastStart: number | null,
  doubt: number | null,
  now: number,
): { may: boolean; doubt: number | null } {
  if (lastStart !== null && now - lastStart >= 30 * DAY_MS)
    return { may: false, doubt: now };
  // Set back since, or a week of ordinary starts.
  if (doubt === null || now < doubt || now - doubt >= DOUBT_DAYS * DAY_MS)
    return { may: true, doubt: null };
  return { may: false, doubt };
}

/** Which browser this is, as far as the rules above care. */
export function readPlatform(nav: Navigator = navigator): {
  ios: boolean;
  safari: boolean;
  standalone: boolean;
} {
  const ua = nav.userAgent;
  const ios =
    /iPad|iPhone|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
  const safari =
    /AppleWebKit/.test(ua) &&
    /Safari/.test(ua) &&
    !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|Edg\/|Android/.test(ua);
  let standalone = (nav as { standalone?: boolean }).standalone === true;
  try {
    standalone ||= matchMedia("(display-mode: standalone)").matches;
  } catch {
    /* No media queries: not installed. */
  }
  return { ios, safari, standalone };
}

const KEYS = {
  count: "cubehaus.safety.count",
  saved: "cubehaus.safety.saved",
  offered: "cubehaus.safety.offered",
  home: "cubehaus.safety.home",
  started: "cubehaus.safety.started",
  doubt: "cubehaus.safety.doubt",
} as const;

type Marks = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function marks(): Marks | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function readNumber(key: string): number | null {
  try {
    const value = Number(marks()?.getItem(key) ?? Number.NaN);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) marks()?.removeItem(key);
    else marks()?.setItem(key, value);
  } catch {
    /* Said again, or not said: harmless. */
  }
}

export const safetyMarks = {
  count: () => readNumber(KEYS.count),
  setCount: (n: number) => write(KEYS.count, n > 0 ? String(n) : null),
  savedAt: () => readNumber(KEYS.saved),
  /** A backup file was saved: the copy is not offered for a while. */
  noteSaved: (at = Date.now()) => write(KEYS.saved, String(at)),
  offeredAt: () => readNumber(KEYS.offered),
  noteOffered: (at = Date.now()) => write(KEYS.offered, String(at)),
  homeSaid: () => readNumber(KEYS.home) !== null,
  noteHome: () => write(KEYS.home, "1"),
  /** This start is noted; says whether the trash may let go of what is old. */
  noteStart: (at = Date.now()): boolean => {
    const { may, doubt } = mayEmptyTrash(
      readNumber(KEYS.started),
      readNumber(KEYS.doubt),
      at,
    );
    write(KEYS.started, String(at));
    write(KEYS.doubt, doubt === null ? null : String(doubt));
    return may;
  },
};

/** Asks once per page for persistent storage; true when the browser keeps it. */
let asked: Promise<boolean> | undefined;
export function askPersistence(): Promise<boolean> {
  asked ??= (async () => {
    try {
      const storage = navigator.storage;
      if (!storage?.persisted) return false;
      if (await storage.persisted()) return true;
      return (await storage.persist?.()) === true;
    } catch {
      return false;
    }
  })();
  return asked;
}
