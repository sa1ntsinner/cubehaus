import {
  levelOf,
  type Memory,
  median,
  recallAt,
  remember,
} from "@cubehaus/algs/memory";
import { caseMedian } from "@cubehaus/algs/trainer";

/**
 * How well a person knows a thing they learn (DESIGN.md section 14c, *One state*): one of
 * three words, the same on every screen that shows the thing. Doing moves it. The first
 * try makes it Learning; remembered days later (memory.ts, `KNOWN_DAYS`) it is Known; a
 * miss makes it Learning again. A word the person taps stands from then on, until what
 * they do after it says otherwise: so the last thing that happened decides, and nothing
 * on the screen can say two things at once. A case ticked for the drills of an older build
 * is Learning before its first try: that is what the tick meant. Nothing is stored but the
 * attempts and the ticks, which were always kept, and the words tapped (know-store.ts).
 */
export const KNOWS = ["new", "learning", "known"] as const;
export type Know = (typeof KNOWS)[number];
export const isKnow = (value: unknown): value is Know =>
  (KNOWS as readonly unknown[]).includes(value);

/** A word the person tapped, and when. */
export type Said = { as: Know; at: number };

/** An attempt as every trainer keeps it. */
export type Try = {
  caseId: string;
  at: number;
  execMs: number;
  recogMs?: number | null;
  missed: boolean;
  grade?: string;
};
export const failed = (attempt: Pick<Try, "missed" | "grade">) =>
  attempt.missed || attempt.grade === "again";

export type Knowledge = {
  of(id: string): Know;
  /** Null for a thing not tried since the word New was tapped, or never. */
  memory(id: string): Memory | null;
  /** The chance it is remembered now, 1 for a thing nobody tried. */
  recall(id: string, now: number): number;
};

/** What a set's attempts and words say of each of its things. */
export function knowledge(
  tries: readonly Try[],
  said: ReadonlyMap<string, Said> = new Map(),
  /** Known until tried and missed (read.ts, a fluent solver's cross and pairs). */
  fluent = false,
  /** Kept in turn (`trainer_case`): ticked in an older build, or tried or marked since. */
  inTurn: ReadonlySet<string> = new Set(),
): Knowledge {
  // What came before a tapped word is history: it stays in the results and says nothing
  // about now.
  const since = tries.filter(
    (each) => each.at > (said.get(each.caseId)?.at ?? Number.NEGATIVE_INFINITY),
  );
  const { items, typical } = remember(
    since.map((each) => ({
      item: each.caseId,
      at: each.at,
      ms: each.execMs + (each.recogMs ?? 0) || null,
      wrong: failed(each),
    })),
  );
  const of = (id: string): Know => {
    const memory = items.get(id);
    const word = said.get(id)?.as;
    const taken =
      word ?? (fluent ? "known" : inTurn.has(id) ? "learning" : "new");
    if (!memory) return taken;
    if (taken === "known" && memory.lapses === 0) return "known";
    const level = levelOf(memory, typical, memory.last);
    return level === "known" || level === "automatic" ? "known" : "learning";
  };
  return {
    of,
    memory: (id) => items.get(id) ?? null,
    recall: (id, now) => {
      const memory = items.get(id);
      return memory ? recallAt(memory, now) : 1;
    },
  };
}

/** Right tries that rest a thing for the day. */
export const RESTS_AT = 3;

/** The start of the local day `now` is in. */
export const dayStart = (now: number) => new Date(now).setHours(0, 0, 0, 0);

/** How many times each thing went right today, up to the three that rest it. */
export function rightToday(
  tries: readonly Try[],
  now: number,
): ReadonlyMap<string, number> {
  const from = dayStart(now);
  const right = new Map<string, number>();
  for (const each of tries)
    if (each.at >= from && !failed(each))
      right.set(
        each.caseId,
        Math.min(RESTS_AT, (right.get(each.caseId) ?? 0) + 1),
      );
  return right;
}

/** Things being learnt in one set, and things new to the person. */
export const SET_LEARNING = 3;
export const SET_NEW = 2;
/** Of one word alone (the words over a part's cases): as many as make a sitting. */
export const SET_ONLY = 5;
/** A known thing this likely to be forgotten joins a set that has room. */
const FADED = 0.8;

