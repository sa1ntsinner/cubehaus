import type { Coach, CoachInsight } from "@cubehaus/coach/history";
import { plural } from "./text";

/**
 * The analyser's findings in words (coach.ts), English and Russian, twice: one figure and
 * a short clause, as Progress lists them, and one sentence with the numbers it rests on
 * inside it, which a screen reader hears and a tip shows. No advice and no praise.
 */

/** A run of plain words, or a figure set in the page's weight for figures. */
export type CoachPiece = string | { b: string; tone?: "faster" | "slower" };
export type CoachFormat = {
  /** A time or a difference of times, at the precision on show, unsigned. */
  time: (ms: number) => string;
  /** A whole number, grouped as the language groups it. */
  count: (n: number) => string;
};

/** A finding as a line of a table: its figure, and what the figure is of. */
export type CoachShort = {
  figure: string;
  tone?: "faster" | "slower";
  clause: string;
};

export type CoachWords = {
  title: string;
  few: (
    least: { solves: number; sittings: number },
    solves: number,
    sittings: number,
  ) => string;
  nothing: string;
  short: (found: CoachInsight, format: CoachFormat) => CoachShort;
  insight: (found: CoachInsight, format: CoachFormat) => CoachPiece[];
};

const b = (text: string, tone?: "faster" | "slower"): CoachPiece =>
  tone ? { b: text, tone } : { b: text };

/** Pieces from a template: figures stay figures, the words between them are joined. */
function say(
  strings: TemplateStringsArray,
  ...values: (CoachPiece | number)[]
) {
  const out: CoachPiece[] = [];
  const push = (piece: CoachPiece) => {
    const last = out.at(-1);
    if (typeof piece === "string" && typeof last === "string")
      out[out.length - 1] = last + piece;
    else if (piece !== "") out.push(piece);
  };
  strings.forEach((text, index) => {
    push(text);
    const value = values[index];
    if (value !== undefined)
      push(typeof value === "number" ? `${value}` : value);
  });
  return out;
}

const percent = (share: number, digits = 1) =>
  `${(share * 100).toFixed(digits)}%`;
const clock = (hour: number) => `${hour}:00`;
/** A round time said short: 13 for 13.00, 9.5 for 9.50, 1:05 for 1:05.00. */
const round = (text: string) =>
  text.replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
const tone = (delta: number): "faster" | "slower" =>
  delta < 0 ? "faster" : "slower";

/** A difference of times with its sign and what it is of. */
const change = (
  delta: number,
  time: CoachFormat["time"],
  clause: string,
): CoachShort => ({
  figure: `${delta < 0 ? "−" : "+"}${time(Math.abs(delta))}`,
  tone: tone(delta),
  clause,
});

const enDays = [
  "Mondays",
  "Tuesdays",
  "Wednesdays",
  "Thursdays",
  "Fridays",
  "Saturdays",
  "Sundays",
];
const enBlocks = ["Mornings", "Afternoons", "Evenings", "Nights"];
const many = (n: number, one: string, more: string) => (n === 1 ? one : more);

