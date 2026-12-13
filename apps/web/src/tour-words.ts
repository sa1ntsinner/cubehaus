/**
 * The tour's words (screens/Tour.tsx). A key stands in braces, `{start}`, and is shown as
 * the key the person has it on; the rest is plain text, a few words a step.
 */
import type { TourStepId } from "./tour";

/** The keys a step names, by the action they run (keys/actions.ts). */
export const TOUR_KEYS = {
  start: "timer.start",
  inspection: "inspection.toggle",
  previous: "scramble.previous",
  next: "scramble.next",
  plus2: "solve.plus2",
  dnf: "solve.dnf",
  delete: "solve.delete",
  undo: "undo",
  switch: "session.switch",
  sessionPrevious: "session.previous",
  sessionNext: "session.next",
  palette: "palette",
  help: "help",
} as const;

export interface TourWords {
  title: string;
  skip: string;
  next: string;
  back: string;
  done: string;
  /** Where the tour is on a screen reader: `2 of 6`. */
  of(step: number, steps: number): string;
  /** Settings' row and the command's name. */
  open: string;
  touch: Record<
    Exclude<TourStepId, "penalty" | "commands">,
    (options: {
      phone: boolean;
      algorithms: boolean;
      inspection: boolean;
    }) => string
  >;
  keys: Record<
    Exclude<TourStepId, "swipe">,
    (options: { algorithms: boolean; inspection: boolean }) => string
  >;
  /** The demo time's word after each try. */
  demo: {
    deleted: string;
    plus2: string;
    dnf: string;
    comment: string;
    undone: string;
  };
}

const en: TourWords = {
  title: "Tour",
  skip: "Skip",
  next: "Next",
  back: "Back",
  done: "Done",
  of: (step, steps) => `${step} of ${steps}`,
  open: "Tour",
  touch: {
    start: ({ inspection }) =>
      inspection
        ? "Hold the screen, let go: inspection counts down. Hold and let go again: the timer starts. Touch to stop."
        : "Hold the screen, let go: the timer starts. Touch to stop.",
    swipe: ({ phone }) =>
      `Swipe the time: ← delete, → +2, ↓ DNF${phone ? ", ↑ comment" : ""}. Try it here.`,
    scramble: () =>
      "Swipe the scramble for another. Rest a finger on a move to see the cube after it.",
    stats: () =>
      "Tap a time to open it. Tap ao5 for its solves, hold it to show another average.",
    session: () =>
      "Sessions and events. Tap the name for all of them, swipe it for the next.",
    screens: ({ algorithms }) =>
      algorithms
        ? "Algorithms, trainers, progress with patterns in your times, settings with import and themes."
        : "Progress with patterns in your times, settings with import and themes.",
  },
  keys: {
    start: ({ inspection }) =>
      inspection
        ? "Hold {start}, let go: inspection counts down. Once more: the timer starts. Any key stops it. {inspection} turns inspection off."
        : "Hold {start}, let go: the timer starts. Any key stops it. {inspection} turns inspection on.",
    scramble: () =>
      "Point at a move to see the cube after it. Try it. {previous} {next} for other scrambles.",
    penalty: () =>
      "After a solve: {plus2} +2, {dnf} DNF, {delete} delete, {undo} undo. Try them here.",
    stats: () =>
      "Click a time to open it. Click ao5 for its solves, right-click it to show another average.",
    session: () =>
      "Sessions and events: {switch}. {sessionPrevious} {sessionNext} go through them.",
    screens: ({ algorithms }) =>
      algorithms
        ? "Algorithms, trainers, progress with patterns in your times, settings with import and themes."
        : "Progress with patterns in your times, settings with import and themes.",
    commands: () => "{palette} runs any command. {help} lists every key.",
  },
  demo: {
    deleted: "Deleted",
    plus2: "+2",
    dnf: "DNF",
    comment: "Comment",
    undone: "Back",
  },
};

const ru: TourWords = {
  title: "Обзор",
  skip: "Пропустить",
  next: "Дальше",
  back: "Назад",
  done: "Готово",
  of: (step, steps) => `${step} из ${steps}`,
  open: "Обзор",
  touch: {
    start: ({ inspection }) =>
      inspection
        ? "Держите палец на экране и отпустите — пошла инспекция. Ещё раз — время пошло. Коснитесь — стоп."
        : "Держите палец на экране и отпустите — время пошло. Коснитесь — стоп.",
    swipe: ({ phone }) =>
      `Смахните время: ← удалить, → +2, ↓ DNF${phone ? ", ↑ комментарий" : ""}. Попробуйте здесь.`,
    scramble: () =>
      "Смахните скрамбл — будет другой. Задержите палец на ходе — увидите куб после него.",
    stats: () =>
      "Нажмите на время — откроется сборка. На ao5 — его сборки, подержите — другое среднее.",
    session: () =>
      "Сессии и дисциплины. Нажмите на название — все сессии, смахните — следующая.",
    screens: ({ algorithms }) =>
      algorithms
        ? "Алгоритмы, тренажёры, прогресс с закономерностями ваших времён, настройки с импортом и темами."
        : "Прогресс с закономерностями ваших времён, настройки с импортом и темами.",
  },
  keys: {
    start: ({ inspection }) =>
      inspection
        ? "Держите {start} и отпустите — пошла инспекция. Ещё раз — время пошло. Любая клавиша — стоп. {inspection} выключает инспекцию."
        : "Держите {start} и отпустите — время пошло. Любая клавиша — стоп. {inspection} включает инспекцию.",
    scramble: () =>
      "Наведите на ход — увидите куб после него. Попробуйте. {previous} {next} — другие скрамблы.",
    penalty: () =>
      "После сборки: {plus2} — +2, {dnf} — DNF, {delete} — удалить, {undo} — вернуть. Попробуйте здесь.",
    stats: () =>
      "Нажмите на время — откроется сборка. На ao5 — его сборки, правой кнопкой — другое среднее.",
    session: () =>
      "Сессии и дисциплины: {switch}. {sessionPrevious} {sessionNext} — листать.",
    screens: ({ algorithms }) =>
      algorithms
        ? "Алгоритмы, тренажёры, прогресс с закономерностями ваших времён, настройки с импортом и темами."
        : "Прогресс с закономерностями ваших времён, настройки с импортом и темами.",
    commands: () => "{palette} — любая команда. {help} — все клавиши.",
  },
  demo: {
    deleted: "Удалено",
    plus2: "+2",
    dnf: "DNF",
    comment: "Комментарий",
    undone: "Вернули",
  },
};

export const tourWords: Record<"en" | "ru", TourWords> = { en, ru };
