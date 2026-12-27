import type { Face } from "@cubehaus/cube";
import { useEffect, useRef, useState } from "react";
import { reducedMotion } from "../feel/spring";
import { Cube3D } from "../scramble/Cube3D";
import { fromYawPitch } from "../scramble/cube-math";

/** B, L and U in sight: the home view turned half round, for the slots behind. */
const BACK_VIEW = fromYawPitch(-0.6 + Math.PI, 0.52);

export type PlayerWords = {
  earlier: string;
  later: string;
  play: string;
  pause: string;
  again: string;
};

/** The time a move has in a replay here: a plan is read, not raced. */
const MOVE_MS = 520;

/**
 * The cube in three dimensions with the solve window's replay controls under it: one
 * move back, play or pause, one move on. The moves are played from the held scramble;
 * the pieces named in `marked` keep their colours while the rest steps back.
 */
export function Player({
  held,
  moves,
  faces,
  marked,
  label,
  words,
  controls = true,
  startAt = 0,
  autoPlay = false,
  back,
}: {
  held: string;
  moves: readonly string[];
  faces: Readonly<Record<Face, Face>>;
  marked?: readonly string[] | undefined;
  label: string;
  words: PlayerWords;
  /** Without them the cube stands as the scramble left it. */
  controls?: boolean;
  /** How many moves are made when it first shows. */
  startAt?: number;
  /** The moves start playing when they are first shown. */
  autoPlay?: boolean;
  /**
   * A second cube beside the first, seen from behind (B, L, U), in step with it: every
   * F2L slot in sight at once. Its words name the two views and the back cube.
   */
  back?: { front: string; back: string; label: string } | undefined;
}) {
  const [made, setMade] = useState(startAt);
  const [playing, setPlaying] = useState(autoPlay);
  const total = moves.length;
  const key = `${held}|${moves.join(" ")}`;
  const shown = useRef(key);
  if (shown.current !== key) {
    shown.current = key;
    if (made !== startAt) setMade(startAt);
    if (playing !== autoPlay) setPlaying(autoPlay);
  }
  useEffect(() => {
    if (!playing) return;
    if (made >= total) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(
      () => setMade((now) => Math.min(total, now + 1)),
      reducedMotion() ? MOVE_MS * 1.5 : MOVE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [playing, made, total]);
  const at = Math.min(made, total);
  const ended = at >= total && total > 0;
  const playLabel = playing ? words.pause : ended ? words.again : words.play;
  return (
    <div data-part="tr-stage">
      {back ? (
        <div data-part="tr-views">
          <figure>
            <Cube3D
              size={3}
              scramble={held}
              moves={moves.slice(0, at)}
              label={label}
              faces={faces}
              marked={marked}
              slot={playing ? MOVE_MS : undefined}
            />
            <figcaption aria-hidden="true">{back.front}</figcaption>
          </figure>
          <figure>
            <Cube3D
              size={3}
              scramble={held}
              moves={moves.slice(0, at)}
              label={back.label}
              faces={faces}
              marked={marked}
              view={BACK_VIEW}
              slot={playing ? MOVE_MS : undefined}
            />
            <figcaption aria-hidden="true">{back.back}</figcaption>
          </figure>
        </div>
      ) : (
        <Cube3D
          size={3}
          scramble={held}
          moves={moves.slice(0, at)}
          label={label}
          faces={faces}
          marked={marked}
          slot={playing ? MOVE_MS : undefined}
        />
      )}
      {controls && total > 0 && (
        <div data-part="tr-transport">
          <button
            type="button"
            data-action="tr-earlier"
            aria-label={words.earlier}
            title={words.earlier}
            aria-disabled={at <= 0 || undefined}
            onClick={() => {
              setPlaying(false);
              setMade(Math.max(0, at - 1));
            }}
          >
            <svg width="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M12.5 4.5 7 10l5.5 5.5" />
            </svg>
          </button>
          <button
            type="button"
            data-action="tr-play"
            aria-label={playLabel}
            title={playLabel}
            onClick={() => {
              if (playing) setPlaying(false);
              else {
                if (ended) setMade(0);
                setPlaying(true);
              }
            }}
          >
            <svg width="20" viewBox="0 0 20 20" aria-hidden="true" data-fill>
              {playing ? (
                <path d="M6 4.5h2.6v11H6zM11.4 4.5H14v11h-2.6z" />
              ) : ended ? (
                <path d="M10 4.2a5.8 5.8 0 1 0 5.6 7.3l-1.7-.5A4 4 0 1 1 10 6v2.6l4.2-3.5L10 1.6z" />
              ) : (
                <path d="M7 4.2v11.6L16 10z" />
              )}
            </svg>
          </button>
          <button
            type="button"
            data-action="tr-later"
            aria-label={words.later}
            title={words.later}
            aria-disabled={at >= total || undefined}
            onClick={() => {
              setPlaying(false);
              setMade(Math.min(total, at + 1));
            }}
          >
            <svg width="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M7.5 4.5 13 10l-5.5 5.5" />
            </svg>
          </button>
          <span data-part="tr-step" aria-live="off">
            {at}/{total}
          </span>
        </div>
      )}
    </div>
  );
}
