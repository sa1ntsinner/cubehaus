/**
 * Usage counts (DESIGN.md, Usage counts): how often each screen and feature is used, as
 * sums of the names in usage/events.ts, sent to cubehaus.app's own server. Nothing is
 * stored on the device for it and nothing identifies the person: the page keeps the
 * counts in memory, sends them at most every 30 seconds and when it is left, and drops
 * them if the send fails. Off in Settings › Data, and off whenever the browser asks
 * sites not to track (Global Privacy Control, Do Not Track): then no request is made.
 * Test and development builds count only when a test turns it on.
 */
import { apiFetch } from "../account/transport";
import { inDesktopApp } from "../db/native";
import { inPhoneApp } from "../phone-app";
import { isF2lSet } from "../trainers/cube-sets";
import { SECTIONS } from "../trainers/practice-stack";
import {
  isUsageEvent,
  PUZZLES,
  type Surface,
  TRAINERS,
  USAGE_LIMITS,
  type UsageBatch,
  type UsageEvent,
} from "./events";

declare const __CUBEHAUS_VERSION__: string;
declare const __CUBEHAUS_COMMIT__: string;

const PATH = "/api/usage";
const EVERY_MS = 30_000;
/** The person's choice, on this device only: stored only when it is off. */
const OFF_KEY = "cubehaus.usage";

const pending = new Map<UsageEvent, number>();
let timer: ReturnType<typeof setTimeout> | undefined;
let listening = false;
const watchers = new Set<() => void>();

/** Test builds: a spec turns counting on with `window.cubehausUsageTest = true`. */
function testBuild() {
  return import.meta.env.VITE_TEST_HOOKS === "1" || import.meta.env.DEV;
}

/** The browser asks sites not to track: Global Privacy Control, or Do Not Track. */
export function browserSaysNo(): boolean {
  const nav = globalThis.navigator as
    | (Navigator & { globalPrivacyControl?: boolean })
    | undefined;
  return nav?.globalPrivacyControl === true || nav?.doNotTrack === "1";
}

// Do not lose a refusal if a private or full store rejects the write.
let refusedHere = false;

export function usageChosen(): boolean {
  try {
    return (
      !refusedHere &&
      !!globalThis.localStorage &&
      globalThis.sessionStorage?.getItem(OFF_KEY) !== "off" &&
      localStorage.getItem(OFF_KEY) !== "off"
    );
  } catch {
    return false;
  }
}

export const temporaryRefusal = () => refusedHere;
export function chooseUsage(on: boolean): void {
  if (!on) refusedHere = true;
  try {
    if (on) localStorage.removeItem(OFF_KEY);
    else localStorage.setItem(OFF_KEY, "off");
    refusedHere = !on && localStorage.getItem(OFF_KEY) !== "off";
  } catch {
    refusedHere = true;
  }
  try {
    if (refusedHere) globalThis.sessionStorage?.setItem(OFF_KEY, "off");
    else globalThis.sessionStorage?.removeItem(OFF_KEY);
  } catch {
    // When both stores are blocked the refusal still covers this page.
  }
  if (!on) {
    pending.clear();
    clearTimeout(timer);
    timer = undefined;
  }
  for (const watcher of watchers) watcher();
}

export function watchUsage(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

/** Whether counts are kept and sent now. */
export function counting(): boolean {
  if (typeof window === "undefined") return false;
  if (
    testBuild() &&
    (window as { cubehausUsageTest?: boolean }).cubehausUsageTest !== true
  )
    return false;
  return usageChosen() && !browserSaysNo();
}

function surface(): Surface {
  if (inPhoneApp()) return "ios";
  if (inDesktopApp()) return "desktop";
  return "web";
}

function version(): string {
  const commit = /^[0-9a-f]{7,12}$/.test(__CUBEHAUS_COMMIT__)
    ? `+${__CUBEHAUS_COMMIT__}`
    : "";
  return `${__CUBEHAUS_VERSION__}${commit}`;
}

/** One more of a named action. */
export function count(event: UsageEvent): void {
  if (!isUsageEvent(event) || !counting()) return;
  pending.set(
    event,
    Math.min((pending.get(event) ?? 0) + 1, USAGE_LIMITS.count),
  );
  listen();
  timer ??= setTimeout(() => {
    timer = undefined;
    send();
  }, EVERY_MS);
}

/** Sends what is held, once, and forgets it whether or not it arrives. */
function send(): void {
  clearTimeout(timer);
  timer = undefined;
  if (pending.size === 0) return;
  if (!counting()) {
    pending.clear();
    return;
  }
  const language = document.documentElement.lang === "ru" ? "ru" : "en";
  const batch: UsageBatch = {
    surface: surface(),
    version: version(),
    language,
    counts: Object.fromEntries(
      [...pending].slice(0, USAGE_LIMITS.names),
    ) as UsageBatch["counts"],
  };
  pending.clear();
  const body = JSON.stringify(batch);
  // The apps send through their own code, to cubehaus.app (account/transport.ts).
  if (surface() !== "web") {
    void apiFetch(PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    }).catch(() => {});
    return;
  }
  const blob = new Blob([body], { type: "application/json" });
  try {
    if (navigator.sendBeacon?.(PATH, blob)) return;
  } catch {}
  void fetch(PATH, {
    method: "POST",
    body: blob,
    keepalive: true,
    credentials: "omit",
  }).catch(() => {});
}

