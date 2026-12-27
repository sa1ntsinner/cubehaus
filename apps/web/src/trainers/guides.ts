import type { Language, TrainerId } from "./words";

/**
 * The trainers' guides: one per trainer, short, in English and in Russian, each written
 * for its own readers. A guide is a list of blocks; `code` between backticks is set as
 * moves. Every figure and every example here is checked against the cube model in
 * guides.test.ts: an example's moves are played, and the tables are drawn from the model
 * when the guide is shown, never written down.
 */
export type Example = {
  /** The scramble as the cube is held, the cross colour at the bottom. */
  held: string;
  cross: string;
  /** The xcross and the slot it fills, where the example has one. */
  xcross?: { slot: "FR" | "FL" | "BL" | "BR"; moves: string };
  /** A pair solved after the cross, where the example has one. */
  after?: { slot: "FR" | "FL" | "BL" | "BR"; moves: string };
  /** A piece followed through the cross: its place at the start and after each move. */
  track?: {
    slot: "FR" | "FL" | "BL" | "BR";
    piece: "corner" | "edge";
    path: readonly string[];
  };
};

export const EXAMPLES = {
  free: {
    held: "B2 U2 B2 L B2 U2 D F R2 U F' U'",
    cross: "R' F D' F2 B2",
    xcross: { slot: "BR", moves: "R' F D' F2 B2" },
  },
  plus: {
    held: "L D2 F L B' U2 B' R' F' D L D'",
    cross: "U L F' R2 D' B",
    xcross: { slot: "BR", moves: "F L' D R' F' B2 D2" },
    after: { slot: "FR", moves: "U F' U' F" },
    track: {
      slot: "BR",
      piece: "edge",
      path: ["UL", "UB", "UB", "UB", "UB", "UB", "BL"],
    },
  },
} as const satisfies Record<string, Example>;

/**
 * What a guide says of the keys is written `[[with a keyboard|without one]]`: a phone reads
 * nothing about keys it does not have.
 */
export const readFor = (text: string, keys: boolean): string =>
  text.replace(/\[\[(.*?)\|(.*?)\]\]/g, (_, typed: string, touched: string) =>
    keys ? typed : touched,
  );

export type Block =
  | { h: string }
  | { p: string }
  | { steps: readonly string[] }
  | { table: "oll" }
  /** The screens of a lesson (PllLesson.tsx). */
  | { lesson: "pll" }
  | {
      example: keyof typeof EXAMPLES;
      lines: readonly (readonly [string, string])[];
    }
  | {
      links: readonly { href: string; title: string; note: string }[];
    };

const SARAH = "https://sarah.cubing.net/3x3x3/pll-recognition-guide";
const CUBEFREAK = "https://cubefreak.net/speed/cfop/cross.php";

const ex = EXAMPLES;

const enCube: readonly Block[] = [
  { h: "On the cube" },
  {
    steps: [
      "Make the scramble on the screen without looking at the case.",
      "Hold [[Space or the screen|the screen]], then look at the cube and let go: the clock starts.",
      "Solve the case, with a last turn of the top if it needs one. [[Press any key or tap|Tap]] to stop.",
      "If the algorithm went wrong, [[press M|mark the attempt]]: it is not counted as a success.",
    ],
  },
  {
    p: "You are asked the cases you are learning or know, the weak ones more often. If you have marked none yet, you are asked the whole set.[[ Space brings the next scramble, ← goes back, S repeats the ones named under the time.|]]",
  },
];

