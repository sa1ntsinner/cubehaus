/**
 * Achievements: what they are called and how the earned ones are shown. Which are earned
 * is counted on the device from the person's own solves (compute.ts); nothing here needs
 * a server, and everything can be counted again from the data.
 *
 * An achievement's id is its kind and its figure: `solves:1000`, `streak:30`,
 * `s:333:10` (a 3×3 single under 10 seconds), `a5:333:12`, `pll`.
 */

export type Language = "en" | "ru";

/** Puzzle names as the switcher writes them, by event id, in the switcher's order. */
export const eventLabels: Readonly<Record<string, string>> = {
  "333": "3×3",
  "222": "2×2",
  "444": "4×4",
  "555": "5×5",
  "666": "6×6",
  "777": "7×7",
  "333bf": "3BLD",
  "333fm": "FMC",
  "333oh": "OH",
  clock: "Clock",
  minx: "Megaminx",
  pyram: "Pyraminx",
  skewb: "Skewb",
  sq1: "Square-1",
  "444bf": "4BLD",
  "555bf": "5BLD",
  "333mbf": "MBLD",
  fto: "FTO",
};

const russianNames: Readonly<Record<string, string>> = {
  minx: "Мегаминкс",
  pyram: "Пираминкс",
  skewb: "Скьюб",
};

export function eventLabel(event: string, language: Language) {
  return (
    (language === "ru" ? russianNames[event] : undefined) ??
    eventLabels[event] ??
    event
  );
}

/** Number-like keys of an object come out sorted as numbers, so the order is its own list. */
export const eventOrder = [
  "333",
  "222",
  "444",
  "555",
  "666",
  "777",
  "333bf",
  "333fm",
  "333oh",
  "clock",
  "minx",
  "pyram",
  "skewb",
  "sq1",
  "444bf",
  "555bf",
  "333mbf",
  "fto",
];

/** The events the WCA holds (FTO is not one yet). */
export const wcaEvents = eventOrder.filter((event) => event !== "fto");

export const solveSteps = [100, 1000, 5000, 10_000, 25_000, 50_000, 100_000];
export const streakSteps = [7, 30, 100, 365];
export const practiceSteps = [100, 365, 1000];
export const yearSteps = [1, 2, 3, 5, 10];
export const daySteps = [100, 250, 500, 1000];
export const backSteps = [1, 5];

/**
 * The barriers of each puzzle, in seconds (moves for Fewest Moves), slowest first: the
 * round figures cubers name when they say "sub-10".
 */
export const barriers: Readonly<Record<string, readonly number[]>> = {
  "333": [
    60, 45, 30, 25, 20, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4,
  ],
  "222": [10, 7, 5, 4, 3, 2, 1.5, 1],
  "444": [180, 120, 90, 75, 60, 50, 45, 40, 35, 30, 25, 20],
  "555": [300, 240, 180, 150, 120, 105, 90, 75, 60, 50, 45, 40],
  "666": [600, 480, 360, 300, 240, 210, 180, 150, 120, 105, 90, 75],
  "777": [900, 720, 600, 480, 420, 360, 300, 240, 210, 180, 150, 120, 105],
  "333bf": [300, 180, 120, 90, 60, 45, 30, 25, 20, 15],
  "333fm": [50, 40, 35, 30, 28, 26, 24, 22, 20],
  "333oh": [60, 45, 30, 25, 20, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7],
  clock: [30, 20, 15, 12, 10, 8, 7, 6, 5, 4, 3],
  minx: [300, 240, 180, 120, 90, 75, 60, 50, 45, 40, 35, 30, 25],
  pyram: [15, 10, 8, 6, 5, 4, 3, 2.5, 2, 1.5, 1],
  skewb: [15, 10, 8, 6, 5, 4, 3, 2.5, 2, 1.5, 1],
  sq1: [120, 90, 60, 45, 30, 25, 20, 15, 12, 10, 8, 7, 6, 5],
  "444bf": [1200, 900, 600, 480, 300, 240, 180, 120, 90, 60],
  "555bf": [2400, 1800, 1200, 900, 600, 480, 300, 240, 180, 120],
  fto: [180, 120, 90, 60, 45, 30, 25, 20, 15],
};

export const blindEvents = ["333bf", "444bf", "555bf", "333mbf"];

/** The kinds whose figure is a barrier (lower is further), not a count. */
const barrierKinds = new Set(["s", "a5", "a12", "a100"]);

/** Whether an achievement says something about the person's times. */
export function aboutTimes(id: string): boolean {
  const kind = id.split(":")[0] ?? "";
  return barrierKinds.has(kind) || kind === "bld" || id === "ao100";
}

const idPattern = /^[a-z0-9]{1,6}(:[a-z0-9]{1,6})?(:\d{1,6}(\.\d)?)?$/;

type Parsed = { kind: string; event: string | null; figure: number | null };

