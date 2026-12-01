/**
 * Made-up solve histories for the session analyser's tests and screenshots: a person of a
 * given level who practises most days, in one or two sittings, with the noise a real
 * history has (good and bad days, a long right tail, a few DNFs) and with whatever
 * effects a test plants. Seeded, so a history is the same on every run.
 */

export type Planted = {
  /** Added to every solve of a sitting that starts in these hours [from, to), in ms. */
  hours?: { from: number; to: number; ms: number };
  /** Added on this weekday (0 Monday). */
  weekday?: { day: number; ms: number };
  /** The first `solves` of a sitting are slower by `ms` (falling to none when `ramp`). */
  warm?: { solves: number; ms: number; ramp?: boolean };
  /** Every solve past `after` in a sitting is slower by `ms`. */
  fatigue?: { after: number; ms: number };
  /** The solve after a DNF is slower by `ms`. */
  afterDnf?: number;
  /** The solve after a single PB is slower by `ms`. */
  afterPb?: number;
  /** A day after a break of a week or more is slower by `ms`. */
  afterBreak?: number;
  /** The level changes by this much a day, in ms (negative: getting faster). */
  perDay?: number;
  /** A share of solves that go badly wrong, and by how much at the most. */
  disasters?: { share: number; ms: number };
  /** The DNF share of the last `solves` solves, against 2 % before. */
  lateDnf?: { solves: number; share: number };
  /** Longer inspection makes a solve faster by `ms` a second. */
  inspection?: number;
};

export type History = {
  values: Float64Array;
  startedAt: Float64Array;
  plus2: Float64Array;
  inspectionMs: Float64Array;
  /** The instant just after the last solve. */
  now: number;
};

function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86_400_000;
/** Monday 5 January 2026, 00:00 UTC. */
const START = Date.UTC(2026, 0, 5);

export function history(
  seed: number,
  opts: {
    days?: number;
    /** The level at the start, in ms. */
    level?: number;
    /** Solves in a sitting, least and most. */
    sitting?: readonly [number, number];
    /** The chance of practice on a day. */
    practice?: number;
    /** Days with no practice, as [first day, length]. */
    breaks?: readonly (readonly [number, number])[];
    planted?: Planted;
  } = {},
): History {
  const next = random(seed);
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  const days = opts.days ?? 120;
  const base = opts.level ?? 14_000;
  const [least, most] = opts.sitting ?? [20, 60];
  const planted = opts.planted ?? {};
  const values: number[] = [];
  const startedAt: number[] = [];
  const plus2: number[] = [];
  const inspection: number[] = [];
  let best = Infinity;
  let lastDay: number | null = null;
  const moods = new Map<number, { mood: number; back: number }>();
  // The sittings are laid out first, so "the last N solves" is known while they are made.
  const sittingsPlan: { day: number; hour: number; count: number }[] = [];
  for (let day = 0; day < days; day++) {
    if (
      opts.breaks?.some(([from, length]) => day >= from && day < from + length)
    )
      continue;
    if (next() > (opts.practice ?? 0.85)) continue;
    const hours =
      next() < 0.5
        ? [8 + next() * 3, 18 + next() * 3]
        : [next() < 0.5 ? 9 + next() * 6 : 18 + next() * 3];
    for (const hour of hours)
      sittingsPlan.push({
        day,
        hour,
        count: Math.round(least + next() * (most - least)),
      });
  }
  const totalPlanned = sittingsPlan.reduce((n, each) => n + each.count, 0);
  for (const plan of sittingsPlan) {
    const { day } = plan;
    const dayMood = lastDay === day ? 0 : normal() * 0.02;
    const back =
      lastDay !== null && day - lastDay >= 7 ? (planted.afterBreak ?? 0) : 0;
    if (lastDay !== day) moods.set(day, { mood: dayMood, back });
    lastDay = day;
    const mood = moods.get(day) ?? { mood: 0, back: 0 };
    const level = base + (planted.perDay ?? 0) * day;
    const sittingMood = normal() * 0.012;
    let at = START + day * DAY + Math.round(plan.hour * 3_600_000);
    let carry = 0;
    const weekday = day % 7;
    const hour = Math.floor(plan.hour);
    for (let place = 0; place < plan.count; place++) {
      const lateShare =
        planted.lateDnf &&
        values.length >= totalPlanned - planted.lateDnf.solves
          ? planted.lateDnf.share
          : 0.02;
      const seconds = 6 + next() * 8;
      let time =
        level *
        (1 + mood.mood + sittingMood) *
        Math.exp(normal() * 0.1 - 0.005);
      time += mood.back + carry;
      carry = 0;
      if (
        planted.hours &&
        hour >= planted.hours.from &&
        hour < planted.hours.to
      )
        time += planted.hours.ms;
      if (planted.weekday && weekday === planted.weekday.day)
        time += planted.weekday.ms;
      if (planted.warm && place < planted.warm.solves)
        time +=
          planted.warm.ms *
          (planted.warm.ramp ? 1 - place / planted.warm.solves : 1);
      if (planted.fatigue && place >= planted.fatigue.after)
        time += planted.fatigue.ms;
      if (planted.inspection) time -= (seconds - 10) * planted.inspection;
      if (planted.disasters && next() < planted.disasters.share)
        time += planted.disasters.ms * (0.5 + next() * 0.5);
      time = Math.max(level * 0.5, Math.round(time));
      const dnf = next() < lateShare;
      const penalty = !dnf && next() < 0.03 ? 1 : 0;
      const value = dnf ? Infinity : time + 2000 * penalty;
      if (dnf) carry = planted.afterDnf ?? 0;
      else if (value < best) {
        best = value;
        if (values.length >= 100) carry = planted.afterPb ?? 0;
      }
      values.push(value);
      startedAt.push(at);
      plus2.push(penalty);
      inspection.push(Math.round(seconds * 1000));
      at += (dnf ? time : value) + 9000 + Math.round(next() * 8000);
    }
  }
  return {
    values: Float64Array.from(values),
    startedAt: Float64Array.from(startedAt),
    plus2: Float64Array.from(plus2),
    inspectionMs: Float64Array.from(inspection),
    now: (startedAt.at(-1) ?? START) + 60_000,
  };
}
