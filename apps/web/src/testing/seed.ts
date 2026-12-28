import {
  type EventId,
  inspectionPenalty,
  isEventId,
  SOLVE_MARKS,
  type Solve,
} from "@cubehaus/core";
import type { Store } from "@cubehaus/storage";
import type { TimerInput, TimerPhase } from "@cubehaus/timer";
import { currentSessionKey, previousSessionKey } from "../db/flow";
import type { BackupMeta, NativeBackups } from "../db/native";
import { type DbState, openDatabase } from "../db/open";
import { OWN_KEY } from "../gear/own-store";
import { targetKey } from "../screens/ProgressTarget";
import {
  DEFAULT_SETTINGS,
  globalSettingsKey,
  type Settings,
} from "../settings";
import { isThemeChoice } from "../theme";
import { customThemeKey, luminance, type ThemeDocument } from "../theme-editor";
import {
  cleanSizes,
  DEFAULT_SIZES,
  VIEW_PARTS,
  type ViewSizes,
  viewSizesKey,
} from "../view-size";
import { seedBests, seedDrills } from "./bests-history";
import { history as madeHistory } from "./coach-history";
import { seedCompetition } from "./competition-seed";
import { gearSeeds } from "./gear-seed";
import { seedAdvice, seedGoals } from "./goals-seed";
import { seedLearn } from "./learn-seed";
import { seedMarks } from "./marks-seed";
import { performanceSolve } from "./performance-data";
import { seededRandom, seededScramble } from "./seeded-scramble";
import { inspectionStates, namedStates, progressHistories } from "./states";
import { seedWeak } from "./weak-seed";

export interface TimerSeed {
  steps: readonly Exclude<TimerInput, { type: "slept" }>[];
  elapsedMs: number;
}

export interface Seed {
  state: string;
  event: EventId;
  name: string;
  settings: Settings;
  phase: TimerPhase;
  timer?: TimerSeed;
  /** The URL's theme: a seeded custom theme's base. */
  base: "dark" | "light";
  /** `rows=N` on an event state: that many made-up solves in its session. */
  rows?: number;
  /** `splits=1`: Cross · F2L · LL on, and the newest solve split into those parts. */
  splits?: boolean;
  /** `splits=steps`: a reconstructed state's solve with a time for each of its steps. */
  steps?: boolean;
  /** `bulk=N`: N more made-up solves, older than the rest, in the open session (a full one). */
  bulk?: number;
  /** `final=MS`: the time a stopped or running state shows, for the figures' shots. */
  final?: number;
}

const stoppedTimes: Partial<Record<string, number>> = {
  stopped: 11_284,
  "cross-line": 11_284,
  "stopped-plus2": 11_284,
  "stopped-dnf": 11_284,
  record: 8_284,
  // A long event's solve still running: past four minutes, and past an hour.
  "running-minutes": 242_870,
  "running-hours": 3_723_450,
};

const rowCounts: Partial<Record<string, number>> = {
  "stat-picker": 60,
  "stat-custom": 60,
  one: 1,
  two: 2,
  long: 1,
  mbld: 1,
  session: 60,
  history: 60,
  today: 12,
  progress: 60,
  browsing: 60,
  "solve-window": 60,
  recon: 60,
  "clean-solve": 60,
  "recon-edit": 60,
  "recon-partial": 60,
  "recon-empty": 60,
  "recon-big": 60,
  "recon-two": 60,
  "recon-seven": 60,
  own: 60,
  repeat: 60,
  "repeat-long": 60,
  comment: 12,
  "average-full": 14,
  "average-four": 14,
  selection: 60,
  move: 60,
  stopped: 12,
  "stopped-plus2": 12,
  "stopped-dnf": 12,
  record: 12,
  "layout-times": 12,
  "layout-focus": 12,
  "quiet-record": 12,
  "wide-time": 12,
  "too-short": 12,
  switch: 12,
  "switch-archive": 12,
  "switch-trash": 12,
  "switch-few": 12,
  "switch-many": 12,
  "switch-folder": 12,
  "switch-group": 12,
  "switch-groups": 12,
  "switch-crowd": 12,
  "switch-new": 12,
  "switch-menu": 12,
  "switch-rename": 12,
  "sizes-large": 12,
  "sizes-small": 12,
  "theme-custom": 12,
  "theme-image": 12,
  "cross-mark": 60,
  "cross-line": 60,
  "settings-cross": 60,
  "drill-cross": 60,
};

/**
 * Colour neutrality's shots: solves in blocks of 12 on white, then yellow, white, … with
 * yellow slower, so the assignment has a history and Progress a gap to show.
 */
const crossStates = new Set([
  "cross-mark",
  "cross-line",
  "settings-cross",
  "drill-cross",
  "progress-cross",
]);

type Arranged = (typeof switchSessions)[number] & { group?: string };
/** One person's sessions as they are kept: a puzzle in many sessions, some of them
 * grouped by what they are for, one with a long name. */
const ownSessions: readonly Arranged[] = [
  { name: "Second scheme", event: "333", timeMs: 11_840, group: "3×3 tests" },
  { name: "PLL time attack", event: "333", timeMs: 31_200, group: "3×3 tests" },
  { name: "Yellow cross", event: "333", timeMs: 12_310, group: "3×3 tests" },
  {
    name: "Two algorithms for the same case, by turns",
    event: "333",
    timeMs: 6_160,
    group: "3×3 tests",
  },
  { name: "Chill", event: "333", timeMs: 12_900 },
  { name: "One-Handed", event: "333oh", timeMs: 19_870, group: "Side events" },
  { name: "Blindfolded", event: "333bf", timeMs: 71_500, group: "Side events" },
  { name: "2×2", event: "222", timeMs: 3_410 },
  { name: "4×4", event: "444", timeMs: 47_020 },
];
/** Forty sessions in twelve groups and beside them. */
const crowdedSessions: readonly Arranged[] = Array.from(
  { length: 40 },
  (_, index) => {
    const events = ["333", "222", "444", "333oh", "pyram", "skewb"] as const;
    const group = index % 14;
    return {
      name:
        index % 9 === 4
          ? `Practice before the open championship ${index + 1}`
          : `Practice ${index + 1}`,
      event: events[index % events.length] ?? "333",
      timeMs: 10_000 + index * 370,
      ...(group < 12
        ? {
            group:
              group === 3
                ? "Everything kept from the first year of cubing"
                : `Group ${group + 1}`,
          }
        : {}),
    };
  },
);

// The switch shows a practice of several puzzles, each session with its last result.
const switchSessions: readonly {
  name: string;
  event: EventId;
  timeMs: number;
  plus2?: number;
  dnf?: boolean;
}[] = [
  { name: "2×2", event: "222", timeMs: 3_871 },
  { name: "OH", event: "333oh", timeMs: 19_402, plus2: 1 },
  { name: "4×4 reduction", event: "444", timeMs: 51_236 },
  { name: "Blindfolded", event: "333bf", timeMs: 94_510, dnf: true },
];