function parse(id: string): Parsed | null {
  if (!idPattern.test(id)) return null;
  const [kind = "", second, third] = id.split(":");
  if (barrierKinds.has(kind)) {
    const figure = Number(third);
    if (!second || !barriers[second]?.includes(figure)) return null;
    return { kind, event: second, figure };
  }
  if (kind === "bld")
    return second && blindEvents.includes(second) && third === undefined
      ? { kind, event: second, figure: null }
      : null;
  const steps: Record<string, readonly number[]> = {
    solves: solveSteps,
    streak: streakSteps,
    days: practiceSteps,
    years: yearSteps,
    day: daySteps,
    back: backSteps,
  };
  if (steps[kind]) {
    const figure = Number(second);
    return third === undefined && steps[kind]?.includes(figure)
      ? { kind, event: null, figure }
      : null;
  }
  return ["ao100", "wca", "pll", "oll"].includes(kind) && second === undefined
    ? { kind, event: null, figure: null }
    : null;
}

/** Whether an id names an achievement this version knows. */
export function knownAchievement(id: string): boolean {
  return parse(id) !== null;
}

/** A barrier as cubers write it: 10, 1.5, 1:30, 20:00. */
function barrierText(seconds: number): string {
  if (seconds < 60) return String(seconds);
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

const grouped = (n: number, language: Language) =>
  n.toLocaleString(language === "ru" ? "ru-RU" : "en-GB");

const ruYears = (n: number) =>
  n % 10 === 1 && n % 100 !== 11
    ? "год"
    : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
      ? "года"
      : "лет";

const statWord: Record<string, Record<Language, string>> = {
  s: { en: "single", ru: "сингл" },
  a5: { en: "ao5", ru: "ao5" },
  a12: { en: "ao12", ru: "ao12" },
  a100: { en: "ao100", ru: "ao100" },
};

/** An achievement's name; null for an id this version does not know. */
export function achievementName(id: string, language: Language): string | null {
  const parsed = parse(id);
  if (!parsed) return null;
  const { kind, event, figure } = parsed;
  const ru = language === "ru";
  const n = figure ?? 0;
  const label = event ? eventLabel(event, language) : "";
  switch (kind) {
    case "solves":
      return ru
        ? `${grouped(n, language)} сборок`
        : `${grouped(n, language)} solves`;
    case "streak":
      return ru ? `${n} дней подряд` : `${n} days in a row`;
    case "days":
      return ru
        ? `${grouped(n, language)} дней тренировок`
        : `${grouped(n, language)} days of practice`;
    case "years":
      return ru
        ? `${n} ${ruYears(n)} с кубиком`
        : `${n} ${n === 1 ? "year" : "years"} of cubing`;
    case "day":
      return ru
        ? `${grouped(n, language)} сборок за день`
        : `${grouped(n, language)} solves in a day`;
    case "back":
      return ru
        ? n === 1
          ? "Возвращение через год"
          : `Возвращение через ${n} ${ruYears(n)}`
        : n === 1
          ? "Back after a year"
          : `Back after ${n} years`;
    case "ao100":
      return ru ? "Первое ao100" : "First ao100";
    case "wca":
      return ru ? "Все дисциплины WCA" : "Every WCA event";
    case "pll":
      return ru ? "Весь PLL" : "Full PLL";
    case "oll":
      return ru ? "Весь OLL" : "Full OLL";
    case "bld":
      return ru ? `${label} собран` : `${label} success`;
    default:
      // A barrier. Fewest Moves has one result, so its name needs no "single".
      return event === "333fm"
        ? `${label} sub-${n}`
        : `${label} ${statWord[kind]?.[language] ?? kind} sub-${barrierText(n)}`;
  }
}

/** One earned achievement, with the moment it was earned when the data says it. */
export type Earned = { id: string; at: number | null };

const groupOrder = [
  "streak",
  "solves",
  "days",
  "years",
  "day",
  "ao100",
  "wca",
  "pll",
  "oll",
  "back",
  "bld",
];
const statOrder = ["s", "a5", "a12", "a100"];

/**
 * The earned achievements as they are shown: of each ladder only its furthest step (ten
 * thousand solves says a thousand too), in a fixed order: the habits first, then each
 * puzzle's barriers in the switcher's order.
 */
export function shownAchievements<T extends { id: string }>(
  earned: readonly T[],
): T[] {
  const top = new Map<string, { item: T; parsed: Parsed }>();
  for (const item of earned) {
    const parsed = parse(item.id);
    if (!parsed) continue;
    const key = barrierKinds.has(parsed.kind)
      ? `${parsed.kind}:${parsed.event}`
      : parsed.event
        ? `${parsed.kind}:${parsed.event}`
        : parsed.kind;
    const held = top.get(key);
    const further =
      !held ||
      (barrierKinds.has(parsed.kind)
        ? (parsed.figure ?? 0) < (held.parsed.figure ?? 0)
        : (parsed.figure ?? 0) > (held.parsed.figure ?? 0));
    if (further) top.set(key, { item, parsed });
  }
  const rank = ({ kind, event }: Parsed) => {
    const eventRank = event ? eventOrder.indexOf(event) : 0;
    if (barrierKinds.has(kind))
      return 1000 + eventRank * 10 + statOrder.indexOf(kind);
    return groupOrder.indexOf(kind) * 20 + eventRank;
  };
  return [...top.values()]
    .sort((a, b) => rank(a.parsed) - rank(b.parsed))
    .map(({ item }) => item);
}
