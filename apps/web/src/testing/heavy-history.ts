import type { EventId, Solve, SolveMark } from "@cubehaus/core";
import { seededRandom, seededScramble } from "./seeded-scramble";

/**
 * Test hooks only: the history of someone who practises a lot, made up and the same on
 * every run. About 450 solves a day in nine sittings, most of them in one 3×3 session, the
 * rest over eleven more of several puzzles, with +2s, DNFs, comments, marks and written
 * solutions. More solves are more days, not fuller ones, so 15,000 is a month and 100,000
 * the better part of a year.
 */
export const heavyPerDay = 450;
const sittingsPerDay = 9;
const DAY = 86_400_000;

type HeavySession = {
  name: string;
  event: EventId;
  /** Its part of the sittings, out of 100. */
  share: number;
  /** The usual time, in ms. */
  level: number;
};

export const heavySessions: readonly HeavySession[] = [
  {
    name: "Main 3×3, every day, no warm-up counted",
    event: "333",
    share: 78,
    level: 11_200,
  },
  {
    name: "Slow solves for lookahead, metronome at 60",
    event: "333",
    share: 5,
    level: 19_500,
  },
  {
    name: "One-handed with the left hand, evenings",
    event: "333oh",
    share: 4,
    level: 19_800,
  },
  {
    name: "2×2 with EG-1 only, after the new set",
    event: "222",
    share: 3,
    level: 3_400,
  },
  {
    name: "4×4 Yau, new cube with the strong magnets",
    event: "444",
    share: 2,
    level: 47_000,
  },
  {
    name: "Pyraminx before the open in the spring",
    event: "pyram",
    share: 2,
    level: 5_600,
  },
  {
    name: "Skewb, only to keep it from going rusty",
    event: "skewb",
    share: 1,
    level: 6_900,
  },
  {
    name: "5×5 on Sundays, full averages of five",
    event: "555",
    share: 1,
    level: 92_000,
  },
  {
    name: "3×3 rounds against the clock at the club",
    event: "333",
    share: 1,
    level: 11_900,
  },
  {
    name: "Megaminx, one a day whatever happens",
    event: "minx",
    share: 1,
    level: 75_000,
  },
  {
    name: "Blindfolded, memo spoken out loud",
    event: "333bf",
    share: 1,
    level: 88_000,
  },
  {
    name: "White cross only, for the colour comparison",
    event: "333",
    share: 1,
    level: 11_600,
  },
];

const comments = [
  "Lost the last pair",
  "Good cross, then a long look at the third slot. Should have kept the back one.",
  "Lockup on the last layer",
  "Skipped the permutation",
  "Cold hands",
];
const marks: readonly SolveMark[] = ["f2l", "f2l", "cross", "pll", "lockup"];

/** The moves that undo a scramble, a few to a line as a person writes a solution. */
export function solutionOf(scramble: string): string {
  const moves = scramble
    .split(" ")
    .reverse()
    .map((move) =>
      move.endsWith("2")
        ? move
        : move.endsWith("'")
          ? move.slice(0, -1)
          : `${move}'`,
    );
  const lines: string[] = [];
  for (let from = 0; from < moves.length; from += 7)
    lines.push(moves.slice(from, from + 7).join(" "));
  return lines.join("\n");
}

export type HeavySolve = Omit<Solve, "sessionId"> & { session: number };

/** The first `count` solves, oldest first, the last one shortly before `now`. */
export function* heavyHistory(
  count: number,
  now: number,
  seed = 1,
): Generator<HeavySolve> {
  const next = seededRandom(seed);
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  const perSitting = heavyPerDay / sittingsPerDay;
  const sittings = Math.ceil(count / perSitting);
  const gap = DAY / sittingsPerDay;
  let index = 0;
  for (let sitting = 0; sitting < sittings; sitting++) {
    // The first sittings go once round the other sessions, so each holds some; the newest
    // is the main one's, as the app is opened to it.
    let session = sitting + 1;
    if (session >= heavySessions.length || sitting === sittings - 1) {
      let draw = sitting === sittings - 1 ? 0 : next() * 100;
      session = 0;
      while (
        session < heavySessions.length - 1 &&
        draw >= (heavySessions[session] as HeavySession).share
      ) {
        draw -= (heavySessions[session] as HeavySession).share;
        session++;
      }
    }
    const { event, level } = heavySessions[session] as HeavySession;
    const mood = 1 + 0.03 * normal();
    // Getting faster over the whole history, by about a tenth.
    const form = 1.1 - 0.1 * (sitting / sittings);
    const start = now - (sittings - sitting) * gap;
    for (let turn = 0; turn < perSitting && index < count; turn++, index++) {
      const scramble =
        seededScramble(event, next) ?? "R L' U R' B U' L B' u' r l b'";
      const bad = next() < 0.06 ? 1 + next() * 0.4 : 1;
      const timeMs = Math.max(
        900,
        Math.round(level * mood * form * bad * (1 + 0.1 * normal())),
      );
      const extra = next();
      yield {
        id: `heavy-${String(index).padStart(6, "0")}`,
        session,
        event,
        timeMs,
        plus2: extra < 0.03 ? 1 : 0,
        dnf: extra >= 0.98,
        scramble,
        startedAt: Math.round(start + (turn * gap * 0.9) / perSitting),
        inspectionMs: next() < 0.5 ? Math.round(6_000 + next() * 8_000) : null,
        comment:
          next() < 0.04
            ? (comments[Math.floor(next() * comments.length)] as string)
            : null,
        ...(event === "333" && next() < 0.1
          ? { mark: marks[Math.floor(next() * marks.length)] as SolveMark }
          : {}),
        ...(event === "333" && next() < 0.01
          ? { solution: solutionOf(scramble) }
          : {}),
        input: index % 3 ? "touch" : "keyboard",
      };
    }
  }
}

/** The same history as a file of the kind another timer writes: one array a session. */
export function heavyFile(count: number, now: number, seed = 1): string {
  const sessions: unknown[][] = heavySessions.map(() => []);
  for (const solve of heavyHistory(count, now, seed))
    sessions[solve.session]?.push([
      [solve.dnf ? -1 : solve.plus2 * 2000, solve.timeMs],
      solve.scramble,
      solve.comment ?? "",
      Math.floor(solve.startedAt / 1000),
    ]);
  const types: Partial<Record<EventId, string>> = {
    "222": "222so",
    "333": "333",
    "333oh": "333oh",
    "333bf": "333ni",
    "444": "444wca",
    "555": "555wca",
    pyram: "pyrso",
    skewb: "skbso",
    minx: "mgmp",
  };
  return JSON.stringify({
    ...Object.fromEntries(
      sessions.map((solves, index) => [`session${index + 1}`, solves]),
    ),
    properties: {
      sessionData: JSON.stringify(
        Object.fromEntries(
          heavySessions.map(({ name, event }, index) => [
            index + 1,
            { name, opt: { scrType: types[event] }, rank: index + 1 },
          ]),
        ),
      ),
    },
  });
}
