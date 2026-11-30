import {
  type CrossColour,
  crossColourOfFace,
  EVENTS,
  type EventId,
  eventInfo,
  isCrossColour,
} from "@cubehaus/core";
import {
  DEFAULT_HOLDING,
  holdingFaces,
  isHolding,
} from "@cubehaus/cube/holding";
import { browserLanguage } from "./browser-language";
import type { TrainingProfile } from "./scramble/training-client";
import { type SlotPreferences, statId } from "./session-stats";
import { isThemeChoice, type ThemeChoice } from "./theme";
import {
  cleanSizes,
  DEFAULT_SIZES,
  isViewSizes,
  type ViewSizes,
  viewSizesKey,
} from "./view-size";

export type Layout = "lift" | "times" | "focus";

export function isLayout(value: unknown): value is Layout {
  return value === "lift" || value === "times" || value === "focus";
}

// What the person can change, with the official choice as the default. A
// value is stored as JSON under `settings.global`, per event under
// `settings.event.<event>` and per session under `settings.session.<id>`; the
// session's value wins, then its event's. A choice made for a session is also
// its event's default, so a new Blindfolded session starts as the last one was
// set. Anything unknown or malformed falls back to the default and never throws.

export const splitPresets = {
  three: ["Cross", "F2L", "LL"],
  four: ["Cross", "F2L", "OLL", "PLL"],
} as const;

export const splitNameLimit = 12;
export type SplitSetting =
  | keyof typeof splitPresets
  | { names: string[] }
  | null;

export function allowsSplits(
  event: EventId,
  entry: Settings["entry"],
): boolean {
  return entry === "timer" && eventInfo(event).kind === "time";
}

export function hasSplitPresets(event: EventId): boolean {
  return event === "333" || event === "333oh" || event === "333bf";
}

export function activeSplitNames(
  event: EventId,
  { entry, splits }: Pick<Settings, "entry" | "splits">,
): readonly string[] | undefined {
  if (!splits || !allowsSplits(event, entry)) return;
  if (typeof splits === "object") return splits.names;
  if (hasSplitPresets(event)) return splitPresets[splits];
}

export interface Settings {
  language: "en" | "ru";
  algorithms: boolean;
  theme: ThemeChoice;
  // "official" follows the event: 15 s, none for blindfolded and Fewest Moves.
  inspection: "official" | "off";
  calls: "off" | "tick" | "voice";
  startMode: "space" | "two-hand";
  holdMs: number; // 0 to 1000
  precision: 2 | 3;
  running: "hundredths" | "tenths" | "seconds" | "hidden";
  entry: "timer" | "typing";
  splits: SplitSetting;
  picture: boolean;
  statSlots: SlotPreferences;
  layout: Layout;
  recordCue: boolean;
  /** A quiet slot after the stats: how many solves of the session today. */
  today: boolean;
  /** A drill instead of official scrambles; 3×3 sessions only. */
  training: TrainingProfile;
  /** The size of each part of the timer screen; per device, in its own row. */
  sizes: ViewSizes;
  /** The colours held on top and in front while solving (`@cubehaus/cube/holding`). */
  holding: string;
  /** The screen stays on while the app shows (Screen Wake Lock, where there is one). */
  awake: boolean;
  /** The phone app's haptics (feel/haptics.ts); only where there are any. */
  vibration: boolean;
  /**
   * 3×3: `assigned` names the colour to build each cross on, from the colours in play;
   * `any` leaves it to the hand and shows nothing.
   */
  cross: "any" | "assigned";
  /**
   * The colours in play, or null for the colour held at the bottom (`holding`) and its
   * opposite: the holding stays the one place that says which colour is the person's own.
   */
  crossColours: CrossColour[] | null;
  /** What starts and stops the timer on this device: keys and touch, or a timer outside. */
  timerInput: "keys" | "stackmat" | "bluetooth";
}

export const DEFAULT_SETTINGS: Settings = {
  language: "en",
  // On for everyone (2026-11-26): behind a switch three groups of new users never found it.
  algorithms: true,
  theme: "system",
  inspection: "official",
  calls: "off",
  startMode: "space",
  holdMs: 300,
  precision: 2,
  running: "seconds",
  entry: "timer",
  splits: null,
  picture: true,
  statSlots: {},
  layout: "lift",
  recordCue: true,
  today: false,
  training: { request: null },
  sizes: DEFAULT_SIZES,
  holding: DEFAULT_HOLDING,
  awake: true,
  vibration: true,
  cross: "any",
  crossColours: null,
  timerInput: "keys",
};

/**
 * The settings before any choice. The language is the browser's (2026-11-26: a Russian
 * phone got an English welcome it could not change before closing it): Russian when its
 * first language is, English otherwise. Only a chosen language is ever stored, so a
 * stored choice always wins and nothing stored needs to move.
 */
