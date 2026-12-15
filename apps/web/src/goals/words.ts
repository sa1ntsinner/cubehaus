import type { GoalKind } from "./model";

/** The words of Today (DESIGN.md section 14d), English and Russian. */
const en = {
  title: "Today",
  history: "History",
  back: "Timer",
  edit: "Edit",
  done: "Done",
  rest: "Rest day",
  restTip: "Take today off: it does not break the days in a row",
  kinds: {
    solves: "Solves",
    cross: "Cross",
    "cross-pair": "Cross + pair",
    xcross: "X-cross",
    pair: "First pair",
    slow: "Slow turning",
    "look-pll": "PLL recognition",
    "look-oll": "OLL recognition",
    drill: "Drill",
    cases: "New cases",
    minutes: "Practice time",
    inspection: "Inspection",
    "cross-plan": "Cross plan within +1",
    competition: "Competition",
  } satisfies Record<GoalKind, string>,
  /** What a count is of, said after it to a screen reader and in tips. */
  units: {
    solves: "solves",
    cross: "crosses made",
    "cross-pair": "made with the pair",
    xcross: "right",
    pair: "right",
    slow: "runs",
    "look-pll": "right",
    "look-oll": "right",
    drill: "not missed",
    cases: "cases",
    minutes: "min",
    inspection: "s, the median",
    "cross-plan": "of plans within the shortest + 1",
    competition: "rounds",
  } satisfies Record<GoalKind, string>,
  drillOf: (set: string) => `${set} drill`,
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
    ceiling: (n: number) => `${n} solves today, your limit`,
    night: "Past midnight solves get slower",
    ao12: (limit: string) => `Two ao12 in a row over ${limit}`,
    trainers: "Trainers",
    close: "Close",
  },
  otherDrill: "Other drill",
  anyPuzzle: "Any puzzle",
  puzzle: "Puzzle",
  set: "Set",
  minutes: (n: number) => `${n} min`,
  of: (done: number, all: number) => `${done} of ${all}`,
  summary: (done: number, all: number) => `${done} of ${all} done`,
  allDone: "All done",
  allDoneActive: (minutes: number) =>
    minutes >= 60
      ? `All done · ${Math.floor(minutes / 60)} h ${minutes % 60} min of practice`
      : `All done · ${minutes} min of practice`,
  restToday: "A rest day. Nothing is asked of today.",
  nothingToday: "Nothing is planned for today.",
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
  inMinutesTip:
    "Count the minutes spent on this screen, from the activity record",
  /** What the plate names, where it is not the goal's own name. */
  goOnKinds: {} as Partial<Record<GoalKind, string>>,
  goOnDrill: (set: string) => `${set} drill`,
  /** The goals reached, folded into one line. */
  doneFold: (n: number) => `${n} done`,
  chooseExercise: "Choose an exercise",
  /** The way back to Today from the work a goal opened, with the goal's count. */
  goalBack: (name: string, done: number, target: number) =>
    `${name}: ${done} of ${target}. Back to Today`,
  recordOff: "Activity is not recorded",
  recordOffTip: "Settings › Data › Record activity",
  // Adding and editing.
  add: "Add",
  addTitle: "Add a goal",
  howMany: "How many",
  inPlan: "Already in the plan",
  starters: "Ready plans",
  target: "Target",
  less: "Less",
  more: "More",
  move: "Move",
  moveTip: "Drag, or ↑ ↓",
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
  weak: "Weak spots",
  needsAlgorithms: "Turns Algorithms on in Settings",
  // History.
  days12: "Days",
  inARow: "in a row",
  longest: "longest",
  kept: "kept",
  week: "This week",
  dayKept: "all done",
  dayRest: "rest day",
  dayPart: (done: number, all: number) => `${done} of ${all} done`,
  dayNone: "nothing done",
  historyLabel: (kept: number, part: number, rest: number) =>
    `Last weeks: ${kept} days all done, ${part} partly, ${rest} rest days.`,
  starterNames: {
    fundamentals: "Fundamentals",
    lastLayer: "Last layer",
    full: "Full day",
    targeted: "Targeted day",
  },
};

export type TodayWords = typeof en;

