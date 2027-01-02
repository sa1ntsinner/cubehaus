import { plural } from "../text";
import type { GoalKind } from "./model";

/** The words of Today (DESIGN.md section 14d), English and Russian. */
const en = {
  title: "Today",
  back: "Timer",
  edit: "Edit",
  done: "Done",
  rest: "Rest day",
  restTip: "A rest day keeps your streak",
  kinds: {
    solves: "Solves",
    cross: "Cross",
    "cross-pair": "Cross + pair",
    xcross: "X-cross",
    pair: "First pair",
    slow: "Metronome",
    "look-pll": "PLL recognition",
    "look-oll": "OLL recognition",
    drill: "Case practice",
    cases: "New cases",
    minutes: "Practice time",
    inspection: "Inspection",
    "cross-plan": "Cross plan within +1",
    competition: "Compete",
  } satisfies Record<GoalKind, string>,
  /** What a count is of, said after it to a screen reader and in tips. */
  units: {
    cross: (n: number): string => (n === 1 ? "cross made" : "crosses made"),
    "cross-pair": "made with the pair",
    xcross: "right",
    pair: "right",
    "look-pll": "right",
    "look-oll": "right",
    drill: "not missed",
    minutes: "min",
    inspection: "s, the median",
    "cross-plan": "of plans within the shortest + 1",
    solves: (n: number) => enLeft.solves[n === 1 ? 0 : 1],
    slow: (n: number) => enLeft.slow[n === 1 ? 0 : 1],
    competition: (n: number) => enLeft.competition[n === 1 ? 0 : 1],
    cases: (n: number) => enLeft.cases[n === 1 ? 0 : 1],
  } satisfies Record<GoalKind, string | ((n: number) => string)>,
  drillOf: (set: string) => `${set} practice`,
  solvesOf: (puzzle: string) => `${puzzle} solves`,
  /** A ceiling's name. */
  atMost: (puzzle: string | null) =>
    puzzle ? `${puzzle} solves, at most` : "Solves, at most",
  /** The share of the day's solves that kept the inspection goal, said after the median. */
  keptShare: (percent: number) => `${percent} %`,
  inspectionTip: (median: string, percent: number, target: number) =>
    `Median ${median} s · ${percent} % of solves inspected ${target} s or more`,
  inspectionOff: "Inspection is off",
  inspectionOffTip: "Settings › Timer › Inspection",
  // A ceiling's rules in the plan.
  night: "Not after midnight",
  nightTip: "Advice for solves from 00:00 to 05:00",
  ao12Rule: "Two ao12 over",
  ao12Tip: "Advice when two ao12 in a row are over this",
  seconds: "s",
  // The timer's advice.
  advice: {
    ceiling: (n: number) => `${n} ${en.units.solves(n)} today, your limit`,
    night: "Past midnight solves get slower",
    ao12: (limit: string) => `Two ao12 in a row over ${limit}`,
    trainers: "Practice",
    close: "Close",
  },
  otherDrill: "Another set",
  anyPuzzle: "Any event",
  puzzle: "Event",
  set: "Set",
  minutes: (n: number) => `${n} min`,
  of: (done: number, all: number) => `${done} of ${all}`,
  summary: (done: number, all: number) => `${done} of ${all} done`,
  allDone: "Plan complete",
  allDoneActive: (minutes: number) =>
    minutes >= 60
      ? `All done · ${Math.floor(minutes / 60)} h ${minutes % 60} min of practice`
      : `All done · ${minutes} min of practice`,
  restToday: "Rest day",
  nothingToday: "No goals today",
  start: "Start",
  startTip: (name: string) => `${name} · Enter`,
  // The goal that leads the day: what is left of it, and the plate that goes on with it.
  left: (goal: GoalKind, n: number) => {
    const [one, many] = enLeft[goal];
    return many === ""
      ? `${n} ${one} left`
      : `${n} ${n === 1 ? one : many} left`;
  },
  goOn: (what: string) => `Continue ${what}`,
  /** A goal in its work's minutes (2026-12-15): `Slow turning time`, `3×3 solving time`. */
  timeOf: (name: string) => `${name} time`,
  solvingTime: (puzzle: string | null) =>
    puzzle ? `${puzzle} solving time` : "Solving time",
  inMinutes: "In minutes",
  /** What the plate names, where it is not the goal's own name. */
  goOnKinds: {} as Partial<Record<GoalKind, string>>,
  goOnDrill: (set: string) => `${set} practice`,
  /** The goals reached, folded into one line. */
  chooseExercise: "Choose an exercise",
  /** The way back to Today from the work a goal opened, with the goal's count. */
  goalBack: (name: string, done: number, target: number) =>
    `${name}: ${done} of ${target}. Back to Today`,
  recordOff: "Practice is not recorded",
  recordOffTip: "Settings › Data › Record practice",
  // Adding and editing.
  add: "Add",
  addTitle: "Add a goal",
  howMany: "How many",
  inPlan: "Already in the plan",
  starters: "Ready plans",
  target: "Target",
  less: "Less",
  more: "More",
  move: "Reorder",
  moveTip: "Drag or use ↑ ↓",
  remove: "Remove",
  removed: (name: string) => `${name} removed`,
  added: (n: number) => (n === 1 ? "1 goal added" : `${n} goals added`),
  undo: "Undo",
  pause: "Pause",
  paused: "Paused",
  days: "Days",
  everyDay: "Every day",
  weekdays: "Weekdays",
  weekends: "Weekends",
  dayLetters: ["M", "T", "W", "T", "F", "S", "S"],
  dayNames: [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ],
  dayShort: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  notToday: "Not today",
  // History.
  days12: "Days",
  inARow: (_n: number) => "plan streak",
  longest: "longest",
  kept: "kept",
  week: "This week",
  dayKept: "plan complete",
  dayRest: "rest day",
  dayPart: (done: number, all: number) => `${done} of ${all} done`,
  dayNone: "no goals done",
  historyLabel: (kept: number, part: number, rest: number) =>
    `Last weeks: ${kept} ${kept === 1 ? "day" : "days"} all done, ${part} partly, ${rest} rest ${rest === 1 ? "day" : "days"}.`,
  starterNames: {
    fundamentals: "Fundamentals",
    lastLayer: "Last layer",
    full: "Full day",
    targeted: "Targeted day",
  },
};