const en: CoachWords = {
  title: "Patterns",
  few: (least, solves, sittings) =>
    solves < least.solves
      ? `Patterns need ${least.solves} solves without a DNF. This period has ${solves}.`
      : `Patterns need ${least.sittings} sittings of 5 solves or more. This period has ${sittings}.`,
  nothing: "No pattern stands out from the noise in these solves.",
  short(found, { time }) {
    switch (found.kind) {
      case "hours":
        return change(
          found.deltaMs,
          time,
          `${enBlocks[found.block]?.toLowerCase() ?? ""}, ${clock(found.from)}–${clock(found.to)}`,
        );
      case "weekday":
        return change(
          found.deltaMs,
          time,
          found.day === 7 ? "at weekends" : `on ${enDays[found.day] ?? ""}`,
        );
      case "warm":
        return change(found.firstMs, time, "first solve of a sitting");
      case "fatigue":
        return change(
          found.deltaMs,
          time,
          `after ${found.after} solves in a sitting`,
        );
      case "gap":
        return change(
          found.deltaMs,
          time,
          found.gap === "long" ? "after a week away" : "after 2–3 days off",
        );
      case "streak":
        return change(found.deltaMs, time, "from the fifth day in a row");
      case "after":
        return change(
          found.deltaMs,
          time,
          found.what === "dnf"
            ? "after a DNF"
            : found.what === "plus2"
              ? "after a +2"
              : found.what === "pb"
                ? "after a best single"
                : "after a bad solve",
        );
      case "steady":
        return {
          figure: percent(found.toShare),
          tone: found.toShare < found.fromShare ? "faster" : "slower",
          clause: `spread, was ${percent(found.fromShare)}`,
        };
      case "pace":
      case "slower":
        return change(
          found.perWeekMs,
          time,
          `a week, over ${found.weeks} weeks`,
        );
      case "plateau":
        return {
          figure: time(found.atMs),
          clause: `median, held for ${found.weeks} weeks`,
        };
      case "outliers":
        return change(
          found.costMs,
          time,
          `on your mean from solves over ${time(found.overMs)}`,
        );
      case "rate":
        return {
          figure: percent(found.to),
          tone: found.to > found.from ? "slower" : "faster",
          clause: `${found.what === "dnf" ? "DNF" : "+2"}, was ${percent(found.from)}`,
        };
      case "inspection":
        return change(found.deltaMs, time, "with a longer inspection");
      case "cross":
        return change(found.perMoveMs, time, "for each extra cross move");
      case "splits":
        return {
          figure: time(found.nowMs),
          clause: `${found.part}, was ${time(found.thenMs)}`,
        };
    }
  },
  insight(found, { time, count }) {
    switch (found.kind) {
      case "hours": {
        const faster = found.deltaMs < 0;
        return say`${enBlocks[found.block] ?? ""} (${clock(found.from)}–${clock(found.to)}) are your ${faster ? "fastest" : "slowest"} hours: ${b(`${time(Math.abs(found.deltaMs))} ${faster ? "faster" : "slower"}`, tone(found.deltaMs))} than the rest of the day, ${time(found.inMs)} against ${time(found.restMs)}, over ${found.sittings} and ${found.rest} sittings.`;
      }
      case "weekday": {
        const faster = found.deltaMs < 0;
        const delta = b(
          `${time(Math.abs(found.deltaMs))} ${faster ? "faster" : "slower"}`,
          tone(found.deltaMs),
        );
        const rest = `${time(found.inMs)} against ${time(found.restMs)}, over ${found.days} and ${found.rest} days.`;
        return found.day === 7
          ? say`Weekends are ${delta} than weekdays: ${rest}`
          : say`${enDays[found.day] ?? ""} are your ${faster ? "fastest" : "slowest"} day: ${delta} than other days, ${rest}`;
      }
      case "warm":
        return found.solves <= 1
          ? say`Your first solve of a sitting is ${b(`${time(found.firstMs)} slower`, "slower")} than the sitting's median, and the second is already at pace, over ${found.sittings} sittings.`
          : say`You reach your pace after about ${b(`${found.solves} solves`)}: the first is ${b(`${time(found.firstMs)} slower`, "slower")} than the sitting's median and the first ${found.solves} average ${time(found.meanMs)} slower, over ${found.sittings} sittings.`;
      case "fatigue":
        return say`After about ${b(`${found.after} solves`)} in one sitting (around ${found.minutes} ${many(found.minutes, "minute", "minutes")}) you slow down by ${b(time(found.deltaMs), "slower")}, over ${found.sittings} long sittings.`;
      case "gap": {
        const delta = b(
          `${time(Math.abs(found.deltaMs))} ${found.deltaMs < 0 ? "faster" : "slower"}`,
          tone(found.deltaMs),
        );
        return found.gap === "long"
          ? say`After a week or more away, the first day back is ${delta} than a day that follows practice, over ${found.days} returns and ${found.rest} such days.`
          : say`After two or three days off you are ${delta} than on a day that follows practice, over ${found.days} and ${found.rest} days.`;
      }
      case "streak":
        return say`From the fifth day in a row you are ${b(`${time(Math.abs(found.deltaMs))} ${found.deltaMs < 0 ? "faster" : "slower"}`, tone(found.deltaMs))} than on days two to four, over ${found.days} and ${found.rest} days.`;
      case "after": {
        const delta = b(
          `${time(Math.abs(found.deltaMs))} ${found.deltaMs < 0 ? "faster" : "slower"}`,
          tone(found.deltaMs),
        );
        const what =
          found.what === "dnf"
            ? "a DNF"
            : found.what === "plus2"
              ? "a +2"
              : found.what === "pb"
                ? "a best single"
                : `a bad one (over ${time(found.overMs ?? 0)})`;
        return say`The solve after ${what} is ${delta} than the one before it, ${count(found.times)} ${many(found.times, "time", "times")}.`;
      }
      case "steady": {
        const narrower = found.toShare < found.fromShare;
        return say`Your solves got ${narrower ? "steadier" : "less steady"}: the spread ${narrower ? "fell" : "rose"} from ${percent(found.fromShare)} to ${b(percent(found.toShare), narrower ? "faster" : "slower")} of your solve time, the latest ${found.solves} solves against the ${found.solves} before.`;
      }
      case "pace":
        return say`Your daily median falls by ${b(`${time(-found.perWeekMs)} a week`, "faster")} over the last ${found.weeks} weeks. At this pace it goes under ${b(round(time(found.barrierMs)))} in about ${found.inWeeks === 1 ? "a week" : `${found.inWeeks} weeks`}.`;
      case "slower":
        return say`Your daily median has risen by ${b(`${time(found.perWeekMs)} a week`, "slower")} over the last ${found.weeks} weeks, from ${time(found.fromMs)} to ${time(found.nowMs)}.`;
      case "plateau":
        return say`Your daily median has held at ${b(time(found.atMs))} for ${found.weeks} weeks and ${count(found.solves)} solves.`;
      case "outliers":
        return say`${count(found.count)} of your ${count(found.of)} solves ran over ${time(found.overMs)}. Without them your mean would be ${b(`${time(found.costMs)} lower`, "slower")}, ${time(found.meanMs - found.costMs)} instead of ${time(found.meanMs)}.`;
      case "rate": {
        const rose = found.to > found.from;
        return say`Your ${found.what === "dnf" ? "DNF" : "+2"} rate ${rose ? "rose" : "fell"} from ${percent(found.from)} to ${b(percent(found.to), rose ? "slower" : "faster")}: ${found.latest} in the latest ${found.window} solves against ${found.before} in the ${found.window} before.`;
      }
      case "inspection":
        return say`Within one sitting, solves you inspect longer than your usual ${(found.splitMs / 1000).toFixed(1)} s come out ${b(`${time(Math.abs(found.deltaMs))} ${found.deltaMs < 0 ? "faster" : "slower"}`, tone(found.deltaMs))} than the rest, over ${found.sittings} sittings.`;
      case "cross": {
        const look = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
        const inspection =
          found.inspectionMs === null
            ? ""
            : found.easyMs === null || found.hardMs === null
              ? ` You inspect ${look(found.inspectionMs)} on average.`
              : found.hardMs - found.easyMs < 1000
                ? ` You inspect ${look(found.inspectionMs)} on average, about as long for a hard cross as for an easy one.`
                : ` You inspect ${look(found.inspectionMs)} on average: ${look(found.easyMs)} for a cross of 5 moves or fewer, ${look(found.hardMs)} for 7 or more.`;
        return say`Each extra move in your shortest cross costs ${b(`${time(found.perMoveMs)} s`, "slower")}, over ${count(found.solves)} solves. Planned whole in inspection, a move would cost about ${time(found.plannedMs)} s.${inspection}`;
      }
      case "splits":
        return say`${found.part} has not kept up: ${time(found.thenMs)} then, ${b(time(found.nowMs))} now, while the rest of the solve got ${percent(-found.restChange, 0)} faster, over ${count(found.solves)} solves with splits.`;
    }
  },
};