// Where solves can go from the 3×3 session (the move sheet), and one that cannot take them.
const moveSessions: readonly {
  name: string;
  event: EventId;
  timeMs: number;
}[] = [
  { name: "Home", event: "333", timeMs: 11_384 },
  { name: "Comp prep", event: "333", timeMs: 9_917 },
  { name: "2×2", event: "222", timeMs: 3_871 },
];

const fixtureEvents: Partial<Record<string, EventId>> = {
  long: "777",
  fm: "333fm",
  mbld: "333mbf",
  "recon-big": "555",
  "recon-two": "222",
  "recon-seven": "777",
  "average-four": "444",
};

function timerFor(
  state: string,
  final?: number,
): Pick<Seed, "phase" | "timer"> {
  const inspect = inspectionStates[state as keyof typeof inspectionStates];
  if (inspect !== undefined)
    return {
      phase: "inspecting",
      timer: {
        steps: [
          { type: "press", at: -inspect - 10 },
          { type: "release", at: -inspect },
        ],
        elapsedMs: inspect,
      },
    };

  switch (state) {
    case "holding":
      return {
        phase: "holding",
        timer: { steps: [{ type: "press", at: -150 }], elapsedMs: 0 },
      };
    case "ready":
      return {
        phase: "ready",
        timer: {
          steps: [
            { type: "press", at: -300 },
            { type: "tick", at: 0 },
          ],
          elapsedMs: 0,
        },
      };
    case "running":
    case "running-minutes":
    case "running-hours":
    case "cross-line":
    case "stopped":
    case "stopped-plus2":
    case "stopped-dnf":
    case "record":
    case "too-short": {
      const elapsedMs =
        final ?? stoppedTimes[state] ?? (state === "running" ? 8_437 : 42);
      const inspection = stoppedInspection(state);
      const steps: Exclude<TimerInput, { type: "slept" }>[] = [];
      if (inspection !== null) {
        const begins = -elapsedMs - inspection;
        steps.push(
          { type: "press", at: begins - 10 },
          { type: "release", at: begins },
        );
      }
      steps.push(
        { type: "press", at: -elapsedMs - 300 },
        { type: "release", at: -elapsedMs },
      );
      const running = state.startsWith("running");
      if (!running) steps.push({ type: "press", at: 0 });
      return {
        phase: running ? "running" : state === "too-short" ? "idle" : "stopped",
        timer: { steps, elapsedMs },
      };
    }
    case "drill-choice":
    case "drill-choice-result":
      return {
        phase: "inspecting",
        timer: {
          steps: [
            { type: "press", at: -4_010 },
            { type: "release", at: -4_000 },
          ],
          elapsedMs: 4_000,
        },
      };
    default:
      return { phase: "idle" };
  }
}

export function parseSeed(search: string): Seed | undefined {
  const params = new URLSearchParams(search);
  const state = params.get("state");
  if (!state) return undefined;
  const eventState = state.startsWith("event-") ? state.slice(6) : "";
  if (
    !isEventId(eventState) &&
    !(namedStates as readonly string[]).includes(state)
  )
    return undefined;
  const event = isEventId(eventState)
    ? eventState
    : (fixtureEvents[state] ?? "333");
  const theme = params.get("theme");
  const final = Number(params.get("final"));
  const timer = timerFor(state, final > 0 ? final : undefined);
  const rows = Number(params.get("rows"));
  return {
    ...(eventState && rows > 0 ? { rows: Math.min(60, rows) } : {}),
    ...(params.get("splits") === "1" ? { splits: true } : {}),
    ...(params.get("splits") === "steps" ? { steps: true } : {}),
    ...(final > 0 ? { final } : {}),
    ...(Number(params.get("bulk")) > 0
      ? { bulk: Math.min(20_000, Math.floor(Number(params.get("bulk")))) }
      : {}),
    state,
    event,
    base: theme === "light" ? "light" : "dark",
    name:
      state === "long"
        ? "Seven by seven practice — Saturday evening session number 01"
        : state === "progress-scopes"
          ? "A"
          : params.get("lang") === "ru"
            ? "Тренировка"
            : "Practice",
    settings: {
      ...DEFAULT_SETTINGS,
      algorithms:
        params.get("algorithms") === "1" || /^(train|learn)-/.test(state),
      theme: customStates.has(state)
        ? "custom"
        : isThemeChoice(theme)
          ? theme
          : "system",
      language: params.get("lang") === "ru" ? "ru" : "en",
      calls: "off",
      startMode: state.startsWith("two-hand-") ? "two-hand" : "space",
      layout:
        state === "layout-times"
          ? "times"
          : state === "layout-focus"
            ? "focus"
            : "lift",
      recordCue: state !== "quiet-record",
      today: state === "today",
      sizes: sizesFor(state, params.get("sizes")),
      // White on top for these shots; the rest keep the default, yellow on top.
      holding: state.endsWith("-white") ? "UF" : "DF",
      precision: state === "wide-time" ? 3 : 2,
      // The widest running figure under ten minutes: `4:02.87`.
      ...(state === "running-minutes" && { running: "hundredths" as const }),
      // `running=hidden` and the others: what the running time shows.
      ...(isRunning(params.get("running")) && {
        running: params.get("running") as Settings["running"],
      }),
      splits: params.get("splits") === "1" ? "three" : DEFAULT_SETTINGS.splits,
      inspection:
        state.startsWith("two-hand-") ||
        (timer.timer &&
          timer.phase !== "inspecting" &&
          stoppedInspection(state) === null)
          ? "off"
          : "official",
      entry: state === "entry" || state === "entry-error" ? "typing" : "timer",
      cross: crossStates.has(state) ? "assigned" : "any",
      crossColours:
        state === "settings-cross" || state.startsWith("drill-choice")
          ? ["white", "yellow", "green", "blue"]
          : null,
      training: state.startsWith("drill-choice")
        ? { request: null, choice: true }
        : state === "drill-cross"
          ? { request: { kind: "easy-cross", face: "U", length: 4 } }
          : state === "drill-line"
            ? { request: { kind: "easy-xcross", face: "U", length: 3 } }
            : state === "drills" ||
                state === "drill-none" ||
                state === "drills-white"
              ? { request: { kind: "pll", caseIds: [] } }
              : state === "drills-oll"
                ? { request: { kind: "oll", caseIds: [] } }
                : { request: null },
    },
    ...timer,
  };
}

const customStates = new Set(["theme-custom", "theme-image", "settings-theme"]);

/**
 * A custom theme on the URL's theme as its base: a blue-black or paper ground with its
 * own text, and for `theme-image` a soft diagonal picture drawn here.
 */
