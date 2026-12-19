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
  type FaceLetter,
  frontsFor,
  holdingFaces,
  isHolding,
} from "@cubehaus/cube/holding";
import { type AccentChoice, isAccentChoice } from "./accent";
import { browserLanguage } from "./browser-language";
import { type MenuId, validHiddenMenus } from "./menu-visibility";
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

// What the person can change, with the official choice as the default. A value is stored
// as JSON under `settings.global`. The settings of solving itself (`scopedSettings`:
// inspection, time entry, the drill, the cross colour, the parts) hold for every session:
// their one value is in `settings.global` too, except the parts, whose names belong to a
// puzzle and so stand under `settings.event.<event>`. A session the person has set apart
// keeps its own copy of them under `settings.session.<id>`, which then wins there; a
// session with none of them stored follows the shared values. Anything unknown or
// malformed falls back to the default and never throws.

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
  hiddenMenus: MenuId[];
  minimalToolbar: boolean;
  theme: ThemeChoice;
  accent: AccentChoice;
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
  /**
   * `fixed`: the person always solves with `holding`'s front colour in front, and the cross
   * trainers' answers are written for it. `any`: they turn the cube to whichever side suits
   * the cross, and each answer is written for its quickest front (the front still sets
   * how pictures are drawn).
   */
  front: "any" | "fixed";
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
  /** A 3×3 solve's window says what the algorithm base would have done (advice/). */
  advice: boolean;
  /** Its lines stand open in every solve's window once the person has opened them. */
  adviceOpen: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  language: "en",
  // On for everyone (2026-11-26): behind a switch three groups of new users never found it.
  algorithms: true,
  hiddenMenus: [],
  minimalToolbar: false,
  theme: "system",
  accent: "green",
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
  front: "any",
  awake: true,
  vibration: true,
  cross: "any",
  crossColours: null,
  timerInput: "keys",
  advice: true,
  adviceOpen: false,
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
  hiddenMenus: validHiddenMenus,
  minimalToolbar: (v): v is boolean => typeof v === "boolean",
  algorithms: (v): v is boolean => typeof v === "boolean",
  theme: isThemeChoice,
  accent: isAccentChoice,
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
  advice: (v): v is boolean => typeof v === "boolean",
  adviceOpen: (v): v is boolean => typeof v === "boolean",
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
  front: (v): v is Settings["front"] => v === "any" || v === "fixed",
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

/**
 * The settings of solving itself: one value for every session, and a copy of its own for
 * a session set apart (the comment at the top of this file).
 */
export const scopedSettings = [
  "inspection",
  "entry",
  "cross",
  "crossColours",
  "training",
  "splits",
] as const satisfies readonly (keyof Settings)[];
type Scoped = (typeof scopedSettings)[number];
const isScoped = (key: keyof Settings): key is Scoped =>
  (scopedSettings as readonly string[]).includes(key);

function scopedOf(settings: Partial<Settings>): Partial<Settings> {
  const out: Partial<Record<keyof Settings, unknown>> = {};
  for (const key of scopedSettings)
    if (Object.hasOwn(settings, key)) out[key] = settings[key];
  return out as Partial<Settings>;
}

function withoutScoped(settings: Partial<Settings>): Partial<Settings> {
  const out: Partial<Record<keyof Settings, unknown>> = { ...settings };
  for (const key of scopedSettings) delete out[key];
  return out as Partial<Settings>;
}

/** A session is set apart when its row holds a value of its own for any of them. */
export function hasOwnSettings(session: Partial<Settings>): boolean {
  return scopedSettings.some((key) => Object.hasOwn(session, key));
}

/**
 * The settings in force: the defaults, the shared values, the puzzle's parts, then what a
 * session set apart keeps of its own. Only the settings of solving can be a session's.
 */
