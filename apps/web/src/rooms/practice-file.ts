import type { Trace } from "@cubehaus/coach/rhythm";
import { decodeTurns } from "@cubehaus/core";
import { cubeAttempt } from "../hardware/smart-cube";

const format = "cubehaus-turns-v1";
/** A solve of the session: the cube's own moves and clock, and a +2 beside them. */
export type Practised = Trace & { plus2?: true };
export const maxBytes = 2_000_000;
export const limit = 100;
export function practiceFile(traces: readonly Practised[]) {
  return JSON.stringify({
    format,
    solves: traces.map(
      ({ scramble, moves, offsets, ms, timingQuality, turnStream, plus2 }) => ({
        scramble,
        moves,
        offsets,
        ms,
        timingQuality,
        turnStream,
        plus2,
      }),
    ),
  });
}

// A file may come from outside the app. Replay each solution, rejecting turns
// after the first solved position, before admitting any of it to the session.
export async function readPractice(text: string): Promise<Practised[]> {
  const turn = (token: unknown) =>
    typeof token === "string" && /^[URFDLB](?:2'?|')?$/.test(token);
  const invalid = new Error("Invalid practice file");
  if (text.length > maxBytes) throw invalid;
  const data = JSON.parse(text);
  if (
    data?.format !== format ||
    !Array.isArray(data.solves) ||
    !data.solves.length ||
    data.solves.length > limit
  )
    throw invalid;
  const { cube3x3x3 } = await import("cubing/puzzles");
  const solved = (await cube3x3x3.kpuzzle()).defaultPattern();
  return data.solves.map(
    ({
      scramble,
      moves,
      offsets,
      ms,
      timingQuality,
      turnStream,
      plus2,
    }: Practised) => {
      if (
        (plus2 !== undefined && plus2 !== true) ||
        (timingQuality !== undefined && timingQuality !== "cube-clock") ||
        typeof scramble !== "string" ||
        scramble.length > 500 ||
        !scramble.split(/\s+/).every(turn) ||
        !Array.isArray(moves) ||
        moves.length < 2 ||
        moves.length > 1000 ||
        !moves.every(turn) ||
        !Array.isArray(offsets) ||
        offsets.length !== moves.length ||
        offsets[0] !== 0 ||
        offsets.at(-1) !== ms ||
        !offsets.every(Number.isSafeInteger)
      )
        throw invalid;
      if (turnStream !== undefined) {
        const decoded = decodeTurns(turnStream);
        if (
          !decoded ||
          decoded.moves.join(" ") !== moves.join(" ") ||
          decoded.offsets.join() !== offsets.join() ||
          (decoded.quality ? "arrival" : decoded.clock) !==
            (timingQuality ?? "arrival")
        )
          throw invalid;
      }
      const run = cubeAttempt(solved.applyAlg(scramble), scramble);
      for (const [i, move] of moves.entries()) {
        const at = offsets[i];
        if (
          at === undefined ||
          run.move(move, at).phase !==
            (i === moves.length - 1 ? "done" : "running")
        )
          throw invalid;
      }
      return {
        scramble,
        moves,
        offsets,
        ms,
        timingQuality,
        turnStream,
        ...(plus2 ? { plus2 } : {}),
      };
    },
  );
}