function seededTheme(state: string, base: "dark" | "light"): ThemeDocument {
  const tokens =
    base === "dark"
      ? {
          ground: "#121820",
          ink: "#ece8e1",
          line: "#1e2631",
          gutter: "#9aa6b2",
        }
      : { ground: "#f8f4ec", ink: "#1d1a16", line: "#efe9dd" };
  if (state !== "theme-image") return { version: 1, base, tokens, image: null };
  const [from, to] =
    base === "dark" ? ["#0f2236", "#2c4f6b"] : ["#e9a56a", "#efd389"];
  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 300;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createLinearGradient(0, 0, 480, 300);
    gradient.addColorStop(0, from);
    gradient.addColorStop(1, to);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 480, 300);
  }
  const data = canvas.toDataURL("image/png").split(",")[1] ?? "";
  const tones = [luminance(from), luminance(to)].sort((a, b) => a - b) as [
    number,
    number,
  ];
  return {
    version: 1,
    base,
    tokens,
    image: {
      mime: "image/png",
      data,
      strength: base === "dark" ? 0.3 : 0.2,
      tones,
    },
  };
}

/** `sizes=70,150,…` sets the parts in VIEW_PARTS order (the layout sweep); a part not
 * given keeps its state's size, a value off the scale falls back to 100. */
function sizesFor(state: string, param: string | null): ViewSizes {
  const base = stateSizes(state);
  if (!param) return base;
  const values = param.split(",").map(Number);
  return cleanSizes(
    Object.fromEntries(
      VIEW_PARTS.map((part, index) => [
        part,
        Number.isInteger(values[index]) ? values[index] : base[part],
      ]),
    ),
  );
}

function stateSizes(state: string): ViewSizes {
  const all = (percent: number): ViewSizes => ({
    scramble: percent,
    picture: percent,
    time: percent,
    averages: percent,
    times: percent,
  });
  if (state === "sizes-large") return all(150);
  if (state === "sizes-small") return all(70);
  return DEFAULT_SIZES;
}

function stoppedInspection(state: string): number | null {
  if (state === "stopped-plus2") return 15_800;
  if (state === "stopped-dnf") return 17_200;
  return null;
}

const sample333 = "R2 U' F2 D L2 B' R U2 F' D2 L B2 U R' D' F L' U B";
const sample777 =
  "3Rw2 Uw' R2 Dw 3Lw2 Bw' R U2 Fw' D2 L 3Bw2 Uw Rw' D' 3Fw L' U B";
const sampleMulti = [
  sample333,
  "F2 U R2 D' L2 B2 R' F U2 L D2 B' U' R2 D F' U L' B2",
  "U2 L' B2 D R' F2 U L2 D' B R2 F' D2 U' L B2 D R U2",
].join("\n");

const sampleBrowsed =
  "D2 B2 U' L2 F2 D' R2 U2 F2 U' B' L' U2 F D' L2 B' R D2 F'";

// A made-up solve with every step on a line of its own, and the scramble it solves
// (packages/cube/src/reconstruction.test.ts builds its solves the same way).
const reconScramble =
  "D2 L2 D L D L' D' L' D' L' D L' F D L D' L' F' L D L' D' L D L' D' R' D R D2 R D' R' D L' D L D' U B R U2 F' L";
const reconSteps = [
  "z2 // inspection",
  "R' F D2 L' B' D' // cross",
  "U R' U' R // 1st pair",
  "U' L U L' // 2nd pair",
  "U2 L' U' L // 3rd pair",
  "U R U' R' U R U' R' // 4th pair",
  "F R U R' U' F' // OLL",
  "R U' R U R U R U' R' U' R2 // PLL",
  "U2 // AUF",
];
// A solve made as the algorithm base makes it (its quickest cross and best pairs, the
// last layer by its best algorithms): Better options has nothing to say of it.
const cleanScramble = "F' B D F' U' B' L' F2 L' D B' U R' B D R' D B2 U' B2";
const cleanSteps = [
  "z2 // inspection",
  "L2 B L' R // cross",
  "B' U B // 1st pair",
  "R U' R' F U2 F' // 2nd pair",
  "U2 R U' R' F' U' F // 3rd pair",
  "B U B' U R' U' R // 4th pair",
  "U' r' U' M' U' R U r' U r // OLL",
  "U' r' F R F' r U2 R' U R U2 R' U2 // PLL",
];
const reconBigScramble =
  "U2 R2 U R U R' U' R' U' R' U R' F U R U' R' F' R U R' U' R U R' U' L' U L U2 L U' L' U R' U R U' D B L D2 F' R Uw' R U' R' Uw Rw U2 Rw' U' Rw U' Rw'";
const reconTwoScramble = "R U2 R' U' R U' R' F2 U' R2";
/** The reconstruction each `recon` state plants on the solve its window opens on. */
const reconTexts: Partial<Record<string, string | null>> = {
  recon: reconSteps.join("\n"),
  "clean-solve": cleanSteps.join("\n"),
  "recon-edit": reconSteps.join("\n"),
  "recon-partial": [...reconSteps.slice(0, 4), "U2 L' U' Lq"].join("\n"),
  "recon-empty": null,
  "recon-big": [
    "Rw U Rw' U Rw U2 Rw' // centers",
    "Uw' R U R' Uw // edges",
    ...reconSteps.slice(1, 4),
  ].join("\n"),
  "recon-two": ["R2 U F2 // layer", "R U R' U R U2 R' // OLL"].join("\n"),
  "recon-seven": [
    "3Rw U 3Rw' U Rw U2 Rw' // centers",
    "3Uw' R U R' 3Uw // edges",
  ].join("\n"),
};

/** The third pair took twice what it should have. */
const stepShares = [
  ["Cross", 0.12],
  ["1st pair", 0.13],
  ["2nd pair", 0.12],
  ["3rd pair", 0.27],
  ["4th pair", 0.12],
  ["OLL", 0.09],
  ["PLL", 0.15],
] as const;

const isRunning = (value: string | null) =>
  value === "hundredths" ||
  value === "tenths" ||
  value === "seconds" ||
  value === "hidden";