export type TodayWords = typeof en;

/** A set after "practice of": only parity is a Russian noun and takes its case. */
const ofSet = (set: string) => set.replace(/^Паритет/, "паритета");

const ru: TodayWords = {
  title: "Сегодня",
  back: "Таймер",
  edit: "Изменить",
  done: "Готово",
  rest: "День отдыха",
  restTip: "День отдыха сохранит серию",
  kinds: {
    solves: "Сборки",
    cross: "Крест",
    "cross-pair": "Крест + пара",
    xcross: "X-кросс",
    pair: "Первая пара",
    slow: "Метроном",
    "look-pll": "Узнавание PLL",
    "look-oll": "Узнавание OLL",
    drill: "Тренировка случаев",
    cases: "Новые случаи",
    minutes: "Время тренировки",
    inspection: "Инспекция",
    "cross-plan": "План креста до +1",
    competition: "Турнир",
  },
  units: {
    cross: (n: number) =>
      plural(n, "крест собран", "креста собрано", "крестов собрано"),
    "cross-pair": "собрано с парой",
    xcross: "верно",
    pair: "верно",
    "look-pll": "верно",
    "look-oll": "верно",
    drill: "без ошибки",
    minutes: "мин",
    inspection: "с, медиана",
    "cross-plan": "планов не длиннее кратчайшего + 1",
    solves: (n: number) => ruCount("solves", n),
    slow: (n: number) => ruCount("slow", n),
    competition: (n: number) => ruCount("competition", n),
    cases: (n: number) => ruCount("cases", n),
  } satisfies Record<GoalKind, string | ((n: number) => string)>,
  drillOf: (set: string) => `Тренировка ${ofSet(set)}`,
  solvesOf: (puzzle: string) => `Сборки ${puzzle}`,
  atMost: (puzzle: string | null) =>
    puzzle ? `Сборки ${puzzle}, не больше` : "Сборки, не больше",
  keptShare: (percent: number) => `${percent} %`,
  inspectionTip: (median: string, percent: number, target: number) =>
    `Медиана ${median} с · ${percent} % сборок с инспекцией от ${target} с`,
  inspectionOff: "Инспекция выключена",
  inspectionOffTip: "Настройки › Таймер › Инспекция",
  night: "Не после полуночи",
  nightTip: "Совет для сборок с 00:00 до 05:00",
  ao12Rule: "Два ao12 хуже",
  ao12Tip: "Совет, когда два ao12 подряд хуже этого",
  seconds: "с",
  advice: {
    ceiling: (n: number) => `${n} ${ru.units.solves(n)} за день, ваш предел`,
    night: "После полуночи сборки медленнее",
    ao12: (limit: string) => `Два ao12 подряд хуже ${limit}`,
    trainers: "Тренировка",
    close: "Закрыть",
  },
  otherDrill: "Другой набор",
  anyPuzzle: "Любая дисциплина",
  puzzle: "Дисциплина",
  set: "Набор",
  minutes: (n: number) => `${n} мин`,
  of: (done: number, all: number) => `${done} из ${all}`,
  summary: (done: number, all: number) => `Готово ${done} из ${all}`,
  allDone: "План выполнен",
  allDoneActive: (minutes: number) =>
    minutes >= 60
      ? `Всё готово · ${Math.floor(minutes / 60)} ч ${minutes % 60} мин тренировки`
      : `Всё готово · ${minutes} мин тренировки`,
  restToday: "Сегодня день отдыха",
  nothingToday: "На сегодня нет задач",
  start: "Начать",
  startTip: (name: string) => `${name} · Enter`,
  left: (goal: GoalKind, n: number) => {
    const [one, few, many, gender] = ruLeft[goal];
    if (few === "") return `Осталось ${n} ${one}`;
    const form = plural(n, one, few, many);
    const verb =
      form === one ? (gender === "f" ? "Осталась" : "Остался") : "Осталось";
    return `${verb} ${n} ${form}`;
  },
  goOn: (what: string) => `Продолжить ${what}`,
  timeOf: (name: string) => `${name}: время`,
  solvingTime: (puzzle: string | null) =>
    puzzle ? `Время сборок ${puzzle}` : "Время сборок",
  inMinutes: "В минутах",
  goOnKinds: {
    cross: "крест",
    "cross-pair": "крест + пару",
    xcross: "X-кросс",
    pair: "первую пару",
    slow: "метроном",
    "look-pll": "узнавание PLL",
    "look-oll": "узнавание OLL",
    cases: "новые случаи",
    "cross-plan": "крест",
    competition: "соревнование",
  },
  goOnDrill: (set: string) => `тренировку ${ofSet(set)}`,
  chooseExercise: "Выбрать упражнение",
  goalBack: (name: string, done: number, target: number) =>
    `${name}: ${done} из ${target}. Назад к «Сегодня»`,
  recordOff: "Занятия не записываются",
  recordOffTip: "Настройки › Данные › Записывать занятия",
  add: "Добавить",
  addTitle: "Новая задача",
  howMany: "Сколько",
  inPlan: "Уже в плане",
  starters: "Готовые планы",
  target: "Цель",
  less: "Меньше",
  more: "Больше",
  move: "Изменить порядок",
  moveTip: "Перетащите или нажмите ↑ ↓",
  remove: "Убрать",
  removed: (name: string) => `Убрано: ${name}`,
  added: (n: number) =>
    n % 10 === 1 && n % 100 !== 11
      ? `Добавлена ${n} задача`
      : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
        ? `Добавлены ${n} задачи`
        : `Добавлено ${n} задач`,
  undo: "Отменить",
  pause: "Пауза",
  paused: "На паузе",
  days: "Дни",
  everyDay: "Каждый день",
  weekdays: "По будням",
  weekends: "По выходным",
  dayLetters: ["П", "В", "С", "Ч", "П", "С", "В"],
  dayNames: [
    "Понедельник",
    "Вторник",
    "Среда",
    "Четверг",
    "Пятница",
    "Суббота",
    "Воскресенье",
  ],
  dayShort: ["пн", "вт", "ср", "чт", "пт", "сб", "вс"],
  notToday: "Не сегодня",
  days12: "Дни",
  inARow: (n) => `${plural(n, "день", "дня", "дней")} подряд`,
  longest: "лучшая серия",
  kept: "выполнено",
  week: "Эта неделя",
  dayKept: "план выполнен",
  dayRest: "день отдыха",
  dayPart: (done: number, all: number) => `готово ${done} из ${all}`,
  dayNone: "нет выполненных задач",
  historyLabel: (kept: number, part: number, rest: number) =>
    `Последние недели: всё готово ${kept} дн., частично ${part}, отдых ${rest}.`,
  starterNames: {
    fundamentals: "Основа",
    lastLayer: "Последний слой",
    full: "Полный день",
    targeted: "Прицельный день",
  },
};

