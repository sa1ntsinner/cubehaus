import type { Mastery } from "@cubehaus/algs/trainer";
import { Fragment, type ReactNode, useState } from "react";
import { useEdgeBack } from "../feel/edge-back";
import type { Slow } from "../learn/slow";
import type { ResultsWords } from "./drill-results-words";
import "../design/sheet.css";
import "../design/drill-results.css";
import { Back } from "./Back";

export type ResultRow = {
  mastery: Mastery;
  label: string;
  /** The chosen algorithm, as written. */
  alg: string;
  picture: ReactNode;
  /** A last-layer case: its figures from each angle it is met at, shown when opened. */
  angles?: ReactNode;
};

const COLUMNS = [
  "case",
  "alg",
  "attempts",
  "median",
  "best",
  "recog",
  "clean",
  "trend",
  "verdict",
] as const;
type Column = (typeof COLUMNS)[number];
const TREND = { faster: 0, steady: 1, slower: 2 } as const;
const last = Number.POSITIVE_INFINITY;
// These keys are negated so their highest value comes first on the first press.
const DESCENDING_FIRST = new Set<Column>([
  "attempts",
  "median",
  "best",
  "recog",
  "trend",
]);

/** A miss set it back today, or a mastered case slipped: it leads what to work on. */
export const missed = (m: Mastery) =>
  m.verdict === "slipping" ||
  m.reason.kind === "missed" ||
  (m.reason.kind === "count" && m.reason.missed);

/**
 * What to work on, first to last: a case missed today, then the slowest by its median,
 * then one never drilled; a case done for today or mastered goes last, the weakest of
 * those first.
 */
export function workOrder(row: ResultRow): number {
  const m = row.mastery;
  if (m.done || m.verdict === "mastered") return 3e9 - m.rank * 1e8;
  if (m.medianMs === null) return 2e9;
  return (missed(m) ? 0 : 1e9) - m.medianMs;
}

/**
 * The cases the headline names, at most three: of those still asked for today and timed,
 * the ones that went wrong today and the ones slower than the person's own pace
 * (learn/slow.ts). When all go alike it names none.
 */
export function toWorkOn(
  rows: readonly ResultRow[],
  slow: Slow["slow"],
): ResultRow[] {
  return [...rows]
    .filter(
      (row) =>
        !row.mastery.done &&
        row.mastery.verdict !== "mastered" &&
        row.mastery.medianMs !== null &&
        (missed(row.mastery) || slow.has(row.mastery.caseId)),
    )
    .sort((a, b) => workOrder(a) - workOrder(b))
    .slice(0, 3);
}

/** What a column sorts by, smallest first; a case without the figure goes last. */
const KEY: Record<Column, (row: ResultRow, index: number) => number | string> =
  {
    case: (_, index) => index,
    alg: (row) => row.alg.split(" ").length,
    attempts: (row) => -row.mastery.today * 1e6 - row.mastery.all,
    median: (row) => -(row.mastery.medianMs ?? -last),
    best: (row) => -(row.mastery.bestMs ?? -last),
    recog: (row) => -(row.mastery.recogMs ?? -last),
    clean: (row) => row.mastery.cleanRate ?? last,
    trend: (row) =>
      row.mastery.trend === null ? last : -TREND[row.mastery.trend],
    // Weakest first: what was never drilled, then slipping, learning, done, mastered.
    // Among the cases being learnt, the one furthest from its count.
    verdict: (row) =>
      -row.mastery.rank * 10 +
      (row.mastery.target ? row.mastery.clean / row.mastery.target : 0),
  };

/**
 * Where a case stands on today's count, a small figure at the end of its row: clean
 * attempts made of those asked. Not for a mastered case at rest, which is asked for
 * nothing.
 */
function Count({ m, said }: { m: Mastery; said: string }) {
  if (m.target <= 0 || (m.verdict === "mastered" && m.done)) return null;
  const made = Math.min(m.clean, m.target);
  return (
    <span data-part="results-count" role="img" aria-label={said}>
      {made}/{m.target}
    </span>
  );
}

/**
 * The drill's results (DESIGN.md section 14a, *Enough for today*): the headline names
 * what to work on with its time, then a line a case with its picture, its figures and
 * where it stands, in the same order (missed, then slowest). A verdict opens the sentence
 * it was read from; a case's name opens the case in Learn.
 */