function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener("pagehide", send);
  // A phone may never fire pagehide for a page put away: hidden is the last sure moment.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") send();
  });
}

/**
 * A screen's name for an address (`#/settings/data`, `#/u/someone`): only the fixed words
 * of usage/events.ts, never a handle, a token or any other part of the address.
 */
export function screenOf(hash: string): UsageEvent {
  const [, first = "", second = ""] = hash.split(/[/?]/);
  const name = (screen: string) => `screen:${screen}` as UsageEvent;
  if (hash === "" || hash === "#" || hash === "#/") return name("timer");
  if (!hash.startsWith("#/")) return name("other");
  if (first === "settings") {
    const section = `settings-${second}`;
    return isUsageEvent(`screen:${section}`)
      ? (`screen:${section}` as UsageEvent)
      : name("settings");
  }
  if (first === "profile")
    return name(second === "edit" ? "profile-edit" : "profile");
  if (first === "u") return name("profile-other");
  const plain = `screen:${first}`;
  return isUsageEvent(plain) ? (plain as UsageEvent) : name("other");
}

/** The trainer an address opens (`#/trainers/pll/practice`), or null. */
export function trainerOf(hash: string): UsageEvent | null {
  const [, first, item = ""] = hash.split(/[/?]/);
  // Find, the other sets and a set's list of drills are Practice's own, and so were an
  // older build's.
  if (
    first !== "trainers" ||
    !item ||
    ["all", "sets", "review", "worst", "mistakes", ...SECTIONS].includes(item)
  )
    return null;
  const id = (TRAINERS as readonly string[]).includes(item)
    ? item
    : // A slot's set or last slot's drilled on the cube (`f2l-left`) is F2L's; any
      // other set is one of More's.
      isF2lSet(item)
      ? "f2l"
      : item && item !== "practice" && item !== "guide"
        ? "more"
        : "cross";
  return `trainer:${id}` as UsageEvent;
}

let lastScreen: UsageEvent | null = null;
let lastTrainer: UsageEvent | null = null;
/** An address in view: its screen once per arrival, and the trainer when it changes. */
export function countRoute(hash: string): void {
  const screen = screenOf(hash);
  if (screen !== lastScreen) count(screen);
  lastScreen = screen;
  const trainer = trainerOf(hash);
  if (trainer && trainer !== lastTrainer) count(trainer);
  lastTrainer = trainer;
}

/** A solve was kept: its puzzle only. */
export function countSolve(puzzle: string | undefined): void {
  if (puzzle && (PUZZLES as readonly string[]).includes(puzzle))
    count(`solve:${puzzle}` as UsageEvent);
}

let timedWith: string | null = null;
/** What started the timer, once per page and kind. */
export function countTimer(kind: "stackmat" | "bluetooth" | "keys"): void {
  const named =
    kind !== "keys"
      ? kind
      : globalThis.matchMedia?.("(hover: none) and (pointer: coarse)").matches
        ? "touch"
        : "keyboard";
  if (named === timedWith) return;
  timedWith = named;
  count(`timer:${named}`);
}

/** A setting changed, where it is one of the few counted, with its value. */
export function countSetting(key: string, value: unknown): void {
  const name = `settings:${key}:${String(value)}`;
  if (isUsageEvent(name)) count(name);
}
