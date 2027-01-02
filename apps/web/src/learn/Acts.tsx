import { bigSize, type F2lSetId, slotOf } from "@cubehaus/algs/trainer";
import { type CubeState, cubeState, isSolved } from "@cubehaus/cube";
import { type FaceLetter, holdingFaces } from "@cubehaus/cube/holding";
import {
  Fragment,
  type ReactNode,
  useEffect,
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
/** Adjacent moves need air even at the phone's larger text size. A wide move
 * beside a short one can still fit where two wide moves would run together. */
function crowded(line: HTMLElement) {
  const ink = document.createRange();
  let last: DOMRect | undefined;
  for (const move of line.children) {
    ink.selectNodeContents(move);
    const box = ink.getBoundingClientRect();
    if (last && box.top === last.top && box.left - last.right < 3.5)
      return true;
    last = box;
  }
  return false;
}

/** Balance short last lines first. Give up a column only where the letters touch. */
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
      for (let room = fit; room > 0; room--) {
        const each = evenCells(count, room);
        if (each !== fit) {
          at.style.gridTemplateColumns = `repeat(${each}, minmax(0, 1fr))`;
          at.style.width = `${(each / room) * 100}%`;
        }
        if (
          !document.documentElement.hasAttribute("data-large-text") ||
          !crowded(at)
        )
          break;
      }
    };
    measure();
    // The mono face can arrive after the first layout without resizing the plate.
    if (document.fonts.status === "loading")
      void document.fonts.ready.then(() => {
        if (at.isConnected) measure();
      });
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

type Size = 2 | 3 | 4 | 5;
const sizeOf = (set: TrainSet | null): Size =>
  set === null ? 3 : isTwo(set) ? 2 : (bigSize(set) ?? 3);
/** One pair of the top turned over, OLL parity: the one parity case that leaves a PLL. */
export const isFlip = (id: string) => id === "four-parity-flip";

/**
 * How much of a cube stands. A scramble leaves its case on a cube of which no more is
 * made than the case leaves open: an OLL's is as good after the last OLL as on a solved
 * cube, since it says nothing of where the top's pieces are.
 */
type Stands =
  | "solved"
  | "cross"
  | "two"
  | "top"
  | "corners"
  | "blocks"
  | "blockCorners"
  | "faces"
  | "centres"
  | "edges"
  | "flip"
  | "mixed";
const HOLDS: Partial<Record<Stands, readonly Stands[]>> = {
  two: ["cross", "blocks"],
  top: ["cross", "two", "blocks"],
  corners: ["cross", "two", "top", "blocks", "blockCorners"],
  blockCorners: ["blocks"],
  edges: ["centres"],
  flip: ["centres", "edges"],
};
/** What a set's case is made from, and what a right try comes back to. */
const standsFor = (set: TrainSet | null, id = ""): Stands => {
  if (set === null) return "cross";
  if (keepsTurn(set)) return "two";
  if (/^((oh-)?oll|ls-|vls)/.test(set))
    return set === "ollcp" ? "corners" : "top";
  if (set === "coll") return "corners";
  if (set === "cmll") return "blockCorners";
  if (set === "sb") return "blocks";
  if (set === "two-oll") return "faces";
  if (/-l2c$/.test(set)) return "centres";
  if (/-l2e$/.test(set)) return "edges";
  return isFlip(id) ? "flip" : "solved";
};

/**
 * The cube in the hands: which one, how much of it stands, and, of a big one, the whole of
 * it as the tries since it was solved have left it. Its edges come together in any order,
 * and the next picture is of two of them; a smaller cube's pictures show what stands.
 */
export type CubeNow = {
  size: Size;
  stands: Stands;
  at?: CubeState | undefined;
};
/** Whether a case can be set up on the cube as it is. */
const readyFor = (cube: CubeNow, set: TrainSet | null, id: string): boolean => {
  const from = standsFor(set, id);
  return (
    cube.size === sizeOf(set) &&
    (cube.stands === from || (HOLDS[cube.stands]?.includes(from) ?? false))
  );
};
/** The cube a case's scramble is made on; undefined for a solved one. */
export const cubeUnder = (
  set: TrainSet | null,
  id: string,
  cube: CubeNow,
): CubeState | undefined =>
  cube.stands !== "solved" && readyFor(cube, set, id) ? cube.at : undefined;
