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
  | { table: "pll" | "oll" }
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
  {
    p: "The scramble sets up one case of the set on your own cube, turned by a random U before and after, so you meet it from any side and finish with your own last U turn. There is no inspection and no picture: you first see the case on the cube, as in a solve.",
  },
  {
    steps: [
      "Scramble your cube by the scramble, eyes on the screen.",
      "Hold [[Space or the screen|the screen]] and let go: the clock starts at your first look at the cube.",
      "Recognise the case, solve it with the last U turn, and [[press any key or tap|tap]] to stop.",
      "The case comes up with its picture, your algorithm and your usual time for it. [[M marks a wrong algorithm or a miss: it|A wrong algorithm or a miss can be marked: it]] does not count as a success.",
      "[[Space brings the next scramble; ← and → walk back and forth.|Next brings the next scramble.]] After three attempts the line under the time names the slowest cases[[, and S drills them again|]].",
    ],
  },
  {
    p: "An attempt here counts for the case everywhere: its page shows the same state and the same time[[, and R opens the results|]]. It takes the cases you are learning or know, or the whole set while there are none; weak cases and those you are about to forget come more often.",
  },
];

const en: Record<TrainerId, { title: string; blocks: readonly Block[] }> = {
  cross: {
    title: "Cross",
    blocks: [
      {
        p: "Use a real cube. You plan the whole cross in inspection and make it without looking, so your eyes are free for the first pair. Every move you still have to plan while turning costs more than a move you planned in inspection.",
      },
      { h: "Planning" },
      {
        steps: [
          "Find the four edges of the cross colour before you plan a single move.",
          "Place the edges relative to each other, not to the centres: each next to its neighbours in the order the side colours go round the cube. One turn of the bottom layer at the end lines all four up with the centres.",
          "Plan from the grip you solve in, with no rotations. Every move of the plan is one you can make from there.",
          "Go through the whole plan once in your head before you press.",
        ],
      },
      { h: "Making it" },
      {
        p: "Close your eyes or look away, make the moves, then look and answer. If you peek, you will not see where the plan broke.",
      },
      { h: "With the pair" },
      {
        p: "Once the cross comes out without looking, also follow where the first pair's corner and edge go while you make the cross. Cross + pair asks about both.",
      },
      { h: "How to practise" },
      {
        steps: [
          "If you do not plan the whole cross yet, start at ≤5. When 9 of 10 come out solved at a level, go up one. The long ones, 7 and 8, are where the most time is lost.",
          "While you learn, 8 to 12 seconds of inspection is normal. It comes down as planning gets quicker.",
          "Inspection is 15 seconds, as in a competition, with the calls at 8 and 12. For a cross with its pair take 30 or 60 seconds, or no limit, where the clock counts up; I steps through them. At a limit the clock holds at zero and waits for you. The time you spent looking is kept either way, and the line under the exercise shows it.",
          "After each attempt, play the shortest cross and compare it with yours.",
        ],
      },
      {
        links: [
          {
            href: CUBEFREAK,
            title: "Cubefreak: Cross",
            note: "Cross planning, looking ahead and the extended cross.",
          },
        ],
      },
    ],
  },
  xcross: {
    title: "X-cross",
    blocks: [
      {
        p: "An x-cross is the cross and one F2L pair solved together. It is planned in inspection and made without a pause. The skill is seeing, before the first move, a pair that the cross moves almost solve.",
      },
      { h: "When it pays" },
      {
        p: "The shortest x-cross is never shorter than the shortest cross. On most scrambles it costs one or two moves more. One or two moves for a whole pair is a good trade; four or five is not. If no pair comes cheaply, plan a plain cross and the first pair after it.",
      },
      { h: "Choosing the pair" },
      {
        steps: [
          "Plan the cross first. Know its moves before looking for a pair.",
          "Look for a corner and an edge that are already joined, or that one cross move joins.",
          "Prefer a pair whose slot the cross leaves free until the last moves.",
          "Check all four pairs. The nearest pair is not always the cheapest.",
        ],
      },
      { h: "Two ways to keep the pair" },
      {
        p: "Solve it with the cross: change the order of the cross moves, or the side one cross edge is brought down on, so that the same moves carry the pair into its slot. Or keep it out of the way: move a joined pair to the top layer first, make the cross under it, then insert.",
      },
      { h: "A pair for free" },
      {
        example: "free",
        lines: [
          ["Hold the cross colour at the bottom and scramble", ex.free.held],
          ["Cross and the back right pair", ex.free.xcross.moves],
        ],
      },
      {
        p: "The five moves of the shortest cross also solve the pair. Nothing is added; it only has to be seen.",
      },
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
        p: "Six moves for the cross, seven for the cross with a pair. The x-cross is not the cross with a move added: it is another route.",
      },
      { h: "How to practise" },
      {
        steps: [
          "Start at Free pair with no time limit. Find the pair the cross solves.",
          "Move to +1, then to the levels by length. Type the solution, or solve on a cube and compare.",
          "Bring the limit down to 15 seconds only when the plans come out right. With no limit the clock counts up; I steps through the lengths. The time you looked is kept either way: the line under the exercise gives the median plan.",
          "After each reveal, play the shortest answer and follow the two marked pieces.",
        ],
      },
      {
        links: [
          {
            href: CUBEFREAK,
            title: "Cubefreak: Cross",
            note: "Cross planning, looking ahead and the extended cross.",
          },
        ],
      },
    ],
  },
  f2l: {
    title: "F2L",
    blocks: [
      {
        h: "Cases",
        p: "Each case has four slots. Pick a number to practise all four, or choose individual cards. Times are estimates for the hand you use.",
      },
      { h: "Order" },
      {
        p: "A position after the cross with two to four pairs left. Pick the pair you would solve first. The app then shows every open pair in its order, with its best insertion, the time it takes and what it sets up next. Picking the fastest counts as best; within 0.3 s of it, as near. A missed position comes back later.",
      },
      { h: "Free slots" },
      {
        p: "One case with other slots still open. An open slot can be borrowed: the pair goes in through it, or a piece waits there. The answer is the base's best with those slots open, and how much it saves over the plain insertion.",
      },
      { h: "Keyhole" },
      {
        p: "Positions where a keyhole (a D turn through an open slot) or a pseudo pair (two pieces from different pairs inserted together, then the D layer turned back) beats the plain way. Solve it on your cube, then compare the two side by side.",
      },
    ],
  },
  pair: {
    title: "The first pair",
    blocks: [
      {
        p: "Tracking is knowing, before the first move, where a corner and its edge will be once the cross is made. The first pair then starts without a search, even after a plain cross.",
      },
      { h: "The method" },
      {
        steps: [
          "Plan the cross and fix its moves.",
          "Pick one piece. Go through the cross move by move. A move changes the piece only if the piece is on the turning face.",
          "Follow the corner first, then the edge. A corner has three stickers and is easier to keep in view.",
          "Name the result: the place, and where one sticker faces. For a corner, use the cross colour.",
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
        p: `The edge of the back right pair starts at ${ex.plus.track.path[0]}. \`U\` takes it to ${ex.plus.track.path[1]}. The next four moves do not turn a face it is on. \`B\` takes it to ${ex.plus.track.path[6]}. After this cross the front right pair is the quickest: \`${ex.plus.after.moves}\`.`,
      },
      { h: "Blind spots" },
      {
        p: "Before the first move, check the places that are hard to see during the solve: the two back slots and the bottom corners at the back. A piece found there in inspection costs nothing later.",
      },
      { h: "How to practise" },
      {
        steps: [
          "One piece: answer the place, then add the orientation.",
          "Pair: both pieces, with the solver's cross or your own.",
          "Best pair: decide which pair is quickest after the cross.",
          "After the cross: one short look at the cube, then choose. This is the habit for solves where the pair was not planned.",
        ],
      },
      {
        links: [
          {
            href: CUBEFREAK,
            title: "Cubefreak: Cross",
            note: "Tracking an F2L piece during the cross.",
          },
        ],
      },
    ],
  },
  pll: {
    title: "PLL from two sides",
    blocks: [
      {
        p: "A PLL can be named from the two sides already in view. Six stickers are enough: every pattern they can show belongs to exactly one case. Turning the cube to look at the other sides costs more time than any algorithm saves.",
      },
      { h: "What to read" },
      {
        steps: [
          "A bar: three stickers of one colour on a side.",
          "Headlights: the two outer stickers of a side match, the middle one differs.",
          "A block: the middle sticker matches one neighbour. Note whether the block is by the corner the sides share or at the far end.",
          "The two far ends: one colour or not.",
          "The odd sticker: the opposite colour of its neighbours, or a neighbouring colour.",
        ],
      },
      { h: "The order" },
      {
        p: "Look for the largest shape first: a bar, then headlights, then a block. One more fact from the list above settles the case. The table shows every pattern, grouped by the shapes on the two sides.",
      },
      { table: "pll" },
      { h: "How to practise" },
      {
        steps: [
          "Answer without the clock in mind until the answers are right.",
          "Look-alikes, the usual way: under the picture stand only the cases it is taken for, such as the four G perms, or Ja, Jb, Ra and Rb. [[Pick one by its digit, or tap it.|Tap yours.]] Cases you have mixed up yourself join them.",
          "After a wrong answer, the right case and yours stay side by side, with only the stickers that differ left bright. Find them in the picture, then [[press any key|tap]].",
          "All asks for the case among all 21, typed by name. Use it once the look-alikes are easy.",
          "Cases that are missed or slow come back more often. The list under the exercise names them.",
        ],
      },
      { h: "Solve" },
      ...enCube,
      {
        links: [
          {
            href: SARAH,
            title: "Sarah's Cubing Site: 2-Side PLL Recognition Guide",
            note: "Recognition by corner permutation, headlights and blocks.",
          },
        ],
      },
    ],
  },
  oll: {
    title: "OLL from one angle",
    blocks: [
      {
        p: "An OLL case is the set of last-layer stickers that show the top colour. From one angle the top face and two side rows are in view. They are enough: no two cases look the same from any angle.",
      },
      { h: "What to read" },
      {
        steps: [
          "The edges on top: none (a dot), two opposite (a line), two adjacent (an L shape), or all four (a cross).",
          "The corners on top: how many, and where.",
          "The side rows: where the top colour shows on the front and on the right. A corner that shows it neither on top nor on a visible side shows it on a hidden one.",
        ],
      },
      { h: "The groups" },
      {
        p: "The exercise can be limited to one group. Learn each group as shapes, not as numbers: the answer comes from the picture.",
      },
      { table: "oll" },
      { h: "How to practise" },
      {
        steps: [
          "Look-alikes, the usual way: under the picture stand only the cases with the same top, such as 18 and 19, and when the top alone is not enough their mirrors, such as 7, 8, 11 and 12. [[Pick one by its digit, or tap it.|Tap yours.]] Cases you have mixed up yourself join them.",
          "After a wrong answer, the right case and yours stay side by side, with only the stickers that differ left bright. [[Press any key|Tap]] to go on.",
          "All asks for the case among all 57, [[typed by number and Enter|picked by its number]].",
        ],
      },
      { h: "Solve" },
      ...enCube,
      { h: "What is not here" },
      {
        p: "Predicting the PLL while finishing the OLL is a separate skill. This exercise does not train it.",
      },
    ],
  },
  coll: {
    title: "COLL on the cube",
    blocks: [
      {
        p: "COLL solves the last layer's corners in one algorithm when its edges are already oriented, so a PLL skip or an edge cycle is left. It is recognised by the corners: the shape the top colour makes, then the side stickers.",
      },
      ...enCube,
    ],
  },
  more: {
    title: "More sets on the cube",
    blocks: [
      {
        p: "Every other set is practised the same way: F2L in each slot, last slot, CMLL, one-handed PLL and OLL, the 2×2's sets, and the last steps of the 4×4 and the 5×5. Choose the set with the plate at the foot. On the 2×2, EG-2 and Anti-CLL have the same cases: learn EG-2's algorithms, or play the CLL ones you know and R2 F2 R2 after them. Anti-CLL is about two turns and 0.2 s longer on average; on S 4 and O 1 it is more than half a second.",
      },
      ...enCube,
    ],
  },
  slow: {
    title: "Metronome",
    blocks: [
      {
        p: "Solve at a steady rate, one turn on each tick, with no pauses. The rate is low on purpose: while your hands make a turn, your eyes look for the next piece.",
      },
      {
        steps: [
          "Scramble your cube by the scramble.",
          "Inspect as on the timer, then hold and let go: the beat starts on the release, and its first tick is your first turn.",
          "[[Any key or a touch|A touch]] ends the run. The next scramble is already there.",
        ],
      },
      { h: "The figure" },
      {
        p: "The large figure counts the ticks. A solve with no pause takes as many ticks as it has turns, about 60; every tick spent looking adds one. At one rate, fewer is better. Before the first run the rate comes from your 3×3 times in the open session, at about 60 % of your own pace.",
      },
      { h: "Going faster" },
      {
        p: "After three runs in a row within 70 ticks, the next rate is offered under the figure[[; ↑ takes it. ↑ and ↓ change the rate, ← and → walk the scrambles, I switches inspection|, to pick in the row of rates]].",
      },
    ],
  },
};