export function seededSolves(seed: Seed, sessionId: string): Solve[] {
  const { state, event } = seed;
  if (state === "average-full" || state === "average-four") {
    // Fourteen solves whose last twelve hold all a line can show: a comment, a +2, a
    // DNF and a reconstructed solve, each with a scramble of its own.
    const random = seededRandom(event === "444" ? 44 : 33);
    const times = [
      13_420, 12_880, 11_960, 14_210, 12_050, 10_870, 13_760, 12_340, 11_480,
      15_930, 12_710, 11_240, 13_090, 12_560,
    ];
    return times.map((base, index) => {
      const planted = index === 11;
      const timeMs = event === "444" ? base * 4 : base;
      return {
        id: `average-full-${index + 1}`,
        sessionId,
        event,
        timeMs: planted && event === "333" ? 12_340 : timeMs,
        plus2: index === 10 ? 1 : 0,
        dnf: index === 12,
        scramble:
          planted && event === "333"
            ? reconScramble
            : (seededScramble(event, random) ?? sample333),
        ...(planted && event === "333"
          ? { solution: reconSteps.join("\n") }
          : {}),
        startedAt: Date.UTC(2026, 11, 14, 18, index * 2),
        inspectionMs: null,
        comment:
          index === 13
            ? "Lost the last pair, found it again"
            : index === 9
              ? "pop"
              : null,
        input: "keyboard",
      };
    });
  }
  if (state === "average-window" || state === "average-fallback") {
    const values = [
      [10000, "R"],
      [11000, "U"],
      [12000, "F"],
      [11000, "L"],
      [15000, "D"],
      [1000, "B"],
    ] as const;
    return values.map(([timeMs, scramble], index) => ({
      id: `average-${index + 1}`,
      sessionId,
      event,
      timeMs,
      plus2: index === 3 ? 1 : 0,
      dnf: index === 4,
      scramble,
      startedAt: Date.UTC(2025, 10, 1, 11, Math.min(index, 4)),
      inspectionMs: null,
      comment: null,
      input: "keyboard",
    }));
  }
  let random = 0x2f6b9a1d;
  const count = seed.rows ?? rowCounts[state] ?? 0;
  const history = count === 60;
  const scramble =
    event === "777" ? sample777 : event === "333mbf" ? sampleMulti : sample333;
  const finalTime =
    seed.final ??
    (state === "wide-time"
      ? 599_999
      : state === "quiet-record"
        ? stoppedTimes.record
        : (stoppedTimes[state] ?? (history ? 8_284 : undefined)));
  return Array.from({ length: count }, (_, index) => {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    const newest = index === count - 1;
    const inspectionMs = history
      ? index === 30
        ? 15_800
        : index === 40
          ? 17_200
          : null
      : newest
        ? stoppedInspection(state)
        : null;
    const automatic = inspectionPenalty(inspectionMs);
    // Browsing shows the fifth newest: a +2, a comment and a scramble of its own.
    const planted = state in reconTexts && index === count - 5;
    const browsed =
      (state === "browsing" || state === "solve-window") && index === count - 5;
    const manualPlus2 =
      history && (index === 10 || index === 30 || browsed) ? 1 : 0;
    let timeMs = 12_000 + (random % 8_000);
    const crossColour = crossStates.has(state)
      ? Math.floor(index / 12) % 2
        ? ("yellow" as const)
        : ("white" as const)
      : undefined;
    if (crossColour === "yellow") timeMs = Math.round(timeMs * 1.3);
    if (planted) timeMs = 12_340;
    if (state === "long") timeMs = 3_723_000;
    else if (state === "mbld") timeMs = 1_470_000;
    else if (newest && finalTime !== undefined) timeMs = finalTime;
    else if (!history && index === 0 && state !== "record") timeMs = 10_000;
    return {
      id: `eyes-solve-${index}`,
      sessionId,
      event,
      timeMs,
      plus2: automatic.plus2 + manualPlus2,
      dnf: automatic.dnf,
      inspectionMs,
      scramble: planted
        ? state === "recon-big" || state === "recon-seven"
          ? reconBigScramble
          : state === "recon-two"
            ? reconTwoScramble
            : state === "clean-solve"
              ? cleanScramble
              : reconScramble
        : browsed
          ? sampleBrowsed
          : scramble,
      ...(planted ? { solution: reconTexts[state] ?? null } : {}),
      ...((planted || browsed) && seed.steps
        ? {
            splits: stepShares.map(([name, share], n, all) => ({
              name,
              durationMs:
                n < all.length - 1
                  ? Math.floor(timeMs * share)
                  : all
                      .slice(0, -1)
                      .reduce(
                        (left, [, each]) => left - Math.floor(timeMs * each),
                        timeMs,
                      ),
            })),
          }
        : {}),
      // Solves today are dated by the page's clock: the last minutes before it opened.
      startedAt:
        state === "today"
          ? Date.now() - (count - index) * 90_000
          : Date.UTC(2026, 10, 1) + index * 3_600_000,
      comment: browsed ? "Lost the last pair, found it again" : null,
      input: "keyboard",
      ...(event === "333mbf" ? { cubesSolved: 3, cubesAttempted: 3 } : {}),
      ...(crossColour ? { crossColour } : {}),
      ...(seed.splits && newest
        ? {
            splits: [
              { name: "Cross", durationMs: Math.round(timeMs * 0.18) },
              { name: "F2L", durationMs: Math.round(timeMs * 0.52) },
              {
                name: "LL",
                durationMs:
                  timeMs -
                  Math.round(timeMs * 0.18) -
                  Math.round(timeMs * 0.52),
              },
            ],
          }
        : {}),
    };
  });
}

/**
 * Twenty blocks of 12 on white and yellow in turn, then a mix: white about 12.4, yellow
 * from 40 % slower closing to about 12 %; green and blue joined later, still far behind.
 */
function colourHistory(sessionId: string): Solve[] {
  let random = 0x1c0105;
  const next = () => {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    return random / 2 ** 32;
  };
  const solves: Solve[] = [];
  const first = Date.UTC(2026, 9, 1, 17);
  const total = 360;
  for (let index = 0; index < total; index++) {
    const colour =
      index < 240
        ? Math.floor(index / 12) % 2
          ? "yellow"
          : "white"
        : index < 312
          ? ((["white", "yellow", "green", "blue"] as const)[
              Math.floor(next() * 4)
            ] ?? "white")
          : index % 2
            ? "green"
            : "blue";
    const gap =
      colour === "yellow"
        ? 0.4 - 0.28 * (index / total)
        : colour === "green"
          ? 0.3
          : colour === "blue"
            ? 0.36
            : 0;
    const base = 12_400 * (1 + gap);
    solves.push({
      id: `eyes-colour-${String(index).padStart(4, "0")}`,
      sessionId,
      event: "333",
      timeMs: Math.round(base + (next() - 0.5) * 2_400),
      plus2: index % 41 === 17 ? 1 : 0,
      dnf: index % 53 === 29,
      inspectionMs: null,
      scramble: sample333,
      startedAt:
        first + Math.floor(index / 12) * 86_400_000 + (index % 12) * 150_000,
      comment: null,
      input: "keyboard",
      crossColour: colour,
    });
  }
  return solves;
}

/** Words for the whole session's search: a comment on one solve in 97, a mark on one in 23. */
function historyWords(index: number): Pick<Solve, "comment" | "mark"> {
  const comments = [
    "Lucky PLL skip",
    "Lost the cross, found it again",
    "New F2L trick",
    "Warm-up",
  ];
  return {
    comment:
      index % 97 === 13 ? (comments[index % comments.length] ?? null) : null,
    mark:
      index % 23 === 4
        ? (SOLVE_MARKS[index % SOLVE_MARKS.length] ?? null)
        : null,
  };
}

type ProgressHistory = keyof typeof progressHistories;

