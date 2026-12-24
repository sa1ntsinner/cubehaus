import type { Know } from "./know";
import type { IdeaId, Lesson, PartId } from "./parts";

/** The letters of a move that turn something else than one side. */
export const LETTERS = [
  "f",
  "r",
  "l",
  "u",
  "d",
  "b",
  "M",
  "E",
  "S",
  "x",
  "y",
  "z",
] as const;
export type Letter = (typeof LETTERS)[number];

/** A set's name inside a sentence: words are written small, `PLL left hand` as it is. */
const setInside = (name: string): string =>
  name.replace(/^Parity\b/, "parity").replace(/^Second\b/, "the second");

const en = {
  title: "Practice",
  part: { cross: "Cross", f2l: "F2L", oll: "OLL", pll: "PLL" } as Record<
    PartId,
    string
  >,
  know: { new: "New", learning: "Learning", known: "Known" } as Record<
    Know,
    string
  >,
  knowCase: "How well I know this case",
  /** The words over a part's cases: which of them are shown. */
  filter: "Show the cases that are",
  all: "All",
  only: {
    new: "Learn only new ones",
    learning: "Practise what I am learning",
    known: "Practise what I know",
  } as Record<Know, string>,
  learn: {
    cross: "Learn the cross",
    f2l: "Learn F2L",
    oll: "Learn OLL",
    pll: "Learn PLL",
  } as Record<PartId, string>,
  goOn: {
    cross: "Go on with the cross",
    f2l: "Go on with F2L",
    oll: "Go on with OLL",
    pll: "Go on with PLL",
  } as Record<PartId, string>,
  learnSet: (name: string) => `Learn ${setInside(name)}`,
  goOnSet: (name: string) => `Go on with ${setInside(name)}`,
  practiseSet: (name: string) => `Practise ${setInside(name)}`,
  practise: (names: string) => `Practise ${names}`,
  tryIt: "Try it",
  again: "Again",
  skip: "Skip",
  finished: "Done",
  start: "Start",
  stop: "Stop",
  show: "Show me",
  notYet: "Not yet",
  worked: "It worked",
  play: "Play it on the cube",
  upTo: (move: string) => `Up to ${move}`,
  takeBack: (word: string) => `Take back: ${word}`,
  /** What to do before the set-up, by how the last try left the cube. */
  setUp: {
    solved: "Make these moves on a solved cube",
    f2l: {
      made: "First two layers solved? Make these moves",
      mixed: "Solve the first two layers your own way, then make these moves",
    },
    cross: {
      made: "Cross made? Make these moves",
      mixed: "Make the cross your own way, then make these moves",
    },
    /** The last case was made, and this one needs no more of the cube than it left. */
    asItIs: "Now make these moves",
    whole: "Solve the cube, then make these moves",
  },
  hold: (top: string, front: string) => `${top} on top, ${front} in front`,
  /** The picture of another slot is drawn from that slot's corner. */
  seen: (left: string, right: string) =>
    `The picture has ${left} on the left, ${right} on the right`,
  /** After the set-up, while there is no clock yet. */
  yours: {
    cross: "Then make the cross again yourself",
    f2l: "Then solve the pair yourself",
    oll: "Then make the top one colour yourself",
    pll: "Then finish the cube yourself",
    corners: "Then solve the top corners yourself",
    lastPair: "Put the pair in for a one-colour top",
    block: "Then finish the second block yourself",
    centres: "Then solve the centres yourself",
    edges: "Then join the edges yourself",
    rest: "Then solve it yourself",
  },
  /** The same once there is a clock: when to press, and what to do then. */
  yoursTimed: {
    cross: "Then press Start and make the cross again",
    f2l: "Then press Start and put the pair in",
    oll: "Then press Start and make the top one colour",
    pll: "Then press Start and finish the cube",
    corners: "Then press Start and solve the top corners",
    lastPair: "Then press Start and put the pair in for a one-colour top",
    block: "Then press Start and finish the second block",
    centres: "Then press Start and solve the centres",
    edges: "Then press Start and join the edges",
    rest: "Then press Start and solve it",
  },
  /** After so many right tries today: three rest a case until another day. */
  right: (n: number): string =>
    n >= 3
      ? "Enough for today"
      : n === 2
        ? "Do it once more today"
        : "Do it twice more today",
  /** What a letter past the six sides turns, said until the case has gone right once. */
  letters: {
    f: "is F together with the layer behind it",
    r: "is R together with the layer beside it",
    l: "is L together with the layer beside it",
    u: "is U together with the layer under it",
    d: "is D together with the layer over it",
    b: "is B together with the layer before it",
    M: "is the middle layer between L and R, turned the way L turns",
    E: "is the middle layer between U and D, turned the way D turns",
    S: "is the middle layer between F and B, turned the way F turns",
    x: "is the whole cube, turned the way R turns",
    y: "is the whole cube, turned the way U turns",
    z: "is the whole cube, turned the way F turns",
  } as Record<Letter, string>,
  /** A big cube: `3Rw`, and `2R` or `3R`, one layer counted from its side. */
  threeWide: (side: string) => `is ${side} together with two layers beside it`,
  oneLayer: (side: string, nth: number) =>
    `is the ${nth === 2 ? "second" : "third"} layer from ${side}, alone`,
  progress: (done: number, all: number) => `${done} of ${all} done`,
  ideas: { put: "Insert", join: "Join", out: "Take out" } as Record<
    IdeaId,
    string
  >,
  ideasTitle: "How a pair is made",
  lesson: {
    put: "This corner and edge are together: a pair. Put it into the grey place at the front right. That place is called a slot.",
    join: "Both are on top, but apart. Hide the corner, bring the edge over, and they join. Then put the pair in.",
    out: "A corner or an edge can be stuck in the slot. Here it is the edge: take it out to the top, make the pair and put it in.",
    oll: "The first two layers are solved. OLL makes the whole top one colour: the cross first, then the corners. To begin with, ten algorithms are enough.",
    pll: "The top is one colour. PLL puts its pieces in their places: the corners first, then the edges. To begin with, six algorithms are enough.",
  } as Record<Lesson, string>,
  crossTitle: "Steps",
  /** For a person who came with a cross: one press, and one to take it back. */
  crossMade: "I can make a cross",
  crossKnown: "The cross is Known",
  step: (moves: number | null) =>
    moves === null ? "Eyes closed" : `${moves} moves`,
  stepSay: (moves: number | null, colour: string) =>
    moves === null
      ? "Plan the whole cross, close your eyes and make it."
      : moves === 3
        ? `The cross: four ${colour} edges round the ${colour} centre. The other colour of each edge matches the centre beside it. Here it is three moves away.`
        : `The cross is ${{ 4: "four", 5: "five", 6: "six" }[moves]} moves away. Here is one way to it.`,
  first: { oll: "These ten first", pll: "These six first" },
  firstOnly: { oll: "First ten", pll: "First six" },
  faster: "Faster",
  done: "Done",
  rested: "All of this went right three times today",
  find: "Find",
  findLabel: "Find a set, a case or an exercise",
  findIn: "PLL, Jb, OLL 27, time attack",
  nothing: "Nothing by that name",
  recent: "Exercises",
  keysOpen: "Keys",
  allCases: "All cases",
  cases: "Cases",
  slot: "Slot",
  undo: "Undo",
  markMany: "Mark many at once",
  markWhich: "Which cases",
  markAs: "Mark them as",
  mark: (n: number) => `Mark ${n} cases`,
  marked: (n: number, know: string) => `${n} cases are now ${know}`,
  cancel: "Cancel",
  also: "Every day",
  weak: "Weak spots",
  weakCases: "Weak cases",
  plan: "Plan for the day",
  keys: [
    ["1 2 3 4", "Cross, F2L, OLL, PLL"],
    ["Q W E", "The three worst cases"],
    ["Shift+KeyQ", "Practise the three worst cases"],
    ["A S D F", "Your exercises"],
    ["Z", "The set you are learning"],
    ["Enter", "The filled button"],
    ["/", "Find a set or an exercise"],
    ["P", "Play the moves on the cube"],
    [", .", "One move back, one move on"],
    ["Space T", "Try the case, or try it again"],
    ["Space", "Hold, let go to start, press to stop"],
    ["Space", "After the stop: it worked"],
    ["M", "After the stop: not yet"],
    ["H", "Show the moves"],
    ["N", "After a miss: skip the case"],
    ["Z", "Take the last answer back"],
    ["1 2 3", "On a case: New, Learning, Known"],
    ["← →", "The case before, the next one"],
    ["↑ ↓", "Another algorithm"],
    ["G", "On a part: mark many cases at once"],
    ["Esc", "Back"],
  ] as [string, string][],
};
export type LearnWords = typeof en;