export function defaultSettings(): Settings {
  return { ...DEFAULT_SETTINGS, language: browserLanguage() };
}

const choices: {
  [K in keyof Settings]: (value: unknown) => value is Settings[K];
} = {
  language: (v): v is Settings["language"] => v === "en" || v === "ru",
  algorithms: (v): v is boolean => typeof v === "boolean",
  theme: isThemeChoice,
  inspection: (v): v is Settings["inspection"] =>
    v === "official" || v === "off",
  calls: (v): v is Settings["calls"] =>
    v === "off" || v === "tick" || v === "voice",
  startMode: (v): v is Settings["startMode"] =>
    v === "space" || v === "two-hand",
  holdMs: (v): v is number =>
    typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1000,
  precision: (v): v is Settings["precision"] => v === 2 || v === 3,
  running: (v): v is Settings["running"] =>
    v === "hundredths" || v === "tenths" || v === "seconds" || v === "hidden",
  picture: (v): v is boolean => typeof v === "boolean",
  layout: isLayout,
  recordCue: (v): v is boolean => typeof v === "boolean",
  today: (v): v is boolean => typeof v === "boolean",
  statSlots: (value): value is SlotPreferences =>
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([key, ids]) =>
        /^(lift|times|focus)\.(time|moves|multi)\.(ao5|mo3|bo5|bo3|bo2|bo1)$/.test(
          key,
        ) &&
        Array.isArray(ids) &&
        ids.length <= 4 &&
        new Set(ids).size === ids.length &&
        ids.every(statId),
    ),
  entry: (v): v is Settings["entry"] => v === "timer" || v === "typing",
  splits: (v): v is SplitSetting =>
    v === null ||
    v === "three" ||
    v === "four" ||
    (!!v &&
      typeof v === "object" &&
      "names" in v &&
      Array.isArray(v.names) &&
      v.names.length >= 2 &&
      v.names.length <= 6 &&
      v.names.every(
        (name) =>
          typeof name === "string" &&
          name.trim().length > 0 &&
          name.length <= splitNameLimit,
      )),
  training: isTrainingProfile,
  sizes: isViewSizes,
  holding: isHolding,
  awake: (v): v is boolean => typeof v === "boolean",
  vibration: (v): v is boolean => typeof v === "boolean",
  cross: (v): v is Settings["cross"] => v === "any" || v === "assigned",
  timerInput: (v): v is Settings["timerInput"] =>
    v === "keys" || v === "stackmat" || v === "bluetooth",
  crossColours: (v): v is Settings["crossColours"] =>
    v === null ||
    (Array.isArray(v) &&
      v.length >= 1 &&
      v.length <= 6 &&
      new Set(v).size === v.length &&
      v.every(isCrossColour)),
};

/**
 * The colours in play, the person's own first: the colour held at the bottom (with
 * yellow on top, white) when it is among them. With none chosen, that colour and its
 * opposite.
 */
export function coloursInPlay(
  settings: Pick<Settings, "holding" | "crossColours">,
): CrossColour[] {
  const faces = holdingFaces(settings.holding);
  const main = crossColourOfFace(faces.D);
  const chosen = settings.crossColours ?? [main, crossColourOfFace(faces.U)];
  return chosen.includes(main)
    ? [main, ...chosen.filter((colour) => colour !== main)]
    : [...chosen];
}

const FACE_NAMES = ["U", "L", "F", "R", "B", "D"];
const isLength = (v: unknown, most: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= most;

/** A drill as stored: anything not quite right falls back to official scrambles. */
export function isTrainingProfile(value: unknown): value is TrainingProfile {
  if (!value || typeof value !== "object" || !("request" in value))
    return false;
  const request = (value as { request: unknown }).request;
  if (request === null)
    return (
      !("choice" in value) || (value as { choice: unknown }).choice === true
    );
  if (!request || typeof request !== "object") return false;
  const r = request as Record<string, unknown>;
  switch (r.kind) {
    case "easy-cross":
      return FACE_NAMES.includes(r.face as string) && isLength(r.length, 8);
    case "easy-xcross":
      return FACE_NAMES.includes(r.face as string) && isLength(r.length, 6);
    case "cross-solved":
      return FACE_NAMES.includes(r.face as string);
    case "edges-only":
    case "corners-only":
    case "two-gen":
      return true;
    case "oll":
    case "pll":
    case "ll":
      return (
        Array.isArray(r.caseIds) &&
        r.caseIds.length <= 4000 &&
        r.caseIds.every(
          (id) => typeof id === "string" && id.startsWith(`${r.kind}-`),
        )
      );
    default:
      return false;
  }
}

// Keep only the fields that hold a valid value.
export function cleanSettings(value: unknown): Partial<Settings> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return {};
  const out: Partial<Record<keyof Settings, unknown>> = {};
  for (const key of Object.keys(choices) as (keyof Settings)[]) {
    const field = (value as Record<string, unknown>)[key];
    if (choices[key](field)) out[key] = field;
  }
  return out as Partial<Settings>;
}