const en: Record<TrainerId, { title: string; blocks: readonly Block[] }> = {
  cross: {
    title: "Cross",
    blocks: [
      { p: "Plan the whole cross, then make it without looking." },
      { h: "Planning" },
      {
        steps: [
          "Find the four edges of the cross colour.",
          "Place them round the bottom in the order of the centres. They need not match the centres yet: one turn of the bottom layer does that at the end.",
          "Plan moves you can make without turning the cube in your hands.",
          "Go through the plan once in your head.",
        ],
      },
      { h: "Making it" },
      {
        p: "Look away, make the moves, then look at the cube and say whether the cross is solved. If an edge is wrong, find the move where you lost it.",
      },
      { h: "With the pair" },
      {
        p: "When you can make the cross without looking, follow one F2L pair too: a corner and the edge that goes in with it. The exercise “Follow a pair” asks where both end up.",
      },
      { h: "How to practise" },
      {
        steps: [
          "If the whole cross is too much, start with crosses of five moves or fewer.",
          "When you solve 9 of 10, take one move more.",
          "At first look as long as you need. Then give yourself 15 seconds.[[ I changes it.|]]",
          "After each attempt, play the shortest cross on the screen and compare it with yours.",
        ],
      },
      {
        links: [
          {
            href: CUBEFREAK,
            title: "Cubefreak: Cross",
            note: "Planning the cross and what comes after it.",
          },
        ],
      },
    ],
  },
  xcross: {
    title: "X-cross",
    blocks: [
      {
        p: "An X-cross is the cross and one F2L pair solved together. Plan it whole before the first move.",
      },
      { h: "Choosing the pair" },
      {
        steps: [
          "Plan the cross first.",
          "Look for a corner and an edge of one pair that stand together, or that a cross move brings together.",
          "Take a pair whose slot the cross moves leave alone until the end.",
          "One or two extra moves are worth a pair. Four or five are not: make the cross, then the pair.",
        ],
      },
      { h: "Keeping the pair" },
      {
        steps: [
          "Solve it with the cross. Change the order of the cross moves, or the side an edge comes down on, until they put the pair in too.",
          "Or lift it. Move the joined pair to the top layer, make the cross, then insert the pair.",
        ],
      },
      { h: "A pair for free" },
      {
        example: "free",
        lines: [
          ["Scramble, the cross colour at the bottom", ex.free.held],
          ["Cross and the back right pair", ex.free.xcross.moves],
        ],
      },
      { p: "These five moves are a shortest cross, and they solve the pair." },
      { h: "A pair for one move" },
      {
        example: "plus",
        lines: [
          ["Scramble", ex.plus.held],
          ["Cross", ex.plus.cross],
          ["X-cross, back right pair", ex.plus.xcross.moves],
        ],
      },
      {
        p: "The cross takes six moves, the X-cross seven. They differ from the first move.",
      },
      { h: "How to practise" },
      {
        steps: [
          "Start at Free pair with no time limit. Find the pair the cross solves.",
          "Go on to +1, then to the levels by length.",
          "When your plans come out right, set the limit to 15 seconds.[[ I changes it.|]]",
          "After the answer, play the shortest solution and follow the two marked pieces.",
        ],
      },
      {
        links: [
          {
            href: CUBEFREAK,
            title: "Cubefreak: Cross",
            note: "Planning the cross and what comes after it.",
          },
        ],
      },
    ],
  },
  f2l: {
    title: "F2L",
    blocks: [
      { h: "Cases" },
      {
        p: "Set up one pair on your cube and solve it. A case's number chooses it in all four slots, a card in one.",
      },
      { h: "Order" },
      {
        p: "The cross is made and two to four pairs are left. Pick the pair you would solve first. Then see each pair's best insertion, its time and what it sets up next. Within 0.3 s of the fastest is close. A missed position comes back.",
      },
      { h: "Free slots" },
      {
        p: "Find how an open slot helps this pair: the pair goes in through it, or a piece waits there. The answer shows how much time that saves.",
      },
      { h: "Keyhole" },
      {
        p: "In a keyhole you turn D, put a piece in through an open slot and turn D back. In a pseudo pair the corner and the edge are of different pairs: they go in together, and turning D back puts them right. Solve the position on your cube, then compare the two ways.",
      },
    ],
  },
  pair: {
    title: "Follow a pair",
    blocks: [
      {
        p: "Before the first move, know where the corner and the edge of a pair will be after the cross.",
      },
      { h: "Following a piece" },
      {
        steps: [
          "Plan the cross and keep to it.",
          "Choose one piece and go through the cross move by move. The piece moves only when a face it is on turns.",
          "Follow the corner first, then the edge.",
          "Name the place the piece ends in and where one sticker faces. For the corner, take the sticker of the cross colour.",
        ],
      },
      { h: "An edge followed" },
      {
        example: "plus",
        lines: [
          ["Scramble", ex.plus.held],
          ["Cross", ex.plus.cross],
        ],
      },
      {
        p: `The edge of the back right pair starts at ${ex.plus.track.path[0]}. \`U\` takes it to ${ex.plus.track.path[1]}. The next four moves leave it there. \`B\` takes it to ${ex.plus.track.path[6]}. After this cross the front right pair is the quickest: \`${ex.plus.after.moves}\`.`,
      },
      { h: "Where to look in inspection" },
      {
        p: "Check the two back slots and the back corners at the bottom. You will not see them while you solve.",
      },
      { h: "How to practise" },
      {
        steps: [
          "One piece: name its place, then where it faces as well.",
          "Pair: follow both pieces, after the shortest cross or your own.",
          "Best pair: say which pair is the quickest after the cross.",
          "After the cross: take one short look, then choose.",
        ],
      },
      {
        links: [
          {
            href: CUBEFREAK,
            title: "Cubefreak: Cross",
            note: "Following a pair during the cross.",
          },
        ],
      },
    ],
  },
  pll: {
    title: "PLL from two sides",
    blocks: [
      { lesson: "pll" },
      { h: "In the exercise" },
      {
        steps: [
          "“Practise these” on a shape’s page asks that shape alone. For all of them again choose “All cases” in the exercise.",
          "Look-alikes: you choose among the few cases that are easy to mix up. [[Pick one by its digit, or tap it.|Tap yours.]]",
          "After a wrong answer only the stickers that differ stay bright. Find them in the picture.",
          "Full set: name the case among all 21. Go on to it when the look-alikes are easy.",
        ],
      },
      ...enCube,
      {
        links: [
          {
            href: SARAH,
            title: "Sarah's Cubing Site: 2-Side PLL Recognition Guide",
            note: "The same looks in another order.",
          },
        ],
      },
    ],
  },
  oll: {
    title: "OLL from one angle",
    blocks: [
      {
        p: "Read the top colour in this order, without turning the cube.",
      },
      {
        steps: [
          "If all four corners show the top colour, look under All corners up.",
          "Otherwise the edges on top: none is a dot, two opposite a line, two adjacent an L, all four a cross.",
          "The corners on top: how many there are, and where.",
          "The sides: where the top colour shows on them. The front is the lower edge of a picture.",
        ],
      },
      { table: "oll" },
      { h: "In the exercise" },
      {
        steps: [
          "Look-alikes: you choose among the few cases that are easy to mix up. [[Pick one by its digit, or tap it.|Tap yours.]]",
          "After a wrong answer only the stickers that differ stay bright. Find them in the picture.",
          "Full set: [[type the number and Enter|pick the number]] among all 57.",
        ],
      },
      ...enCube,
    ],
  },
  coll: {
    title: "COLL on the cube",
    blocks: [
      {
        p: "COLL solves the last layer's corners when its edges already show the top colour. After it only the edges are left to swap, or nothing.",
      },
      {
        p: "Recognise it by the corners: first the shape the top colour makes on them, then the colours on their sides.",
      },
      ...enCube,
    ],
  },
  more: {
    title: "More sets on the cube",
    blocks: [
      ...enCube,
      { h: "EG-2 or Anti-CLL" },
      {
        p: "On the 2×2 these two sets are the same cases. Learn EG-2's own algorithms, or play the CLL you know and then `R2 F2 R2`. That is about two turns and 0.2 s longer; on S 4 and O 1, more than half a second.",
      },
    ],
  },
  slow: {
    title: "Metronome",
    blocks: [
      {
        p: "Make one turn on each tick and do not stop. While your hands turn, look for the next piece.",
      },
      {
        steps: [
          "Scramble your cube and inspect it.",
          "Hold, then let go: the ticks start, and your first turn is on the first one.",
          "[[Press any key or tap|Tap]] to stop.",
        ],
      },
      { h: "The number" },
      {
        p: "It counts the ticks. With no pause there are as many as the turns you make, about 60 with CFOP. Every tick you wait adds one.",
      },
      { h: "The rate" },
      {
        p: "The first rate is about 60 % of your own pace. Five solves in a row within 70 ticks, and a faster rate lights up. If you cannot keep up, a slower one does.[[ ↑ and ↓ change the rate, ← and → walk the scrambles, I switches inspection.|]]",
      },
    ],
  },
};