export function resolveSettings(
  global: Partial<Settings>,
  session: Partial<Settings>,
  forEvent: Partial<Settings> = {},
): Settings {
  const stored = cleanSettings(global);
  const shared = {
    ...defaultSettings(),
    // Stored before the choice of front existed: a front other than the top's first was
    // picked by hand, and stays the person's fixed front.
    ...(stored.holding && !stored.front && pickedFront(stored.holding)
      ? { front: "fixed" as const }
      : {}),
    ...stored,
  };
  return {
    ...shared,
    splits: cleanSettings(forEvent).splits ?? null,
    ...scopedOf(cleanSettings(session)),
  };
}

function pickedFront(holding: string): boolean {
  return holding[1] !== frontsFor(holding[0] as FaceLetter)[0];
}

export const globalSettingsKey = "settings.global";
export const sessionSettingsKey = (sessionId: string) =>
  `settings.session.${sessionId}`;
export const eventSettingsKey = (event: EventId) => `settings.event.${event}`;
/**
 * Says the stored settings are in the shape above (`scopeVersion`). Before it, every
 * choice made in a session was written to that session and to its event, and nothing was
 * shared; `migrateSessionScope` moves such rows over once.
 */
export const scopeKey = "settings.scope";
export const scopeVersion = "2";

interface SettingsStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}
type BatchStore = SettingsStore & {
  setAll(values: Readonly<Record<string, string>>): Promise<void>;
};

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
  return resolveSettings(
    { ...parseStoredSettings(global), sizes: parseSizes(sizes) },
    parseStoredSettings(session),
    parseStoredSettings(forEvent),
  );
}

/** Whether this session is set apart: it keeps its own settings of solving. */
export async function sessionIsApart(
  store: SettingsStore,
  sessionId: string,
): Promise<boolean> {
  return hasOwnSettings(
    parseStoredSettings(await store.get(sessionSettingsKey(sessionId))),
  );
}

/**
 * Sets a session apart, with a copy of every setting of solving as it stands for it now
 * (so nothing changes at that moment), or brings it back to the shared values by
 * dropping its copy.
 */
export async function setSessionApart(
  store: SettingsStore,
  sessionId: string,
  event: EventId,
  apart: boolean,
): Promise<void> {
  const key = sessionSettingsKey(sessionId);
  const stored = parseStoredSettings(await store.get(key));
  const next = apart
    ? { ...stored, ...scopedOf(await loadSettings(store, sessionId, event)) }
    : withoutScoped(stored);
  await store.set(key, JSON.stringify(next));
  await store.set(scopeKey, scopeVersion);
}

// Change one field. A setting of solving, given its session: for that session when it
// is set apart, otherwise for every session (the parts: every session of the puzzle).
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
  let storeKey = globalSettingsKey;
  if (isScoped(key) && sessionId !== undefined) {
    const own = sessionSettingsKey(sessionId);
    if (hasOwnSettings(parseStoredSettings(await store.get(own))))
      storeKey = own;
    else if (key === "splits" && event !== undefined)
      storeKey = eventSettingsKey(event);
    // The parts with no puzzle named have nowhere shared to stand: the session's own.
    else if (key === "splits") storeKey = own;
    await store.set(scopeKey, scopeVersion);
  }
  const current = parseStoredSettings(await store.get(storeKey));
  await store.set(storeKey, JSON.stringify({ ...current, [key]: value }));
}

/** Where each setting of solving has a meaning: the others are not counted for a puzzle. */
function applies(key: Scoped, event: EventId): boolean {
  const info = eventInfo(event);
  if (key === "inspection") return info.inspectionMs !== null;
  if (key === "entry" || key === "splits") return info.kind === "time";
  return event === "333";
}

/** The value most of them hold; among equals the one that stood before, then the first. */
function mostCommon<T>(values: readonly T[], standing: T): T {
  const counts = new Map<string, { value: T; count: number }>();
  for (const value of values) {
    const id = JSON.stringify(value);
    const entry = counts.get(id) ?? { value, count: 0 };
    entry.count++;
    counts.set(id, entry);
  }
  let best: { value: T; count: number } | undefined;
  for (const entry of counts.values())
    if (
      !best ||
      entry.count > best.count ||
      (entry.count === best.count &&
        JSON.stringify(entry.value) === JSON.stringify(standing))
    )
      best = entry;
  return best ? best.value : standing;
}

