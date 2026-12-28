import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { sourceWords } from "./account/source-words";
import { accountWords } from "./account/words";
import { askWords } from "./ai/words";
import { coachWords } from "./coach-text";
import { competitionWords } from "./competition/words";
import { gearWords } from "./gear/words";
import { todayWords } from "./goals/words";
import { hardwareWords } from "./hardware/words";
import { ACTIONS } from "./keys/actions";
import { learnWords } from "./learn/words";
import { padWords } from "./pad/words";
import { resultsWords } from "./screens/drill-results-words";
import { socialWords } from "./social/words";
import { texts } from "./text";
import { tourWords } from "./tour-words";
import { GUIDES } from "./trainers/guides";
import { trainerWords } from "./trainers/words";

/** Every catalogue of words the app shows, in both languages. */
const catalogues: Record<string, { en: unknown; ru: unknown }> = {
  text: texts,
  pad: { en: padWords("en"), ru: padWords("ru") },
  social: { en: socialWords("en"), ru: socialWords("ru") },
  account: { en: accountWords("en"), ru: accountWords("ru") },
  sources: { en: sourceWords("en"), ru: sourceWords("ru") },
  hardware: { en: hardwareWords("en"), ru: hardwareWords("ru") },
  gear: gearWords,
  ask: askWords,
  coach: coachWords,
  trainers: trainerWords,
  guides: GUIDES,
  results: resultsWords,
  tour: tourWords,
  learn: learnWords,
  competition: competitionWords,
};

/** Each key path and its value's kind; arrays count their items. */
function shape(value: unknown, path = ""): string[] {
  if (Array.isArray(value))
    return [
      `${path}[${value.length}]`,
      ...value.flatMap((item, i) => shape(item, `${path}[${i}]`)),
    ];
  if (typeof value === "object" && value !== null)
    return Object.entries(value).flatMap(([key, inner]) =>
      shape(inner, path ? `${path}.${key}` : key),
    );
  return [`${path}:${typeof value}`];
}

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (typeof value === "object" && value !== null)
    return Object.values(value).flatMap(strings);
  return [];
}

describe("every catalogue of words", () => {
  for (const [name, { en, ru }] of Object.entries(catalogues)) {
    test(`${name}: Russian has every English key, and no other`, () => {
      // Guides hold prose blocks of different kinds per language only by mistake.
      expect(shape(ru).sort()).toEqual(shape(en).sort());
    });

    test(`${name}: no exclamation mark and no emoji`, () => {
      for (const line of [...strings(en), ...strings(ru)]) {
        expect(line, line).not.toMatch(/!/);
        expect(line, line).not.toMatch(/\p{Extended_Pictographic}/u);
      }
    });
  }
});

/** Every line of a catalogue, those a function builds included (its own source has them). */
function lines(value: unknown): string[] {
  if (typeof value === "function") return [String(value)];
  if (typeof value === "string") return [value];
  if (typeof value === "object" && value !== null)
    return Object.values(value).flatMap(lines);
  return [];
}

/** The words that stand in a screen's own file: its Russian quoted strings. */
function screenLines(): string[] {
  const src = new URL("./", import.meta.url);
  return readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".tsx") && !name.includes(".test."))
    .flatMap((name) =>
      [
        ...readFileSync(new URL(name, src), "utf8").matchAll(
          /"[^"\n]*"|`[^`\n]*`/g,
        ),
      ]
        .filter(([line]) => /[а-яё]/i.test(line))
        .map(([line]) => `${name}: ${line}`),
    );
}

describe("one name for one thing", () => {
  // The coach's sentences are kept by their own checks (coach-text.test.ts).
  const said = Object.entries({ ...catalogues, today: todayWords })
    .filter(([name]) => name !== "coach")
    .flatMap(([name, { en, ru }]) =>
      [...lines(en), ...lines(ru)].map((line) => `${name}: ${line}`),
    )
    .concat(ACTIONS.flatMap(({ title }) => [title.en, title.ru]))
    .concat(screenLines());

  test("another go is Try again", () => {
    // The drill's offer of cases to repeat is no second try.
    expect(said.filter((line) => /\bRetry\b|: Повторить$/.test(line))).toEqual([
      "text: Повторить",
    ]);
  });

  test.each([
    ["the X-cross has a capital letter", /(?<![\p{L}\d])x-(cross|кросс)/u],
    [
      "a mistake is a mistake in the solve window, the keys and Undo",
      /\bMark: |\bNo mark\b|\bChange mark\b|Отметка: |Без отметки|Смена отметки/,
    ],
    ["a day's plan has goals in English", /\bNo tasks\b|\bno tasks\b/],
    ["the cube is куб", /с кубиком|ход кубика|собирает кубик/],
    ["a way to practise goes by its own name", /Solve: swipe|Сборка: смахните/],
    [
      "nothing is called by the name it has in the code",
      /\bplate\b|пластин|\bsolver('s|’s)? (cross|did)|[Рр]ешател[ья] (не|со|или)|the base's best|вариант базы/,
    ],
    [
      "the X-cross is not also the extended cross",
      /extended cross|расширенный крест/,
    ],
    ["PLL is predicted, not guessed", /Угадать PLL/i],
    ["a cross without looking is Крест вслепую", /закрыв глаза/i],
    ["people in a room are участники", /[Ии]грок/],
    ["a round is closed, as the message says", /Завершить раунд/],
    ["a solve off its scramble is said plainly", /Вне скрамбла/],
    ["a practice file is called a file", /Открыть тренировку/],
    ["an export is Экспорт", /[Вв]ыгрузк/],
    ["a cube is scrambled: перемешайте", /[Зз]апутайте|[Зз]аскрамбльте/],
  ])("%s", (_, other) => {
    expect(said.filter((line) => other.test(line))).toEqual([]);
  });

  test("too many attempts reads the same in the account and in the profile", () => {
    for (const language of ["en", "ru"] as const)
      expect(socialWords(language).error("try_later")).toBe(
        accountWords(language).errors.try_later,
      );
  });
});

test("the metronome's rate is said in the form that goes with it", () => {
  const { heard } = trainerWords.ru.s;
  expect(heard(60, "3", "20.00")).toContain("на 3 поворота в секунду");
  expect(heard(60, "9", "6.67")).toContain("на 9 поворотов в секунду");
  expect(heard(60, "4.5", "13.33")).toContain("на 4.5 поворота в секунду");
});
