import {
  formatTime,
  type Penalty,
  penaltyOf,
  SOLVE_MARKS,
  type Solve,
  type SolveMark,
} from "@cubehaus/core";
import { formatFileResult } from "./screens/file-result";
import { texts } from "./text";

/**
 * The whole session's one search field (DESIGN.md section 8, *The whole session on a
 * phone*): what a query asks for, and the solves that answer it. Each word of the query
 * is one term and a solve must meet them all. A whole number is a solve's number, `+2`
 * and `DNF` the penalty it shows, a mark's name (in either language) its mark, a date its
 * local day, a typed time (`12.7`, `1:02`) the result as its line shows it (a DNF's by its
 * stopped time too); anything else is looked for in the comment. A number, a mark's name
 * and a time also find a comment that holds them; `3.11` is both a day and a time.
 */
export type Term =
  | { kind: "words"; word: string }
  | { kind: "number"; no: number; word: string }
  | { kind: "penalty"; penalty: Exclude<Penalty, "ok"> }
  | { kind: "mark"; mark: SolveMark; word: string }
  | { kind: "day"; day: number; month: number; year: number | null }
  | { kind: "time"; time: string; day: Term | null };

/** What the search reads of a line: its number and its solve. */
export type Searchable = { no: number; solve: Solve };

const fold = (text: string) => text.toLowerCase().replaceAll("ё", "е");

const markWords = new Map<string, SolveMark>();
for (const mark of SOLVE_MARKS) {
  markWords.set(mark, mark);
  for (const words of Object.values(texts))
    markWords.set(fold(words.mark.names[mark]), mark);
}

/** Month names as written in either language, whole or cut (`nov`, `нояб.`, `ноября`). */
const MONTHS: readonly (readonly string[])[] = [
  ["january", "январь", "января"],
  ["february", "февраль", "февраля"],
  ["march", "март", "марта"],
  ["april", "апрель", "апреля"],
  ["may", "май", "мая"],
  ["june", "июнь", "июня"],
  ["july", "июль", "июля"],
  ["august", "август", "августа"],
  ["september", "сентябрь", "сентября"],
  ["october", "октябрь", "октября"],
  ["november", "ноябрь", "ноября"],
  ["december", "декабрь", "декабря"],
];
function monthOf(word: string): number | null {
  const bare = word.endsWith(".") ? word.slice(0, -1) : word;
  if (bare.length < 3) return null;
  const index = MONTHS.findIndex((names) =>
    names.some((name) => name.startsWith(bare)),
  );
  return index < 0 ? null : index + 1;
}

const whole = /^\d+$/;
/** A time as typed: figures with a `.` or a `:` among them (`12.7`, `1:02`, `1:02.3`). */
const typedTime = /^\d+(?::\d*)?(?:\.\d*)?$/;
const dayOfMonth = (word: string | undefined) =>
  word !== undefined &&
  whole.test(word) &&
  Number(word) >= 1 &&
  Number(word) <= 31
    ? Number(word)
    : null;
const yearOf = (word: string | undefined) =>
  word !== undefined && /^\d{4}$/.test(word) ? Number(word) : null;
const fullYear = (written: string) =>
  written.length === 2 ? 2000 + Number(written) : Number(written);

/** A date written as one word: `3.11`, `3.11.2025`, `03.11.25`, `2025-11-03`. */
function dateWord(word: string): Term | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(word);
  const dotted = /^(\d{1,2})\.(\d{1,2})(?:\.(\d{2}|\d{4}))?$/.exec(word);
  const [day, month, year] = iso
    ? [Number(iso[3]), Number(iso[2]), Number(iso[1])]
    : dotted
      ? [
          Number(dotted[1]),
          Number(dotted[2]),
          dotted[3] === undefined ? null : fullYear(dotted[3]),
        ]
      : [0, 0, null];
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  return { kind: "day", day, month, year };
}

/** The query's terms, in the order written; `null` when it asks for nothing. */
export function readQuery(query: string): Term[] | null {
  const words = fold(query)
    .split(/[\s,]+/)
    .filter((word) => word !== "");
  if (words.length === 0) return null;
  const terms: Term[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i] ?? "";
    // A day and a month's name, either way round, and perhaps a year after them.
    const month = monthOf(word);
    const nextMonth = monthOf(words[i + 1] ?? "");
    const day = dayOfMonth(word);
    if (day !== null && nextMonth !== null) {
      const year = yearOf(words[i + 2]);
      terms.push({ kind: "day", day, month: nextMonth, year });
      i += year === null ? 1 : 2;
      continue;
    }
    const after = dayOfMonth(words[i + 1]);
    if (month !== null && after !== null) {
      const year = yearOf(words[i + 2]);
      terms.push({ kind: "day", day: after, month, year });
      i += year === null ? 1 : 2;
      continue;
    }
    const date = dateWord(word);
    if (typedTime.test(word) && !whole.test(word))
      terms.push({ kind: "time", time: word, day: date });
    else if (date) terms.push(date);
    else if (word === "+2") terms.push({ kind: "penalty", penalty: "plus2" });
    else if (word === "dnf" || word === "днф")
      terms.push({ kind: "penalty", penalty: "dnf" });
    else if (whole.test(word))
      terms.push({ kind: "number", no: Number(word), word });
    else {
      const mark = markWords.get(word);
      terms.push(mark ? { kind: "mark", mark, word } : { kind: "words", word });
    }
  }
  return terms;
}

function meets(
  line: Searchable,
  term: Term,
  comment: string,
  precision: 2 | 3,
): boolean {
  const { solve } = line;
  switch (term.kind) {
    case "time":
      return (
        formatFileResult(solve, precision).startsWith(term.time) ||
        (solve.dnf &&
          formatTime(solve.timeMs, { precision }).startsWith(term.time)) ||
        (term.day !== null && meets(line, term.day, comment, precision)) ||
        comment.includes(term.time)
      );
    case "words":
      return comment.includes(term.word);
    case "number":
      return line.no === term.no || comment.includes(term.word);
    case "penalty":
      return penaltyOf(solve) === term.penalty;
    case "mark":
      return solve.mark === term.mark || comment.includes(term.word);
    case "day": {
      const date = new Date(solve.startedAt);
      return (
        date.getDate() === term.day &&
        date.getMonth() + 1 === term.month &&
        (term.year === null || date.getFullYear() === term.year)
      );
    }
  }
}

/**
 * The lines that answer the query, in the order given; `null` when the query asks for
 * nothing (the whole list stands).
 */
export function findSolves<Line extends Searchable>(
  lines: readonly Line[],
  query: string,
  /** The digits a line shows (the person's setting), so a typed time reads as seen. */
  precision: 2 | 3 = 2,
): Line[] | null {
  const terms = readQuery(query);
  if (!terms) return null;
  return lines.filter((line) => {
    const comment = fold(line.solve.comment ?? "");
    return terms.every((term) => meets(line, term, comment, precision));
  });
}

const two = (value: number) => String(value % 100).padStart(2, "0");
/**
 * A day in figures for a narrow line, day first in either language, as the search reads
 * a date (`3.11` is 3 November): `07.01.24`, or `07.01` in the year of `today`.
 */
export function dayInFigures(at: number, today = Date.now()): string {
  const date = new Date(at);
  const day = `${two(date.getDate())}.${two(date.getMonth() + 1)}`;
  return date.getFullYear() === new Date(today).getFullYear()
    ? day
    : `${day}.${two(date.getFullYear())}`;
}