/**
 * Weeks of practice ending `ago` days before today, at local evening hours: most days
 * hold ten solves spread round the day's median (a DNF or a +2 now and then), some days
 * are skipped, and today has three. Dated from the page's own clock, so the estimate,
 * the calendar and "today" read as they would for a person practising now.
 */
function historySolves(
  history: (typeof progressHistories)[ProgressHistory],
  sessionId: string,
): Solve[] {
  const { from, to, days, ago } = history;
  const spread = [-1_800, -1_100, -600, -250, 0, 300, 700, 1_300, 2_100, 3_000];
  const now = new Date();
  let random = 0x51ed27;
  const next = () => {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    return random / 2 ** 32;
  };
  // A flat history keeps every day's median exactly the same: no penalties move it.
  const penalties = from !== to;
  const solves: Solve[] = [];
  const add = (startedAt: number, timeMs: number) => {
    const index = solves.length;
    solves.push({
      id: `eyes-history-${String(index).padStart(4, "0")}`,
      sessionId,
      event: "333",
      timeMs: Math.round(timeMs),
      plus2: penalties && index % 37 === 11 ? 1 : 0,
      dnf: penalties && index % 29 === 7,
      inspectionMs: null,
      scramble: sample333,
      startedAt,
      comment: null,
      input: "keyboard",
    });
  };
  for (let step = days - 1; step >= 0; step--) {
    // The last day always counts; about one in four of the others is skipped.
    if (step > 0 && step < days - 1 && next() < 0.25) continue;
    const median =
      to +
      ((from - to) * step) / Math.max(1, days - 1) +
      (penalties ? (next() - 0.5) * 500 : 0);
    const evening = new Date(now);
    evening.setDate(evening.getDate() - (ago + step + 1));
    evening.setHours(18, 0, 0, 0);
    for (const [slot, offset] of spread.entries())
      add(evening.getTime() + slot * 180_000, median + offset);
  }
  // Today: three solves in the last few minutes.
  if (ago === 0)
    for (const slot of [0, 1, 2])
      add(now.getTime() - (3 - slot) * 120_000, to + (spread[slot * 4] ?? 0));
  return solves;
}

/**
 * The database that would not open, in each form the banner takes. Nothing here touches a
 * file: a restore that "works" never settles, so the shot shows it under way.
 */
function failedSeed(state: string): DbState | undefined {
  const never = () => new Promise<never>(() => {});
  const readable = async () => ({ data: "{}", lost: false });
  switch (state) {
    case "db-failed":
      return {
        kind: "failed",
        reason: "file is not a database",
        recovery: { restoreFile: never, saveReadable: readable },
      };
    case "db-failed-partly":
      return {
        kind: "failed",
        reason: "database disk image is malformed",
        recovery: {
          restoreFile: never,
          saveReadable: async (whole) =>
            whole
              ? { data: new Blob(["the file as it is"]), lost: false }
              : { data: "{}", lost: true },
        },
      };
    case "db-failed-desktop":
    case "db-restoring":
      return {
        kind: "failed",
        reason: "file is not a database",
        recovery: { restoreLatest: never, saveReadable: readable },
      };
    case "db-restore-failed":
      return {
        kind: "failed",
        reason: "file is not a database",
        recovery: {
          restoreLatest: async () => {
            throw new Error("disk full");
          },
          saveReadable: readable,
        },
      };
    case "db-newer":
      return { kind: "failed", reason: "schema 99", newer: true };
    case "db-unwritable":
      return { kind: "failed", reason: "no storage" };
  }
  return undefined;
}

