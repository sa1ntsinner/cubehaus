import { useMemo, useState } from "react";
import { backupFileName, handOff } from "../backup-file";
import { stageLabel } from "./Breakdown";
import { analyze, type Trace } from "./coach";
import { limit, maxBytes, practiceFile, readPractice } from "./practice-file";

export function TurnHistory({
  history,
  load,
  ru,
}: {
  history: Trace[];
  load: (rows: Trace[]) => void;
  ru: boolean;
}) {
  const report = useMemo(() => analyze(history), [history]);
  const [failed, fail] = useState(false);
  const [busy, reading] = useState(false);
  const last = report.last;
  const t = (en: string, translation: string) => (ru ? translation : en);
  const seconds = (n: number) => (n / 1000).toFixed(2) + t(" s", " с");
  const number = (metric: string, n: number) =>
    metric === "moveCount" || metric === "reversals" ? String(n) : seconds(n);
  const names: Record<string, string> = {
    ms: t("Time", "Время"),
    medianMs: t("Turn interval", "Интервал ходов"),
    madMs: t("Variation", "Разброс"),
    pauseMs: t("Time in pauses", "Время пауз"),
    moveCount: t("Turns", "Ходы"),
    reversals: t("Immediate reversals", "Обратные ходы"),
  };
  for (const { metric } of report.trends) {
    if (!metric.startsWith("stage:")) continue;
    names[metric] = stageLabel(metric.slice(6), ru);
  }
  const changes = [...report.strengths, ...report.weaknesses].filter(
    (x) => names[x.metric],
  );
  const pause = last?.pauses.reduce(
    (a, b) => (a.ms > b.ms ? a : b),
    last.pauses[0] ?? { ms: 0, index: 0 },
  );
  return (
    <section data-part="turn-history">
      {history.length === 0 ? (
        <>
          <label data-part="practice-open">
            {busy ? "…" : t("Open practice file", "Открыть тренировку")}
            <input
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={async (e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                if (!file) return;
                reading(true);
                fail(false);
                try {
                  if (file.size > maxBytes) throw new Error();
                  load(await readPractice(await file.text()));
                } catch {
                  fail(true);
                } finally {
                  reading(false);
                }
              }}
            />
          </label>
          {failed && (
            <p role="alert">
              {t(
                "Choose a valid cubehaus practice file. Nothing changed.",
                "Проверьте файл тренировки cubehaus. Ничего не изменилось.",
              )}
            </p>
          )}
        </>
      ) : (
        <>
          <h2>
            {t("Turn rhythm", "Ритм ходов")} · {report.valid}
          </h2>
          {last ? (
            <>
              <p>
                {t("Last solve", "Последняя сборка")} · {seconds(last.ms)} ·{" "}
                {ru ? `Ходы · ${last.moveCount}` : `${last.moveCount} turns`}
                {last.medianMs !== null && (
                  <>
                    {" "}
                    · {t("median gap", "медианный интервал")}{" "}
                    {seconds(last.medianMs)}
                  </>
                )}
              </p>
              {last.batched.length > 0 && (
                <p>
                  {t(
                    "Some turns arrived together. Timing near them is uncertain.",
                    "Часть ходов пришла вместе. Интервалы рядом с ними ненадёжны.",
                  )}
                </p>
              )}
              {pause && pause.ms > 0 && (
                <p>
                  {t("Longest pause", "Самая длинная пауза")}{" "}
                  <b>{seconds(pause.ms)}</b> {t("before turn", "перед ходом")}{" "}
                  {pause.index + 1} ·{" "}
                  <code>{history.at(-1)?.moves[pause.index]}</code>
                  <br />
                  {t(
                    "Practise this transition slowly, then repeat without a pause.",
                    "Отработайте переход медленно, затем повторите без паузы.",
                  )}{" "}
                  <code>
                    {history
                      .at(-1)
                      ?.moves.slice(
                        Math.max(0, pause.index - 2),
                        pause.index + 2,
                      )
                      .join(" ")}
                  </code>
                </p>
              )}
              {last.bursts[0] && (
                <p>
                  {t("Fast stretch", "Быстрый отрезок")} ·{" "}
                  {last.bursts[0].index + 1}–
                  {last.bursts[0].index + last.bursts[0].count} ·{" "}
                  {seconds(last.bursts[0].ms)}
                </p>
              )}
              {last.reversals.length > 0 && (
                <p>
                  {t("Immediate reversals", "Обратные ходы")} ·{" "}
                  {last.reversals.map((i) => i + 1).join(", ")}
                </p>
              )}
              {changes.length > 0 ? (
                <>
                  <h3>{t("Changes in your medians", "Изменения медиан")}</h3>
                  <small>
                    {t(
                      "Previous group → latest group",
                      "Прошлая группа → последняя группа",
                    )}{" "}
                    · {changes[0] ? changes[0].count / 2 : 0} +{" "}
                    {changes[0] ? changes[0].count / 2 : 0}
                  </small>
                  {changes.map((row) => (
                    <p key={row.metric}>
                      {names[row.metric]} · {number(row.metric, row.previous)} →{" "}
                      <b>{number(row.metric, row.recent)}</b>
                    </p>
                  ))}
                </>
              ) : (
                <p>
                  {report.valid < 10
                    ? t(
                        "Compare two groups after ten solves.",
                        "После десяти сборок появится сравнение двух групп.",
                      )
                    : t("No clear change yet.", "Явных изменений пока нет.")}
                </p>
              )}
              {report.sequences.length > 0 && (
                <details>
                  <summary>
                    {t(
                      "Repeated moves · median time",
                      "Повторяющиеся связки · медиана",
                    )}
                  </summary>
                  {report.sequences.slice(0, 5).map((seq) => (
                    <p key={seq.moves}>
                      <code>{seq.moves}</code> · {seconds(seq.medianMs)} · ×
                      {seq.count}
                    </p>
                  ))}
                </details>
              )}
            </>
          ) : (
            <p>
              {t(
                "No reliable timing for this solve.",
                "Для этой сборки нет надёжных данных.",
              )}
            </p>
          )}
          <p>
            {t(
              "Save before leaving. The file holds up to",
              "Сохраните до выхода. В файле до",
            )}{" "}
            {limit}{" "}
            {t(
              "smart cube solves with scrambles and timed moves, before penalties.",
              "сборок со скрамблами и временем ходов без штрафов.",
            )}
          </p>
          <button
            type="button"
            onClick={async () => {
              fail(false);
              try {
                await handOff(
                  backupFileName(new Date(), "practice"),
                  practiceFile(history),
                );
              } catch {
                fail(true);
              }
            }}
          >
            {t("Save practice", "Сохранить тренировку")}
          </button>
          {failed && (
            <p role="alert">
              {t(
                "Could not save practice.",
                "Не удалось сохранить тренировку.",
              )}
            </p>
          )}
        </>
      )}
    </section>
  );
}
