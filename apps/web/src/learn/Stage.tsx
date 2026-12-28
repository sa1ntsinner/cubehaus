import { bigSize, type TrainerCaseData } from "@cubehaus/algs/trainer";
import type { CubeState, Face } from "@cubehaus/cube";
import { useCallback, useContext, useEffect, useState } from "react";
import { reducedMotion } from "../feel/spring";
import { Cube3D } from "../scramble/Cube3D";
import type { Quat } from "../scramble/cube-math";
import type { Unsaid } from "../scramble/unsaid";
import { Held, isTwo } from "../screens/case-picture";
import type { TrainSet } from "../train-state";
import { lettersAfter } from "./algs";
import { BELOW, CROSS_PIECES, keepsTurn, unsaidOf, viewOf } from "./case-moves";
import { KnowPicture } from "./pictures";
import "../input/train-behavior.css";

/** A lesson's move is watched, not raced. */
const MOVE_MS = 560;
/** How long the end stands before the case comes back: the picture is the case's. */
const REST_MS = 1400;

/**
 * The moves of a case played on its cube: how many are made, playing them, and stepping
 * through them. Played to the end the case comes back; a move asked for by itself (`to`,
 * `step`) leaves the cube standing after it until the person goes on.
 */
export function usePlay(key: string, total: number, atOnce = false) {
  const still = { key, made: 0, playing: false, until: total };
  const [state, setState] = useState({ ...still, playing: atOnce });
  let now = state;
  if (state.key !== key) {
    now = still;
    setState(now);
  }
  const { made, playing, until } = now;
  useEffect(() => {
    if (!playing) return;
    if (made >= until) {
      if (until < total) {
        setState((was) => ({ ...was, playing: false }));
        return;
      }
      const rest = setTimeout(
        () => setState((was) => ({ ...was, made: 0, playing: false })),
        REST_MS,
      );
      return () => clearTimeout(rest);
    }
    // The first turn waits a moment: the eye finds the pieces before they go.
    const timer = setTimeout(
      () =>
        setState((was) => ({ ...was, made: Math.min(total, was.made + 1) })),
      made === 0 ? 420 : reducedMotion() ? MOVE_MS * 1.5 : MOVE_MS,
    );
    return () => clearTimeout(timer);
  }, [playing, made, until, total]);
  const to = useCallback(
    (n: number) =>
      setState((was) =>
        n > was.made
          ? { ...was, playing: true, until: n }
          : { ...was, made: Math.max(0, n), playing: false },
      ),
    [],
  );
  return {
    made,
    playing,
    /** From where the cube stands, or from the start when it stands at the end. */
    play: useCallback(
      () =>
        setState((was) => ({
          ...was,
          made: was.playing || was.made >= total ? 0 : was.made,
          playing: true,
          until: total,
        })),
      [total],
    ),
    to,
    step: useCallback(
      (by: -1 | 1) =>
        setState((was) => ({
          ...was,
          made: Math.min(total, Math.max(0, was.made + by)),
          playing: false,
        })),
      [total],
    ),
    stop: useCallback(
      () => setState((was) => ({ ...was, made: 0, playing: false })),
      [],
    ),
  };
}
export type Play = ReturnType<typeof usePlay>;

const HOLD = { U: "U", L: "L", F: "F", R: "R", B: "B", D: "D" } as const;
function Moving({
  size = 3,
  setup,
  moves,
  made,
  playing,
  unsaid,
  view,
  label,
}: {
  size?: number;
  setup: string;
  moves: readonly string[];
  made: number;
  playing: boolean;
  unsaid?: Unsaid | undefined;
  view: Quat;
  label: string;
}) {
  const faces = useContext(Held) ?? HOLD;
  return (
    <Cube3D
      size={size}
      scramble={setup}
      moves={moves.slice(0, made)}
      label={label}
      faces={faces as Record<Face, Face>}
      unsaid={unsaid}
      view={view}
      slot={playing ? MOVE_MS : undefined}
      // One angle everywhere, and a finger drawn over it goes to the next case.
      locked
    />
  );
}