export function DrillResults({
  rows,
  slow,
  t,
  summary,
  tally,
  format,
  onClose,
  onOpen,
}: {
  rows: readonly ResultRow[];
  /** The cases that go slower than this person's own pace. */
  slow: Slow["slow"];
  t: ResultsWords;
  /** The pool's count for today, said; shown as a small figure after the headline. */
  summary: string;
  /** The pool's count for today: cases done, of those drilled. */
  tally: { done: number; of: number };
  format(ms: number): string;
  onClose(): void;
  onOpen(caseId: string): void;
}) {
  // A finger from the left edge takes it back off, as it does a screen (feel/edge-back.ts).
  const { ref: box, back } = useEdgeBack<HTMLDialogElement>(onClose);
  // No column at first: the order of what to work on.
  const [sort, setSort] = useState<{ by: Column; down: boolean } | null>(null);
  const [why, setWhy] = useState<string | null>(null);

  const order = rows
    .map((row, index) => ({
      row,
      key: sort ? KEY[sort.by](row, index) : workOrder(row),
      index,
    }))
    .sort((a, b) => {
      const way = a.key < b.key ? -1 : a.key > b.key ? 1 : a.index - b.index;
      return sort?.down ? -way : way;
    })
    .map(({ row }) => row);
  const none = (
    <span data-none>
      <span aria-hidden="true">{t.none}</span>
      <span data-heard>{t.noneSaid}</span>
    </span>
  );
  const time = (ms: number | null) => (ms === null ? none : format(ms));
  const work = toWorkOn(rows, slow);

  return (
    <dialog
      ref={box}
      data-part="train-results"
      data-level="pulled"
      aria-label={t.title}
      onKeyDown={(event) => {
        // Before the screen's own keys: Escape closes this, and the drill hears nothing.
        event.stopPropagation();
        if (event.key !== "Escape") return;
        event.preventDefault();
        onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <Back data-action="dialog-close" onClick={back}>
        {t.close}
      </Back>
      <div data-part="results-box">
        <header data-part="results-head">
          <h2>
            {work.length === 0
              ? tally.done === tally.of
                ? t.allDone
                : t.results
              : t.workOn(
                  work.map(({ label, mastery }) => (
                    <span
                      key={mastery.caseId}
                      data-part="results-work"
                      data-missed={missed(mastery) || undefined}
                    >
                      {label}{" "}
                      <span data-part="results-work-time">
                        {format(mastery.medianMs ?? 0)}
                      </span>
                    </span>
                  )),
                )}
          </h2>
          <span data-part="results-summary" role="img" aria-label={summary}>
            {tally.done}/{tally.of}
          </span>
        </header>
        <table data-part="results-table">
          <thead>
            <tr>
              {COLUMNS.map((column) => (
                <th
                  key={column}
                  scope="col"
                  data-column={column}
                  aria-sort={
                    sort?.by !== column
                      ? undefined
                      : sort.down !== DESCENDING_FIRST.has(column)
                        ? "descending"
                        : "ascending"
                  }
                >
                  <button
                    type="button"
                    data-action="results-sort"
                    data-column={column}
                    title={t.sortBy(t.columns[column])}
                    onClick={() =>
                      setSort((was) => ({
                        by: column,
                        down: was?.by === column ? !was.down : false,
                      }))
                    }
                  >
                    {t.columns[column]}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {order.map(({ mastery: m, label, alg, picture, angles }) => {
              const open = why === m.caseId;
              const figures: [Column, ReactNode][] = [
                ["alg", <span key="alg">{alg}</span>],
                [
                  "attempts",
                  <span key="attempts">
                    {m.today}
                    <span data-part="results-of"> / {m.all}</span>
                  </span>,
                ],
                ["median", time(m.medianMs)],
                ["best", time(m.bestMs)],
                ["recog", time(m.recogMs)],
                ["clean", m.cleanRate === null ? none : t.percent(m.cleanRate)],
                ["trend", m.trend === null ? none : t.trend[m.trend]],
              ];
              return (
                <Fragment key={m.caseId}>
                  <tr
                    data-case={m.caseId}
                    data-verdict={m.verdict}
                    data-open={open || undefined}
                  >
                    <th scope="row" data-column="case">
                      <button
                        type="button"
                        data-action="results-open"
                        title={t.open(label)}
                        onClick={() => onOpen(m.caseId)}
                      >
                        <span data-part="results-picture" aria-hidden="true">
                          {picture}
                        </span>
                        <span data-part="results-name">{label}</span>
                      </button>
                    </th>
                    {figures.map(([column, value]) => (
                      <td key={column} data-column={column}>
                        {value}
                      </td>
                    ))}
                    <td data-column="verdict">
                      <button
                        type="button"
                        data-action="results-why"
                        aria-expanded={open}
                        title={t.reason(m.reason)}
                        onClick={() => setWhy(open ? null : m.caseId)}
                      >
                        <span data-part="results-verdict">
                          {t.verdict[m.verdict]}
                        </span>
                        <Count m={m} said={t.count(m)} />
                      </button>
                    </td>
                  </tr>
                  {open && (
                    <tr data-part="results-detail">
                      <td colSpan={COLUMNS.length}>
                        <p role="status">{t.reason(m.reason)}</p>
                        {angles && (
                          <section data-part="results-angles">
                            <h3>{t.angles}</h3>
                            {angles}
                          </section>
                        )}
                        {/* Narrower: the figures its columns have no room for. */}
                        <dl>
                          {figures.map(([column, value]) => (
                            <div key={column} data-column={column}>
                              <dt>{t.columns[column]}</dt>
                              <dd>{value}</dd>
                            </div>
                          ))}
                        </dl>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </dialog>
  );
}
