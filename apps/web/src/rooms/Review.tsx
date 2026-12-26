import { analyze, type Trace } from "@cubehaus/coach/rhythm";
import { type ReactNode, useId, useMemo, useState } from "react";
import { Chevron } from "../screens/Chevron";
import { Segmented } from "../screens/Segmented";
import { stageLabel } from "./Breakdown";

export const REVIEW = ["steps", "rhythm", "session"] as const;
export type ReviewTab = (typeof REVIEW)[number];

/** One fact: its name, what it is about, its figure; `more` opens under it. */
type Row = {
  key: string;
  name: ReactNode;
  about?: ReactNode;
  figure?: ReactNode;
  more?: ReactNode;
};

/** `5 ходов`: the form that goes with the number. */
export function count(
  n: number,
  ru: boolean,
  en: [string, string],
  forms: [string, string, string],
) {
  if (!ru) return `${n} ${en[n === 1 ? 0 : 1]}`;
  const tens = n % 100;
  const ones = n % 10;
  const form =
    ones === 1 && tens !== 11
      ? 0
      : ones >= 2 && ones <= 4 && (tens < 12 || tens > 14)
        ? 1
        : 2;
  return `${n} ${forms[form]}`;
}
export const turns = (n: number, ru: boolean) =>
  count(n, ru, ["turn", "turns"], ["ход", "хода", "ходов"]);

/**
 * What the cube says of a solve, on one plate: its steps, its rhythm, and the session so
 * far. Every view is the same list, one fact to a row on the same three edges; what lies
 * behind a row opens under it, one at a time.
 */
