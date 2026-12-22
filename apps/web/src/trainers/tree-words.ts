import type { PllGroup, Question, Step } from "@cubehaus/algs/pll-tree";

/**
 * Words for PLL's two-side tree and its training groups (`@cubehaus/algs` pll-tree.ts),
 * English and Russian, in the words cubers use: the questions as the tree asks them, the
 * answers, and the groups' names, short enough for a menu on a 320 px phone.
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

const answerOf =
  (plain: Record<string, string>, special: Record<string, string>) =>
  (step: Step) =>
    special[`${step.ask}:${step.answer}`] ?? plain[step.answer] ?? step.answer;

const en: Words = {
  groupsLabel: "Group",
  groupAll: "All cases",
  groupName: {
    epll: "EPLL",
    bars: "3×1 or two 2×1 blocks",
    "diag-blocks": "Diagonal, 2×1 blocks",
    "diag-plain": "Diagonal, no blocks",
    "lights-block": "Headlights + 2×1 block",
    "block-inside": "2×1 block inside",
    "block-outside": "2×1 block outside",
    "lights-opposite": "Headlights, opposite edge",
    "lights-adjacent": "Headlights, adjacent edge",
    plain: "No headlights, no blocks",
  },
  groupLine: (name, learned) => (learned ? `${name} · learned` : name),
  learned: "Learned",
  nextGroup: (name) => `Next: ${name}`,
  mean: (ms) => `mean\u00a0${seconds(ms)}\u00a0s`,
  pathLabel: "How to tell it",
  question: {
    corners: "Corners match on each side?",
    bars: "EPLL: how many 3×1 blocks?",
    "bar-where": "Where is the 3×1 block?",
    "edge-right": "Edge on the right?",
    "edge-left": "Edge on the left?",
    "opposite-edges": "Opposite edges?",
    checker: "Checker pattern?",
    blocks: "Diagonal CP: how many 2×1 blocks?",
    which: "Which?",
    "block-where": "Where is the block?",
    see: "Adjacent CP: what do you see?",
    "block-side": "Block?",
    "lights-edge": "Edge between headlights?",
    colours: "Unique colours?",
    "lights-side": "Headlights?",
    "outer-corner": "Opposite outer corner?",
    "corner-beside": "Corner beside the block?",
    "odd-corner": "Opposite corner?",
  },
  answer: answerOf(
    {
      left: "left",
      right: "right",
      opposite: "opposite",
      adjacent: "adjacent",
      inside: "inside",
      outside: "outside",
      two: "two",
      one: "one",
      none: "none",
      both: "both",
      yes: "yes",
      no: "no",
      "left-only": "left only",
      "right-only": "right only",
      otherwise: "otherwise",
      "both-inside": "both inside",
      "both-outside": "both outside",
      "left-inside": "left block inside",
      "right-inside": "right block inside",
      "outside-left": "outside on the left, inside on the right",
      "inside-left": "inside on the left, outside on the right",
      "bar-block": "3×1 block + 2×1 block",
      "two-blocks": "two 2×1 blocks",
      "lights-block": "headlights + 2×1 block",
      lights: "headlights only",
      bar: "3×1 block only",
      block: "2×1 block only",
      nothing: "no headlights, no blocks",
      "outer-right": "outer, right",
      "outer-left": "outer, left",
      "inner-right": "inner, right",
      "inner-left": "inner, left",
    },
    {
      "corners:both": "on both sides",
      "corners:diagonal": "on neither, outer corners differ",
      "corners:adjacent": "otherwise",
    },
  ),
};

const ru: Words = {
  groupsLabel: "Группа",
  groupAll: "Все случаи",
  groupName: {
    epll: "EPLL",
    bars: "3×1 или два блока 2×1",
    "diag-blocks": "Диагональ, блоки 2×1",
    "diag-plain": "Диагональ без блоков",
    "lights-block": "Фары и блок 2×1",
    "block-inside": "Блок 2×1 внутри",
    "block-outside": "Блок 2×1 снаружи",
    "lights-opposite": "Фары, ребро противоположное",
    "lights-adjacent": "Фары, ребро соседнее",
    plain: "Без фар и блоков",
  },
  groupLine: (name, learned) => (learned ? `${name} · выучено` : name),
  learned: "Выучено",
  nextGroup: (name) => `Дальше: ${name}`,
  mean: (ms) => `среднее\u00a0${seconds(ms)}\u00a0с`,
  pathLabel: "Как узнать",
  question: {
    corners: "Углы совпадают на каждой стороне?",
    bars: "EPLL: сколько блоков 3×1?",
    "bar-where": "Где блок 3×1?",
    "edge-right": "Ребро справа?",
    "edge-left": "Ребро слева?",
    "opposite-edges": "Противоположные рёбра?",
    checker: "Шахматка?",
    blocks: "Углы по диагонали: сколько блоков 2×1?",
    which: "Какие?",
    "block-where": "Где блок?",
    see: "Соседние углы: что видно?",
    "block-side": "Блок?",
    "lights-edge": "Ребро между фарами?",
    colours: "Сколько разных цветов?",
    "lights-side": "Фары?",
    "outer-corner": "Противоположный внешний угол?",
    "corner-beside": "Угол рядом с блоком?",
    "odd-corner": "Противоположный угол?",
  },
  answer: answerOf(
    {
      left: "слева",
      right: "справа",
      opposite: "противоположное",
      adjacent: "соседнее",
      inside: "внутри",
      outside: "снаружи",
      two: "два",
      one: "один",
      none: "нет",
      both: "на обеих",
      yes: "да",
      no: "нет",
      "left-only": "только слева",
      "right-only": "только справа",
      otherwise: "иначе",
      "both-inside": "оба внутри",
      "both-outside": "оба снаружи",
      "left-inside": "левый блок внутри",
      "right-inside": "правый блок внутри",
      "outside-left": "слева снаружи, справа внутри",
      "inside-left": "слева внутри, справа снаружи",
      "bar-block": "блок 3×1 и блок 2×1",
      "two-blocks": "два блока 2×1",
      "lights-block": "фары и блок 2×1",
      lights: "только фары",
      bar: "только блок 3×1",
      block: "только блок 2×1",
      nothing: "ни фар, ни блоков",
      "outer-right": "внешний справа",
      "outer-left": "внешний слева",
      "inner-right": "внутренний справа",
      "inner-left": "внутренний слева",
    },
    {
      "corners:both": "на обеих сторонах",
      "corners:diagonal": "ни на одной, внешние углы разные",
      "corners:adjacent": "иначе",
      "corner-beside:opposite": "противоположный",
      "corner-beside:adjacent": "соседний",
    },
  ),
};

export type TreeWords = Words;
export const treeWords = { en, ru };