export function parseStoredSettings(text: string | null): Partial<Settings> {
  if (text === null) return {};
  try {
    return cleanSettings(JSON.parse(text));
  } catch {
    return {};
  }
}

function parseSizes(text: string | null): ViewSizes {
  try {
    return cleanSizes(text === null ? null : JSON.parse(text));
  } catch {
    return DEFAULT_SIZES;
  }
}

export function resolveSettings(
  global: Partial<Settings>,
  session: Partial<Settings>,
): Settings {
  const device = { ...defaultSettings(), ...cleanSettings(global) };
  const own = cleanSettings(session);
  return {
    ...device,
    ...own,
    algorithms: device.algorithms,
    picture: device.picture,
    statSlots: device.statSlots,
    layout: device.layout,
    recordCue: device.recordCue,
    today: device.today,
    theme: device.theme,
    sizes: device.sizes,
    timerInput: device.timerInput,
    vibration: device.vibration,
    splits: own.splits ?? null,
  };
}

export const globalSettingsKey = "settings.global";
export const sessionSettingsKey = (sessionId: string) =>
  `settings.session.${sessionId}`;
export const eventSettingsKey = (event: EventId) => `settings.event.${event}`;

interface SettingsStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export async function loadSettings(
  store: SettingsStore,
  sessionId: string,
  event?: EventId,
): Promise<Settings> {
  const [global, forEvent, session, sizes] = await Promise.all([
    store.get(globalSettingsKey),
    event === undefined ? null : store.get(eventSettingsKey(event)),
    store.get(sessionSettingsKey(sessionId)),
    store.get(viewSizesKey),
  ]);
  const own = parseStoredSettings(session);
  return resolveSettings(
    { ...parseStoredSettings(global), sizes: parseSizes(sizes) },
    {
      ...parseStoredSettings(forEvent),
      ...own,
      splits: own.splits ?? null,
    },
  );
}

// Change one field globally, or for one session (and its event's default).
export async function changeSetting<K extends keyof Settings>(
  store: SettingsStore,
  key: K,
  value: Settings[K],
  sessionId?: string,
  event?: EventId,
): Promise<void> {
  if (!choices[key](value)) throw new RangeError(`Not a valid ${key}`);
  if (key === "sizes") {
    await store.set(viewSizesKey, JSON.stringify(value));
    return;
  }
  const device =
    sessionId === undefined ||
    key === "algorithms" ||
    key === "picture" ||
    key === "theme" ||
    key === "statSlots" ||
    key === "layout" ||
    key === "recordCue" ||
    key === "today" ||
    key === "vibration" ||
    key === "timerInput";
  const keys = device
    ? [globalSettingsKey]
    : [
        sessionSettingsKey(sessionId),
        ...(event === undefined || key === "splits"
          ? []
          : [eventSettingsKey(event)]),
      ];
  for (const storeKey of keys) {
    const current = parseStoredSettings(await store.get(storeKey));
    await store.set(storeKey, JSON.stringify({ ...current, [key]: value }));
  }
}

/**
 * Settings › Reset all settings: every setting, the sizes and each session's and event's
 * own choices back to their defaults in one transaction. The language stays, so the page
 * still reads in the person's own; solves, sessions and the theme file are not settings.
 */
export async function resetAllSettings(
  store: SettingsStore & {
    setAll(values: Readonly<Record<string, string>>): Promise<void>;
  },
  sessionIds: readonly string[],
  extra: Readonly<Record<string, string>> = {},
): Promise<Record<string, string>> {
  const { language } = parseStoredSettings(await store.get(globalSettingsKey));
  const reset: Record<string, string> = {
    [globalSettingsKey]: JSON.stringify(language ? { language } : {}),
    [viewSizesKey]: JSON.stringify(DEFAULT_SIZES),
    ...Object.fromEntries(
      EVENTS.map((event) => [eventSettingsKey(event.id), "{}"]),
    ),
    ...Object.fromEntries(
      sessionIds.map((id) => [sessionSettingsKey(id), "{}"]),
    ),
    ...extra,
  };
  // What stood before, for Undo: a key never written reads as its default after the
  // reset as well, so it keeps the reset's value.
  const before: Record<string, string> = {};
  for (const [key, value] of Object.entries(reset))
    before[key] = (await store.get(key)) ?? value;
  await store.setAll(reset);
  return before;
}
