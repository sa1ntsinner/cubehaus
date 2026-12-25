import type { KeyLine } from "../keys/KeyLines";
import type { Language } from "./words";

/**
 * The keys each exercise reads, for the list `?` opens. The exercises read them in their
 * own files; a key added there is added here.
 */
export type KeysOf =
  | "cross"
  | "crossPair"
  | "xcross"
  | "pair"
  | "order"
  | "slots"
  | "f2l"
  | "near"
  | "pllAll"
  | "ollAll"
  | "predict"
  | "attack"
  | "slow";

type Row = readonly [keys: string, en: string, ru: string];
const digits = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `Digit${from + i}`).join(" ");

const NEXT: Row = [
  "Space Enter",
  "Show the answer, then the next one",
  "Показать ответ, потом дальше",
];
const LIMIT: Row = [
  "KeyI",
  "Another inspection time",
  "Другое время инспекции",
];
const CROSS: readonly Row[] = [
  [
    "Space",
    "Inspection, then the cross, then stop",
    "Инспекция, потом крест, потом стоп",
  ],
];
const OWN: readonly Row[] = [
  [
    "Digit0 Digit9",
    "Your cross in moves, 0 to 9",
    "Ваш крест в ходах, от 0 до 9",
  ],
  ["Backspace", "Clear your moves", "Убрать ваши ходы"],
  ["KeyM", "Type the moves", "Ввести ходы"],
  LIMIT,
];
const HOLD_ROW: Row = [
  "Space",
  "Hold and let go to start, any key to stop",
  "Зажмите и отпустите, чтобы начать. Остановит любая клавиша",
];
const HOLD: readonly Row[] = [
  HOLD_ROW,
  ["Escape", "During an attempt: cancel it", "Во время попытки: отменить её"],
];
const GO_ON: Row = [
  "Space Enter",
  "After the answer: the next one",
  "После ответа: дальше",
];

const ROWS: Record<KeysOf, readonly Row[]> = {
  cross: [
    ...CROSS,
    ["KeyY Enter", "Solved", "Собран"],
    ["KeyN", "Not solved", "Не собран"],
    ...OWN,
  ],
  crossPair: [
    ...CROSS,
    ["KeyY Enter", "Cross and pair", "Крест и пара"],
    ["KeyC", "Cross only", "Только крест"],
    ["KeyN", "Not solved", "Не собран"],
    ...OWN,
  ],
  xcross: [
    [
      "Space Enter",
      "Inspection, then the solutions",
      "Инспекция, потом решения",
    ],
    ["KeyY", "It worked", "Получилось"],
    ["KeyN", "Missed", "Не получилось"],
    ["KeyX", "The X-cross is worth it", "X-кросс того стоит"],
    ["KeyC", "Cross + 1 is better", "Лучше крест + 1"],
    LIMIT,
  ],
  pair: [
    ["Space Enter", "Check, then go on", "Проверить, потом дальше"],
    [
      "ArrowLeft ArrowRight",
      "The scramble before, the next one",
      "Скрамбл до этого, следующий",
    ],
  ],
  order: [[digits(1, 4), "Pick a slot", "Выбрать слот"], GO_ON],
  slots: [NEXT],
  f2l: [
    NEXT,
    ["Digit1", "After the answer: again", "После ответа: ещё раз"],
    ["Digit2", "After the answer: got it", "После ответа: получилось"],
  ],
  near: [
    [digits(1, 4), "Pick an answer", "Выбрать ответ"],
    ["Space Enter", "After the answer: any key", "После ответа: любая клавиша"],
  ],
  pllAll: [["KeyT", "Type the name: T, Ja, Gc", "Ввести название: T, Ja, Gc"]],
  ollAll: [
    [
      "Digit2 Digit7 Enter",
      "Type the number, then Enter",
      "Ввести номер, потом Enter",
    ],
  ],
  predict: [[digits(1, 3), "Pick an answer", "Выбрать ответ"], GO_ON],
  attack: HOLD,
  slow: [
    ...HOLD,
    [
      "ArrowLeft ArrowRight",
      "The scramble before, the next one",
      "Скрамбл до этого, следующий",
    ],
    ["ArrowUp ArrowDown", "Faster, slower", "Быстрее, медленнее"],
    ["KeyI", "Inspection on or off", "Включить или выключить инспекцию"],
  ],
};

/** `answers`: how many plates stand to choose from, where that changes. */
export function exerciseKeys(
  of: KeysOf,
  language: Language,
  answers?: number,
  /** The keys that start the timer, where they are not Space (Settings, Timer). */
  start: readonly string[] = ["Space"],
): KeyLine[] {
  const rows =
    of === "near" && answers
      ? ROWS.near.map(
          (row, i): Row =>
            i === 0 ? [digits(1, answers), row[1], row[2]] : row,
        )
      : ROWS[of];
  return [...rows, ["Escape", "Back", "Назад"] as Row].map(
    ([keys, en, ru], i) => ({
      id: `exercise.${of}.${i}`,
      keys: en === HOLD_ROW[1] ? start : keys.split(" "),
      title: language === "ru" ? ru : en,
    }),
  );
}