const ruDays = [
  "По понедельникам",
  "По вторникам",
  "По средам",
  "По четвергам",
  "По пятницам",
  "По субботам",
  "По воскресеньям",
];
const ruBlocks = ["Утром", "Днём", "Вечером", "Ночью"];
const ruSittings = (n: number) => plural(n, "подход", "подхода", "подходов");
const ruOverSittings = (n: number) =>
  `по ${n} ${plural(n, "подходу", "подходам", "подходам")}`;
const ruDaysCount = (n: number) => plural(n, "день", "дня", "дней");
const ruWeeks = (n: number) => plural(n, "неделю", "недели", "недель");
const ruSide = (delta: number) => (delta < 0 ? "быстрее" : "медленнее");

const ru: CoachWords = {
  title: "Закономерности",
  few: (least, solves, sittings) =>
    solves < least.solves
      ? `Для закономерностей нужно ${least.solves} сборок без DNF. В этом периоде ${solves}.`
      : `Для закономерностей нужно ${least.sittings} подходов от 5 сборок. В этом периоде ${sittings}.`,
  nothing: "В этих сборках ничего не выделяется на фоне шума.",
  short(found, { time }) {
    switch (found.kind) {
      case "hours":
        return change(
          found.deltaMs,
          time,
          `${ruBlocks[found.block]?.toLowerCase() ?? ""}, ${clock(found.from)}–${clock(found.to)}`,
        );
      case "weekday":
        return change(
          found.deltaMs,
          time,
          found.day === 7
            ? "в выходные"
            : (ruDays[found.day]?.toLowerCase() ?? ""),
        );
      case "warm":
        return change(found.firstMs, time, "первая сборка подхода");
      case "fatigue":
        return change(
          found.deltaMs,
          time,
          `после ${found.after} ${plural(found.after, "сборки", "сборок", "сборок")} за подход`,
        );
      case "gap":
        return change(
          found.deltaMs,
          time,
          found.gap === "long"
            ? "после недели перерыва"
            : "после 2–3 дней отдыха",
        );
      case "streak":
        return change(found.deltaMs, time, "с пятого дня подряд");
      case "after":
        return change(
          found.deltaMs,
          time,
          found.what === "dnf"
            ? "после DNF"
            : found.what === "plus2"
              ? "после +2"
              : found.what === "pb"
                ? "после лучшего сингла"
                : "после неудачной сборки",
        );
      case "steady":
        return {
          figure: percent(found.toShare),
          tone: found.toShare < found.fromShare ? "faster" : "slower",
          clause: `разброс, был ${percent(found.fromShare)}`,
        };
      case "pace":
      case "slower":
        return change(
          found.perWeekMs,
          time,
          `в неделю, за ${found.weeks} ${ruWeeks(found.weeks)}`,
        );
      case "plateau":
        return {
          figure: time(found.atMs),
          clause: `медиана, уже ${found.weeks} ${ruWeeks(found.weeks)}`,
        };
      case "outliers":
        return change(
          found.costMs,
          time,
          `к среднему от сборок дольше ${time(found.overMs)}`,
        );
      case "rate":
        return {
          figure: percent(found.to),
          tone: found.to > found.from ? "slower" : "faster",
          clause: `${found.what === "dnf" ? "DNF" : "+2"}, было ${percent(found.from)}`,
        };
      case "inspection":
        return change(found.deltaMs, time, "с долгой инспекцией");
      case "cross":
        return change(found.perMoveMs, time, "за каждый лишний ход креста");
      case "splits":
        return {
          figure: time(found.nowMs),
          clause: `${found.part}, было ${time(found.thenMs)}`,
        };
    }
  },
  insight(found, { time, count }) {
    switch (found.kind) {
      case "hours": {
        const faster = found.deltaMs < 0;
        return say`${ruBlocks[found.block] ?? ""} (${clock(found.from)}–${clock(found.to)}) вы ${faster ? "быстрее" : "медленнее"} всего: ${b(`на ${time(Math.abs(found.deltaMs))} ${ruSide(found.deltaMs)}`, tone(found.deltaMs))}, чем в остальное время, ${time(found.inMs)} против ${time(found.restMs)}; ${found.sittings} и ${found.rest} ${ruSittings(found.rest)}.`;
      }
      case "weekday": {
        const faster = found.deltaMs < 0;
        const delta = b(
          `на ${time(Math.abs(found.deltaMs))} ${ruSide(found.deltaMs)}`,
          tone(found.deltaMs),
        );
        const rest = `${time(found.inMs)} против ${time(found.restMs)}; ${found.days} и ${found.rest} ${ruDaysCount(found.rest)}.`;
        return found.day === 7
          ? say`В выходные вы ${delta}, чем в будни: ${rest}`
          : say`${ruDays[found.day] ?? ""} вы ${faster ? "быстрее" : "медленнее"} всего: ${delta}, чем в другие дни, ${rest}`;
      }
      case "warm":
        return found.solves <= 1
          ? say`Первая сборка подхода ${b(`на ${time(found.firstMs)} медленнее`, "slower")} медианы подхода, вторая уже в темпе; ${ruOverSittings(found.sittings)}.`
          : say`На свой темп вы выходите примерно через ${b(`${found.solves} ${plural(found.solves, "сборку", "сборки", "сборок")}`)}: первая ${b(`на ${time(found.firstMs)} медленнее`, "slower")} медианы подхода, первые ${found.solves} в среднем на ${time(found.meanMs)} медленнее; ${ruOverSittings(found.sittings)}.`;
      case "fatigue":
        return say`Примерно после ${b(`${found.after} ${plural(found.after, "сборки", "сборок", "сборок")}`)} за один подход (около ${found.minutes} ${plural(found.minutes, "минуты", "минут", "минут")}) вы замедляетесь ${b(`на ${time(found.deltaMs)}`, "slower")}; по ${found.sittings} ${plural(found.sittings, "длинному подходу", "длинным подходам", "длинным подходам")}.`;
      case "gap": {
        const delta = b(
          `на ${time(Math.abs(found.deltaMs))} ${ruSide(found.deltaMs)}`,
          tone(found.deltaMs),
        );
        return found.gap === "long"
          ? say`После перерыва в неделю и дольше первый день ${delta}, чем день после вчерашней тренировки; ${found.days} ${plural(found.days, "возвращение", "возвращения", "возвращений")} и ${found.rest} ${plural(found.rest, "такой день", "таких дня", "таких дней")}.`
          : say`После двух-трёх дней отдыха вы ${delta}, чем на следующий день после тренировки; ${found.days} и ${found.rest} ${ruDaysCount(found.rest)}.`;
      }
      case "streak":
        return say`С пятого дня подряд вы ${b(`на ${time(Math.abs(found.deltaMs))} ${ruSide(found.deltaMs)}`, tone(found.deltaMs))}, чем во второй–четвёртый; ${found.days} и ${found.rest} ${ruDaysCount(found.rest)}.`;
      case "after": {
        const delta = b(
          `на ${time(Math.abs(found.deltaMs))} ${ruSide(found.deltaMs)}`,
          tone(found.deltaMs),
        );
        const [what, before] =
          found.what === "dnf"
            ? ["DNF", "перед ним"]
            : found.what === "plus2"
              ? ["+2", "перед ним"]
              : found.what === "pb"
                ? ["лучшего сингла", "перед ним"]
                : [
                    `неудачной (дольше ${time(found.overMs ?? 0)})`,
                    "перед ней",
                  ];
        return say`Сборка после ${what} ${delta}, чем сборка ${before}; ${count(found.times)} ${plural(found.times, "случай", "случая", "случаев")}.`;
      }
      case "steady": {
        const narrower = found.toShare < found.fromShare;
        return say`Сборки стали ${narrower ? "ровнее" : "менее ровными"}: разброс ${narrower ? "упал" : "вырос"} с ${percent(found.fromShare)} до ${b(percent(found.toShare), narrower ? "faster" : "slower")} времени сборки, последние ${found.solves} сборок против ${found.solves} до них.`;
      }
      case "pace":
        return say`Дневная медиана снижается ${b(`на ${time(-found.perWeekMs)} в неделю`, "faster")} последние ${found.weeks} ${plural(found.weeks, "неделю", "недели", "недель")}. В таком темпе она уйдёт ниже ${b(round(time(found.barrierMs)))} примерно через ${found.inWeeks === 1 ? "неделю" : `${found.inWeeks} ${ruWeeks(found.inWeeks)}`}.`;
      case "slower":
        return say`Дневная медиана растёт ${b(`на ${time(found.perWeekMs)} в неделю`, "slower")} последние ${found.weeks} ${plural(found.weeks, "неделю", "недели", "недель")}: с ${time(found.fromMs)} до ${time(found.nowMs)}.`;
      case "plateau":
        return say`Дневная медиана держится на ${b(time(found.atMs))} уже ${found.weeks} ${ruWeeks(found.weeks)} и ${count(found.solves)} ${plural(found.solves, "сборку", "сборки", "сборок")}.`;
      case "outliers":
        return say`${count(found.count)} из ${count(found.of)} ${plural(found.of, "сборки", "сборок", "сборок")} были дольше ${time(found.overMs)}. Без них среднее было бы ${b(`на ${time(found.costMs)} ниже`, "slower")}: ${time(found.meanMs - found.costMs)} вместо ${time(found.meanMs)}.`;
      case "rate": {
        const rose = found.to > found.from;
        return say`Доля ${found.what === "dnf" ? "DNF" : "+2"} ${rose ? "выросла" : "снизилась"} с ${percent(found.from)} до ${b(percent(found.to), rose ? "slower" : "faster")}: ${found.latest} за ${plural(found.window, "последнюю", "последние", "последние")} ${found.window} ${plural(found.window, "сборку", "сборки", "сборок")} против ${found.before} за ${found.window} до них.`;
      }
      case "inspection":
        return say`Внутри одного подхода сборки с инспекцией дольше ваших обычных ${(found.splitMs / 1000).toFixed(1)} с выходят ${b(`на ${time(Math.abs(found.deltaMs))} ${ruSide(found.deltaMs)}`, tone(found.deltaMs))} остальных; ${ruOverSittings(found.sittings)}.`;
      case "cross": {
        const look = (ms: number) => `${(ms / 1000).toFixed(1)} с`;
        const inspection =
          found.inspectionMs === null
            ? ""
            : found.easyMs === null || found.hardMs === null
              ? ` Инспекция у вас в среднем ${look(found.inspectionMs)}.`
              : found.hardMs - found.easyMs < 1000
                ? ` Инспекция у вас в среднем ${look(found.inspectionMs)}, на трудный крест почти столько же, сколько на лёгкий.`
                : ` Инспекция у вас в среднем ${look(found.inspectionMs)}: ${look(found.easyMs)} на крест до 5 ходов, ${look(found.hardMs)} на крест от 7 ходов.`;
        return say`Каждый дополнительный ход в кратчайшем кресте добавляет к сборке ${b(`${time(found.perMoveMs)} с`, "slower")}; по ${count(found.solves)} ${plural(found.solves, "сборке", "сборкам", "сборкам")}. Если спланировать крест целиком на инспекции, ход стоил бы около ${time(found.plannedMs)} с.${inspection}`;
      }
      case "splits":
        return say`Этап «${found.part}» отстаёт: было ${time(found.thenMs)}, стало ${b(time(found.nowMs))}, а остальная сборка ускорилась на ${percent(-found.restChange, 0)}; по ${count(found.solves)} ${plural(found.solves, "сборке", "сборкам", "сборкам")} со сплитами.`;
    }
  },
};

export const coachWords: Record<"en" | "ru", CoachWords> = { en, ru };

/** A finding as one plain string, for a reader that cannot see the figures' weight. */
export function coachLine(pieces: readonly CoachPiece[]): string {
  return pieces
    .map((piece) => (typeof piece === "string" ? piece : piece.b))
    .join("");
}

/** The chart of Progress a finding points at, by the name the page gives it. */
export type CoachChartNames = Record<
  NonNullable<CoachInsight["chart"]>,
  string
>;

export type { Coach };
