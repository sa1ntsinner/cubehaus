import type { TurnStream } from "@cubehaus/core";
import { type CubeState, cubeState } from "@cubehaus/cube";
import { type FaceLetter, holdingFaces } from "@cubehaus/cube/holding";
import type { KPattern } from "cubing/kpuzzle";
import {
  type CubeFeed,
  recordTurns,
  type TurnPacket,
} from "../hardware/smart-cube";
import {
  Astray,
  type CubePath,
  type CubePlace,
  keyOf,
  pathFor,
} from "../input/cube-path";
import type { Goal } from "./goals";

/**
 * One round of an exercise on a smart cube (DESIGN.md section 14c): the scramble followed
 * a turn at a time, the clock from the first turn after it, and the end read from the cube
 * itself. No React and no clock of its own: every time is a turn's.
 */
export type CubeView =
  /** Not on the way to the scramble, and never was: it has to be solved first. */
  | { phase: "away" }
  /** `at` moves are done; `back` leads back from a wrong turn, the first to make first. */
  | { phase: "setup"; at: number; back: readonly string[] }
  | { phase: "ready"; at: number }
  | { phase: "turning" }
  | { phase: "done" };

export type CubeRound = {
  /** The turns by the letters of the scramble, as the cube told them. */
  moves: readonly string[];
  /** When each came, in ms from the first. */
  offsets: readonly number[];
  /** From the first turn to the last. */
  ms: number;
  /** From the scramble's last turn to the first of the solve; null when not known. */
  lookMs: number | null;
  /** The first turn on the page's own clock. */
  startedAt: number;
  /** The last turn was made out of reach of the cube: when the round ended is not known. */
  late: boolean;
  device: TurnStream["device"];
};

type Feed = Pick<CubeFeed, "tag" | "rate" | "position">;
export type CubeTask = {
  read(): CubeView;
  /** The connection is gone for now: turns made meanwhile come later, without their time. */
  paused(): void;
  move(turn: TurnPacket, position: KPattern): CubeView;
  /** The round as far as it went; null before its first turn. */
  round(): CubeRound | null;
  /** The cube as it stands, by the letters of the scramble, once that was made. */
  state(): CubeState | null;
  /** The way the cube is held, as far as its turns told. */
  held(): string;
};

/** Longer than this between the scramble and the first turn is a rest, not a look. */
const LONGEST_LOOK_MS = 20_000;
const FACES = ["U", "D", "R", "L", "F", "B"] as const;

