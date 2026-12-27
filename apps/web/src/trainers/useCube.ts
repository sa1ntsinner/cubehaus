import {
  type FaceLetter,
  holdingFaces,
  renameTurns,
} from "@cubehaus/cube/holding";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { CubeFeed } from "../hardware/smart-cube";
import { timerCube } from "../input/smart-cube";
import { addUp } from "../learn/case-moves";
import {
  type CubeRound,
  type CubeTask,
  type CubeView,
  createCubeTask,
} from "./cube-task";
import type { Goal } from "./goals";

/** The cube as an exercise sees it: whether there is one, and where it stands. */
export type CubeHere = {
  /** `away`: the radio is gone for a moment and is being called back. */
  link: "none" | "here" | "away";
  /** Null without a cube, or with nothing it could follow. */
  view: CubeView | null;
  /** It went away in the middle of a round: the clock waits for a hand. */
  lost: boolean;
};
type Heard = {
  /**
   * The scramble's last turn: `at` is when it was heard, on the page's own clock. `seen`:
   * and it was made then, not earlier out of reach.
   */
  ready?(at: number, seen: boolean): void;
  /** The first turn after it. */
  start?(round: CubeRound): void;
  /** The scramble is gone and nobody knows since when: begun out of reach. */
  missed?(): void;
  /**
   * The goal is reached. A round that ended while the connection was gone (`late`) has no
   * time to stop a clock at: a clock is left to the person.
   */
  done?(round: CubeRound): void;
};

/**
 * The turns of a round (by the letters of the scramble) as the person holds the cube for
 * it, two turns of one side in a row written as the one they are.
 */
export function heldMoves(moves: readonly string[], holding: string): string {
  const as = Object.fromEntries(
    Object.entries(holdingFaces(holding)).map(([held, face]) => [face, held]),
  ) as Record<FaceLetter, FaceLetter>;
  return addUp(renameTurns(moves.join(" "), as).split(" ")).join(" ");
}

const HELD = "cubehaus.cube-held.";
/** How the cube was held last where the screen said `holding`, on this device. */
const heldAsBefore = (holding: string): string => {
  try {
    const kept = localStorage.getItem(HELD + holding);
    if (kept && /^[URFDLB]{2}$/.test(kept)) return kept;
  } catch {
    // Then it is found out anew.
  }
  return holding;
};
const keepHeld = (holding: string, as: string) => {
  try {
    if (localStorage.getItem(HELD + holding) !== as)
      localStorage.setItem(HELD + holding, as);
  } catch {
    // Found out again the next time.
  }
};

/** Outer turns alone: what a cube can be led through. */
const isPlain = (scramble: string) =>
  scramble.length <= 500 &&
  scramble.split(/\s+/).every((move) => /^[URFDLB](2'?|')?$/.test(move));

/**
 * A smart cube in an exercise (DESIGN.md section 14c). The connection is the timer's own
 * (`timerCube`), borrowed while the exercise is on the screen: the cube is followed
 * through `scramble`, its first turn after that begins the round and `goal` ends it. With
 * no cube nothing here happens. `goal` has to keep its identity between renders.
 */
export function useCube({
  scramble,
  holding,
  goal,
  heard,
}: {
  /** Null while there is none to follow. */
  scramble: string | null;
  holding: string;
  goal: Goal | null;
  heard: Heard;
}): CubeHere & { round(): CubeRound | null; again(): void } {
  const feed = useRef<CubeFeed | null>(null);
  const task = useRef<CubeTask | null>(null);
  /** The way it was held last, for as long as the screen asks for one and the same. */
  const held = useRef<{ holding: string; as: string } | null>(null);
  const [here, setHere] = useState<CubeHere>({
    link: "none",
    view: null,
    lost: false,
  });
  /** Begun out of reach: a clock started by hand is left to the hand. */
  const unseen = useRef(false);
  const latest = useRef({ scramble, holding, goal, heard });
  latest.current = { scramble, holding, goal, heard };

  const again = useCallback(() => {
    const { scramble, holding, goal } = latest.current;
    unseen.current = false;
    const before = task.current?.held();
    if (held.current?.holding !== holding) held.current = null;
    else if (before) held.current.as = before;
    held.current ??= { holding, as: heldAsBefore(holding) };
    const text = scramble?.trim().replaceAll("2'", "2") ?? "";
    task.current =
      feed.current && text && isPlain(text)
        ? createCubeTask({
            feed: feed.current,
            scramble: text,
            holding,
            held: held.current.as,
            goal,
          })
        : null;
    const view = task.current?.read() ?? null;
    setHere((was) =>
      was.view === view && !was.lost ? was : { ...was, view, lost: false },
    );
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new scramble, hold or goal is a new round.
  useLayoutEffect(again, [again, scramble, holding, goal]);

  useEffect(
    () =>
      timerCube.lend({
        changed(next, away) {
          // Gone in the middle of a round: nothing will stop its clock.
          const now = task.current;
          if (away) now?.paused();
          const phase = now?.read().phase;
          const midway = phase === "turning";
          if (feed.current !== next) {
            feed.current = next;
            again();
          }
          const link = !next ? "none" : away ? "away" : "here";
          setHere((was) => {
            // Ended in the gap: the clock still waits, though the cube is back.
            const late =
              unseen.current || Boolean(now?.round()?.late && phase === "done");
            const lost = late || (link !== "here" && (midway || was.lost));
            return was.link === link && was.lost === lost
              ? was
              : { ...was, link, lost };
          });
        },
        move(turn, position) {
          const now = task.current;
          if (!now) return;
          const before = now.read().phase;
          const view = now.move(turn, position);
          const missed = before === "ready" && view.phase === "away";
          if (missed) unseen.current = true;
          setHere((was) => ({ ...was, view, lost: was.lost || missed }));
          if (missed) flushSync(() => latest.current.heard.missed?.());
          // Turns that come in one burst are heard one by one, each by the screen as the
          // one before it left it.
          if (view.phase === "ready" && held.current)
            keepHeld(held.current.holding, now.held());
          if (view.phase === "ready" && before !== "ready")
            flushSync(() =>
              latest.current.heard.ready?.(turn.host, !turn.recovered),
            );
          const running = view.phase === "turning" || view.phase === "done";
          const round = running ? now.round() : null;
          if (!round) return;
          if (before === "ready")
            flushSync(() => latest.current.heard.start?.(round));
          if (view.phase !== "done" || before === "done") return;
          if (round.late) setHere((was) => ({ ...was, lost: true }));
          latest.current.heard.done?.(round);
        },
      }),
    [again],
  );

  return {
    ...here,
    round: useCallback(() => task.current?.round() ?? null, []),
    again,
  };
}