/** Held as before the moves, by its centres: the next scramble is made from there. */
const upright = (size: Size, cube: CubeState): CubeState => {
  for (const over of ["", "x", "x2", "x'", "z", "z'"])
    for (const round of ["", "y", "y2", "y'"]) {
      const held = cubeState(size, `${over} ${round}`.trim(), cube);
      if (held.U[size + 1] === "U" && held.F[size + 1] === "F") return held;
    }
  return cube;
};
/** The set-up and then the moves, on a solved cube: is it solved again, the top turned? */
function solvedBy(
  set: TrainSet | null,
  setup: string,
  moves: readonly string[],
): boolean {
  const size = sizeOf(set);
  try {
    const end = cubeState(size, [setup, ...moves].filter(Boolean).join(" "));
    return ["", "U", "U2", "U'"].some((turn) =>
      isSolved(turn ? cubeState(size, turn, end) : end),
    );
  } catch {
    return false;
  }
}

/** The cube a try leaves, made on this one. */
function standing(
  size: Size,
  setup: string,
  moves: readonly string[],
  on: CubeState | undefined,
): CubeState | undefined {
  if (size < 4) return undefined;
  try {
    const all = [setup, ...moves].filter(Boolean).join(" ");
    return upright(size, cubeState(size, all, on));
  } catch {
    return undefined;
  }
}

/**
 * How the person's cube stands now, while one page of cases is open. Anywhere else other
 * scrambles are shown, so a page that opens knows nothing of it (`cubeMet`).
 */
let held: CubeNow = { size: 3, stands: "solved" };
/** The set of a scramble shown in a try that nobody has answered yet. */
let asked: { set: TrainSet | null; at: number } | null = null;
/** Nobody makes a scramble in less. */
const MADE_MS = 4000;
/**
 * From here on the scramble may be on the cube, whether or not the try is answered: shown
 * and tried again, it counts from the first time.
 */
export const cubeAsked = (set: TrainSet | null) => {
  asked ??= { set, at: performance.now() };
};
/** `trying` is the scramble on the screen, where the person may make it. */
export function useCubeAsked(set: TrainSet | null, trying: string | null) {
  useEffect(() => {
    if (trying) cubeAsked(set);
  }, [set, trying]);
}
/** The same case tried again: its scramble may be on the cube by now. */
export function cubeStill(): CubeNow {
  if (asked && performance.now() - asked.at >= MADE_MS) cubeLost(asked.set);
  return held;
}
/** After a try left without an answer there is no saying either. */
export function cubeNow(): CubeNow {
  cubeStill();
  asked = null;
  return held;
}
/** A page of cases opens: whatever came before it may have left another scramble. */
export function cubeMet(): CubeNow {
  if (cubeNow().stands !== "solved") held = { ...held, stands: "mixed" };
  return held;
}
/** After a right try. */
export function cubeAfter(
  set: TrainSet | null,
  id: string,
  setup: string,
  moves: readonly string[],
): CubeNow {
  const size = sizeOf(set);
  // On a cube that was not solved before, moves that would solve one leave it as it was.
  const whole = held.size !== size || held.stands === "solved";
  const made = standsFor(set, id);
  if (made === "solved" || (whole && solvedBy(set, setup, moves)))
    held = { size, stands: "solved" };
  else
    held = {
      size,
      stands: made,
      at: standing(size, setup, moves, cubeUnder(set, id, held)),
    };
  asked = null;
  return held;
}
/** The answer was taken back, and the cube with it: the set `tried` was made on it since. */
export function cubeWas(was: CubeNow, tried?: TrainSet | null): CubeNow {
  asked =
    tried === undefined ? null : { set: tried, at: Number.NEGATIVE_INFINITY };
  held = was;
  return held;
}
/** After a miss there is no saying. */
export const cubeLost = (set: TrainSet | null): CubeNow =>
  cubeWas({ size: sizeOf(set), stands: "mixed" });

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
export const kindOfSet = (set: TrainSet, id = ""): Kind =>
  isFlip(id) ? "oll" : (COMES_TO[set] ?? kindByName(set));
const kindByName = (set: TrainSet): Kind =>
  keepsTurn(set)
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
              : "rest";
/** What to do before the case can be tried, true for the cube as it is now. */
export function setUpWords(
  t: LearnWords,
  set: TrainSet | null,
  id: string,
  cube: CubeNow,
): string {
  // Another cube was in the hands last: of this one nothing is known, so it starts whole.
  const stands = cube.size === sizeOf(set) ? cube.stands : "solved";
  if (stands === "solved") return t.setUp.solved;
  const from = standsFor(set, id);
  const ready = readyFor(cube, set, id);
  if (from === "cross" || from === "two")
    return t.setUp[from === "two" ? "f2l" : "cross"][ready ? "made" : "mixed"];
  return ready ? t.setUp.asItIs : t.setUp.whole;
}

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
