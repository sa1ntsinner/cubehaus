/**
 * When the timer offers an account (AccountOffer.tsx): one quiet line, at a moment the
 * account pays off, and seldom.
 *
 * - Only with solves worth missing: 50 is an ao50, a real practice session or a week of
 *   short ones. Below it a lost history is a shrug; around it the person has bests and
 *   averages of their own. (The web's copy offer, db/safety.ts, waits for 100.)
 * - Never on the first day: a first visit, the first-run pictures and the first session
 *   are the person's own. The day counts from the first visit this device remembers.
 * - Left alone, it rests two weeks; after Not now, three months. Three offers in all, and
 *   none after two Not nows.
 * - Never to someone signed in, nor where accounts cannot work (no stored history).
 *
 * Where it may stand (no solve, inspection, window or other line) is the timer's to say.
 */

export const DAY_MS = 86_400_000;
export const OFFER_SOLVES = 50;
const REST_AFTER_OFFER = 14 * DAY_MS;
const REST_AFTER_NO = 90 * DAY_MS;
const MOST_OFFERS = 3;
const MOST_NOS = 2;
const KEY = "cubehaus.account.offer";

export type OfferMarks = {
  /** The first visit this device remembers. */
  first: number;
  /** Each visit the line was shown in. */
  offered: number[];
  /** Each Not now. */
  refused: number[];
};

export function accountOffer(facts: {
  signedIn: boolean;
  available: boolean;
  solves: number;
  now: number;
  marks: OfferMarks;
}): boolean {
  const { marks, now } = facts;
  if (facts.signedIn || !facts.available || facts.solves < OFFER_SOLVES)
    return false;
  if (now - marks.first < DAY_MS) return false;
  if (marks.offered.length >= MOST_OFFERS || marks.refused.length >= MOST_NOS)
    return false;
  const lastOffer = Math.max(-Infinity, ...marks.offered);
  const lastNo = Math.max(-Infinity, ...marks.refused);
  return now - lastOffer >= REST_AFTER_OFFER && now - lastNo >= REST_AFTER_NO;
}

export function noteOffered(marks: OfferMarks, now: number): OfferMarks {
  return { ...marks, offered: [...marks.offered, now] };
}

export function noteSaidNo(marks: OfferMarks, now: number): OfferMarks {
  return { ...marks, refused: [...marks.refused, now] };
}

type Store = Pick<Storage, "getItem" | "setItem">;

const times = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.length <= 10 &&
  value.every((item) => typeof item === "number" && Number.isFinite(item));

export function readOfferMarks(store: Store | null): OfferMarks | null {
  try {
    const value = JSON.parse(store?.getItem(KEY) ?? "null") as Record<
      string,
      unknown
    > | null;
    if (
      !value ||
      typeof value.first !== "number" ||
      !Number.isFinite(value.first) ||
      !times(value.offered) ||
      !times(value.refused)
    )
      return null;
    return {
      first: value.first,
      offered: value.offered,
      refused: value.refused,
    };
  } catch {
    return null;
  }
}

export function writeOfferMarks(store: Store | null, marks: OfferMarks) {
  try {
    store?.setItem(KEY, JSON.stringify(marks));
  } catch {
    /* A full or closed store: the offer is only asked less precisely. */
  }
}

/** This visit's marks; the first visit starts them. */
export function seen(store: Store | null, now: number): OfferMarks {
  const marks = readOfferMarks(store);
  if (marks) return marks;
  const first = { first: now, offered: [], refused: [] };
  writeOfferMarks(store, first);
  return first;
}

export function offerStore(): Store | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
