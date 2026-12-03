import type { Mastery } from "@cubehaus/algs/trainer";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import type { ResultsWords } from "./drill-results-words";
import "../design/sheet.css";
import "../design/drill-results.css";

export type ResultRow = {
  mastery: Mastery;
  label: string;
  /** The chosen algorithm, as written. */
  alg: string;
  picture: ReactNode;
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
 * The drill's results (DESIGN.md section 14a, *Enough for today*): a line a case with
 * its figures and its verdict, weakest first. A verdict's word opens the sentence it was
 * read from; a case's name opens the case in Learn.
 */
export function DrillResults({
  rows,
  t,
  format,
  onClose,
  onOpen,
}: {
  rows: readonly ResultRow[];
  t: ResultsWords;
  format(ms: number): string;
  onClose(): void;
  onOpen(caseId: string): void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [sort, setSort] = useState<{ by: Column; down: boolean }>({
    by: "verdict",
    down: false,
  });
  const [why, setWhy] = useState<string | null>(null);
  useEffect(() => {
    if (!box.current?.open) box.current?.showModal();
  }, []);

  const order = rows
    .map((row, index) => ({ row, key: KEY[sort.by](row, index), index }))
    .sort((a, b) => {
      const way = a.key < b.key ? -1 : a.key > b.key ? 1 : a.index - b.index;
      return sort.down ? -way : way;
    })
    .map(({ row }) => row);
  const time = (ms: number | null) =>
    ms === null ? (
      <span data-none>
        <span aria-hidden="true">{t.none}</span>
        <span data-heard>{t.noneSaid}</span>
      </span>
    ) : (
      format(ms)
    );

  return (
    <dialog
      ref={box}
      data-part="train-results"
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
      <button type="button" data-action="dialog-close" onClick={onClose}>
        {t.close}
      </button>
      <h2>{t.title}</h2>
      <table data-part="results-table">
        <thead>
          <tr>
            {COLUMNS.map((column) => (
              <th
                key={column}
                scope="col"
                data-column={column}
                aria-sort={
                  sort.by !== column
                    ? undefined
                    : sort.down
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
                      down: was.by === column ? !was.down : false,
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
          {order.map(({ mastery: m, label, alg, picture }) => {
            const open = why === m.caseId;
            const figures: [Column, ReactNode][] = [
              ["alg", <span key="alg">{alg}</span>],
              ["attempts", `${m.today} / ${m.all}`],
              ["median", time(m.medianMs)],
              ["best", time(m.bestMs)],
              ["recog", time(m.recogMs)],
              [
                "clean",
                m.cleanRate === null
                  ? time(null)
                  : `${Math.round(m.cleanRate * 100)}%`,
              ],
              ["trend", m.trend === null ? time(null) : t.trend[m.trend]],
            ];
            return (
              <Fragment key={m.caseId}>
                <tr data-case={m.caseId} data-verdict={m.verdict}>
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
                      {t.verdict[m.verdict]}
                    </button>
                  </td>
                </tr>
                {open && (
                  <tr data-part="results-detail">
                    <td colSpan={COLUMNS.length}>
                      <p role="status">{t.reason(m.reason)}</p>
                      {/* On a phone: the figures its columns have no room for. */}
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
    </dialog>
  );
}