export async function openSeed(seed: Seed): Promise<DbState> {
  if (seed.state === "db-busy") return { kind: "busy" };
  const failed = failedSeed(seed.state);
  if (failed) return failed;
  const db = await openDatabase({ memory: true }).initial;
  if (db.kind !== "memory") return db;
  const { store } = db;
  const session = await store.sessions.create({
    event: seed.event,
    name: seed.name,
  });
  await store.settings.set(currentSessionKey, session.id);
  await store.settings.set(globalSettingsKey, JSON.stringify(seed.settings));
  await store.settings.set(viewSizesKey, JSON.stringify(seed.settings.sizes));
  if (customStates.has(seed.state))
    await store.settings.set(
      customThemeKey,
      JSON.stringify(seededTheme(seed.state, seed.base)),
    );
  if (seed.bulk)
    await store.solves.addImported(
      Array.from({ length: seed.bulk }, (_, index) => {
        const solve = performanceSolve(index, session.id, 3);
        return {
          ...solve,
          ...(seed.state === "history" ? historyWords(index) : {}),
          event: seed.event,
          // Before the seed's own solves, which are dated from today.
          startedAt: Date.UTC(2024, 0, 1) + index * 120_000,
          importSource: "cubehaus-test-seed",
          importHash: solve.id,
        };
      }),
    );
  for (const solve of seededSolves(seed, session.id))
    await store.solves.add(solve);
  if (seed.state.startsWith("goals-"))
    await seedGoals(
      store,
      seed.state === "goals-edit" || seed.state === "goals-adding"
        ? "goals-mid"
        : seed.state,
      session.id,
    );
  if (seed.state === "goals-marks") await seedMarks(store, session.id);
  if (seed.state === "competition-rounds") await seedCompetition(store);
  const gear = gearSeeds[seed.state];
  if (gear) await store.settings.set(OWN_KEY, JSON.stringify(gear));
  if (seed.state.startsWith("weak-"))
    await seedWeak(store, seed.state, session.id);
  if (seed.state.startsWith("learn-"))
    await seedLearn(store, seed.state, session.id);
  if (seed.state.startsWith("advice-"))
    await seedAdvice(store, seed.state, session.id);
  if (seed.state.startsWith("train")) await seedTrainer(store);
  // These drills show their case as a picture, so its answer is known from the start.
  if (/^train-(drill|mastery)/.test(seed.state))
    await store.settings.set("trainers.cube.show", "picture");
  if (seed.state.startsWith("train-angles")) await seedAngles(store);
  if (seed.state.startsWith("train-ollcp")) await seedOllcp(store);
  if (seed.state.startsWith("train-mastery"))
    await seedMastery(
      store,
      seed.state === "train-mastery-done"
        ? "done"
        : seed.state === "train-mastery-last"
          ? "last"
          : "mixed",
    );
  if (seed.state === "train-f2l-cross")
    await store.settings.set("trainer.f2lCross", "green");
  if (seed.state === "repeat" || seed.state === "repeat-long") {
    // Three more attempts on the fourth newest solve's scramble, one of them the best; a
    // long practice of one scramble has twelve.
    const attempts: [number, number][] =
      seed.state === "repeat"
        ? [
            [11_240, 0],
            [13_910, 1],
            [10_380, 0],
          ]
        : Array.from({ length: 12 }, (_, index) => [
            11_900 - index * 110 + (index % 3) * 260,
            index === 4 ? 1 : 0,
          ]);
    for (const [index, [timeMs, plus2]] of attempts.entries())
      await store.solves.add({
        id: `eyes-repeat-${index}`,
        sessionId: session.id,
        event: seed.event,
        timeMs,
        plus2,
        dnf: false,
        scramble: sample333,
        startedAt: Date.UTC(2026, 10, 3, 18, 20 + index * 3),
        ...(seed.state === "repeat-long" && index === 7 ? { dnf: true } : {}),
        inspectionMs: null,
        comment: null,
        input: "keyboard",
        repeatOf: "eyes-solve-56",
      });
  }
  if (seed.state === "progress-cross")
    for (const solve of colourHistory(session.id))
      await store.solves.add(solve);
  if (seed.state.startsWith("progress-coach")) {
    // Evenings faster, a warm-up, a slow solve after a DNF, a few disasters and a
    // level that falls; or nothing but noise. Ends a few minutes ago.
    const made = madeHistory(seed.state === "progress-coach" ? 41 : 42, {
      days: 100,
      level: 14_600,
      sitting: [15, 45],
      ...(seed.state === "progress-coach"
        ? {
            planted: {
              hours: { from: 17, to: 22, ms: -450 },
              warm: { solves: 6, ms: 1300, ramp: true },
              afterDnf: 2200,
              disasters: { share: 0.03, ms: 7000 },
              perDay: -9,
            },
          }
        : {}),
    });
    // Whole days back, and each solve at the same hour on the local clock as on the
    // made-up one, so an evening stays an evening through a clock change; the last
    // sitting is today's when it is over by now, else yesterday's.
    const local = (at: number) =>
      at + new Date(at).getTimezoneOffset() * 60_000;
    let shift = Math.floor((Date.now() - made.now) / 86_400_000) * 86_400_000;
    while (local(made.now + shift) > Date.now()) shift -= 86_400_000;
    await store.solves.addImported(
      Array.from(made.values, (value, index) => {
        const plus2 = made.plus2[index] as number;
        const id = `eyes-coach-${String(index).padStart(5, "0")}`;
        return {
          id,
          sessionId: session.id,
          event: "333" as const,
          timeMs: value === Infinity ? 14_000 : value - 2000 * plus2,
          plus2,
          dnf: value === Infinity,
          inspectionMs: made.inspectionMs[index] as number,
          scramble: sample333,
          startedAt: local((made.startedAt[index] as number) + shift),
          comment: null,
          input: "keyboard" as const,
          importSource: "cubehaus-test-seed",
          importHash: id,
        };
      }),
    );
  }
  const history = progressHistories[seed.state as ProgressHistory];
  if (history) {
    for (const solve of historySolves(history, session.id))
      await store.solves.add(solve);
    if (history.target !== null)
      await store.settings.set(targetKey("333"), String(history.target));
  }
  if (seed.state === "progress-bests") await seedBests(store, session);
  if (seed.state === "progress-drills") await seedDrills(store, session);
  if (seed.state === "progress-scopes") {
    const b = await store.sessions.create({ event: "333", name: "B" });
    const c = await store.sessions.create({ event: "333fm", name: "C" });
    await store.folders.create("F", [session.id, b.id, c.id]);
    const first = Date.UTC(2026, 10, 1, 11);
    for (let index = 0; index < 105; index++) {
      const destination = index % 2 ? b : session;
      await store.solves.add({
        id: `progress-${String(index).padStart(3, "0")}`,
        sessionId: destination.id,
        event: destination.event,
        timeMs: index >= 100 ? (index - 90) * 1000 : 15000 + (index % 12) * 100,
        startedAt: first + Math.floor(index / 2) * 60_000,
        plus2: 0,
        dnf: false,
        scramble: "R U",
        inspectionMs: null,
        comment: null,
        input: "keyboard",
      });
    }
    for (const moves of [21, 22, 23]) {
      await store.solves.add({
        id: `progress-fmc-${moves}`,
        sessionId: c.id,
        event: c.event,
        moves,
        timeMs: 0,
        startedAt: first + moves,
        plus2: 0,
        dnf: false,
        scramble: "R U",
        inspectionMs: null,
        comment: null,
        input: "keyboard",
      });
    }
    await store.sessions.setArchived(b.id, true);
  }
  if (seed.state === "switch-group") {
    // An open folder with an odd last row and more cards below it.
    const group = [session.id];
    await store.sessions.rename(session.id, "3×3");
    for (const [event, name] of [
      ["444", "4×4"],
      ["222", "2×2"],
      ["555", "5×5"],
      ["333oh", "OH"],
      ["777", "7×7"],
      ["pyram", "Pyraminx"],
    ] as const) {
      group.push((await store.sessions.create({ event, name })).id);
    }
    await store.folders.create("WCA", group);
    for (const name of [
      "3×3 Yellow Cross",
      "Chill solves",
      "3x3 multi-color",
      "PLL Time Attack",
      "Experiments",
    ]) {
      await store.sessions.create({ event: "333", name });
    }
    const gone = await store.sessions.create({ event: "222", name: "2×2" });
    await store.sessions.remove(gone.id);
  } else if (seed.state.startsWith("switch")) {
    const made: string[] = [];
    // Few: the usual practice of two or three puzzles. Many: a long-kept history.
    const extra: (typeof switchSessions)[number][] =
      seed.state === "switch-many"
        ? (
            [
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
            ] as const
          ).flatMap((event, index) => [
            {
              name: `Practice ${index + 1}`,
              event,
              timeMs: 10_000 + index * 997,
            },
            { name: `Comp ${index + 1}`, event, timeMs: 12_000 + index * 991 },
          ])
        : [];
    const arranged =
      seed.state === "switch-groups"
        ? ownSessions
        : seed.state === "switch-crowd"
          ? crowdedSessions
          : null;
    const list: readonly (typeof switchSessions)[number][] =
      arranged ??
      (seed.state === "switch-few"
        ? switchSessions.slice(0, 2)
        : [...switchSessions, ...extra]);
    for (const [index, item] of list.entries()) {
      const other = await store.sessions.create({
        event: item.event,
        name: item.name,
      });
      made.push(other.id);
      if (index === 0) await store.settings.set(previousSessionKey, other.id);
      // A full switch: each session holds a different number of older solves.
      if (seed.bulk)
        await store.solves.addImported(
          Array.from({ length: (index * 397) % 2400 }, (_, at) => {
            const solve = performanceSolve(at, other.id, index);
            return {
              ...solve,
              event: item.event,
              startedAt: Date.UTC(2024, 0, 1) + at * 120_000,
              importSource: "cubehaus-test-seed",
              importHash: solve.id,
            };
          }),
        );
      await store.solves.add({
        id: `eyes-switch-${index}`,
        sessionId: other.id,
        event: item.event,
        timeMs: item.timeMs,
        plus2: item.plus2 ?? 0,
        dnf: item.dnf ?? false,
        inspectionMs: null,
        scramble: sample333,
        startedAt: Date.UTC(2026, 9, 20) + index * 3_600_000,
        comment: null,
        input: "keyboard",
      });
    }
    // One folder, open: the side events together.
    const [, oh, , blind] = made;
    if (arranged)
      for (const name of new Set(arranged.map(({ group }) => group)))
        if (name)
          await store.folders.create(
            name,
            made.filter((_, index) => arranged[index]?.group === name),
          );
    if (oh && blind && !arranged && seed.state !== "switch-few")
      await store.folders.create("Side events", [oh, blind]);
    // Put away: two old sessions in the archive, one in the trash with its solves, and a
    // solve deleted on its own.
    for (const [name, event] of [
      ["Clock", "clock"],
      ["Pyraminx 2025", "pyram"],
    ] as const) {
      const old = await store.sessions.create({ event, name });
      await store.sessions.setArchived(old.id, true);
    }
    const gone = await store.sessions.create({ event: "555", name: "5×5" });
    for (const index of [0, 1, 2])
      await store.solves.add({
        id: `eyes-trash-${index}`,
        sessionId: gone.id,
        event: "555",
        timeMs: 98_000 + index * 1_210,
        plus2: 0,
        dnf: false,
        inspectionMs: null,
        scramble: sample333,
        startedAt: Date.UTC(2026, 9, 18) + index * 60_000,
        comment: null,
        input: "keyboard",
      });
    await store.sessions.remove(gone.id);
    const solves = await store.solves.page(session.id, { limit: 1 });
    if (solves[0]) await store.solves.remove(solves[0].id);
  }
  if (seed.state === "move")
    for (const [index, item] of moveSessions.entries()) {
      const other = await store.sessions.create({
        event: item.event,
        name: item.name,
      });
      await store.solves.add({
        id: `eyes-move-${index}`,
        sessionId: other.id,
        event: item.event,
        timeMs: item.timeMs,
        plus2: 0,
        dnf: false,
        inspectionMs: null,
        scramble: sample333,
        startedAt: Date.UTC(2026, 9, 20) + index * 3_600_000,
        comment: null,
        input: "keyboard",
      });
    }
  if (seed.state === "db-memory") return db;
  // The desktop file with history of its own, the earlier version's kept apart.
  if (seed.state === "db-earlier" || seed.state === "settings-earlier")
    return {
      ...db,
      kind: "persistent",
      handoff: "needs-recovery",
      mergeEarlier: async () => true,
    };
  if (
    seed.state === "settings-backups" ||
    seed.state === "settings-backup-failed"
  )
    return { ...db, kind: "persistent", backups: seededBackups(seed.state) };
  return { ...db, kind: "persistent" };
}