const ru: TodayWords = {
  title: "Сегодня",
  history: "История",
  back: "Таймер",
  edit: "Изменить",
  done: "Готово",
  rest: "День отдыха",
  restTip: "Отдохнуть сегодня: дни подряд не прервутся",
  kinds: {
    solves: "Сборки",
    cross: "Крест",
    "cross-pair": "Крест + пара",
    xcross: "X-кросс",
    pair: "Первая пара",
    slow: "Слоутёрнинг",
    "look-pll": "Узнавание PLL",
    "look-oll": "Узнавание OLL",
    drill: "Отработка",
    cases: "Новые случаи",
    minutes: "Время тренировки",
    inspection: "Инспекция",
    "cross-plan": "План креста до +1",
    competition: "Соревнование",
  },
  units: {
    solves: "сборок",
    cross: "крестов собрано",
    "cross-pair": "собрано с парой",
    xcross: "верно",
    pair: "верно",
    slow: "прогонов",
    "look-pll": "верно",
    "look-oll": "верно",
    drill: "без промаха",
    cases: "случаев",
    minutes: "мин",
    inspection: "с, медиана",
    "cross-plan": "планов не длиннее кратчайшего + 1",
    competition: "раундов",
  },
  drillOf: (set: string) => `Отработка ${set}`,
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
    ceiling: (n: number) => `${n} ${solvesWord(n)} за день, ваш предел`,
    night: "После полуночи сборки медленнее",
    ao12: (limit: string) => `Два ao12 подряд хуже ${limit}`,
    trainers: "Тренажёры",
    close: "Закрыть",
  },
  otherDrill: "Другая отработка",
  anyPuzzle: "Любая головоломка",
  puzzle: "Головоломка",
  set: "Набор",
  minutes: (n: number) => `${n} мин`,
  of: (done: number, all: number) => `${done} из ${all}`,
  summary: (done: number, all: number) => `Готово ${done} из ${all}`,
  allDone: "Всё готово",
  allDoneActive: (minutes: number) =>
    minutes >= 60
      ? `Всё готово · ${Math.floor(minutes / 60)} ч ${minutes % 60} мин тренировки`
      : `Всё готово · ${minutes} мин тренировки`,
  restToday: "День отдыха. Сегодня ничего не нужно.",
  nothingToday: "На сегодня ничего не запланировано.",
  start: "Начать",
  startTip: (name: string) => `${name} · Enter`,
  left: (goal: GoalKind, n: number) => {
    const [one, few, many, gender] = ruLeft[goal];
    if (few === "") return `Осталось ${n} ${one}`;
    const form = ruForm(n, one, few, many);
    const verb =
      form === one ? (gender === "f" ? "Осталась" : "Остался") : "Осталось";
    return `${verb} ${n} ${form}`;
  },
  goOn: (what: string) => `Продолжить ${what}`,
  timeOf: (name: string) => `${name}: время`,
  solvingTime: (puzzle: string | null) =>
    puzzle ? `Время сборок ${puzzle}` : "Время сборок",
  inMinutes: "В минутах",
  inMinutesTip: "Считать минуты на этом экране по записи активности",
  goOnKinds: {
    cross: "крест",
    "cross-pair": "крест + пару",
    xcross: "X-кросс",
    pair: "первую пару",
    slow: "слоутёрнинг",
    "look-pll": "узнавание PLL",
    "look-oll": "узнавание OLL",
    cases: "новые случаи",
    "cross-plan": "крест",
    competition: "соревнование",
  },
  goOnDrill: (set: string) => `отработку ${set}`,
  doneFold: (n: number) =>
    `${n} ${n % 10 === 1 && n % 100 !== 11 ? "выполнена" : "выполнено"}`,
  chooseExercise: "Выбрать упражнение",
  goalBack: (name: string, done: number, target: number) =>
    `${name}: ${done} из ${target}. Назад к «Сегодня»`,
  recordOff: "Активность не записывается",
  recordOffTip: "Настройки › Данные › Записывать активность",
  add: "Добавить",
  addTitle: "Новая задача",
  howMany: "Сколько",
  inPlan: "Уже в плане",
  starters: "Готовые планы",
  target: "Цель",
  less: "Меньше",
  more: "Больше",
  move: "Переставить",
  moveTip: "Перетащите или ↑ ↓",
  remove: "Убрать",
  removed: (name: string) => `«${name}» убрано`,
  added: (n: number) =>
    n % 10 === 1 && n % 100 !== 11
      ? `Добавлена ${n} задача`
      : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
        ? `Добавлено ${n} задачи`
        : `Добавлено ${n} задач`,
  undo: "Вернуть",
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
  weak: "Слабые места",
  needsAlgorithms: "Включит «Алгоритмы» в настройках",
  days12: "Дни",
  inARow: "подряд",
  longest: "лучшая серия",
  kept: "выполнено",
  week: "Эта неделя",
  dayKept: "всё готово",
  dayRest: "день отдыха",
  dayPart: (done: number, all: number) => `готово ${done} из ${all}`,
  dayNone: "ничего не сделано",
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

function ruForm(n: number, one: string, few: string, many: string): string {
  const ten = n % 10;
  const hundred = n % 100;
  if (ten === 1 && hundred !== 11) return one;
  if (ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)) return few;
  return many;
}

/** `сборка`, `сборки`, `сборок` for a count. */
function solvesWord(n: number): string {
  const ten = n % 10;
  const hundred = n % 100;
  if (ten === 1 && hundred !== 11) return "сборка";
  if (ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)) return "сборки";
  return "сборок";
}

export const todayWords = { en, ru } as const;
