/**
 * A profile as it is shown: every figure formatted and every word chosen, so the page
 * the server writes and the screen the app draws say exactly the same.
 */
import {
  achievementName,
  eventLabels,
  type Language,
  shownAchievements,
} from "./achievements";
import { monogram } from "./handle";
import { liveStreak, type Streak } from "./streak";
import { type Bests, formatResult, type Summary } from "./summary";

const plural = (n: number, one: string, few: string, many: string) =>
  n % 10 === 1 && n % 100 !== 11
    ? one
    : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
      ? few
      : many;

export function viewWords(language: Language) {
  const ru = language === "ru";
  return {
    run: (n: number) =>
      ru
        ? plural(n, "день подряд", "дня подряд", "дней подряд")
        : n === 1
          ? "day in a row"
          : "days in a row",
    solves: (n: number) =>
      ru
        ? plural(n, "сборка", "сборки", "сборок")
        : n === 1
          ? "solve"
          : "solves",
    longest: ru ? "лучшая серия" : "longest",
    bests: ru ? "Рекорды" : "Bests",
    achievements: ru ? "Достижения" : "Achievements",
    days: ru ? "Дни" : "Days",
    /** The picture of the year in words: how many of its days had solves. */
    calendar: (days: number) =>
      ru
        ? `Дни со сборками за год: ${days}`
        : `Days with solves, the last year: ${days}`,
    single: ru ? "сингл" : "single",
    today: ru ? "Сегодня уже есть сборка" : "Solved today",
    pending: ru ? "Сегодня сборки ещё не было" : "No solve yet today",
    /** The same state on a person's own profile: what keeps the streak. */
    keep: ru
      ? "Соберите куб сегодня, чтобы сохранить серию"
      : "Solve today to keep it",
    photo: (name: string) => (ru ? `Фото: ${name}` : `Photo of ${name}`),
    wca: ru ? "Профиль WCA" : "WCA profile",
    app: ru ? "Таймер для спидкубинга" : "A speedcubing timer",
    description: (name: string, streak: number) =>
      ru
        ? streak > 0
          ? `${name} в cubehaus: ${streak} ${plural(streak, "день подряд", "дня подряд", "дней подряд")}.`
          : `${name} в cubehaus.`
        : streak > 0
          ? `${name} on cubehaus: ${streak} ${streak === 1 ? "day" : "days"} in a row.`
          : `${name} on cubehaus.`,
  };
}

export type ProfileData = {
  handle: string | null;
  name: string;
  photo: string | null;
  wcaId: string | null;
  summary: Summary | null;
};

export const CAL_CELL = 10;
export const CAL_PITCH = 12;
export const CAL_TOP = 14;

export type ProfileModel = {
  title: string;
  monogram: string;
  /** The line under the name; none where the handle is the title already. */
  handle: string | null;
  wcaId: string | null;
  streak: Streak;
  slots: { key: string; value: string; label: string }[];
  /** The stats that at least one puzzle has, as the table's columns. */
  columns: { key: "s" | "a5" | "a12" | "a100"; label: string }[];
  bests: { event: string; label: string; cells: (string | null)[] }[];
  /** Habits, each on its own line with the day it was earned. */
  earned: { id: string; name: string; date: string | null }[];
  /** Each puzzle's barriers, under the stats that have one: `sub-10`. */
  barriers: {
    columns: { key: string; label: string }[];
    rows: { event: string; label: string; cells: (string | null)[] }[];
  };
  calendar: {
    width: number;
    height: number;
    cells: { x: number; y: number; level: number; day: string }[];
    months: { x: number; name: string }[];
    /** How many of the days drawn had solves. */
    active: number;
  } | null;
};

const dayMs = 86_400_000;
const statColumns = [
  ["s", "single"],
  ["a5", "ao5"],
  ["a12", "ao12"],
  ["a100", "ao100"],
] as const;

