/**
 * The person's own activity record: how long they actually practised, where, and what
 * they did there. It stays on the device (and in their account if they sync) and is
 * theirs; nothing here is analytics for anyone else.
 *
 * Time is kept as stretches: one row per continuous stay in one section, with the
 * active time inside it and counts of what was done. "Active" is earned by evidence,
 * never by a screen merely being open. The rules, all with the page visible:
 *
 * - Timer, timer drills and slow turning: inspection (up to INSPECTION_CAP_MS), the
 *   solve itself (up to RUN_CAP_MS), and the time spent getting the next attempt ready
 *   (scrambling a cube by hand) up to PREP_CAP_MS before each attempt starts. The time
 *   after the last solve counts for nothing: nobody prepared an attempt that never came.
 * - Trainers (cross, xcross, pair, PLL, OLL, algorithm drills): each answered round
 *   earns the time since the previous round, or since the screen was entered, up to
 *   ROUND_CAP_MS. A round left unanswered earns nothing.
 * - Reading screens (algorithms, progress, reconstruction, settings, anything else):
 *   each input (a press, a key, a wheel or scroll, a sampled pointer move) earns up to
 *   READ_IDLE_MS of the time after it, cut short by the next input or by leaving.
 * - A hidden page, a backgrounded app, a locked phone: nothing, and nothing earned later
 *   reaches back into that time.
 */

export const activitySections = [
  "timer",
  "cross",
  "xcross",
  "pair",
  "pll",
  "oll",
  "slow",
  "algorithms",
  "drill",
  "progress",
  "reconstruction",
  "settings",
  "other",
] as const;
export type ActivitySection = (typeof activitySections)[number];

/** Sections whose time comes from inspection, solving and preparing the next attempt. */
export const timedSections: readonly ActivitySection[] = [
  "timer",
  "drill",
  "slow",
];
/** Sections whose time comes from answered rounds. */
export const roundSections: readonly ActivitySection[] = [
  "cross",
  "xcross",
  "pair",
  "pll",
  "oll",
  "drill",
];
/** Sections whose time comes from input; everything not timed and not a trainer. */
export const readingSection = (section: ActivitySection) =>
  !timedSections.includes(section) && !roundSections.includes(section);

/**
 * What a stretch counts. `solves`: solves saved from the timer (timed, typed or repeated
 * scrambles); `right`/`wrong`: trainer rounds; `drillAttempts`: attempts in an algorithm
 * or timer drill; `slowRuns`/`slowTicks`: slow-turning runs and the ticks they took;
 * `algorithmsViewed`: algorithm cases opened; `algorithmsMarked`: cases marked learnt,
 * added to or taken from a drill, or given a chosen algorithm.
 */
export const activityKinds = [
  "solves",
  "right",
  "wrong",
  "drillAttempts",
  "slowRuns",
  "slowTicks",
  "algorithmsViewed",
  "algorithmsMarked",
] as const;
export type ActivityKind = (typeof activityKinds)[number];
export type ActivityCounts = Partial<Record<ActivityKind, number>>;

export type ActivityStretch = {
  id: string;
  section: ActivitySection;
  /** The puzzle (event id) the stretch was about, when it was about one. */
  event: string | null;
  /** The local calendar day, YYYY-MM-DD. A stretch never crosses midnight. */
  day: string;
  /** Epoch milliseconds of the first and last moment that earned time or a count. */
  startedAt: number;
  endedAt: number;
  activeMs: number;
  counts: ActivityCounts;
};

/**
 * WCA inspection is 15 seconds and a start up to 17 s only costs +2; nothing past 30 s
 * of inspection is still inspecting.
 */
export const INSPECTION_CAP_MS = 30_000;
/**
 * The longest single attempt that counts: the hour of a multi-blind attempt, the longest
 * official time limit. A timer left running past it is a forgotten timer.
 */
export const RUN_CAP_MS = 60 * 60_000;
/**
 * Getting the next attempt ready: reading a scramble and turning it into a cube by hand
 * takes 20-40 s for a 3x3 and about a minute for the big cubes. 90 s is generous enough
 * for that and short enough that a pause, a chat or a phone call does not count.
 */