export function Review({
  ru,
  history,
  tab,
  onTab,
  kept,
}: {
  ru: boolean;
  history: readonly Trace[];
  tab: ReviewTab;
  onTab: (tab: ReviewTab) => void;
  kept: Kept;
}) {
  const t = (en: string, translation: string) => (ru ? translation : en);
  const trace = history.at(-1);
  // The solve speaks for itself; the whole session is gone through where it is asked for.
  const own = useMemo(() => analyze(trace ? [trace] : []), [trace]);
  const last = own.last;
  const seconds = (ms: number) => (ms / 1000).toFixed(2) + t(" s", " с");
  const mono = (moves: readonly string[] | string) => (
    <code>{typeof moves === "string" ? moves : moves.join(" ")}</code>
  );
  const views: Record<ReviewTab, () => Row[]> = {
    steps: () => {
      if (!trace) return [];
      const stages = last?.stages ?? [];
      return [
        ...(stages.length
          ? stages.map((stage, n) => ({
              key: `${n}`,
              name: stageLabel(stage.label, ru),
              about: turns(stage.moves.length, ru),
              figure: seconds(stage.ms),
              more: mono(stage.moves),
            }))
          : [
              {
                key: "moves",
                name: t("Moves", "Ходы"),
                about: turns(trace.moves.length, ru),
                figure: seconds(trace.ms),
                more: mono(trace.moves),
              },
            ]),
        {
          key: "scramble",
          name: t("Scramble", "Скрамбл"),
          more: mono(trace.scramble),
        },
      ];
    },
    rhythm: () => {
      if (!last || !trace)
        return [
          {
            key: "none",
            name: t("Timing of turns", "Время ходов"),
            figure: t("not reliable", "ненадёжно"),
          },
        ];
      const pause = own.findings
        .map((f) => f.evidence)
        .find((e) => e.kind === "pause");
      const burst = last.bursts.reduce<
        (typeof last.bursts)[number] | undefined
      >(
        (best, each) =>
          best && best.ms / best.count <= each.ms / each.count ? best : each,
        undefined,
      );
      const at = (index: number) =>
        t(`before turn ${index + 1}`, `перед ходом ${index + 1}`);
      const rows: (Row | false | undefined)[] = [
        last.medianMs !== null && {
          key: "gap",
          name: t("Between turns", "Между ходами"),
          about: t("median", "медиана"),
          figure: seconds(last.medianMs),
        },
        pause &&
          pause.ms > 0 && {
            key: "pause",
            name: t("Longest pause", "Самая долгая пауза"),
            about: at(pause.index),
            figure: seconds(pause.ms),
            more: mono(
              trace.moves.slice(Math.max(0, pause.index - 4), pause.index + 4),
            ),
          },
        burst && {
          key: "burst",
          name: t("Fastest stretch", "Самый быстрый отрезок"),
          about: turns(burst.count, ru),
          figure: seconds(burst.ms),
          more: mono(trace.moves.slice(burst.index, burst.index + burst.count)),
        },
        last.reversals.length > 0 && {
          key: "reversals",
          name: t("Turned back", "Ход и обратно"),
          about: t("at once", "сразу"),
          figure: count(
            last.reversals.length,
            ru,
            ["time", "times"],
            ["раз", "раза", "раз"],
          ),
        },
        last.batched.length > 0 && {
          key: "batched",
          name: t("Arrived together", "Пришли вместе"),
          about: t("their timing is uncertain", "их время неточно"),
          figure: turns(last.batched.length, ru),
        },
      ];
      const said = rows.filter((row) => !!row);
      return said.length > 0
        ? said
        : [
            {
              key: "few",
              name: t("Timing of turns", "Время ходов"),
              figure: t("too few turns", "мало ходов"),
            },
          ];
    },
    session: () => {
      const report = analyze(history);
      const names: Record<string, string> = {
        ms: t("Time", "Время"),
        medianMs: t("Between turns", "Между ходами"),
        madMs: t("Spread", "Разброс"),
        pauseMs: t("In pauses", "В паузах"),
        moveCount: t("Turns", "Ходы"),
        reversals: t("Turned back", "Ход и обратно"),
      };
      const named = (metric: string) =>
        metric.startsWith("stage:")
          ? stageLabel(metric.slice(6), ru)
          : names[metric];
      const figure = (metric: string, n: number) =>
        metric === "moveCount" || metric === "reversals"
          ? String(n)
          : seconds(n);
      const changes = [...report.strengths, ...report.weaknesses].filter((x) =>
        named(x.metric),
      );
      const half = changes[0] ? changes[0].count / 2 : 0;
      return [
        {
          key: "solves",
          name: t("Solves", "Сборки"),
          about: changes.length
            ? t(`${half} against ${half}`, `${half} против ${half}`)
            : report.valid < 10
              ? t("compared after 10", "сравнение после 10")
              : t("no clear change yet", "изменений пока не видно"),
          figure: history.length,
        },
        ...changes.map((row) => ({
          key: row.metric,
          name: named(row.metric),
          about: t(
            `was ${figure(row.metric, row.previous)}`,
            `было ${figure(row.metric, row.previous)}`,
          ),
          figure: figure(row.metric, row.recent),
        })),
        ...(report.sequences.length
          ? [
              {
                key: "repeats",
                name: t("Repeated moves", "Частые связки"),
                about: t("median time", "медиана"),
                figure: Math.min(5, report.sequences.length),
                more: report.sequences.slice(0, 5).map((seq) => (
                  <span key={seq.moves} data-part="cube-line">
                    <code>{seq.moves}</code>
                    <span>×{seq.count}</span>
                    <span>{seconds(seq.medianMs)}</span>
                  </span>
                )),
              },
            ]
          : []),
      ];
    },
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: the views are made of these.
  const rows = useMemo(() => views[tab](), [tab, history, own, ru]);
  return (
    <section data-part="cube-review" data-view={tab}>
      <Segmented
        part="cube-review-tabs"
        label={t("Review", "Разбор")}
        size="compact"
        options={REVIEW}
        value={tab}
        onChange={onTab}
        name={(id) =>
          ({
            steps: t("Steps", "Этапы"),
            rhythm: t("Rhythm", "Ритм"),
            session: t("Session", "Сессия"),
          })[id]
        }
      />
      <Rows key={`${tab}:${history.length}`} rows={rows} />
      {tab === "session" && <Keep ru={ru} kept={kept} />}
    </section>
  );
}

function Rows({ rows }: { rows: Row[] }) {
  const id = useId();
  const [open, setOpen] = useState<string>();
  return (
    <ul data-part="cube-rows">
      {rows.map(({ key, name, about, figure, more }) => {
        const face = (
          <>
            <span data-part="cube-row-name">{name}</span>
            <span data-part="cube-row-about">{about}</span>
            <span data-part="cube-row-figure">{figure}</span>
          </>
        );
        const shown = open === key;
        return (
          <li key={key} data-open={shown || undefined}>
            {more ? (
              <button
                type="button"
                data-part="cube-row"
                aria-expanded={shown}
                aria-controls={shown ? `${id}-${key}` : undefined}
                onClick={() => setOpen(shown ? undefined : key)}
              >
                {face}
                <Chevron down />
              </button>
            ) : (
              <p data-part="cube-row">{face}</p>
            )}
            {shown && (
              <p id={`${id}-${key}`} data-part="cube-row-more">
                {more}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Whether the session as it stands is in a file, and the way to put it there. */
export type Kept = { state: "unsaved" | "saved" | "failed"; save: () => void };

/** The session lives as long as the screen: a file is how it is kept. */
function Keep({ ru, kept }: { ru: boolean; kept: Kept }) {
  const said = {
    unsaved: ru ? "Ещё не сохранено" : "Not saved yet",
    saved: ru ? "Сохранено в файл" : "Saved to a file",
    failed: ru ? "Не удалось сохранить" : "Could not save",
  };
  return (
    <div data-part="cube-keep">
      <p role="status">{said[kept.state]}</p>
      <button
        type="button"
        data-look="plate"
        data-size="compact"
        onClick={kept.save}
      >
        {ru ? "Сохранить тренировку" : "Save practice"}
      </button>
    </div>
  );
}

/** Under the time: the turns, and their rate where the clock can be trusted with one. */
export function Facts({
  ru,
  trace,
}: {
  ru: boolean;
  trace: Trace | undefined;
}) {
  const rate = useMemo(
    () => (trace ? (analyze([trace]).last?.tps ?? null) : null),
    [trace],
  );
  if (!trace) return null;
  return (
    <p data-part="cube-facts">
      <span>{turns(trace.moves.length, ru)}</span>
      {rate !== null && (
        <span>
          {rate.toFixed(1)} {ru ? "в секунду" : "a second"}
        </span>
      )}
    </p>
  );
}
