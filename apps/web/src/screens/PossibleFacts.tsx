import { formatAverage, formatTime } from "@cubehaus/core";
import type { Stat } from "@cubehaus/stats";
import { needFor, possibleAo5 } from "../possible";
import type { Text } from "../text";
import "../design/possible.css";

/** A target as the barrier is said: 12.00 is `12`, 11.50 is `11.5`. */
function barrier(ms: number): string {
  return formatTime(ms).replace(/\.?0+$/, "");
}

/**
 * What the last solve of an open average can still make of it, on one row (DESIGN.md
 * sections 8 and 14e): with four solves of an ao5 in, the span it can still come to,
 * `15.43 – 16.82` (thin spaces round the dash); with a target, what the last solve needs for it, `sub-12 needs 13.04`.
 * `next` names the average the span is of where another stands beside it (the window
 * of a finished one); in a round it is plainly the round's. A mean of three says only what
 * it needs: its best and worst are no news. Nothing when there is nothing to say.
 */
export function PossibleFacts({
  values,
  stat,
  target,
  precision,
  words,
  part,
  next = false,
}: {
  /** The solves in, as they count, one short of the window. */
  values: readonly number[];
  stat: Stat;
  target: number | null;
  precision: 2 | 3;
  words: Text["averageWindow"]["possible"];
  part: string;
  /** Names the span as the next average's: `next ao5`. */
  next?: boolean;
}) {
  if (values.length !== stat.n - 1) return null;
  const range =
    stat.kind === "ao" && stat.n === 5 ? possibleAo5(values, precision) : null;
  const need =
    target === null ? null : needFor(values, stat, target, precision);
  if (!range && !need) return null;
  const average = (ms: number) => formatAverage(ms, { precision });
  const sub = target === null ? "" : barrier(target);
  return (
    <dl data-part={part} data-possible>
      {range && (
        <div data-fact="range">
          {next && <dt>{words.next(`${stat.kind}${stat.n}`)}</dt>}
          <dd>
            {range.best === range.worst
              ? average(range.best)
              : `${average(range.best)}\u2009–\u2009${average(range.worst)}`}
          </dd>
        </div>
      )}
      {need && (
        <div data-fact="need" data-need={need.kind}>
          <dt>{need.kind === "time" ? words.needs(sub) : words.sub(sub)}</dt>
          <dd>
            {need.kind === "time"
              ? formatTime(need.ms, { precision })
              : need.kind === "safe"
                ? words.safe
                : words.out}
          </dd>
        </div>
      )}
    </dl>
  );
}