export const PREP_CAP_MS = 90_000;
/**
 * A trainer round: recognising a case takes seconds, but the cross and xcross trainers
 * ask for a scramble applied to a real cube, a plan and a solve. 90 s, as for preparing
 * an attempt, covers a slow honest round and stops at the first coffee.
 */
export const ROUND_CAP_MS = 90_000;
/**
 * Reading: a page of algorithms or a chart is read in well under a minute between
 * scrolls and taps. Past a minute without input nobody is known to be there.
 */
export const READ_IDLE_MS = 60_000;
/**
 * A stay that resumes within a quarter of an hour in the same section, puzzle and day
 * continues its row (a short trip to another screen or a glance at a message does not
 * split it); a longer break starts a new one. This keeps a heavy year to a few thousand
 * rows: about 3 000 at two hours a day over a handful of sections.
 */
export const MERGE_GAP_MS = 15 * 60_000;

export type TimingMode = "inspecting" | "running" | null;

/**
 * The rules above as a pure clock-fed machine. Every method takes the time it is told
 * (epoch ms); a time earlier than one already seen is read as that one, so a clock set
 * back can neither add nor repeat time.
 */
export function createActivity(
  id: () => string,
  dayOf: (ms: number) => string,
  nextDay: (ms: number) => number,
) {
  let section: ActivitySection = "other";
  let event: string | null = null;
  let visible = false;
  /** Nothing earned may reach before this: the start of the current visible stay. */
  let floor = 0;
  /** The latest time seen. */
  let cursor = 0;
  /** Everything up to here is already credited (credits arrive in time order). */
  let credited = 0;
  let lastInput: number | null = null;
  let timing: { mode: Exclude<TimingMode, null>; since: number } | null = null;
  let open: ActivityStretch | null = null;
  const closed: ActivityStretch[] = [];

  function seal() {
    if (open) closed.push(open);
    open = null;
  }

  /** The row that takes something happening at `at` in the current context. */
  function row(at: number) {
    const day = dayOf(at);
    if (
      open &&
      (open.section !== section ||
        open.event !== event ||
        open.day !== day ||
        at - open.endedAt > MERGE_GAP_MS)
    )
      seal();
    open ??= {
      id: id(),
      section,
      event,
      day,
      startedAt: at,
      endedAt: at,
      activeMs: 0,
      counts: {},
    };
    return open;
  }

  function credit(from: number, to: number) {
    from = Math.max(from, floor, credited);
    while (from < to) {
      const end = Math.min(nextDay(from), to);
      const stretch = row(from);
      stretch.startedAt = Math.min(stretch.startedAt, from);
      stretch.activeMs += end - from;
      stretch.endedAt = Math.max(stretch.endedAt, end);
      credited = end;
      from = end;
    }
  }

  /** Moves the clock to `at`, crediting what is live (inspection, a run, reading). */
  function advance(at: number) {
    at = Math.max(cursor, Math.floor(at));
    cursor = at;
    if (!visible) return at;
    if (timing && timedSections.includes(section)) {
      const cap = timing.mode === "inspecting" ? INSPECTION_CAP_MS : RUN_CAP_MS;
      credit(timing.since, Math.min(at, timing.since + cap));
    }
    if (lastInput !== null && readingSection(section))
      credit(lastInput, Math.min(at, lastInput + READ_IDLE_MS));
    return at;
  }

  function count(at: number, counts: ActivityCounts) {
    const stretch = row(at);
    stretch.endedAt = Math.max(stretch.endedAt, at);
    for (const kind of activityKinds) {
      const n = counts[kind];
      if (n && n > 0) stretch.counts[kind] = (stretch.counts[kind] ?? 0) + n;
    }
  }

  return {
    /** The screen, its puzzle and whether the page is visible. */
    context(
      at: number,
      next: ActivitySection,
      puzzle: string | null,
      shown: boolean,
    ) {
      if (section === next && event === puzzle && visible === shown) return;
      at = advance(at);
      const moved = section !== next || event !== puzzle;
      section = next;
      event = puzzle;
      visible = shown;
      floor = at;
      lastInput = null;
      if (moved) timing = null;
      else if (timing)
        timing = { ...timing, since: Math.max(timing.since, at) };
    },
    /** A press, key, wheel, scroll or sampled pointer move. */
    input(at: number) {
      at = advance(at);
      if (visible) lastInput = at;
    },
    /** The timer (or slow-turning run) entered or left inspection or a run. */
    timing(at: number, mode: TimingMode) {
      at = advance(at);
      const was = timing?.mode ?? null;
      if (was === mode) return;
      if (visible && was === null && timedSections.includes(section))
        credit(at - PREP_CAP_MS, at);
      timing = mode ? { mode, since: at } : null;
    },
    /**
     * A result saved that earns the time before it: a trainer round (`backMs` is
     * ROUND_CAP_MS) or a solve typed in by hand (its time plus preparing it).
     */
    attempt(at: number, backMs: number, counts: ActivityCounts) {
      at = advance(at);
      if (!visible) return;
      credit(at - Math.max(0, backMs), at);
      count(at, counts);
    },
    /** Counts only: a saved solve, a viewed case, a slow-turning run. */
    note(at: number, counts: ActivityCounts) {
      at = advance(at);
      if (visible) count(at, counts);
    },
    /** The open row was deleted elsewhere (activity cleared): it is not written again. */
    discard(stretch: string) {
      if (open?.id === stretch) open = null;
    },
    /** Rows finished since the last checkpoint, and a copy of the open one. */
    checkpoint(at: number, close = false) {
      advance(at);
      if (close) seal();
      return {
        closed: closed.splice(0),
        open: open && { ...open, counts: { ...open.counts } },
      };
    },
  };
}