export function createCubeTask({
  feed,
  scramble,
  holding,
  held = holding,
  goal,
}: {
  feed: Feed;
  scramble: string;
  /** How the screen says to hold the cube for it; any other way is told once it is sure. */
  holding: string;
  /** The way it was held for the scramble before, tried first. */
  held?: string | undefined;
  /** Null: the end is said by the person. */
  goal: Goal | null;
}): CubeTask {
  const solved = feed.position().kpuzzle.defaultPattern();
  const paths = new Map<string, CubePath | null>();
  const pathOf = (held: string) => {
    if (!paths.has(held)) paths.set(held, pathFor(solved, scramble, [held]));
    return paths.get(held) ?? null;
  };
  let holds = held;
  let path = pathOf(holds);
  let frame = framed(holds);
  let astray = new Astray();
  let view: CubeView = { phase: "away" };
  let last = 0;
  let readyAt: number | null = null;
  let look: number | null = null;
  let trace: ReturnType<typeof recordTurns> | null = null;
  let startedAt = 0;
  /** Out of reach since the last turn that came at its own time. */
  let gap = false;
  let state: CubeState | null = null;
  const moves: string[] = [];

  const shown = (move: string) =>
    frame[move[0] as FaceLetter] + move.slice(1).replace("2'", "2");

  const onPath = (place: CubePlace, at: number | null): CubeView => {
    astray = new Astray();
    last = place.at;
    if (place.next !== null) return { phase: "setup", at: place.at, back: [] };
    readyAt = at;
    state = cubeState(3, scramble);
    return { phase: "ready", at: place.at };
  };
  /** Before a turn was seen: on the way, one turn off it (the last top), or away. */
  const arrive = (position: KPattern): CubeView => {
    const place = path?.get(keyOf(position));
    if (place) return onPath(place, null);
    for (const face of FACES)
      for (const turn of [face, `${face}'`, `${face}2`]) {
        const near = path?.get(keyOf(position.applyMove(turn)));
        if (near?.at !== 0 || near.next === null) continue;
        // The wrong turn is the one this takes back.
        const wrong = turn.endsWith("2")
          ? [face, face]
          : [turn.endsWith("'") ? face : `${face}'`];
        for (const quarter of wrong) astray.add(shown(quarter));
        return { phase: "setup", at: 0, back: astray.back() };
      }
    return { phase: "away" };
  };
  view = arrive(feed.position());

  return {
    read: () => view,
    paused() {
      gap = true;
    },
    round() {
      if (!trace || moves.length === 0) return null;
      const { ms, offsets } = trace.timed();
      return {
        moves: [...moves],
        offsets,
        ms,
        lookMs: look,
        startedAt,
        late: gap,
        device: feed.tag,
      };
    },
    state: () => state,
    held: () => holds,
    move(turn, position) {
      if (view.phase === "done") return view;
      if (!turn.recovered) gap = false;
      // A turn told later has no time of its own: the look after it is not known.
      const heardAt = turn.recovered ? null : turn.host;
      // Its first turn was not heard when it was made: a clock started now would run short. The cube is to be
      // solved, and is then led to the scramble again.
      if (view.phase === "ready" && (gap || turn.recovered)) {
        state = null;
        readyAt = null;
        view = { phase: "away" };
        return view;
      }
      if (view.phase === "ready" || view.phase === "turning") {
        if (!trace) {
          trace = recordTurns(feed.tag, feed.rate);
          startedAt = turn.host;
          const from = readyAt === null ? null : turn.host - readyAt;
          look =
            from !== null && from >= 0 && from <= LONGEST_LOOK_MS
              ? Math.round(from)
              : null;
        }
        const own = shown(turn.move);
        if (!trace.add(turn, own)) return view;
        moves.push(own);
        state = cubeState(3, own, state ?? cubeState(3, scramble));
        view = goal?.(state) ? { phase: "done" } : { phase: "turning" };
        return view;
      }
      const place = path?.get(keyOf(position));
      if (place) {
        view = onPath(place, heardAt);
        return view;
      }
      // Held another way than the screen says: known once three moves more agree with it.
      // The ones before may agree with both ways, as `F2 L R B2` does.
      if (view.phase === "setup")
        for (const front of ["F", "R", "B", "L", "U", "D"])
          for (const top of FACES) {
            const held = `${top}${front}`;
            if (held === holds || opposite(top, front)) continue;
            const found = pathOf(held)?.get(keyOf(position));
            if (!found || found.at < last + 3) continue;
            holds = held;
            path = pathOf(held);
            frame = framed(held);
            view = onPath(found, heardAt);
            return view;
          }
      if (view.phase === "away") {
        view = arrive(position);
        return view;
      }
      const wrong = shown(turn.move);
      for (const quarter of wrong.endsWith("2")
        ? [wrong[0] as string, wrong[0] as string]
        : [wrong])
        astray.add(quarter);
      view = { phase: "setup", at: last, back: astray.back() };
      return view;
    },
  };
}

const opposite = (a: string, b: string) =>
  a === b ||
  ["UD", "FB", "RL"].some((axis) => axis.includes(a) && axis.includes(b));
/** The letter on the screen of each face the cube names, held this way. */
const framed = (holding: string) =>
  Object.fromEntries(
    Object.entries(holdingFaces(holding)).map(([as, face]) => [face, as]),
  ) as Record<FaceLetter, FaceLetter>;
