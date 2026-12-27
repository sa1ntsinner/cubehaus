import type { Mastery, Reason, Verdict } from "@cubehaus/algs/trainer";
import type { ReactNode } from "react";

/**
 * The words of the drill's count and of its results table (DESIGN.md section 14a, *Enough
 * for today*), in English and in Russian. A reason is one sentence, with the numbers the
 * verdict was read from.
 */
const ruForm = (n: number, one: string, few: string, many: string) => {
  const tens = n % 100;
  const units = n % 10;
  if (tens >= 11 && tens <= 14) return many;
  if (units === 1) return one;
  return units >= 2 && units <= 4 ? few : many;
};
const times = (ratio: number) => `${ratio.toFixed(2)}×`;
/** Cases named with their times, parted by commas. */
const listed = (cases: readonly ReactNode[]): ReactNode[] =>
  cases.flatMap((one, index) => (index === 0 ? [one] : [", ", one]));

const en = {
  results: "Results",
  angles: "By angle",
  title: "Practice results",
  close: "Practice",
  // The cases done for today out of those drilled: named, so it is not read as a goal.
  pool: (done: number, of: number) => `Cases for today: ${done} of ${of}`,
  // The results' headline (2026-12-15): what to work on, missed first, then slowest,
  // each with its median.
  workOn: (cases: readonly ReactNode[]): ReactNode => [
    "Work on ",
    ...listed(cases),
  ],
  allDone: "Every case is done for today.",
  keep: "Keep practising",
  count: (m: Mastery) =>
    m.done
      ? m.verdict === "mastered"
        ? "Solid"
        : "Done for today"
      : `${m.clean} of ${m.target} clean today`,
  columns: {
    case: "Case",
    alg: "Algorithm",
    attempts: "Today / all",
    median: "Median",
    best: "Best",
    recog: "Recognition",
    clean: "Clean",
    trend: "Trend",
    verdict: "State",
  },
  sortBy: (name: string) => `Sort by ${name.toLowerCase()}`,
  verdict: {
    // Not the words of a case's state (learn/words.ts): a known case has its day too.
    new: "Not tried",
    learning: "To do today",
    today: "Done today",
    mastered: "Solid",
    slipping: "Getting rusty",
  } satisfies Record<Verdict, string>,
  trend: { faster: "faster", steady: "steady", slower: "slower" },
  percent: (rate: number) => `${Math.round(rate * 100)}%`,
  none: "—",
  noneSaid: "no data",
  open: (label: string) => `Open ${label}`,
  why: (label: string) => `Why: ${label}`,
  reason(reason: Reason): string {
    switch (reason.kind) {
      case "new":
        return "Not tried yet.";
      case "count":
        return reason.missed
          ? `${reason.clean} of ${reason.target} clean attempts since today's miss; a miss starts the count again.`
          : `${reason.clean} of ${reason.target} clean attempts today; clean is not missed and not slow for this case.`;
      case "today":
        return `${reason.target} clean attempts today. Solid after ${3} such days at least a week apart: ${reason.days} so far.`;
      case "mastered":
        return reason.due
          ? `Enough on ${reason.days} days over ${reason.span} days with no recent miss; it is due again, so two clean attempts are asked.`
          : `Enough on ${reason.days} days over ${reason.span} days, no miss in the last ten attempts, times holding.`;
      case "missed":
        return `Was solid; ${reason.misses} of the last ten attempts missed.`;
      case "slower":
        return `Was solid; the last five attempts are ${times(reason.ratio)} the time before them.`;
      case "slow-in-set":
        return `Enough days, but its median is ${times(reason.ratio)} the set's.`;
    }
  },
};

const ru: typeof en = {
  angles: "По ракурсам",
  results: "Результаты",
  title: "Результаты тренировки",
  close: "Тренировка",
  pool: (done, of) => `Случаи на сегодня: ${done} из ${of}`,
  workOn: (cases) => ["Подтянуть ", ...listed(cases)],
  allDone: "На сегодня все случаи готовы.",
  keep: "Продолжить",
  count: (m) =>
    m.done
      ? m.verdict === "mastered"
        ? "Освоен"
        : "На сегодня хватит"
      : `Чисто сегодня: ${m.clean} из ${m.target}`,
  columns: {
    case: "Случай",
    alg: "Алгоритм",
    attempts: "Сегодня / всего",
    median: "Медиана",
    best: "Лучшее",
    recog: "Узнавание",
    clean: "Чисто",
    trend: "Динамика",
    verdict: "Состояние",
  },
  sortBy: (name) => `Сортировать: ${name.toLowerCase()}`,
  verdict: {
    new: "Без попыток",
    learning: "Осталось сегодня",
    today: "На сегодня хватит",
    mastered: "Освоен",
    slipping: "Забывается",
  },
  trend: { faster: "быстрее", steady: "ровно", slower: "медленнее" },
  percent: (rate) => `${Math.round(rate * 100)}\u00a0%`,
  none: "—",
  noneSaid: "нет данных",
  open: (label) => `Открыть ${label}`,
  why: (label) => `Почему: ${label}`,
  reason(reason) {
    switch (reason.kind) {
      case "new":
        return "Попыток ещё не было.";
      case "count":
        return reason.missed
          ? `Чистых попыток после сегодняшней ошибки: ${reason.clean} из ${reason.target}; ошибка обнуляет счёт.`
          : `Чистых попыток сегодня: ${reason.clean} из ${reason.target}; чистая — без ошибки и не медленная для этого случая.`;
      case "today":
        return `Сегодня ${reason.target} ${ruForm(reason.target, "чистая попытка", "чистые попытки", "чистых попыток")}. Освоен после трёх таких дней с промежутком не меньше недели: пока ${reason.days}.`;
      case "mastered":
        return reason.due
          ? `Дней с нормой: ${reason.days} за ${reason.span} ${ruForm(reason.span, "день", "дня", "дней")}, недавних ошибок нет; подошёл срок повторения, нужны две чистые попытки.`
          : `Дней с нормой: ${reason.days} за ${reason.span} ${ruForm(reason.span, "день", "дня", "дней")}, в последних десяти попытках нет ошибок, время держится.`;
      case "missed":
        return `Был освоен; ошибок в последних десяти попытках: ${reason.misses}.`;
      case "slower":
        return `Был освоен; последние пять попыток медленнее прежних: ${times(reason.ratio)}.`;
      case "slow-in-set":
        return `Дней хватает, но медиана ${times(reason.ratio)} от медианы набора.`;
    }
  },
};

export type ResultsWords = typeof en;
export const resultsWords = { en, ru };
