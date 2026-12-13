import { type RoundResult, resultText } from "./run";
import "./round-times.css";

/**
 * A round's times on one line, as a scorecard writes them: the best and the worst of an
 * average of five in brackets (they are not in it), a mean of three without.
 */
export function RoundTimes({
  round,
  precision,
}: {
  round: Pick<RoundResult, "solves" | "dropped">;
  precision: 2 | 3;
}) {
  return (
    <ol data-part="comp-round-times">
      {round.solves.map((solve, index) => {
        const text = resultText(solve, precision);
        const dropped = round.dropped.has(index);
        return (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: a round's places are fixed.
            key={index}
            data-dropped={dropped || undefined}
            data-dnf={solve.dnf || undefined}
          >
            {dropped ? `(${text})` : text}
          </li>
        );
      })}
    </ol>
  );
}
