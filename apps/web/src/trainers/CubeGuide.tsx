import { canConnect } from "../rooms/CubePanel";
import type { CubeView } from "./cube-task";
import { executed } from "./executed";
import { SetupRow } from "./Setup";
import type { CubeHere } from "./useCube";
import type { TrainerWords } from "./words";
import "./cube.css";

/** The move of the scramble to make next on a connected cube (`Moves` marks it). */
export const nowOf = (view: CubeView | null): number | undefined =>
  view?.phase === "setup" || view?.phase === "ready" ? view.at : undefined;

/**
 * What the cube is asked for before a round: to be solved, or the turns that lead back from
 * a wrong one. Nothing while the scramble goes as written, and nothing without a cube.
 */
export function cubeSays(
  { link, view }: CubeHere,
  t: TrainerWords,
): string | null {
  if (link === "none" || !view) return null;
  if (link === "away") return t.smart.away;
  if (view.phase === "away") return t.smart.solve;
  if (view.phase === "setup" && view.back.length > 0)
    return view.back.length > 6 ? t.smart.solve : t.smart.back(view.back);
  return null;
}

/** What happens by itself, for a first round: `inspects` where an inspection comes first. */
export const cubeFirst = (
  view: CubeView | null,
  t: TrainerWords,
  inspects = false,
): string =>
  view?.phase !== "setup" && view?.phase !== "away"
    ? t.smart.go
    : inspects
      ? t.smart.inspects
      : t.smart.first;

/** Where the hands left the case's algorithms (`algs`, the person's own first), if they did. */
export function slipOf(
  moves: readonly string[],
  algs: readonly string[],
  t: TrainerWords,
): string | null {
  const { how, alg, at } = executed(moves, algs);
  const move = at === null ? undefined : alg?.split(/\s+/)[at];
  if (at === null || !move) return null;
  if (how === "corrected") return t.smart.slip(at + 1, move);
  return how === "astray" ? t.smart.off(at + 1, move) : null;
}

/** The line of an exercise's panel that leads to the cube's own screen, or says it is here. */
export function CubeRow({ cube, t }: { cube: CubeHere; t: TrainerWords }) {
  if (cube.link === "none" && !canConnect()) return null;
  return (
    <SetupRow label={t.smart.name}>
      {cube.link === "none" ? (
        <a
          href="#/rooms/practice"
          data-action="tr-cube"
          data-look="plate"
          data-size="compact"
        >
          {t.smart.connect}
        </a>
      ) : (
        // Its own screen would take the cube away from here.
        <b data-part="tr-cube-here">{t.smart.connected}</b>
      )}
    </SetupRow>
  );
}