/**
 * On top of the trainer's five cases, a history for every verdict of the drill's results
 * (DESIGN.md section 14a, *Enough for today*): T enough on three days over a week and
 * not due (mastered), Ua enough today, Aa part of the way, Jb missed yesterday, Y slow,
 * and H added and never drilled.
 */
async function seedMastery(
  store: Store,
  pool: "mixed" | "done" | "last",
): Promise<void> {
  const { loadTrainerSet, newCard } = await import("@cubehaus/algs/trainer");
  const now = Date.now();
  const day = 86_400_000;
  const pll = await loadTrainerSet("pll");
  const id = (label: string) => pll.find((c) => c.label === label)?.id ?? label;
  let n = 0;
  const add = async (label: string, ago: number, ms: number, count: number) => {
    for (let i = 0; i < count; i++)
      await store.trainer.addAttempt({
        id: `mastery-${n}`,
        setId: "pll",
        caseId: id(label),
        mode: "picture",
        auf: 0,
        scramble: null,
        recogMs: 620 + (n % 3) * 30,
        execMs: ms + (n % 4) * 40,
        missed: false,
        grade: "good",
        // Days ago at about this hour; today's a few minutes back.
        at: now - ago * day - (60 - (n++ % 50)) * 60_000,
      });
  };
  await add("T", 9, 1_480, 5);
  await add("T", 5, 1_420, 5);
  await add("T", 2, 1_380, 5);
  const t = await newCard(id("T"), now);
  await store.trainer.putCase({
    setId: "pll",
    caseId: id("T"),
    card: t.card,
    dueAt: now + 3 * day,
  });
  if (pool !== "mixed") {
    // Every case of the pool has had its count today: the drill has nothing left to ask.
    for (const [label, ms] of [
      ["Ua", 1_580],
      ["Aa", 1_790],
      ["Jb", 1_500],
      ["Y", 4_200],
    ] as const)
      await add(label, 0, ms, 8);
    // One case left, added and never drilled.
    if (pool === "last") {
      const h = await newCard(id("H"), now);
      await store.trainer.putCase({ setId: "pll", caseId: id("H"), ...h });
    }
    return;
  }
  await add("Ua", 0, 1_580, 6);
  await add("Aa", 0, 1_790, 2);
  const h = await newCard(id("H"), now);
  await store.trainer.putCase({ setId: "pll", caseId: id("H"), ...h });
}

/**
 * The trainer as its shots show it: five PLL cases being learnt, due now, with a few
 * attempts each (Y slow and Jb missed twice, so Review has both kinds of weak case), and
 * three F2L cases.
 */
async function seedTrainer(store: Store): Promise<void> {
  const { loadTrainerSet, newCard } = await import("@cubehaus/algs/trainer");
  const now = Date.now();
  const pll = await loadTrainerSet("pll");
  const id = (label: string) => pll.find((c) => c.label === label)?.id ?? label;
  const typical: Record<string, number> = {
    T: 1_400,
    Y: 4_200,
    Ua: 1_600,
    Jb: 1_500,
    Aa: 1_800,
  };
  let n = 0;
  for (const [label, ms] of Object.entries(typical)) {
    const caseId = id(label);
    const { card } = await newCard(caseId, now);
    await store.trainer.putCase({ setId: "pll", caseId, card, dueAt: now });
    for (let i = 0; i < 4; i++) {
      const missed = label === "Jb" && i >= 2;
      await store.trainer.addAttempt({
        id: `train-${label}-${i}`,
        setId: "pll",
        caseId,
        mode: "picture",
        auf: 0,
        scramble: null,
        recogMs: 600 + i * 40,
        execMs: ms + i * 70,
        missed,
        grade: missed ? "again" : "good",
        at: now - 86_400_000 + n++ * 60_000,
      });
    }
  }
  // Three F2L cases in each slot, for the slots' own shots.
  for (const setId of [
    "f2l",
    "f2l-left",
    "f2l-back",
    "f2l-back-left",
  ] as const) {
    const f2l = await loadTrainerSet(setId);
    for (const label of ["F2L 7", "F2L 13", "F2L 26"]) {
      const caseId = f2l.find((c) => c.label === label)?.id ?? label;
      const { card } = await newCard(caseId, now);
      await store.trainer.putCase({ setId, caseId, card, dueAt: now });
    }
  }
  // Two cases of each 2×2 set, each last-slot set, each one-handed and big-cube set, so
  // its drill has cases of its own.
  for (const setId of [
    "two-oll",
    "two-pbl",
    "two-cll",
    "two-adj",
    "two-diag",
    "two-anti",
    "ls-right",
    "ls-front",
    "oh-pll",
    "oh-oll",
    "oh-pll-right",
    "four-parity",
    "four-l2c",
    "four-l2e",
    "five-l2c",
    "five-l2e",
  ] as const)
    for (const c of (await loadTrainerSet(setId)).slice(0, 2)) {
      const { card } = await newCard(c.id, now);
      await store.trainer.putCase({ setId, caseId: c.id, card, dueAt: now });
    }
}