const ruCube: readonly Block[] = [
  { h: "На кубе" },
  {
    steps: [
      "Сделайте скрамбл с экрана, не глядя на случай.",
      "Зажмите [[пробел или экран|экран]], потом посмотрите на куб и отпустите: время пошло.",
      "Соберите случай, с последним поворотом верха, если он нужен. [[Нажмите любую клавишу или коснитесь экрана|Коснитесь экрана]], чтобы остановить время.",
      "Если алгоритм сорвался, [[нажмите M|отметьте попытку]]: удачной она не считается.",
    ],
  },
  {
    p: "Выпадают случаи, которые вы учите или знаете, слабые чаще. Если вы ещё ни одного не отметили, выпадает весь набор.[[ Пробел даёт следующий скрамбл, ← возвращает назад, S повторяет случаи, названные под временем.|]]",
  },
];

const ru: typeof en = {
  cross: {
    title: "Крест",
    blocks: [
      { p: "Спланируйте весь крест, потом соберите его не глядя." },
      { h: "Планирование" },
      {
        steps: [
          "Найдите четыре ребра цвета креста.",
          "Ставьте их вокруг низа в том же порядке, что и центры. С центрами они пока могут не совпадать: в конце их совместит один поворот нижнего слоя.",
          "Планируйте ходы, для которых не нужно поворачивать весь куб.",
          "Пройдите план в уме один раз.",
        ],
      },
      { h: "Сборка" },
      {
        p: "Отведите взгляд, сделайте ходы, потом посмотрите на куб и отметьте, собран ли крест. Если ребро не на месте, найдите ход, на котором вы его потеряли.",
      },
      { h: "С парой" },
      {
        p: "Когда крест выходит не глядя, следите и за одной парой F2L: углом и ребром, которые вставляют вместе. Упражнение «Следить за парой» спрашивает, где они окажутся.",
      },
      { h: "Как тренироваться" },
      {
        steps: [
          "Если весь крест пока не выходит, начните с крестов в пять ходов и меньше.",
          "Когда собираете 9 из 10, берите на ход больше.",
          "Сначала смотрите сколько нужно. Потом дайте себе 15 секунд.[[ Её меняет I.|]]",
          "После каждой попытки посмотрите на экране кратчайший крест и сравните со своим.",
        ],
      },
      {
        links: [
          {
            href: CUBEFREAK,
            title: "Cubefreak: Cross",
            note: "Как планировать крест и что делать после него (на английском).",
          },
        ],
      },
    ],
  },
  xcross: {
    title: "X-кросс",
    blocks: [
      {
        p: "X-кросс — это крест и одна пара F2L, собранные вместе. Спланируйте его целиком до первого хода.",
      },
      { h: "Выбор пары" },
      {
        steps: [
          "Сначала спланируйте крест.",
          "Ищите угол и ребро одной пары, которые стоят вместе или сходятся от хода креста.",
          "Берите пару, слот которой ходы креста не трогают до самого конца.",
          "Один-два лишних хода за пару — выгодно. Четыре-пять — нет: соберите крест, потом пару.",
        ],
      },
      { h: "Как сохранить пару" },
      {
        steps: [
          "Собрать вместе с крестом. Меняйте порядок ходов креста или сторону, по которой опускается ребро, пока они не вставят и пару.",
          "Или поднять. Выведите готовую пару в верхний слой, соберите крест, потом вставьте её.",
        ],
      },
      { h: "Готовая пара" },
      {
        example: "free",
        lines: [
          ["Скрамбл, цвет креста внизу", ex.free.held],
          ["Крест и задняя правая пара", ex.free.xcross.moves],
        ],
      },
      { p: "Эти пять ходов — кратчайший крест, и они же собирают пару." },
      { h: "Пара за один ход" },
      {
        example: "plus",
        lines: [
          ["Скрамбл", ex.plus.held],
          ["Крест", ex.plus.cross],
          ["X-кросс, задняя правая пара", ex.plus.xcross.moves],
        ],
      },
      {
        p: "Крест занимает шесть ходов, X-кросс семь. Они расходятся с первого хода.",
      },
      { h: "Как тренироваться" },
      {
        steps: [
          "Начните с уровня «Готовая пара» без лимита времени. Найдите пару, которую собирает крест.",
          "Переходите к «+1», потом к уровням по длине.",
          "Когда планы начнут сходиться, поставьте лимит 15 секунд.[[ Его меняет I.|]]",
          "После ответа посмотрите кратчайшее решение и проследите за двумя отмеченными деталями.",
        ],
      },
      {
        links: [
          {
            href: CUBEFREAK,
            title: "Cubefreak: Cross",
            note: "Как планировать крест и что делать после него (на английском).",
          },
        ],
      },
    ],
  },
  f2l: {
    title: "F2L",
    blocks: [
      { h: "Случаи" },
      {
        p: "Поставьте на кубе одну пару и соберите её. Номер случая выбирает его во всех четырёх слотах, карточка — в одном.",
      },
      { h: "Порядок" },
      {
        p: "Крест собран, осталось от двух до четырёх пар. Выберите пару, которую собрали бы первой. Потом посмотрите лучшую вставку каждой пары, её время и что она даёт дальше. В пределах 0.3 с от самой быстрой — близко. Ошибочная позиция вернётся.",
      },
      { h: "Свободные слоты" },
      {
        p: "Найдите, чем паре поможет свободный слот: пара входит через него или деталь ждёт там. Ответ покажет, сколько времени это экономит.",
      },
      { h: "Кейхол" },
      {
        p: "В кейхоле вы поворачиваете D, вставляете деталь через свободный слот и возвращаете D. В псевдопаре угол и ребро из разных пар: они входят вместе, а возврат D ставит их на место. Соберите позицию на своём кубе, потом сравните оба способа.",
      },
    ],
  },
  pair: {
    title: "Следить за парой",
    blocks: [
      {
        p: "До первого хода знайте, где окажутся угол и ребро пары после креста.",
      },
      { h: "Как следить за деталью" },
      {
        steps: [
          "Спланируйте крест и не меняйте его.",
          "Выберите одну деталь и пройдите крест ход за ходом. Деталь двигается, только когда поворачивается грань, на которой она стоит.",
          "Сначала ведите угол, потом ребро.",
          "Назовите место, куда пришла деталь, и куда смотрит одна наклейка. У угла берите наклейку цвета креста.",
        ],
      },
      { h: "Пример: ребро" },
      {
        example: "plus",
        lines: [
          ["Скрамбл", ex.plus.held],
          ["Крест", ex.plus.cross],
        ],
      },
      {
        p: `Ребро задней правой пары стоит на ${ex.plus.track.path[0]}. \`U\` переводит его на ${ex.plus.track.path[1]}. Следующие четыре хода его не трогают. \`B\` переводит его на ${ex.plus.track.path[6]}. После этого креста быстрее всего передняя правая пара: \`${ex.plus.after.moves}\`.`,
      },
      { h: "Куда смотреть на инспекции" },
      {
        p: "Проверьте два задних слота и нижние задние углы. Во время сборки вы их не увидите.",
      },
      { h: "Как тренироваться" },
      {
        steps: [
          "Одна деталь: назовите её место, потом ещё и куда она смотрит.",
          "Пара: ведите обе детали, после кратчайшего креста или своего.",
          "Лучшая пара: скажите, какая пара быстрее всего после креста.",
          "После креста: один короткий взгляд, потом выбор.",
        ],
      },
      {
        links: [
          {
            href: CUBEFREAK,
            title: "Cubefreak: Cross",
            note: "Как следить за парой во время креста (на английском).",
          },
        ],
      },
    ],
  },
  pll: {
    title: "PLL по двум сторонам",
    blocks: [
      { lesson: "pll" },
      { h: "В упражнении" },
      {
        steps: [
          "«Тренировать эти случаи» на странице фигуры спрашивает только её. Чтобы снова спрашивали все, выберите в упражнении «Все случаи».",
          "«Похожие»: выбор из нескольких случаев, которые легко спутать. [[Выберите цифрой или нажатием.|Нажмите на свой.]]",
          "После ошибки яркими остаются только наклейки, которые различаются. Найдите их на картинке.",
          "«Весь набор»: назовите случай из всех 21. Переходите к нему, когда похожие уже не путаются.",
        ],
      },
      ...ruCube,
      {
        links: [
          {
            href: SARAH,
            title: "Sarah's Cubing Site: 2-Side PLL Recognition Guide",
            note: "Те же рисунки в другом порядке (на английском).",
          },
        ],
      },
    ],
  },
  oll: {
    title: "OLL с одного ракурса",
    blocks: [
      {
        p: "Смотрите на верхний цвет в таком порядке, не поворачивая куб.",
      },
      {
        steps: [
          "Если все четыре угла показывают верхний цвет, смотрите «Все углы вверх».",
          "Иначе рёбра сверху: ни одного — точка, два напротив — палка, два рядом — галка, все четыре — крест.",
          "Углы сверху: сколько их и где они.",
          "Бока: где на них виден верхний цвет. Нижний край картинки — передняя сторона.",
        ],
      },
      { table: "oll" },
      { h: "В упражнении" },
      {
        steps: [
          "«Похожие»: выбор из нескольких случаев, которые легко спутать. [[Выберите цифрой или нажатием.|Нажмите на свой.]]",
          "После ошибки яркими остаются только наклейки, которые различаются. Найдите их на картинке.",
          "«Весь набор»: [[введите номер и Enter|выберите номер]] из всех 57.",
        ],
      },
      ...ruCube,
    ],
  },
  coll: {
    title: "COLL на кубе",
    blocks: [
      {
        p: "COLL собирает углы последнего слоя, когда его рёбра уже показывают верхний цвет. После него остаётся переставить только рёбра или ничего.",
      },
      {
        p: "Узнавайте по углам: сначала фигура, которую верхний цвет образует на них, потом цвета на их боках.",
      },
      ...ruCube,
    ],
  },
  more: {
    title: "Другие наборы на кубе",
    blocks: [
      ...ruCube,
      { h: "EG-2 или Anti-CLL" },
      {
        p: "На 2×2 это одни и те же случаи. Выучите алгоритмы EG-2 или сделайте знакомый CLL и после него `R2 F2 R2`. Это примерно на два хода и 0.2 с дольше, а на S 4 и O 1 больше чем на полсекунды.",
      },
    ],
  },
  slow: {
    title: "Метроном",
    blocks: [
      {
        p: "Делайте один поворот на каждый щелчок и не останавливайтесь. Пока руки крутят, ищите следующую деталь.",
      },
      {
        steps: [
          "Перемешайте куб и осмотрите его.",
          "Зажмите и отпустите: пошли щелчки, на первый из них ваш первый поворот.",
          "[[Нажмите любую клавишу или коснитесь экрана|Коснитесь экрана]], чтобы остановить.",
        ],
      },
      { h: "Число" },
      {
        p: "Оно считает щелчки. Без пауз их столько же, сколько ваших поворотов, при CFOP около 60. Каждый щелчок ожидания добавляет один.",
      },
      { h: "Темп" },
      {
        p: "Первый темп — около 60 % вашего собственного. Пять сборок подряд не больше чем в 70 щелчков — и загорится темп быстрее. Если вы не успеваете, загорится медленнее.[[ ↑ и ↓ меняют темп, ← и → листают скрамблы, I включает и выключает инспекцию.|]]",
      },
    ],
  },
};

export const GUIDES: Record<Language, typeof en> = { en, ru };
