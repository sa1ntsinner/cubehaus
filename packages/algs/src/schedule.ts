import { DefaultScheduler, Rating } from "ts-fsrs";

/**
 * Spaced repetition for the trainer, graded from what the person did, never from what
 * they say about it.
 *
 * - A grade comes from the attempt: `again` when the person marked it missed (M);
 *   otherwise the execution time against their own median for that case over its last
 *   12 clean attempts (from 3 of them; before that `good`): above 1.5 times `hard`,
 *   below 0.8 times `easy`, else `good`. Where the attempt's recognition was timed and
 *   the case has a recognition median (3 timed attempts), recognition is graded the same
 *   way and the attempt takes the lower of the two grades.
 * - Each case being learnt has one FSRS card (ts-fsrs `DefaultScheduler`, FSRS-7,
 *   desired retention 0.9, no fuzz, so the same history always gives the same days).
 * - The card says when a case is due and feeds mastery (mastery.ts); which case the
 *   drill shows next is the memory model's (memory.ts), read from the attempts.
 */
export type Grade = "again" | "hard" | "good" | "easy";

export type AttemptLike = {
  caseId: string;
  execMs: number;
  /** Recognition, where it was timed (a picture, or a split drill). */
  recogMs?: number | null;
  missed: boolean;
  at: number;
};

/** A right try with a time of its own: one made without the clock has none (0). */
export const isTimed = (a: Pick<AttemptLike, "missed" | "execMs">) =>
  !a.missed && a.execMs > 0;

export const SLOW = 1.5;
export const FAST = 0.8;
export const WEAK = 1.25;
const WINDOW = 12;

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** The median execution of a case's last 12 clean attempts, or null under 3 of them. */
export function caseMedian(
  attempts: readonly AttemptLike[],
  caseId: string,
): number | null {
  const clean = attempts
    .filter((a) => a.caseId === caseId && isTimed(a))
    .slice(-WINDOW)
    .map((a) => a.execMs);
  return clean.length < 3 ? null : median(clean);
}

/** The median recognition of a case's last 12 clean timed attempts, or null under 3. */
export function recogMedian(
  attempts: readonly AttemptLike[],
  caseId: string,
): number | null {
  const timed = attempts
    .filter((a) => a.caseId === caseId && !a.missed && a.recogMs != null)
    .slice(-WINDOW)
    .map((a) => a.recogMs as number);
  return timed.length < 3 ? null : median(timed);
}

const ORDER: readonly Grade[] = ["again", "hard", "good", "easy"];
const against = (ms: number, typical: number | null): Grade => {
  if (typical === null) return "good";
  const ratio = ms / typical;
  return ratio > SLOW ? "hard" : ratio < FAST ? "easy" : "good";
};

/** The grade of an attempt, against the attempts of its case that came before it. */
export function gradeOf(
  execMs: number,
  missed: boolean,
  before: readonly AttemptLike[],
  caseId: string,
  recogMs: number | null = null,
): Grade {
  if (missed) return "again";
  const exec = against(execMs, caseMedian(before, caseId));
  const typical = recogMs === null ? null : recogMedian(before, caseId);
  if (recogMs === null || typical === null) return exec;
  const recog = against(recogMs, typical);
  return ORDER[Math.min(ORDER.indexOf(exec), ORDER.indexOf(recog))] as Grade;
}

type Scheduler = Awaited<ReturnType<typeof DefaultScheduler>>;
/** A card as the scheduler made it; its exact type is the library's and is passed back opaque. */
type Card = { dueAt: Date; lastReviewAt: Date | null };
let made: Promise<Scheduler> | undefined;
const scheduler = () => {
  made ??= DefaultScheduler({ desiredRetention: 0.9, enableFuzz: false });
  return made;
};

const RATING = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
} as const;

/** A card as stored: JSON, with its dates as ISO strings. */
function revive(json: string): Card {
  const raw = JSON.parse(json) as Record<string, unknown>;
  const date = (v: unknown) => (typeof v === "string" ? new Date(v) : v);
  return {
    ...raw,
    dueAt: date(raw.dueAt),
    lastReviewAt: raw.lastReviewAt == null ? null : date(raw.lastReviewAt),
  } as Card;
}

export type Scheduled = { card: string; dueAt: number };

/** A new case's card, due at once. */
export async function newCard(caseId: string, now: number): Promise<Scheduled> {
  const s = await scheduler();
  const card = { ...s.newCard({ now: new Date(now) }), cardId: caseId };
  return { card: JSON.stringify(card), dueAt: card.dueAt.getTime() };
}

/** The card after an attempt graded `grade` at `now`. */
export async function review(
  card: string,
  grade: Grade,
  now: number,
): Promise<Scheduled> {
  const s = await scheduler();
  const next: Card = s.review({
    card: revive(card) as never,
    grade: RATING[grade],
    now: new Date(now),
  }).card;
  return { card: JSON.stringify(next), dueAt: next.dueAt.getTime() };
}

/** How likely the case is remembered at `now`, 0 to 1 (1 for a card never reviewed). */
export async function recall(card: string, now: number): Promise<number> {
  const s = await scheduler();
  const c = revive(card);
  if (c.lastReviewAt === null) return 1;
  const days = (now - (c.lastReviewAt as Date).getTime()) / 86_400_000;
  return s.model.forgettingCurve(c as never, Math.max(0, days)) as number;
}