/**
 * A person who has named PLLs at one look for ten days, every case from every angle, and
 * drilled eight of them on the cube: G perms slower, Ga from the back the slowest, Gc from
 * the left often missed, Rb taken for Ra now and then, so What to work on and the drill's
 * results by angle show a real spread. Deterministic.
 */
async function seedAngles(store: Store): Promise<void> {
  const [{ loadTrainerSet, newCard, turnTop }, { LL_SETUPS }] =
    await Promise.all([
      import("@cubehaus/algs/trainer"),
      import("@cubehaus/scramble/ll-setups"),
    ]);
  const now = Date.now();
  const pll = await loadTrainerSet("pll");
  let s = 7;
  const rng = () => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return s / 2_147_483_648;
  };
  const day = 86_400_000;
  let n = 0;
  for (let d = 9; d >= 0; d--)
    for (const c of pll)
      for (let auf = 0; auf < 4; auf++) {
        if (rng() < 0.15) continue;
        const g = c.label.startsWith("G");
        let ms = (g ? 1_750 : 1_150) + rng() * 500;
        if (c.label === "Ga" && auf === 2) ms = 2_700 + rng() * 400;
        if (c.label === "Ab" && auf === 1) ms = 2_100 + rng() * 300;
        const wrong =
          (c.label === "Gc" && auf === 3 && d < 4) ||
          (c.label === "Rb" && rng() < 0.2) ||
          rng() < 0.02;
        await store.trainer.addAttempt({
          id: `angles-${n}`,
          setId: "tr-pll",
          caseId: c.id,
          mode: "picture",
          auf,
          scramble: wrong
            ? (pll.find((x) => x.label === (c.label === "Rb" ? "Ra" : "T"))
                ?.id ?? null)
            : null,
          recogMs: Math.round(ms),
          execMs: 0,
          missed: wrong,
          grade: wrong ? "again" : "good",
          at: now - d * day - 3 * 3_600_000 + n++ * 4_000,
        });
      }
  // Today, answers in the training groups: the first three learned, the next ones on the
  // way, the last never opened.
  const [{ groupOf, PLL_GROUP_IDS }, { viewOf }] = await Promise.all([
    import("@cubehaus/algs/pll-tree"),
    import("@cubehaus/algs/recognition"),
  ]);
  const plan = [
    [20, 1],
    [20, 2],
    [20, 0],
    [20, 4],
    [16, 3],
    [12, 2],
    [9, 3],
    [6, 2],
    [4, 2],
  ] as const;
  for (const [index, group] of PLL_GROUP_IDS.entries()) {
    const [count, misses] = plan[index] ?? [0, 0];
    const views = pll.flatMap((c) =>
      [0, 1, 2, 3]
        .filter((auf) => groupOf(viewOf(c, auf)) === group)
        .map((auf) => ({ c, auf })),
    );
    for (let i = 0; i < count; i++) {
      const { c, auf } = views[i % views.length] as (typeof views)[number];
      const wrong = i < misses;
      const other = views.find((v) => v.c.id !== c.id)?.c.id ?? c.id;
      await store.trainer.addAttempt({
        id: `angles-group-${n}`,
        setId: "tr-pll",
        caseId: c.id,
        mode: "picture",
        auf,
        scramble: `${wrong ? other : ""} // ${group}`,
        recogMs: Math.round(900 + index * 120 + rng() * 400),
        execMs: 0,
        missed: wrong,
        grade: wrong ? "again" : "good",
        at: now - 2 * 3_600_000 + n++ * 4_000,
      });
    }
  }
  for (const label of ["T", "Ga", "Gb", "Ua", "Ub", "Z", "H", "Jb"]) {
    const c = pll.find((x) => x.label === label);
    const setup = c ? LL_SETUPS[c.id]?.[0] : undefined;
    if (!c || !setup) continue;
    const { card } = await newCard(c.id, now);
    await store.trainer.putCase({
      setId: "pll",
      caseId: c.id,
      card,
      dueAt: now,
    });
    for (let d = 3; d >= 1; d--)
      for (let turn = 0; turn < 4; turn++) {
        const slow = label === "Ga" && turn === 2 ? 1_400 : 0;
        await store.trainer.addAttempt({
          id: `angles-drill-${n}`,
          setId: "pll",
          caseId: c.id,
          mode: "scramble",
          auf: 0,
          scramble: turnTop(setup, turn),
          recogMs: null,
          execMs: Math.round(1_600 + slow + rng() * 600),
          missed: label === "Jb" && turn === 1 && d === 1,
          grade: "good",
          at: now - d * day + n++ * 30_000,
        });
      }
  }
}

/** OLLCP's shots: two cases of OLL 2 and one of OLL 27 in the drills, due now. */
async function seedOllcp(store: Store): Promise<void> {
  const [{ newCard }, { OLLCP_INDEX }] = await Promise.all([
    import("@cubehaus/algs/trainer"),
    import("@cubehaus/algs/ollcp"),
  ]);
  const now = Date.now();
  for (const label of ["OLL 2-1", "OLL 2-4", "OLL 27-2"]) {
    const caseId = OLLCP_INDEX.find((c) => c.label === label)?.id ?? label;
    const { card } = await newCard(caseId, now);
    await store.trainer.putCase({ setId: "ollcp", caseId, card, dueAt: now });
  }
}

/** The desktop's copies as the Settings shots show them: a week, one a day. */
function seededBackups(state: string): NativeBackups {
  const copies: BackupMeta[] = Array.from({ length: 7 }, (_, index) => ({
    id: `2026112${2 - Math.min(index, 2)}T204000Z-0a1b${index}c`,
    createdAt: Date.UTC(2026, 10, 22 - index, 20, 40),
    bytes: 1_843_200,
    status: "complete",
  }));
  return {
    lastError:
      state === "settings-backup-failed" ? "No space left on device" : null,
    folder: async () =>
      "/Users/you/Library/Application Support/app.cubehaus.desktop/Backups",
    list: async () => copies,
    now: async () => copies[0] as BackupMeta,
    restore: async () => {},
    choose: async () => null,
    lastChange: async () => null,
  };
}