/**
 * Moves settings stored the earlier way (each session its own values, with its event's
 * as a fallback) to the shared shape, once, changing what no session has in force. The
 * shared value of each setting becomes the one most of the person's sessions use (with
 * one session, simply its own), so those sessions follow it and are no longer apart; a
 * session that differs anywhere keeps a full copy of its own. Returns whether it wrote.
 */
export async function migrateSessionScope(
  store: BatchStore,
  sessions: readonly { id: string; event: EventId }[],
): Promise<boolean> {
  if ((await store.get(scopeKey)) === scopeVersion) return false;
  const global = parseStoredSettings(await store.get(globalSettingsKey));
  const events = new Map<EventId, Partial<Settings>>();
  for (const { id } of EVENTS)
    events.set(id, parseStoredSettings(await store.get(eventSettingsKey(id))));
  const stored = new Map<string, Partial<Settings>>();
  for (const { id } of sessions)
    stored.set(
      id,
      parseStoredSettings(await store.get(sessionSettingsKey(id))),
    );
  // Nothing in the earlier shape: a new device, or one that only ever used this one.
  if (
    ![...stored.values()].some(hasOwnSettings) &&
    ![...events.values()].some(hasOwnSettings)
  )
    return false;
  const base = { ...DEFAULT_SETTINGS, ...global };
  // What each session had in force: its own, else its event's, else the global value;
  // the parts only ever its own.
  const inForce = new Map<string, Settings>();
  for (const { id, event } of sessions) {
    const own = stored.get(id) ?? {};
    inForce.set(id, {
      ...base,
      ...scopedOf(events.get(event) ?? {}),
      ...scopedOf(own),
      splits: own.splits ?? null,
    });
  }
  const shared: Partial<Record<Scoped, unknown>> = {};
  for (const key of scopedSettings) {
    if (key === "splits") continue;
    const counted = sessions.filter(({ event }) => applies(key, event));
    shared[key] = mostCommon(
      counted.map(({ id }) => (inForce.get(id) as Settings)[key]),
      base[key],
    );
  }
  const parts = new Map<EventId, SplitSetting>();
  for (const { id } of EVENTS)
    parts.set(
      id,
      mostCommon(
        sessions
          .filter(({ event }) => event === id)
          .map((session) => (inForce.get(session.id) as Settings).splits),
        null,
      ),
    );
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  const writes: Record<string, string> = {
    [scopeKey]: scopeVersion,
    [globalSettingsKey]: JSON.stringify({
      ...withoutScoped(global),
      ...shared,
    }),
  };
  for (const [event, row] of events) {
    const split = parts.get(event) ?? null;
    const next = { ...withoutScoped(row), ...(split ? { splits: split } : {}) };
    if (!same(next, row))
      writes[eventSettingsKey(event)] = JSON.stringify(next);
  }
  for (const { id, event } of sessions) {
    const row = stored.get(id) ?? {};
    const mine = inForce.get(id) as Settings;
    const differs = scopedSettings.some(
      (key) =>
        applies(key, event) &&
        !same(
          mine[key],
          key === "splits" ? (parts.get(event) ?? null) : shared[key],
        ),
    );
    const next = differs ? { ...row, ...scopedOf(mine) } : withoutScoped(row);
    if (!same(next, row)) writes[sessionSettingsKey(id)] = JSON.stringify(next);
  }
  await store.setAll(writes);
  return true;
}

/**
 * Settings › Reset all settings: every setting, the sizes and each session's and event's
 * own choices back to their defaults in one transaction. The language stays, so the page
 * still reads in the person's own; solves, sessions and the theme file are not settings.
 */
export async function resetAllSettings(
  store: BatchStore,
  sessionIds: readonly string[],
  extra: Readonly<Record<string, string>> = {},
): Promise<Record<string, string>> {
  const { language } = parseStoredSettings(await store.get(globalSettingsKey));
  const reset: Record<string, string> = {
    [globalSettingsKey]: JSON.stringify(language ? { language } : {}),
    [viewSizesKey]: JSON.stringify(DEFAULT_SIZES),
    [scopeKey]: scopeVersion,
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
