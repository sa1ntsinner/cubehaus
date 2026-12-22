import {
  formatSolve,
  formatTime,
  inspectionPenalty,
  penaltyOf,
  resultValue,
  type Solve,
} from "@cubehaus/core";
import type { AppView } from "../app-state";
import { dateFormat } from "../intl";
import type { Text } from "../text";

export function formatFileResult(solve: Solve, precision: 2 | 3 = 2): string {
  const result = formatSolve(solve, { precision });
  if (solve.event !== "333mbf" || result !== "DNF") return result;
  const { cubesSolved, cubesAttempted, timeMs } = solve;
  if (cubesSolved == null || cubesAttempted == null) return result;
  const time = formatTime(timeMs).replace(/\.\d+$/, "");
  return `DNF (${cubesSolved}/${cubesAttempted} ${time})`;
}

/**
 * Whether a solve is the session's best single, which stands in `pb` wherever its time is
 * listed (DESIGN.md section 8). A lone solve is no record, a +2 keeps its own colour, and
 * Settings › Highlight records turns it off.
 */
export function isSessionBest(solve: Solve, view: AppView): boolean {
  const { precision, recordCue } = view.settings;
  return (
    recordCue &&
    view.stats.count > 1 &&
    penaltyOf(solve) === "ok" &&
    Number.isFinite(view.stats.best) &&
    resultValue(solve, precision) === view.stats.best
  );
}

/**
 * The result as a screen reader hears it once a solve is finished or its penalty changes:
 * the figures, then what was added or voided, never the `+` mark alone.
 */
export function spokenResult(solve: Solve, precision: 2 | 3 = 2): string {
  const result = formatFileResult(solve, precision);
  if (solve.event === "333fm" || solve.event === "333mbf") return result;
  if (solve.dnf) return `DNF, ${formatTime(solve.timeMs, { precision })}`;
  if (solve.plus2 > 0)
    return `${result.replace(/\+$/, "")}, +${2 * solve.plus2}`;
  return result;
}

/**
 * A file line's native tip (DESIGN.md section 8, *Tips*): the facts the line does not
 * show, one a line. When it was timed, then what a `+` or a bracket stands for: the sum a
 * +2 makes, the inspection that cost it, a +2 set by hand, the time a DNF stopped at.
 */
export function solveTip(
  solve: Solve,
  words: Pick<
    Text,
    "language" | "plus2Sum" | "inspectionPenalty" | "handPlus2" | "dnfAt"
  >,
  precision: 2 | 3 = 2,
): string {
  // A list asks again for every line it draws, each time a solve is added; a solve that
  // has not changed (a new object when it has) says the same, within a year.
  const year = new Date().getFullYear();
  const kept = tips.get(solve);
  if (
    kept &&
    kept.words === words &&
    kept.precision === precision &&
    kept.year === year
  )
    return kept.tip;
  const tip = writeTip(solve, words, precision);
  tips.set(solve, { words, precision, year, tip });
  return tip;
}

const tips = new WeakMap<
  Solve,
  { words: object; precision: number; year: number; tip: string }
>();

function writeTip(
  solve: Solve,
  words: Pick<
    Text,
    "language" | "plus2Sum" | "inspectionPenalty" | "handPlus2" | "dnfAt"
  >,
  precision: 2 | 3,
): string {
  const lines = [
    dateFormat(words.language === "en" ? "en-GB" : "ru", {
      day: "numeric",
      month: "short",
      year:
        new Date(solve.startedAt).getFullYear() === new Date().getFullYear()
          ? undefined
          : "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(solve.startedAt)),
  ];
  if (solve.event === "333fm" || solve.event === "333mbf")
    return lines.join("\n");
  const raw = formatTime(solve.timeMs, { precision });
  const inspection = inspectionPenalty(solve.inspectionMs);
  const seconds =
    solve.inspectionMs === null
      ? ""
      : (Math.floor(solve.inspectionMs / 10) / 100).toFixed(2);
  if (!solve.dnf && solve.plus2 > 0)
    lines.push(
      words.plus2Sum(
        raw,
        2 * solve.plus2,
        formatTime(solve.timeMs + 2000 * solve.plus2, { precision }),
      ),
    );
  if (inspection.dnf) lines.push(words.inspectionPenalty("DNF", seconds));
  else if (inspection.plus2 && !solve.dnf)
    lines.push(words.inspectionPenalty("+2", seconds));
  if (!solve.dnf && solve.plus2 > inspection.plus2) lines.push(words.handPlus2);
  if (solve.dnf && !inspection.dnf) lines.push(words.dnfAt(raw));
  return lines.join("\n");
}