export type ActivityTotal = {
  /** The day, or the Monday of the week. */
  day: string;
  section: ActivitySection;
  activeMs: number;
  counts: ActivityCounts;
};

/** Active time and counts per section per day or per week (weeks start on Monday). */
export function activityTotals(
  rows: readonly ActivityStretch[],
  period: "day" | "week" = "day",
): ActivityTotal[] {
  const totals = new Map<string, ActivityTotal>();
  for (const { day, section, activeMs, counts } of rows) {
    const start = period === "week" ? mondayOf(day) : day;
    const key = `${start} ${section}`;
    const total = totals.get(key) ?? {
      day: start,
      section,
      activeMs: 0,
      counts: {},
    };
    total.activeMs += activeMs;
    addCounts(total.counts, counts);
    totals.set(key, total);
  }
  return [...totals.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, total]) => total);
}

export type ActivityDay = {
  day: string;
  activeMs: number;
  solves: number;
  counts: ActivityCounts;
};

/** One entry per day with any activity, oldest first: active time, solves, all counts. */
export function activityDays(rows: readonly ActivityStretch[]): ActivityDay[] {
  const days = new Map<string, ActivityDay>();
  for (const { day, activeMs, counts } of rows) {
    const entry = days.get(day) ?? { day, activeMs: 0, solves: 0, counts: {} };
    entry.activeMs += activeMs;
    addCounts(entry.counts, counts);
    entry.solves = entry.counts.solves ?? 0;
    days.set(day, entry);
  }
  return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** Whole minutes, rounded down: what a chart of "minutes practised" should show. */
export const activeMinutes = (ms: number) => Math.floor(ms / 60_000);

/**
 * Consecutive days ending on `throughDay` with at least `minMs` of active time; a day
 * without enough breaks the run. A streak that ended yesterday is asked for with
 * yesterday's date.
 */
export function activeStreak(
  rows: readonly ActivityStretch[],
  throughDay: string,
  minMs = 60_000,
): number {
  const active = new Set(
    activityDays(rows)
      .filter((day) => day.activeMs >= minMs)
      .map((day) => day.day),
  );
  let streak = 0;
  for (let day = throughDay; active.has(day); day = shiftDay(day, -1)) streak++;
  return streak;
}

function addCounts(into: ActivityCounts, from: ActivityCounts) {
  for (const kind of activityKinds) {
    const n = from[kind];
    if (n) into[kind] = (into[kind] ?? 0) + n;
  }
}

const dayMs = 86_400_000;
/** Calendar arithmetic on YYYY-MM-DD strings, in UTC so no zone shifts the date. */
function shiftDay(day: string, by: number) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + by * dayMs)
    .toISOString()
    .slice(0, 10);
}
function mondayOf(day: string) {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return shiftDay(day, -((weekday + 6) % 7));
}
