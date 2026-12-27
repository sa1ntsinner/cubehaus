import type { PllGroup, Question, Step } from "@cubehaus/algs/pll-tree";
import { LOOKS } from "./pll-lesson";
import { lessonWords } from "./pll-lesson-words";

/**
 * Words for PLL's two-side tree and its training groups (`@cubehaus/algs` pll-tree.ts),
 * English and Russian: the questions as the tree asks them and the answers, in the words
 * PLL's lesson teaches (pll-lesson-words.ts), and each group by its name there.
 */

type Words = {
  groupsLabel: string;
  groupAll: string;
  groupName: Record<PllGroup, string>;
  /** The name with its state, for the menu's list. */
  groupLine: (name: string, learned: boolean) => string;
  learned: string;
  nextGroup: (name: string) => string;
  mean: (ms: number) => string;
  pathLabel: string;
  question: Record<Question, string>;
  /** An answer, by the question it answers where the plain word would mislead. */
  answer: (step: Step) => string;
};

const seconds = (ms: number) => (ms / 1000).toFixed(ms < 10_000 ? 2 : 1);

const namesOf = (language: "en" | "ru") =>
  Object.fromEntries(
    LOOKS.map(({ id, group }) => [group, lessonWords[language].name[id]]),
  ) as Record<PllGroup, string>;

const answerOf =
  (plain: Record<string, string>, special: Record<string, string>) =>
  (step: Step) =>
    special[`${step.ask}:${step.answer}`] ?? plain[step.answer] ?? step.answer;

const en: Words = {
  groupsLabel: "Group",
  groupAll: "All cases",
  groupName: namesOf("en"),
  groupLine: (name, learned) => (learned ? `${name} · learned` : name),
  learned: "Learned",
  nextGroup: (name) => `Next: ${name}`,
  mean: (ms) => `mean\u00a0${seconds(ms)}\u00a0s`,
  pathLabel: "How to tell it",
  question: {
    corners: "Do the corners match on each side?",
    bars: "Edges only: is there a bar?",
    "bar-where": "Where is the bar?",
    "edge-right": "The middle on the right?",
    "edge-left": "The middle on the left?",
    "opposite-edges": "Which middles are opposite to their corners?",
    checker: "Do four stickers in a row alternate?",
    blocks: "How many blocks?",
    which: "Where are the blocks?",
    "block-where": "Where is the block?",
    see: "What do you see?",
    "block-side": "Which side has the block?",
    "lights-edge": "Between the headlights?",
    colours: "How many colours in all?",
    "lights-side": "Which side has the headlights?",
    "outer-corner": "Which far corner is opposite to its block?",
    "corner-beside": "The sticker beside the block?",
    "odd-corner": "Which corner is opposite to the middle beside it?",
  },
  answer: answerOf(
    {
      left: "left",
      right: "right",
      opposite: "opposite",
      adjacent: "not opposite",
      inside: "at the near corner",
      outside: "at the far corner",
      two: "two",
      one: "one",
      none: "none",
      both: "both",
      yes: "yes",
      no: "no",
      "left-only": "the left one only",
      "right-only": "the right one only",
      otherwise: "from both ends, or nowhere",
      "both-inside": "both at the near corner",
      "both-outside": "both at the far corners",
      "left-inside": "the left one at the near corner",
      "right-inside": "the right one at the near corner",
      "outside-left": "far on the left, near on the right",
      "inside-left": "near on the left, far on the right",
      "bar-block": "a bar and a block",
      "two-blocks": "two blocks",
      "lights-block": "headlights and a block",
      lights: "headlights",
      bar: "a bar",
      block: "one block",
      nothing: "no headlights, no blocks",
      "outer-right": "the far one, right",
      "outer-left": "the far one, left",
      "inner-right": "the near one, right",
      "inner-left": "the near one, left",
    },
    {
      "corners:both": "on both sides",
      "corners:diagonal": "on neither, the far corners differ",
      "corners:adjacent": "on one, or the far corners are one colour",
      "bars:one": "yes",
      "bars:none": "no",
      "checker:left-only": "from the left end only",
      "checker:right-only": "from the right end only",
      "checker:inside": "the four in the middle",
      "checker:outside": "all but the near corner",
    },
  ),
};

const ru: Words = {
  groupsLabel: "Группа",
  groupAll: "Все случаи",
  groupName: namesOf("ru"),
  groupLine: (name, learned) => (learned ? `${name} · выучено` : name),
  learned: "Выучено",
  nextGroup: (name) => `Дальше: ${name}`,
  mean: (ms) => `среднее\u00a0${seconds(ms)}\u00a0с`,
  pathLabel: "Как узнать",
  question: {
    corners: "Углы совпадают на каждой стороне?",
    bars: "Только рёбра: есть полоска?",
    "bar-where": "Где полоска?",
    "edge-right": "Середина справа?",
    "edge-left": "Середина слева?",
    "opposite-edges": "Какие середины противоположны своим углам?",
    checker: "Четыре наклейки подряд чередуются?",
    blocks: "Сколько блоков?",
    which: "Где блоки?",
    "block-where": "Где блок?",
    see: "Что видно?",
    "block-side": "На какой стороне блок?",
    "lights-edge": "Между фарами?",
    colours: "Сколько всего цветов?",
    "lights-side": "На какой стороне фары?",
    "outer-corner": "Какой дальний угол противоположен своему блоку?",
    "corner-beside": "Наклейка рядом с блоком?",
    "odd-corner": "Какой угол противоположен середине рядом?",
  },
  answer: answerOf(
    {
      left: "слева",
      right: "справа",
      opposite: "противоположная",
      adjacent: "не противоположная",
      inside: "у ближнего угла",
      outside: "у дальнего угла",
      two: "два",
      one: "один",
      none: "нет",
      both: "обе",
      yes: "да",
      no: "нет",
      "left-only": "только левая",
      "right-only": "только правая",
      otherwise: "с обоих краёв или нигде",
      "both-inside": "оба у ближнего угла",
      "both-outside": "оба у дальних углов",
      "left-inside": "левый у ближнего угла",
      "right-inside": "правый у ближнего угла",
      "outside-left": "слева у дальнего, справа у ближнего",
      "inside-left": "слева у ближнего, справа у дальнего",
      "bar-block": "полоска и блок",
      "two-blocks": "два блока",
      "lights-block": "фары и блок",
      lights: "фары",
      bar: "полоска",
      block: "один блок",
      nothing: "ни фар, ни блоков",
      "outer-right": "дальний справа",
      "outer-left": "дальний слева",
      "inner-right": "ближний справа",
      "inner-left": "ближний слева",
    },
    {
      "corners:both": "на обеих сторонах",
      "corners:diagonal": "ни на одной, дальние углы разные",
      "corners:adjacent": "на одной, или дальние углы одного цвета",
      "bars:one": "да",
      "bars:none": "нет",
      "checker:left-only": "только с левого края",
      "checker:right-only": "только с правого края",
      "checker:inside": "четыре средние",
      "checker:outside": "все, кроме ближнего угла",
      "opposite-edges:none": "никакие",
      "lights-edge:opposite": "противоположный цвет",
      "lights-edge:adjacent": "не противоположный",
    },
  ),
};

export type TreeWords = Words;
export const treeWords = { en, ru };