const ruCube: readonly Block[] = [
  {
    p: "Скрамбл выставляет на вашем кубе один случай набора, повёрнутый случайным U до и после, так что случай встречается с любой стороны, а последний поворот U делаете вы сами. Инспекции и картинки нет: случай вы впервые видите на кубе, как в сборке.",
  },
  {
    steps: [
      "Запутайте куб по скрамблу, глядя на экран.",
      "Зажмите [[пробел или экран|экран]] и отпустите: время пошло с первого взгляда на куб.",
      "Узнайте случай, соберите его с последним поворотом U и [[нажмите любую клавишу или коснитесь экрана|коснитесь экрана]].",
      "Появятся случай, его картинка, ваш алгоритм и ваше обычное время на нём. [[M отмечает неверный алгоритм или срыв|Неверный алгоритм или срыв можно отметить]]: такая попытка не засчитывается как удачная.",
      "[[Пробел даёт следующий скрамбл, ← и → ходят назад и вперёд.|Кнопка «Дальше» даёт следующий скрамбл.]] После трёх попыток строка под временем называет самые медленные случаи[[, а S повторяет их|]].",
    ],
  },
  {
    p: "Попытка здесь считается для случая везде: на его странице то же состояние и то же время[[, а R открывает результаты|]]. Выпадают случаи, которые вы учите или знаете, а пока таких нет, весь набор; слабые и те, что вот-вот забудутся, выпадают чаще.",
  },
];