/** «41 случай», «57 случаев», «3 случая». */
const casesRu = (n: number) => {
  const [ten, one] = [n % 100, n % 10];
  if (ten > 10 && ten < 15) return "случаев";
  return one === 1 ? "случай" : one > 1 && one < 5 ? "случая" : "случаев";
};

/** A name that stands alone: `белый крест` is `Белый крест`. */
export const alone = (name: string): string =>
  name.charAt(0).toUpperCase() + name.slice(1);
/** A name inside a sentence: `Второй блок` is `второй блок`, and `Y`, `OLL 27` as they are. */
const inside = (name: string): string =>
  name.replace(/^[А-ЯЁ](?=[а-яё])/, (first) => first.toLowerCase());

const ru: LearnWords = {
  title: "Тренировка",
  part: { cross: "Крест", f2l: "F2L", oll: "OLL", pll: "PLL" },
  know: { new: "Не знаю", learning: "Учу", known: "Знаю" },
  knowCase: "Знаю ли я этот случай",
  filter: "Показать случаи",
  all: "Все",
  only: {
    new: "Учить только новые",
    learning: "Повторить то, что учу",
    known: "Повторить то, что знаю",
  },
  learn: {
    cross: "Учить крест",
    f2l: "Учить F2L",
    oll: "Учить OLL",
    pll: "Учить PLL",
  },
  goOn: {
    cross: "Продолжить крест",
    f2l: "Продолжить F2L",
    oll: "Продолжить OLL",
    pll: "Продолжить PLL",
  },
  learnSet: (name) => `Учить ${inside(name)}`,
  goOnSet: (name) => `Продолжить ${inside(name)}`,
  practiseSet: (name) => `Тренировать ${inside(name)}`,
  practise: (names) => `Тренировать ${inside(names)}`,
  tryIt: "Попробовать",
  again: "Ещё раз",
  skip: "Пропустить",
  finished: "Готово",
  start: "Старт",
  stop: "Стоп",
  show: "Показать",
  notYet: "Не вышло",
  worked: "Вышло",
  play: "Показать на кубе",
  upTo: (move) => `До хода ${move}`,
  takeBack: (word) => `Отменить: ${word}`,
  setUp: {
    solved: "Сделайте эти ходы на собранном кубе",
    f2l: {
      made: "Первые два слоя собраны? Сделайте эти ходы",
      mixed: "Соберите первые два слоя, как умеете, и сделайте эти ходы",
    },
    cross: {
      made: "Крест собран? Сделайте эти ходы",
      mixed: "Соберите крест, как умеете, и сделайте эти ходы",
    },
    asItIs: "Теперь сделайте эти ходы",
    whole: "Соберите куб и сделайте эти ходы",
  },
  hold: (top, front) => `${top} сверху, ${front} спереди`,
  seen: (left, right) => `На картинке ${left} слева, ${right} справа`,
  yours: {
    cross: "Потом соберите крест сами",
    f2l: "Потом вставьте пару сами",
    oll: "Потом сделайте верх одного цвета сами",
    pll: "Потом соберите куб сами",
    corners: "Потом соберите верхние углы сами",
    lastPair: "Вставьте пару: верх одного цвета",
    block: "Потом соберите второй блок сами",
    centres: "Потом соберите центры сами",
    edges: "Потом соберите рёбра сами",
    rest: "Потом решите сами",
  },
  yoursTimed: {
    cross: "Потом нажмите «Старт» и соберите крест",
    f2l: "Потом нажмите «Старт» и вставьте пару",
    oll: "Потом нажмите «Старт» и сделайте верх одного цвета",
    pll: "Потом нажмите «Старт» и соберите куб",
    corners: "Потом нажмите «Старт» и соберите верхние углы",
    lastPair: "Нажмите «Старт» и вставьте пару: верх одного цвета",
    block: "Потом нажмите «Старт» и соберите второй блок",
    centres: "Потом нажмите «Старт» и соберите центры",
    edges: "Потом нажмите «Старт» и соберите рёбра",
    rest: "Потом нажмите «Старт» и решите случай",
  },
  right: (n) =>
    n >= 3
      ? "На сегодня хватит"
      : n === 2
        ? "Повторите сегодня ещё раз"
        : "Повторите сегодня ещё два раза",
  letters: {
    f: "— это F вместе со слоем за ней",
    r: "— это R вместе с соседним слоем",
    l: "— это L вместе с соседним слоем",
    u: "— это U вместе со слоем под ней",
    d: "— это D вместе со слоем над ней",
    b: "— это B вместе со слоем перед ней",
    M: "— это средний слой между L и R, крутится как L",
    E: "— это средний слой между U и D, крутится как D",
    S: "— это средний слой между F и B, крутится как F",
    x: "— это весь куб, крутится как R",
    y: "— это весь куб, крутится как U",
    z: "— это весь куб, крутится как F",
  },
  threeWide: (side) => `— это ${side} вместе с двумя соседними слоями`,
  oneLayer: (side, nth) =>
    `— это только ${nth === 2 ? "второй" : "третий"} слой от ${side}`,
  progress: (done, all) => `Готово ${done} из ${all}`,
  ideas: { put: "Вставить", join: "Соединить", out: "Достать" },
  ideasTitle: "Как собрать пару",
  lesson: {
    put: "Угол и ребро уже вместе: это пара. Вставьте её на серое место спереди справа. Это место называют слотом.",
    join: "Оба наверху, но порознь. Спрячьте угол, подведите ребро, и они соединятся. Потом вставьте пару.",
    out: "Угол или ребро бывает заперто в слоте. Здесь это ребро: достаньте его наверх, соберите пару и вставьте.",
    oll: "Первые два слоя собраны. OLL делает весь верх одного цвета: сначала крест, потом углы. Для начала хватит десяти алгоритмов.",
    pll: "Верх уже одного цвета. PLL ставит его детали на места: сначала углы, потом рёбра. Для начала хватит шести алгоритмов.",
  },
  crossTitle: "Шаги",
  crossMade: "Я уже собираю крест",
  crossKnown: "Крест теперь «Знаю»",
  step: (moves) =>
    moves === null
      ? "Закрыв глаза"
      : moves > 4
        ? `${moves} ходов`
        : `${moves} хода`,
  stepSay: (moves, colour) =>
    moves === null
      ? "Продумайте весь крест, закройте глаза и соберите его."
      : moves === 3
        ? `Крест: четыре ${{ белый: "белых", жёлтый: "жёлтых", зелёный: "зелёных", синий: "синих", красный: "красных", оранжевый: "оранжевых" }[colour] ?? ""} ребра вокруг ${{ белый: "белого", жёлтый: "жёлтого", зелёный: "зелёного", синий: "синего", красный: "красного", оранжевый: "оранжевого" }[colour] ?? ""} центра. Второй цвет каждого ребра совпадает с центром сбоку. Здесь до креста три хода.`
        : `До креста ${{ 4: "четыре хода", 5: "пять ходов", 6: "шесть ходов" }[moves]}. Вот один путь.`,
  first: { oll: "Сначала эти десять", pll: "Сначала эти шесть" },
  firstOnly: { oll: "Первые десять", pll: "Первые шесть" },
  faster: "Быстрее",
  done: "Готово",
  rested: "Сегодня всё это вышло по три раза",
  find: "Найти",
  findLabel: "Найти набор, случай или упражнение",
  findIn: "PLL, Jb, OLL 27, тайм-атака",
  nothing: "Ничего с таким названием",
  recent: "Упражнения",
  keysOpen: "Клавиши",
  allCases: "Все случаи",
  cases: "Случаи",
  slot: "Слот",
  undo: "Отменить",
  markMany: "Отметить сразу много",
  markWhich: "Какие случаи",
  markAs: "Отметить как",
  mark: (n) => `Отметить ${n} ${casesRu(n)}`,
  marked: (n, know) => `${n} ${casesRu(n)} теперь «${know}»`,
  cancel: "Отмена",
  also: "На каждый день",
  weak: "Слабые места",
  weakCases: "Слабые случаи",
  plan: "План на день",
  keys: [
    ["1 2 3 4", "Крест, F2L, OLL, PLL"],
    ["Q W E", "Три худших случая"],
    ["Shift+KeyQ", "Тренировать три худших случая"],
    ["A S D F", "Ваши упражнения"],
    ["Z", "Набор, который учите"],
    ["Enter", "Главная кнопка"],
    ["/", "Найти набор или упражнение"],
    ["P", "Показать ходы на кубе"],
    [", .", "Ход назад, ход вперёд"],
    ["Space T", "Попробовать случай или ещё раз"],
    ["Space", "Держать, отпустить: старт, нажать: стоп"],
    ["Space", "После остановки: вышло"],
    ["M", "После остановки: не вышло"],
    ["H", "Показать ходы"],
    ["N", "После «не вышло»: пропустить случай"],
    ["Z", "Отменить последний ответ"],
    ["1 2 3", "В случае: не знаю, учу, знаю"],
    ["← →", "Случай до этого, следующий"],
    ["↑ ↓", "Другой алгоритм"],
    ["G", "В разделе: отметить сразу много случаев"],
    ["Esc", "Назад"],
  ],
};

export const learnWords: Record<"en" | "ru", LearnWords> = { en, ru };
