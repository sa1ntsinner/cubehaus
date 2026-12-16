/**
 * The usage counts' closed list (DESIGN.md, Usage counts): every name the app may count,
 * read by the page that counts (usage/count.ts) and by the server that adds them up
 * (server/usage.ts) alike. A name is made only from the fixed words below, never from
 * anything a person typed or an address held, so a count can say which screen or feature
 * was used and nothing about who used it or what they did there. No imports: the Worker
 * bundles this file too.
 */

export const SURFACES = ["web", "ios", "desktop"] as const;
export type Surface = (typeof SURFACES)[number];

export const LANGUAGES = ["en", "ru"] as const;

/** A screen by its name (usage/count.ts screenOf), never its address or a part of it. */
export const SCREENS = [
  "timer",
  "settings",
  "settings-session",
  "settings-timer",
  "settings-look",
  "settings-keys",
  "settings-data",
  "settings-more",
  "settings-account",
  "progress",
  "today",
  "competition",
  "weak",
  "train",
  "trainers",
  "profile",
  "profile-edit",
  "people",
  "profile-other",
  "tour",
  "commands",
  "drills",
  "capture",
  "move",
  "other",
] as const;

/** The puzzles a solve can be of (`@cubehaus/core` EventId; usage.test.ts holds them equal). */
export const PUZZLES = [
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
] as const;

/**
 * The trainers' tabs (trainers/route.ts trainerIds) and the parts that keep an address of
 * their own (X-cross, the first pair's tracking, COLL), counted as before.
 */
export const TRAINERS = [
  "cross",
  "xcross",
  "pair",
  "f2l",
  "pll",
  "oll",
  "coll",
  "more",
  "slow",
] as const;

/** What started the timer: a timer outside, or the device's own keys or screen. */
export const TIMER_KINDS = [
  "stackmat",
  "bluetooth",
  "keyboard",
  "touch",
] as const;

/** The settings counted when changed, each with its whole list of values. */
export const COUNTED_SETTINGS = {
  theme: ["system", "dark", "light", "custom"],
  language: ["en", "ru"],
  running: ["hundredths", "tenths", "seconds", "hidden"],
} as const;

type Values<T extends Readonly<Record<string, readonly string[]>>> = {
  [K in keyof T & string]: `${K}:${T[K][number]}`;
}[keyof T & string];

export type UsageEvent =
  | "open"
  | `screen:${(typeof SCREENS)[number]}`
  | `solve:${(typeof PUZZLES)[number]}`
  | `trainer:${(typeof TRAINERS)[number]}`
  | "import"
  | "export"
  | "account:signup"
  | "account:signin"
  | "sync:first"
  | `timer:${(typeof TIMER_KINDS)[number]}`
  | `settings:${Values<typeof COUNTED_SETTINGS>}`;

/** Every name there is. */
export const USAGE_EVENTS: ReadonlySet<string> = new Set<string>([
  "open",
  ...SCREENS.map((name) => `screen:${name}`),
  ...PUZZLES.map((name) => `solve:${name}`),
  ...TRAINERS.map((name) => `trainer:${name}`),
  "import",
  "export",
  "account:signup",
  "account:signin",
  "sync:first",
  ...TIMER_KINDS.map((name) => `timer:${name}`),
  ...Object.entries(COUNTED_SETTINGS).flatMap(([key, values]) =>
    values.map((value) => `settings:${key}:${value}`),
  ),
]);

export function isUsageEvent(name: unknown): name is UsageEvent {
  return typeof name === "string" && USAGE_EVENTS.has(name);
}

/** The most one send may hold: its bytes, its names, and one name's count. */
export const USAGE_LIMITS = { bytes: 8192, names: 64, count: 1000 } as const;

/** `1.0.2`, or with the build's commit: `1.0.2+d196a2d`. */
const VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}(\+[0-9a-f]{7,12})?$/;

export type UsageBatch = {
  surface: Surface;
  version: string;
  language: (typeof LANGUAGES)[number];
  counts: Partial<Record<UsageEvent, number>>;
};

/**
 * A batch as the server takes it, or null. Anything not on the list, an unknown key, a
 * count that is not a whole number from 1 to the cap, or too many names, refuses the
 * whole batch: nothing in it is counted.
 */
export function readUsageBatch(value: unknown): UsageBatch | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { surface, version, language, counts, ...rest } = value as Record<
    string,
    unknown
  >;
  if (Object.keys(rest).length > 0) return null;
  if (!SURFACES.includes(surface as Surface)) return null;
  if (typeof version !== "string" || !VERSION.test(version)) return null;
  if (!LANGUAGES.includes(language as UsageBatch["language"])) return null;
  if (!counts || typeof counts !== "object" || Array.isArray(counts))
    return null;
  const entries = Object.entries(counts);
  if (entries.length === 0 || entries.length > USAGE_LIMITS.names) return null;
  for (const [name, count] of entries)
    if (
      !isUsageEvent(name) ||
      typeof count !== "number" ||
      !Number.isInteger(count) ||
      count < 1 ||
      count > USAGE_LIMITS.count
    )
      return null;
  return {
    surface: surface as Surface,
    version,
    language: language as UsageBatch["language"],
    counts: Object.fromEntries(entries) as UsageBatch["counts"],
  };
}