/**
 * The top as the moves of the last layer leave it: OLL's one colour, PLL's whole cube, the
 * 2×2 solved, a big cube's centres or edges together, and where a set brings the corners
 * home, its edges wherever they went.
 */
export function topMade(
  set: TrainSet,
  setup: string,
  moves: readonly string[],
  /** The case's own picture: what it leaves out stays out. */
  like?: string,
  /** The cube the set-up was made on, where that was not a solved one. */
  on?: CubeState,
): string | null {
  if (isTwo(set))
    return `UUUU${"FFRRBBLL".repeat(set === "two-oll" || set === "two-cll" ? 1 : 2)}`;
  if (set === "cmll") return "UxUxUxUxUFxFRxRBxBLxL";
  if (/^(coll|ollcp|four-|five-)/.test(set))
    try {
      const all = [setup, ...moves].filter(Boolean).join(" ");
      return lettersAfter(
        set,
        all,
        set === "four-parity" ? undefined : like,
        on,
      );
    } catch {
      return null;
    }
  return /^((oh-)?(oll|pll)|zbll)/.test(set) ? "UUUUUUUUUFFFRRRBBBLLL" : null;
}

/**
 * A case on the screen (DESIGN.md section 14c): the same picture from the same side in
 * the list, on this page and in the try. F2L stands on the cube that plays its moves; a
 * last-layer case is seen from above, as it is told, and turns to the moving cube while
 * its moves are played.
 */
export function CaseStage({
  set,
  c,
  stickers,
  setup,
  moves,
  play,
  solved = false,
  asked = false,
  on,
  label,
}: {
  set: TrainSet;
  c: TrainerCaseData;
  /** The case's picture where its algorithm starts. */
  stickers: string;
  setup: string;
  /** The moves from the picture. */
  moves: readonly string[];
  play: Play;
  /** After a try: the cube as the moves leave it. */
  solved?: boolean;
  /** In a try: the cube as the set-up makes it. */
  asked?: boolean;
  /** In a try: the cube its scramble is made on, where that is not a solved one. */
  on?: CubeState | undefined;
  label: string;
}) {
  const flat = !keepsTurn(set);
  const moving = play.playing || play.made > 0 || (solved && !flat);
  return (
    <div
      data-part="case-stage"
      data-flat={flat && !moving ? "" : undefined}
      data-made={play.made || undefined}
      data-big={bigSize(set)}
    >
      {flat && !moving ? (
        <KnowPicture
          set={set}
          c={c}
          // After a try, what the hands should have come to.
          stickers={
            (solved && topMade(set, setup, moves, stickers, on)) ||
            // The set-up of OLL parity turns the whole row over, not its middle alone.
            (asked &&
              set === "four-parity" &&
              topMade(set, setup, [], undefined, on)) ||
            stickers
          }
          know="known"
          arrows={!solved}
        />
      ) : (
        <Moving
          size={isTwo(set) ? 2 : (bigSize(set) ?? 3)}
          setup={setup}
          moves={moves}
          made={solved && !play.playing ? moves.length : play.made}
          playing={play.playing}
          unsaid={unsaidOf(set)}
          view={viewOf(set)}
          label={label}
        />
      )}
    </div>
  );
}

/**
 * A cross a few moves away, from under the cube: its four edges are at the bottom, where
 * they can be seen around their centre.
 */
export function CrossStage({
  setup,
  moves,
  play,
  solved = false,
  label,
}: {
  setup: string;
  moves: readonly string[];
  play: Play;
  solved?: boolean;
  label: string;
}) {
  const made = solved && !play.playing ? moves.length : play.made;
  return (
    <div data-part="case-stage" data-made={play.made || undefined}>
      <Moving
        setup={setup}
        moves={moves}
        made={made}
        playing={play.playing}
        unsaid={{ pieces: CROSS_PIECES }}
        view={BELOW}
        label={label}
      />
    </div>
  );
}
