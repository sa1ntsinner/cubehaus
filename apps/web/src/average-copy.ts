import {
  eventInfo,
  formatAverage,
  formatMoves,
  formatSolve,
  formatTime,
  resultValue,
  type Solve,
} from "@cubehaus/core";
import { type Stat, statOf, trimCount } from "@cubehaus/stats";
import { numberFormat } from "./intl";
import { formatFileResult } from "./screens/file-result";

/**
 * A result as the copies write it: a DNF keeps what is known of it, its raw time,
 * `DNF (11.28)`, or in Multi-Blind its cubes and time, `DNF (1/5 40:30)`.
 */
function copiedResult(solve: Solve, precision: 2 | 3): string {
  const result = formatFileResult(solve, precision);
  const raw =
    result === "DNF"
      ? formatSolve({ ...solve, dnf: false, plus2: 0 }, { precision })
      : "";
  return raw && raw !== "DNF" ? `DNF (${raw})` : result;
}

/**
 * One solve as one line of the average's copy: its result, two spaces, its scramble. The
 * several scrambles of a Multi-Blind attempt stand under the result, a line a cube.
 */
export function formatSolveLine(solve: Solve, precision: 2 | 3 = 2): string {
  const several = solve.event === "333mbf" && solve.scramble.includes("\n");
  return `${copiedResult(solve, precision)}${several ? "\n" : "  "}${solve.scramble}`;
}

/** Which end of an average a solve was dropped at; a counted solve has none. */
export type Dropped = "best" | "worst" | undefined;

/**
 * An average or a mean over exactly its solves, oldest first: the value by the one
 * computation the session's numbers use (`statOf`), which solves it drops, and the few
 * facts the average's window prints. Null when the solves are not one whole window.
 */
export function describeStatWindow(
  rows: readonly Solve[],
  stat: Stat,
  precision: 2 | 3 = 2,
) {
  const event = rows[0]?.event;
  if (!event || rows.length !== stat.n) return null;
  const kind = eventInfo(event).kind;
  if (kind === "multi" || rows.some((row) => row.event !== event)) return null;

  const values = rows.map((row) => resultValue(row, precision));
  const value = statOf(values, stat);
  const single = (of: number) =>
    kind === "moves" ? formatMoves(of) : formatTime(of, { precision });
  const average = (of: number) =>
    kind === "moves"
      ? formatMoves(of, { mean: true })
      : formatAverage(of, { precision });
  const dropped: Dropped[] = new Array(rows.length).fill(undefined);
  if (stat.kind === "ao") {
    const ordered = values.map((value, index) => ({ value, index }));
    ordered.sort((a, b) => a.value - b.value || a.index - b.index);
    const trim = trimCount(stat.n);
    for (const { index } of ordered.slice(0, trim)) dropped[index] = "best";
    for (const { index } of ordered.slice(-trim)) dropped[index] = "worst";
  }

  // The facts: the best and the worst single, the mean of every finished solve, and how
  // far the counted solves stand from their average.
  let best = Infinity;
  let worst = -Infinity;
  let sum = 0;
  let finished = 0;
  let squares = 0;
  let counted = 0;
  for (let index = 0; index < values.length; index++) {
    const of = values[index] as number;
    if (of < best) best = of;
    if (of > worst) worst = of;
    if (Number.isFinite(of)) {
      sum += of;
      finished++;
    }
    if (dropped[index] === undefined && Number.isFinite(value)) {
      squares += (of - value) ** 2;
      counted++;
    }
  }

  const formatted = average(value);
  return {
    name: `${stat.kind}${stat.n}`,
    value,
    formatted,
    title: `${stat.kind}${stat.n} ${formatted}`,
    values,
    dropped,
    time: (index: number) => copiedResult(rows[index] as Solve, precision),
    facts: {
      best: Number.isFinite(best) ? single(best) : null,
      worst: finished > 0 ? single(worst) : null,
      mean: finished > 0 ? average(sum / finished) : null,
      // A spread of fewer than three counted solves says nothing.
      deviation:
        counted >= 3 && kind === "time"
          ? formatAverage(Math.sqrt(squares / (counted - 1)), { precision })
          : null,
    },
  };
}

/**
 * The average as text to paste: its name and value, an empty line, then every solve on a
 * line of its own, numbered, the dropped ones in brackets, each with its scramble.
 */
export function formatStatWindow(
  rows: readonly Solve[],
  stat: Stat,
  language: "en" | "ru",
  precision: 2 | 3 = 2,
): string {
  const view = describeStatWindow(rows, stat, precision);
  if (!view) return "";
  const number = numberFormat(language, { useGrouping: false });
  return [
    `${view.name}: ${view.formatted}`,
    "",
    ...rows.map((solve, index) => {
      const time = view.time(index);
      return `${number.format(index + 1)}. ${view.dropped[index] ? `(${time})` : time}  ${solve.scramble}`;
    }),
  ].join("\n");
}

export async function copyStatWindow(
  text: string,
  write: (value: string) => Promise<void>,
): Promise<{ kind: "copied" } | { kind: "fallback"; text: string }> {
  try {
    await write(text);
    return { kind: "copied" };
  } catch {
    return { kind: "fallback", text };
  }
}