const ru: typeof en = {
  cross: {
    title: "Крест",
    blocks: [
      {
        p: "Возьмите настоящий куб. Вы планируете весь крест на инспекции и собираете его не глядя, а глаза в это время свободны для первой пары. Каждый ход, который вы планируете уже во время сборки, стоит дороже хода, спланированного на инспекции.",
      },
      { h: "Планирование" },
      {
        steps: [
          "Сначала найдите все четыре ребра цвета креста и только потом планируйте ходы.",
          "Ставьте рёбра относительно друг друга, а не центров: каждое рядом с соседями, в том порядке, в каком цвета боковых сторон идут вокруг куба. В конце один поворот нижнего слоя совмещает все четыре с центрами.",
          "Планируйте из того хвата, в котором собираете, без перехватов куба. Каждый ход плана должен делаться из этого положения.",
          "Прежде чем нажать, пройдите весь план в уме от начала до конца.",
        ],
      },
      { h: "Сборка" },
      {
        p: "Закройте глаза или отведите взгляд, сделайте ходы, потом посмотрите и ответьте. Подглядев, вы не узнаете, где сломался план.",
      },
      { h: "С парой" },
      {
        p: "Когда крест стабильно выходит не глядя, следите ещё и за тем, куда уходят угол и ребро первой пары, пока вы собираете крест. «Крест + пара» спрашивает об обоих.",
      },
      { h: "Как тренироваться" },
      {
        steps: [
          "Если весь крест пока не планируется, начните с уровня ≤5. Когда на уровне собираются 9 из 10, переходите на следующий. Больше всего времени теряется на длинных крестах, 7 и 8.",
          "Пока вы учитесь, инспекция в 8–12 секунд — это нормально. Она сократится, когда планирование ускорится.",
          "Инспекция длится 15 секунд, как на соревнованиях, с объявлениями на 8 и 12. Для креста с парой возьмите 30 или 60 секунд или инспекцию без лимита, где время идёт вверх; I переключает их. На лимите часы останавливаются на нуле и ждут вас. Время, потраченное на взгляд, сохраняется в любом случае, и строка под упражнением его показывает.",
          "После каждой попытки проиграйте кратчайший крест и сравните со своим.",
        ],
      },
      {
        links: [
          {
            href: CUBEFREAK,
            title: "Cubefreak: Cross",
            note: "Планирование креста, lookahead и расширенный крест (на английском).",
          },
        ],
      },
    ],
  },
  xcross: {
    title: "X-кросс",
    blocks: [
      {
        p: "X-кросс — это крест и одна пара F2L, собранные вместе. Его планируют на инспекции и выполняют без остановки. Суть навыка — до первого хода увидеть пару, которую ходы креста почти собирают.",
      },
      { h: "Когда он выгоден" },
      {
        p: "Кратчайший x-кросс не бывает короче кратчайшего креста. На большинстве скрамблов он длиннее на один-два хода. Один-два хода за целую пару — выгодно, четыре-пять — нет. Если дешёвой пары нет, планируйте обычный крест и первую пару после него.",
      },
      { h: "Выбор пары" },
      {
        steps: [
          "Сначала спланируйте крест. Его ходы нужно знать до поиска пары.",
          "Ищите угол и ребро, которые уже соединены или соединяются одним ходом креста.",
          "Выбирайте пару, слот которой крест не занимает до последних ходов.",
          "Проверьте все четыре пары. Ближайшая не всегда самая дешёвая.",
        ],
      },
      { h: "Два способа сохранить пару" },
      {
        p: "Собрать её вместе с крестом: изменить порядок ходов креста или сторону, с которой опускается одно из рёбер, так, чтобы те же ходы привели пару в слот. Либо убрать её с дороги: вывести готовую пару в верхний слой, собрать под ней крест и вставить.",
      },
      { h: "Пара даром" },
      {
        example: "free",
        lines: [
          ["Держите цвет креста внизу и заскрамбльте", ex.free.held],
          ["Крест и задняя правая пара", ex.free.xcross.moves],
        ],
      },
      {
        p: "Пять ходов кратчайшего креста собирают и пару. Добавлять ничего не нужно — нужно только увидеть.",
      },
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
        p: "Шесть ходов на крест, семь — на крест с парой. X-кросс здесь не крест с добавленным ходом, а другой маршрут.",
      },
      { h: "Как тренироваться" },
      {
        steps: [
          "Начните с уровня «Пара даром» без лимита времени. Найдите пару, которую собирает крест.",
          "Перейдите к «+1», затем к уровням по длине. Вводите решение или собирайте на кубе и сравнивайте.",
          "Лимит 15 секунд включайте, когда планы начнут сходиться. Без лимита время идёт вверх; I переключает длину инспекции. Время взгляда сохраняется в любом случае: строка под упражнением даёт медиану плана.",
          "После показа решений проиграйте кратчайшее и проследите за двумя выделенными деталями.",
        ],
      },
      {
        links: [
          {
            href: CUBEFREAK,
            title: "Cubefreak: Cross",
            note: "Планирование креста, lookahead и расширенный крест (на английском).",
          },
        ],
      },
    ],
  },
  f2l: {
    title: "F2L",
    blocks: [
      {
        h: "Случаи",
        p: "Нажмите на номер, чтобы выбрать все четыре слота, или отметьте отдельные карточки. Время для каждого алгоритма рассчитано с учётом выбранной руки.",
      },
      { h: "Порядок" },
      {
        p: "Позиция после креста, осталось от двух до четырёх пар. Выберите пару, которую собрали бы первой. Затем приложение покажет все открытые пары по порядку: лучшую вставку каждой, её время и что она даёт дальше. Самая быстрая засчитывается как лучшая, в пределах 0,3 с от неё — как близкая. Ошибочная позиция вернётся позже.",
      },
      { h: "Свободные слоты" },
      {
        p: "Один случай, другие слоты ещё открыты. Открытый слот можно занять: пара входит через него или деталь ждёт там. Ответ — лучший вариант базы с этими слотами и сколько он экономит по сравнению с обычной вставкой.",
      },
      { h: "Кейхол" },
      {
        p: "Позиции, где кейхол (поворот D через открытый слот) или псевдопара (две детали разных пар вставляются вместе, потом слой D возвращается) быстрее обычного пути. Соберите на своём кубе, затем сравните оба варианта рядом.",
      },
    ],
  },
  pair: {
    title: "Первая пара",
    blocks: [
      {
        p: "Слежение — это умение до первого хода знать, где окажутся угол и его ребро после креста. Тогда первая пара начинается без поиска, даже после обычного креста.",
      },
      { h: "Метод" },
      {
        steps: [
          "Спланируйте крест и зафиксируйте его ходы.",
          "Выберите одну деталь. Пройдите крест ход за ходом. Ход меняет деталь, только если она лежит на поворачиваемой грани.",
          "Сначала ведите угол, потом ребро. У угла три наклейки, его проще держать в поле зрения.",
          "Назовите результат: место и куда смотрит одна наклейка. Для угла — наклейка цвета креста.",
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
        p: `Ребро задней правой пары стоит на ${ex.plus.track.path[0]}. Ход \`U\` переводит его на ${ex.plus.track.path[1]}. Следующие четыре хода не поворачивают грань, на которой оно лежит. Ход \`B\` переводит его на ${ex.plus.track.path[6]}. После этого креста быстрее всего собирается передняя правая пара: \`${ex.plus.after.moves}\`.`,
      },
      { h: "Слепые зоны" },
      {
        p: "До первого хода проверьте места, которые плохо видны во время сборки: два задних слота и нижние задние углы. Деталь, найденная там на инспекции, потом не стоит ничего.",
      },
      { h: "Как тренироваться" },
      {
        steps: [
          "Одна деталь: назовите место, затем добавьте ориентацию.",
          "Пара: обе детали, с крестом решателя или со своим.",
          "Лучшая пара: решите, какую пару собрать быстрее всего после креста.",
          "После креста: один короткий взгляд на куб, затем выбор. Это привычка для сборок, где пару не планировали.",
        ],
      },
      {
        links: [
          {
            href: CUBEFREAK,
            title: "Cubefreak: Cross",
            note: "Слежение за деталью F2L во время креста (на английском).",
          },
        ],
      },
    ],
  },
  pll: {
    title: "PLL по двум сторонам",
    blocks: [
      {
        p: "PLL можно назвать по двум сторонам, которые уже видны. Шести наклеек достаточно: любой их рисунок принадлежит ровно одному случаю. Поворот куба ради остальных сторон стоит больше времени, чем экономит любой алгоритм.",
      },
      { h: "Что читать" },
      {
        steps: [
          "Полоска: три наклейки одного цвета на стороне.",
          "Фары: две крайние наклейки стороны совпадают, средняя другая.",
          "Блок: средняя наклейка совпадает с одной из соседних. Заметьте, где блок: у общего угла двух сторон или у дальнего края.",
          "Две крайние наклейки: одного цвета или нет.",
          "Лишняя наклейка: противоположного цвета к соседним или соседнего.",
        ],
      },
      { h: "Порядок" },
      {
        p: "Сначала ищите самую крупную фигуру: полоску, затем фары, затем блок. Ещё один признак из списка выше определяет случай. В таблице — все рисунки, сгруппированные по фигурам на двух сторонах.",
      },
      { table: "pll" },
      { h: "Как тренироваться" },
      {
        steps: [
          "Пока ответы не станут верными, не думайте о времени.",
          "«Похожие», обычный способ: под картинкой только те случаи, с которыми её путают, например четыре G или Ja, Jb, Ra и Rb. [[Выберите цифрой или нажатием.|Выберите нажатием.]] Случаи, которые вы сами путали, добавляются к ним.",
          "После ошибки верный случай и ваш стоят рядом, яркими остаются только различающиеся наклейки. Найдите их на картинке и [[нажмите любую клавишу|коснитесь экрана]].",
          "«Все» — выбор из всех 21 случаев, название вводится с клавиатуры. Переходите к нему, когда похожие уже не путаются.",
          "Случаи с ошибками и медленные случаи показываются чаще. Они перечислены под упражнением.",
        ],
      },
      { h: "Сборка" },
      ...ruCube,
      {
        links: [
          {
            href: SARAH,
            title: "Sarah's Cubing Site: 2-Side PLL Recognition Guide",
            note: "Узнавание по перестановке углов, фарам и блокам (на английском).",
          },
        ],
      },
    ],
  },
  oll: {
    title: "OLL с одного ракурса",
    blocks: [
      {
        p: "Случай OLL — это набор наклеек последнего слоя, которые показывают верхний цвет. С одного ракурса видны верхняя грань и два боковых ряда. Этого достаточно: ни с какого ракурса два случая не выглядят одинаково.",
      },
      { h: "Что читать" },
      {
        steps: [
          "Рёбра наверху: ни одного (точка), два противоположных (палка), два соседних (галка) или все четыре (крест).",
          "Углы наверху: сколько и где.",
          "Боковые ряды: где виден верхний цвет спереди и справа. Если у угла его нет ни сверху, ни на видимой стороне, он на скрытой.",
        ],
      },
      { h: "Группы" },
      {
        p: "Упражнение можно ограничить одной группой. Учите группу как фигуры, а не как номера: ответ читается с картинки.",
      },
      { table: "oll" },
      { h: "Как тренироваться" },
      {
        steps: [
          "«Похожие», обычный способ: под картинкой только случаи с тем же верхом, например 18 и 19, а когда одного верха мало, и их зеркальные, например 7, 8, 11 и 12. [[Выберите цифрой или нажатием.|Выберите нажатием.]] Случаи, которые вы сами путали, добавляются к ним.",
          "После ошибки верный случай и ваш стоят рядом, яркими остаются только различающиеся наклейки. [[Нажмите любую клавишу|Коснитесь экрана]], чтобы продолжить.",
          "«Все» — выбор из всех 57 случаев: [[номер и Enter|по номеру]].",
        ],
      },
      { h: "Сборка" },
      ...ruCube,
      { h: "Чего здесь нет" },
      {
        p: "Предсказание PLL при завершении OLL — отдельный навык. Это упражнение его не тренирует.",
      },
    ],
  },
  coll: {
    title: "COLL на кубе",
    blocks: [
      {
        p: "COLL собирает углы последнего слоя одним алгоритмом, когда его рёбра уже ориентированы, и остаётся PLL-скип или цикл рёбер. Случай узнают по углам: фигура верхнего цвета, затем наклейки на сторонах.",
      },
      ...ruCube,
    ],
  },
  more: {
    title: "Другие наборы на кубе",
    blocks: [
      {
        p: "Все остальные наборы отрабатываются так же: F2L в каждом слоте, последний слот, CMLL, PLL и OLL одной рукой, наборы 2×2 и последние шаги 4×4 и 5×5. Набор выбирается пластиной внизу. На 2×2 у EG-2 и Anti-CLL одни и те же случаи: можно выучить алгоритмы EG-2 или сыграть знакомый CLL и после него R2 F2 R2. Anti-CLL в среднем длиннее на два хода и на 0,2 с, а на S 4 и O 1 больше чем на полсекунды.",
      },
      ...ruCube,
    ],
  },
  slow: {
    title: "Метроном",
    blocks: [
      {
        p: "Собирайте в ровном темпе, один поворот на каждый щелчок, без пауз. Темп нарочно низкий: пока руки делают поворот, глаза ищут следующую деталь.",
      },
      {
        steps: [
          "Запутайте куб по скрамблу.",
          "Проведите инспекцию, как на таймере, потом зажмите и отпустите: метроном начинает с отпускания, его первый щелчок — ваш первый поворот.",
          "[[Любая клавиша или касание заканчивают|Касание заканчивает]] попытку. Следующий скрамбл уже на экране.",
        ],
      },
      { h: "Число" },
      {
        p: "Большое число считает щелчки. Сборка без пауз занимает столько щелчков, сколько в ней поворотов, около 60; каждый щелчок, потраченный на поиск, добавляет один. На одном темпе чем меньше, тем лучше. До первой попытки темп берётся из ваших сборок 3×3 в открытой сессии: примерно 60 % вашего собственного темпа.",
      },
      { h: "Быстрее" },
      {
        p: "После трёх попыток подряд не больше чем в 70 щелчков под числом появится следующий темп[[; ↑ берёт его. ↑ и ↓ меняют темп, ← и → листают скрамблы, I включает и выключает инспекцию|, его можно выбрать в ряду темпов]].",
      },
    ],
  },
};

export const GUIDES: Record<Language, typeof en> = { en, ru };
