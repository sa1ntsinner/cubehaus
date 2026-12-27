import type { Corners, LookId, LookPart, Token } from "./pll-lesson";

/** The words of PLL's lesson (PllLesson.tsx): each is said once, beside a picture of it. */
export type LessonWords = {
  title: string;
  /** When it is used and what one finds with it. */
  what: string;
  /** What to do first, over the four answers. */
  first: string;
  /** The words the names use, for who meets them first here. */
  wordsTitle: string;
  words: readonly (readonly [string, string])[];
  corners: Record<Corners, string>;
  name: Record<LookId, string>;
  token: Record<Token, string>;
  hint: Record<NonNullable<LookPart["hint"]>, string>;
  /** After a case, the side what the heading names is on. */
  side: Record<"left" | "right", string>;
  opposite: string;
  practise: string;
  next: (name: string) => string;
};

const en: LessonWords = {
  title: "PLL from two sides",
  what: "PLL is the last step: the top is one colour, but its pieces are not in their places. Two sides are enough to tell which case it is.",
  first:
    "On each side compare the two corner stickers, then open the shape you see. It can stand on either side. A case looks different from each side, so its name comes up more than once.",
  wordsTitle: "The words",
  words: [
    ["Bar", "three stickers of one colour on a side"],
    ["Block", "two of one colour next to each other"],
    ["Headlights", "two matching corners with another colour between them"],
    [
      "Near corner",
      "the one both sides share; the far corners are at the ends",
    ],
    ["Opposite colours", "they are on opposite sides of a solved cube"],
    ["Left, right", "the side the shape is on, where that decides the case"],
    ["Grey sticker", "its colour does not matter yet"],
  ],
  corners: {
    both: "They match on both sides",
    one: "They match on one side",
    alike: "On neither side, but the two far corner stickers match",
    differ: "On neither side, and the two far corner stickers differ",
  },
  name: {
    edges: "Edges only",
    bar: "A bar",
    "lights-block": "Headlights and a block",
    "lights-opposite": "Only headlights, opposite colour inside",
    "lights-neighbour": "Only headlights, no opposite colour inside",
    "two-blocks": "Two blocks",
    "block-near": "One block, near corner",
    "block-far": "One block, far corner",
    nothing: "No block",
    "far-blocks": "A block or two, far corners differ",
    "far-plain": "No block, far corners differ",
  },
  token: {
    bar: "One side is a bar",
    "no-bar-both":
      "No bar, both middles are the opposite colour to their corners",
    "no-bar-one": "No bar, one middle is the opposite colour to its corners",
    "no-bar-none": "No bar, neither middle is the opposite colour",
    "run-one": "four in a row alternate, from one end only",
    "run-all": "all six stickers alternate",
    "run-none": "no four in a row alternate from an end",
    "middle-opposite": "the other middle is the opposite colour to its corners",
    "middle-neighbour": "the other middle is not the opposite colour",
    "no-block": "No block beside it",
    near: "Block at the near corner",
    far: "Block at the far corner",
    "both-near": "Both at the near corner",
    "both-far": "Both at the far corners",
    "near-and-far": "One at the near corner, one at a far one",
    "one-near": "One block, at the near corner",
    "one-far": "One block, at a far corner",
    "run-middle": "Leave out the two ends: the other four alternate",
    "run-ends": "Leave out the near corner: the other four alternate",
    "no-run": "Neither",
    "inside-opposite": "opposite colour between the headlights",
    "inside-neighbour": "not the opposite between the headlights",
    three: "Three side colours",
    four: "Four side colours",
    "third-opposite":
      "The third sticker of that side is the opposite colour to the block",
    "third-neighbour":
      "The third sticker of that side is not the opposite colour",
    run: "four stickers alternate",
    "no-run-at-all": "no four stickers alternate",
    "meet-far": "a far corner is the opposite colour to the middle beside it",
    "meet-near":
      "the near corner is the opposite colour to the middle beside it",
  },
  hint: {
    "bar-side": "Left or right: the side of the bar.",
    "block-side": "Left or right: the side of the block.",
    "lights-side": "Left or right: the side of the headlights.",
    "middle-side": "Left or right: the side of that middle.",
    "end-side": "Left or right: the end they alternate from.",
    "corner-side": "Left or right: the side with the two opposite colours.",
    "near-side": "Left or right: the side of the near block.",
    "far-opposite":
      "Left or right: the far corner that is the opposite colour to its block.",
  },
  side: { left: "left", right: "right" },
  opposite: "Opposite colours",
  practise: "Practise these",
  next: (name) => `Next: ${name}`,
};

