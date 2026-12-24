import { bigSize, type F2lSetId, slotOf } from "@cubehaus/algs/trainer";
import { type CubeState, cubeState, isSolved } from "@cubehaus/cube";
import { type FaceLetter, holdingFaces } from "@cubehaus/cube/holding";
import {
  Fragment,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { evenCells } from "../alg-cells";
import type { AppView } from "../app-state";
import { isTwo } from "../screens/case-picture";
import type { TrainSet } from "../train-state";
import { trainerWords } from "../trainers/words";
import { type Attempt, AttemptTime } from "./Attempt";
import { keepsTurn, thenTurn } from "./case-moves";
import { Glyph } from "./Glyph";
import type { Play } from "./Stage";
import { LETTERS, type LearnWords, type Letter, learnWords } from "./words";

/**
 * The moves on their plate, the same in a lesson, in a set and after a miss: the mark
 * plays them on the cube above, the letter being turned is lit, and a press on a letter
 * plays up to it.
 */
export function PlayPlate({
  moves,
  play,
  t,
  letters = false,
}: {
  moves: readonly string[];
  play: Play;
  t: LearnWords;
  /** The person has not made this case yet: a letter past the six sides is explained. */
  letters?: boolean;
}) {
  const line = useEvenLine(moves.length);
  const plate = (
    <div data-part="play-plate" data-playing={play.made > 0 ? "" : undefined}>
      <button
        type="button"
        data-action="case-play"
        aria-keyshortcuts="P"
        aria-label={`${t.play}: ${moves.join(" ")}`}
        onClick={play.play}
      >
        <Glyph name="play" />
      </button>
      <span
        ref={line}
        data-part="play-moves"
        // The big cubes' names are longer: their columns are wider.
        data-long={moves.some((move) => move.length > 2) ? "" : undefined}
      >
        {moves.map((move, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: moves are positional.
          <Fragment key={i}>
            <button
              type="button"
              data-part="play-move"
              data-now={play.made === i + 1 ? "" : undefined}
              // The keys step with , and .; Tab goes past the letters.
              tabIndex={-1}
              aria-label={t.upTo(move)}
              onClick={() => play.to(i + 1)}
            >
              {move}
            </button>{" "}
          </Fragment>
        ))}
      </span>
    </div>
  );
  if (!letters) return plate;
  return (
    <>
      {plate}
      <Letters moves={moves} t={t} />
    </>
  );
}
/** What the letters past the six sides turn, under moves shown to a person who learns. */
export function Letters({
  moves,
  t,
}: {
  moves: readonly string[];
  t: LearnWords;
}) {
  const said = newLetters(moves, t);
  if (said.length === 0) return null;
  return (
    <p data-part="play-letters">
      {said.map(([letter, says]) => (
        <span key={letter}>
          <b>{letter}</b> {says}
        </span>
      ))}
    </p>
  );
}
/**
 * How many moves a line of the plate takes: as many as there is room for, or fewer where
 * that would leave one or two alone on the last one. The moves keep their columns' width.
 */
function useEvenLine(count: number) {
  const line = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const at = line.current;
    const plate = at?.parentElement;
    if (!at || !plate) return;
    const measure = () => {
      at.style.gridTemplateColumns = "";
      at.style.width = "";
      const fit = getComputedStyle(at).gridTemplateColumns.split(" ").length;
      const each = evenCells(count, fit);
      if (each === fit) return;
      at.style.gridTemplateColumns = `repeat(${each}, minmax(0, 1fr))`;
      at.style.width = `${(each / fit) * 100}%`;
    };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(plate);
    return () => seen.disconnect();
  }, [count]);
  return line;
}
/** The letters of some moves that are not one side of the cube, each once, and what they turn. */
export const newLetters = (
  moves: readonly string[],
  t: LearnWords,
): readonly (readonly [string, string])[] => [
  ...new Map(
    moves.flatMap((move) => {
      const name = move.replace(/['2]+$/, "");
      const [, depth, side = "", wide] =
        /^([23]?)([A-Za-z])(w?)$/.exec(name) ?? [];
      const letter = (wide ? side.toLowerCase() : side) as Letter;
      const says = depth
        ? wide
          ? t.threeWide(side)
          : t.oneLayer(side, Number(depth))
        : LETTERS.includes(letter)
          ? t.letters[letter]
          : null;
      return says ? [[name, says] as const] : [];
    }),
  ),
];

/** How the last try left the cube: whole, its two layers made, only its cross, or lost. */
export type CubeNow = "solved" | "made" | "cross" | "mixed";
/** The set-up and then the moves, on a solved cube: is it solved again, the top turned? */
export function leaves(
  set: TrainSet | null,
  setup: string,
  moves: readonly string[],
): CubeNow {
  const size = set === null ? 3 : isTwo(set) ? 2 : (bigSize(set) ?? 3);
  try {
    const end = cubeState(size, [setup, ...moves].filter(Boolean).join(" "));
    return ["", "U", "U2", "U'"].some((turn) =>
      isSolved(turn ? cubeState(size, turn, end) : end),
    )
      ? "solved"
      : "made";
  } catch {
    return "made";
  }
}

/**
 * How the person's cube stands now, as long as the app is open: over a set's end, into
 * the next one and onto a case's own page. An F2L case or a cross made on a cube whose
 * top was mixed already leaves it mixed, however its own moves end; for the last layer
 * the cube was solved first, so what the moves leave is all there is.
 */
let held: CubeNow = "solved";
export const cubeNow = (): CubeNow => held;
export function cubeAfter(kind: Kind, left: CubeNow): CubeNow {
  const lower = kind === "cross" || kind === "f2l";
  const now = lower && left === "solved" && held !== "solved" ? "made" : left;
  held = kind === "cross" && now === "made" ? "cross" : now;
  return held;
}
/** The answer was taken back, and the cube with it. */
export function cubeWas(was: CubeNow): CubeNow {
  held = was;
  return held;
}

/** The corners of the last layer are home when each side shows one colour at its four. */
const cornersHome = (cube: CubeState): boolean =>
  (["F", "R", "B", "L"] as const).every((side) =>
    [2, 6, 8].every((at) => cube[side][at] === cube[side][0]),
  );
/** What a set comes to, where its last turn of the top belongs to it. */
const endOf = (set: TrainSet) =>
  /^((oh-)?pll|zbll)/.test(set)
    ? { size: 3, made: isSolved }
    : isTwo(set) && set !== "two-oll"
      ? { size: 2, made: isSolved }
      : set === "four-parity"
        ? { size: 4, made: isSolved }
        : /^(coll|cmll|ollcp)$/.test(set)
          ? { size: 3, made: cornersHome }
          : null;
/** The top first; moves that leave the cube held another way end with the side it is now. */
const ENDS = ["U", "F", "B", "R", "L", "D"].flatMap((side) =>
  [1, 2, 3].map((quarters) => ({ side, quarters })),
);

/**
 * The moves of a case to what its set comes to: where an algorithm of PLL leaves the top
 * turned, the turn that ends it is written too, and so where the 2×2 is solved or the
 * corners of the last layer are home. A person who knows it turns the top unasked; one
 * who has just made the first PLL of their life sees a cube that is not solved.
 */
export function toSolved(
  set: TrainSet,
  setup: string,
  moves: readonly string[],
): readonly string[] {
  const goal = endOf(set);
  if (!goal || moves.length === 0) return moves;
  const { size, made } = goal;
  try {
    const end = cubeState(size, [setup, ...moves].filter(Boolean).join(" "));
    if (made(end)) return moves;
    const last = (made === isSolved ? ENDS : ENDS.slice(0, 3)).find(
      ({ side, quarters }) =>
        made(cubeState(size, side + ["", "", "2", "'"][quarters], end)),
    );
    return last
      ? thenTurn(moves.join(" "), last.quarters, last.side).split(" ")
      : moves;
  } catch {
    return moves;
  }
}

type Kind = keyof LearnWords["yours"];
/** What a set comes to, where its name says it to nobody. */
const COMES_TO: Partial<Record<TrainSet, Kind>> = {
  "ls-right": "lastPair",
  "ls-front": "lastPair",
  vls: "lastPair",
  sb: "block",
  "four-parity": "pll",
};
export const kindOfSet = (set: TrainSet): Kind =>
  COMES_TO[set] ??
  (keepsTurn(set)
    ? "f2l"
    : /^(coll|cmll|ollcp)$/.test(set)
      ? "corners"
      : /^(oh-|two-)?oll/.test(set)
        ? "oll"
        : /^((oh-)?pll|zbll|two-)/.test(set)
          ? "pll"
          : /l2c$/.test(set)
            ? "centres"
            : /l2e$/.test(set)
              ? "edges"
              : "rest");
/** What to do before the case can be tried, true for the cube as it is now. */
export const setUpWords = (t: LearnWords, kind: Kind, cube: CubeNow): string =>
  cube === "solved"
    ? t.setUp.solved
    : t.setUp[kind === "cross" || kind === "f2l" ? kind : "rest"][
        // Two layers are not asked for of somebody who has just made a cross.
        cube === "cross" ? (kind === "cross" ? "made" : "mixed") : cube
      ];

/** The two sides a slot's picture shows, left and right: another corner than the front right. */
const SEEN = { fl: ["L", "F"], bl: ["B", "L"], br: ["R", "B"] } as const;

/** Whether a set's cases are drawn from another corner than the front right. */
export const seenAside = (set: string): boolean =>
  !["fr", null].includes(slotOf(set as F2lSetId));
/** Which sides such a picture shows, in the person's own colours. */
export function asideWords(
  holding: string,
  t: LearnWords,
  set: string,
): string | null {
  const slot = slotOf(set as F2lSetId);
  if (!slot || slot === "fr") return null;
  const { colour } = trainerWords[t === learnWords.ru ? "ru" : "en"];
  const faces = holdingFaces(holding);
  const [left, right] = SEEN[slot].map(
    (face) => colour[faces[face] as FaceLetter],
  ) as [string, string];
  return t.seen(left, right);
}
/** How the cube is held, and then what an aside picture shows. */
export function holdWords(
  /** As the pictures beside the words are drawn (held-for.ts). */
  holding: string,
  t: LearnWords,
  set?: string,
): string {
  const { colour } = trainerWords[t === learnWords.ru ? "ru" : "en"];
  const faces = holdingFaces(holding);
  const of = (face: "U" | "F") => colour[faces[face] as FaceLetter];
  const top = of("U");
  const hold = t.hold(top.charAt(0).toUpperCase() + top.slice(1), of("F"));
  const aside = set ? asideWords(holding, t, set) : null;
  return aside ? `${hold}. ${aside}` : hold;
}

/**
 * The second and the third act: the case set up on the person's own cube, then their
 * hands and the answer. The set-up is out of the way while the clock runs.
 */
export function TryPane({
  attempt,
  right,
  t,
  name,
  say,
  hold,
  kind,
  setup,
  moves,
  running,
  format,
}: {
  attempt: Attempt;
  /** Right tries today; null where one is enough. */
  right: number | null;
  t: LearnWords;
  name: string;
  /** What to do with the setup. */
  say: string;
  /** How the cube is held, by the first set-ups of a beginner. */
  hold?: string | null;
  kind: Kind;
  setup: ReactNode;
  /** The answer, once the try is over. */
  moves: string;
  running: AppView["settings"]["running"];
  format(ms: number): string;
}) {
  const { stopped, timed, running: goes } = attempt;
  // The answer takes the place the set-up had, so the time does not move as it stops.
  const above = useRef<HTMLDivElement>(null);
  const [kept, setKept] = useState(0);
  useLayoutEffect(() => {
    if (goes && above.current) setKept(above.current.offsetHeight);
  }, [goes]);
  return (
    <div data-part="try" data-stopped={stopped ? "" : undefined}>
      <div
        ref={above}
        data-part="try-setup"
        data-away={goes ? "" : undefined}
        style={stopped ? { minHeight: kept } : undefined}
      >
        <h2>{stopped ? name : say}</h2>
        {!stopped && hold && <p data-part="try-hold">{hold}</p>}
        {stopped ? <p data-part="try-moves">{moves}</p> : setup}
        {/* The clock stands where the first try says what to do: it is said here. */}
        {!stopped && timed && hold && (
          <p data-part="try-then">{t.yoursTimed[kind]}</p>
        )}
      </div>
      <div data-part="try-result">
        {timed ? (
          <AttemptTime
            drill={attempt.drill}
            running={running}
            format={format}
          />
        ) : (
          !stopped && <p data-part="try-yours">{t.yours[kind]}</p>
        )}
        {/* What is left before this try: with the answer still to give it would be one off.
            Its place is there before it is, so the time stands still. */}
        {right !== null && (timed || right > 0) && (
          <p
            data-part="try-right"
            data-away={right === 0 || goes || stopped ? "" : undefined}
          >
            {right > 0 ? t.right(right) : "\u00a0"}
          </p>
        )}
      </div>
    </div>
  );
}