/**
 * The button's short set: what is being learnt, the most faded first and then what was
 * marked and never tried, then at most two new ones; none new while more than a set of
 * marked ones still wait. What went right three times today rests. With nothing being
 * learnt, known things that have faded are asked for again; and when all is known and
 * fresh, the worst of it, then what was never tried here, then what is nearest to fading.
 * So a set is empty only when everything rests.
 */
export function shortSet(input: {
  /** Every thing of the part, in the order of learning. */
  ids: readonly string[];
  know: Knowledge;
  today: ReadonlyMap<string, number>;
  now: number;
  learning?: number;
  fresh?: number;
  /** The worst things of the part, the worst first. */
  worst?: readonly string[];
  /** Only the things of this word: chosen over the part's cases. */
  only?: Know | null;
}): string[] {
  const { ids, know, today, now, only } = input;
  const room = input.learning ?? SET_LEARNING;
  const open = ids.filter((id) => (today.get(id) ?? 0) < RESTS_AT);
  const missed = (id: string) => (know.memory(id)?.lastWrong ? 0 : 1);
  const faded = (list: readonly string[]) =>
    [...list].sort(
      (a, b) =>
        missed(a) - missed(b) || know.recall(a, now) - know.recall(b, now),
    );
  const tried = (id: string) => know.memory(id) !== null;
  if (only) {
    const mine = ids.filter((id) => know.of(id) === only);
    const still = mine.filter((id) => open.includes(id));
    // Asked for by name: rested or not, there is a set of them.
    const from = still.length > 0 ? still : mine;
    return [
      ...faded(from.filter(tried)),
      ...from.filter((id) => !tried(id)),
    ].slice(0, SET_ONLY);
  }
  const learning = open.filter((id) => know.of(id) === "learning");
  const waiting = learning.filter((id) => !tried(id));
  const taken = [...faded(learning.filter(tried)), ...waiting].slice(0, room);
  const back = faded(
    open.filter(
      (id) => know.of(id) === "known" && know.recall(id, now) < FADED,
    ),
  ).slice(0, room - taken.length);
  const fresh =
    waiting.length > room
      ? []
      : open
          .filter((id) => know.of(id) === "new")
          .slice(0, input.fresh ?? SET_NEW);
  const set = [...taken, ...back, ...fresh];
  if (set.length > 0) return set;
  const worst = (input.worst ?? []).filter((id) => open.includes(id));
  const rest = open.filter((id) => !worst.includes(id));
  return [
    ...worst,
    ...rest.filter((id) => !tried(id)),
    ...faded(rest.filter(tried)),
  ].slice(0, room);
}

/** Attempts of a case before it can be called one of the worst. */
const WORST_FROM = 3;
const WINDOW = 12;
export type Worst = {
  id: string;
  /** Seeing it and turning it: what it is judged by. */
  ms: number;
  /** The time said of it, the one the case's own page and the drill say. */
  usual: number | null;
  score: number;
};

/**
 * A set's cases from the worst: how much longer than the set's usual case it takes the
 * person, and how often it goes wrong (a wrong name in Recognise counts too), a miss in
 * ten weighing as a fifth more time.
 */
export function worstOf(
  tries: readonly Try[],
  named: readonly Try[] = [],
): Worst[] {
  const by = new Map<string, Try[]>();
  for (const each of tries)
    by.set(each.caseId, [...(by.get(each.caseId) ?? []), each]);
  const answers = new Map<string, Try[]>();
  for (const each of named)
    answers.set(each.caseId, [...(answers.get(each.caseId) ?? []), each]);
  const rows: (Omit<Worst, "score"> & { misses: number })[] = [];
  for (const [id, all] of by) {
    if (all.length < WORST_FROM) continue;
    const ms = median(
      all
        // Attempts of the F2L trainer have no time of their own.
        .filter((each) => !failed(each) && each.execMs > 0)
        .slice(-WINDOW)
        .map((each) => each.execMs + (each.recogMs ?? 0)),
    );
    if (ms === null || ms === 0) continue;
    const last = [...all, ...(answers.get(id) ?? [])]
      .sort((a, b) => a.at - b.at)
      .slice(-WINDOW);
    rows.push({
      id,
      ms,
      usual: caseMedian(all, id),
      misses: last.filter(failed).length / last.length,
    });
  }
  const middle = median(rows.map((row) => row.ms));
  if (middle === null) return [];
  return rows
    .map(({ misses, ...row }) => ({
      ...row,
      score: row.ms / middle + 2 * misses,
    }))
    .sort((a, b) => b.score - a.score);
}