const ru: LessonWords = {
  title: "PLL по двум сторонам",
  what: "PLL — последний шаг: верх одного цвета, но его детали не на местах. Чтобы узнать случай, хватает двух сторон.",
  first:
    "На каждой стороне сравните две наклейки углов, потом откройте фигуру, которую видите. Она может быть на любой из сторон. С разных сторон один случай выглядит по-разному, поэтому его имя встречается несколько раз.",
  wordsTitle: "Слова",
  words: [
    ["Полоска", "три наклейки одного цвета на стороне"],
    ["Блок", "две одного цвета рядом"],
    ["Фары", "два одинаковых угла, а между ними другой цвет"],
    ["Ближний угол", "общий для двух сторон; дальние углы — по краям"],
    [
      "Противоположные цвета",
      "на собранном кубе они на противоположных сторонах",
    ],
    [
      "Слева, справа",
      "сторона, на которой фигура, если от этого зависит случай",
    ],
    ["Серая наклейка", "её цвет пока не важен"],
  ],
  corners: {
    both: "Совпадают на обеих сторонах",
    one: "Совпадают на одной стороне",
    alike: "Ни на одной, но две дальние наклейки совпадают",
    differ: "Ни на одной, и две дальние наклейки разные",
  },
  name: {
    edges: "Только рёбра",
    bar: "Полоска",
    "lights-block": "Фары и блок",
    "lights-opposite": "Только фары, внутри противоположный цвет",
    "lights-neighbour": "Только фары, внутри не противоположный",
    "two-blocks": "Два блока",
    "block-near": "Один блок, у ближнего угла",
    "block-far": "Один блок, у дальнего угла",
    nothing: "Без блоков",
    "far-blocks": "Один или два блока, дальние углы разные",
    "far-plain": "Без блоков, дальние углы разные",
  },
  token: {
    bar: "Одна сторона — полоска",
    "no-bar-both": "Полоски нет, обе середины противоположны углам по цвету",
    "no-bar-one": "Полоски нет, одна середина противоположна углам по цвету",
    "no-bar-none":
      "Полоски нет, и ни одна середина не противоположна углам по цвету",
    "run-one": "четыре подряд чередуются, но только с одного края",
    "run-all": "чередуются все шесть наклеек",
    "run-none": "четыре подряд не чередуются ни с одного края",
    "middle-opposite": "вторая середина противоположна углам по цвету",
    "middle-neighbour": "вторая середина не противоположна углам",
    "no-block": "Блока рядом нет",
    near: "Блок у ближнего угла",
    far: "Блок у дальнего угла",
    "both-near": "Оба у ближнего угла",
    "both-far": "Оба у дальних углов",
    "near-and-far": "Один у ближнего угла, другой у дальнего",
    "one-near": "Один блок, у ближнего угла",
    "one-far": "Один блок, у дальнего угла",
    "run-middle": "Без двух крайних остальные четыре чередуются",
    "run-ends": "Без ближнего угла остальные четыре чередуются",
    "no-run": "Ни то ни другое",
    "inside-opposite": "между фарами противоположный цвет",
    "inside-neighbour": "между фарами не противоположный",
    three: "Три цвета на боках",
    four: "Четыре цвета на боках",
    "third-opposite":
      "Третья наклейка этой стороны противоположна блоку по цвету",
    "third-neighbour": "Третья наклейка этой стороны не противоположна блоку",
    run: "четыре наклейки чередуются",
    "no-run-at-all": "четырёх чередующихся нет",
    "meet-far": "дальний угол противоположен по цвету середине рядом",
    "meet-near": "ближний угол противоположен по цвету середине рядом",
  },
  hint: {
    "bar-side": "Слева или справа — сторона полоски.",
    "block-side": "Слева или справа — сторона блока.",
    "lights-side": "Слева или справа — сторона фар.",
    "middle-side": "Слева или справа — сторона этой середины.",
    "end-side": "Слева или справа — край, с которого они чередуются.",
    "corner-side":
      "Слева или справа — сторона с двумя противоположными цветами.",
    "near-side": "Слева или справа — сторона ближнего блока.",
    "far-opposite":
      "Слева или справа — дальний угол, который противоположен своему блоку по цвету.",
  },
  side: { left: "слева", right: "справа" },
  opposite: "Противоположные цвета",
  practise: "Тренировать эти случаи",
  next: (name) => `Дальше: ${name}`,
};

export const lessonWords = { en, ru };