/** What is left of a goal, by kind: the word for one and for more (empty: one word). */
const enLeft: Record<GoalKind, [string, string]> = {
  solves: ["solve", "solves"],
  cross: ["cross", "crosses"],
  "cross-pair": ["attempt", "attempts"],
  xcross: ["attempt", "attempts"],
  pair: ["attempt", "attempts"],
  slow: ["run", "runs"],
  "look-pll": ["answer", "answers"],
  "look-oll": ["answer", "answers"],
  drill: ["attempt", "attempts"],
  cases: ["case", "cases"],
  minutes: ["min", ""],
  inspection: ["s", ""],
  "cross-plan": ["%", ""],
  competition: ["round", "rounds"],
};

/** The same in Russian: one, few, many, and the gender the verb takes for one. */
const ruLeft: Record<GoalKind, [string, string, string, "m" | "f"]> = {
  solves: ["сборка", "сборки", "сборок", "f"],
  cross: ["крест", "креста", "крестов", "m"],
  "cross-pair": ["попытка", "попытки", "попыток", "f"],
  xcross: ["попытка", "попытки", "попыток", "f"],
  pair: ["попытка", "попытки", "попыток", "f"],
  slow: ["прогон", "прогона", "прогонов", "m"],
  "look-pll": ["ответ", "ответа", "ответов", "m"],
  "look-oll": ["ответ", "ответа", "ответов", "m"],
  drill: ["попытка", "попытки", "попыток", "f"],
  cases: ["случай", "случая", "случаев", "m"],
  minutes: ["мин", "", "", "f"],
  inspection: ["с", "", "", "f"],
  "cross-plan": ["%", "", "", "m"],
  competition: ["раунд", "раунда", "раундов", "m"],
};

function ruCount(kind: GoalKind, n: number) {
  const [one, few, many] = ruLeft[kind];
  return plural(n, one, few, many);
}

export const todayWords = { en, ru } as const;