export function profileModel(
  profile: ProfileData,
  language: Language,
  now: number,
  /** The owner's own streak as their device counts it now, in place of the published. */
  own?: Streak,
): ProfileModel {
  const words = viewWords(language);
  const locale = language === "ru" ? "ru-RU" : "en-GB";
  const numbers = new Intl.NumberFormat(locale);
  const summary = profile.summary;
  const streak =
    own ?? (summary ? liveStreak(summary, now) : { days: 0, today: false });
  const date = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

  const slots = [
    {
      key: "run",
      value: numbers.format(streak.days),
      label: words.run(streak.days),
    },
  ];
  if (summary) {
    slots.push({
      key: "solves",
      value: numbers.format(summary.solves),
      label: words.solves(summary.solves),
    });
    if (summary.longest > streak.days)
      slots.push({
        key: "longest",
        value: numbers.format(summary.longest),
        label: words.longest,
      });
  }

  const rows: Bests[] = summary?.bests ?? [];
  const columns = statColumns
    .filter(([key]) => rows.some((row) => row[key] !== null))
    .map(([key, label]) => ({
      key,
      label: key === "s" ? words.single : label,
    }));
  const bests = rows
    .filter((row) => columns.some(({ key }) => row[key] !== null))
    .map((row) => ({
      event: row.e,
      label: eventLabels[row.e] ?? row.e,
      cells: columns.map(({ key }) => {
        const value = row[key];
        return value === null ? null : formatResult(row.e, value, key !== "s");
      }),
    }));

  const shown = shownAchievements(
    (summary?.ach ?? []).map(([id, at]) => ({ id, at })),
  );
  const earned: ProfileModel["earned"] = [];
  const fallen = new Map<string, Map<string, string>>();
  for (const { id, at } of shown) {
    const name = achievementName(id, language);
    if (!name) continue;
    const [kind = "", event = ""] = id.split(":");
    if (statColumns.some(([key]) => key === kind)) {
      const row = fallen.get(event) ?? new Map<string, string>();
      // The puzzle is the row and the stat the column: the cell is the barrier alone.
      row.set(kind, name.slice(name.lastIndexOf("sub-")));
      fallen.set(event, row);
    } else
      earned.push({
        id,
        name,
        // 10 авг. 2026, without the «г.» of the platform.
        date: at > 0 ? date.format(at).replace(/\s*г\.$/, "") : null,
      });
  }
  const barrierColumns = statColumns
    .filter(([key]) => [...fallen.values()].some((row) => row.has(key)))
    .map(([key, label]) => ({
      key,
      label: key === "s" ? words.single : label,
    }));
  const barriers = {
    columns: barrierColumns,
    rows: [...fallen].map(([event, row]) => ({
      event,
      label: eventLabels[event] ?? event,
      cells: barrierColumns.map(({ key }) => row.get(key) ?? null),
    })),
  };

  let calendar: ProfileModel["calendar"] = null;
  if (summary && /[1-4]/.test(summary.cal)) {
    const end = Date.parse(summary.end);
    // Weeks from Monday, the last column the week of the last day.
    const endWeekday = (new Date(end).getUTCDay() + 6) % 7;
    const weeks = 53;
    const first = end - endWeekday * dayMs - (weeks - 1) * 7 * dayMs;
    const month = new Intl.DateTimeFormat(locale, {
      month: "short",
      timeZone: "UTC",
    });
    const cells: NonNullable<ProfileModel["calendar"]>["cells"] = [];
    const months: { x: number; name: string }[] = [];
    for (let at = first; at <= end; at += dayMs) {
      const offset = Math.round((at - first) / dayMs);
      const back = Math.round((end - at) / dayMs);
      const level = Number(summary.cal[summary.cal.length - 1 - back] ?? 0);
      const day = new Date(at).toISOString().slice(0, 10);
      const x = Math.floor(offset / 7) * CAL_PITCH;
      cells.push({ x, y: CAL_TOP + (offset % 7) * CAL_PITCH, level, day });
      if (day.endsWith("-01") && x - (months.at(-1)?.x ?? -99) >= 36)
        // Three letters, as Progress writes them (`Sep`, `сен`).
        months.push({
          x,
          name: month.format(at).replace(".", "").slice(0, 3),
        });
    }
    calendar = {
      width: weeks * CAL_PITCH - (CAL_PITCH - CAL_CELL),
      height: CAL_TOP + 7 * CAL_PITCH - (CAL_PITCH - CAL_CELL),
      cells,
      months,
      active: cells.filter(({ level }) => level > 0).length,
    };
  }

  return {
    title: profile.name || (profile.handle ? `@${profile.handle}` : ""),
    monogram: monogram(profile.name, profile.handle),
    handle: profile.name ? profile.handle : null,
    wcaId: profile.wcaId,
    streak,
    slots,
    columns,
    bests,
    earned,
    barriers,
    calendar,
  };
}

/**
 * The flame, the app's own drawing: on the 24 grid of the status line's pictures. Filled
 * when today has a solve; an outline while today's solve is still to come.
 */
export const FLAME_PATH =
  "M12.4 2.8c.5 3.3 5.1 5.6 5.1 10.7a5.5 5.5 0 0 1-11 0c0-2.2 1-3.9 2.3-5.1.2 1.5.8 2.5 1.8 3.1-.3-3.2.3-6.3 1.8-8.7Z";
