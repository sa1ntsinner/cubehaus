import type { Fact, SideKind } from "@cubehaus/algs/recognition";
import type { CrossLevel, XLevel } from "@cubehaus/cube/plan";
import { lookWords } from "./look-words";
import { OFFER } from "./slow-coach";
import { treeWords } from "./tree-words";

/**
 * The trainers' words, English and Russian, each written for its own readers. They load
 * with the trainers, not with the timer.
 */
export type Language = "en" | "ru";
export type TrainerId =
  | "cross"
  | "xcross"
  | "pair"
  | "f2l"
  | "pll"
  | "oll"
  | "coll"
  | "more"
  | "slow";
export type CrossMode = "cross" | "pair";
export type PairLevel = "piece" | "pair" | "best" | "after";
type FaceLetter = "U" | "D" | "F" | "B" | "R" | "L";

const percent = (rate: number) => `${Math.round(rate * 100)}%`;
const ruPercent = (rate: number) => `${Math.round(rate * 100)}\u00a0%`;
/** So many of so many lost bring the offer of a slower pace (slow-coach.ts). */
const { down: DOWN, of: OF } = OFFER;
/** A written time with its unit; a clock's (`1:04.20`) needs none. */
const enTime = (time: string) => (time.includes(":") ? time : `${time}\u00a0s`);
const ruTime = (time: string) => (time.includes(":") ? time : `${time}\u00a0с`);
const seconds = (ms: number) => (ms / 1000).toFixed(ms < 10_000 ? 2 : 1);
const signed = (value: number) =>
  `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(1)}`;

/** Russian: 1 ход, 2 хода, 5 ходов. */
const ruPlural = (n: number, one: string, few: string, many: string) => {
  const tens = n % 100;
  const units = n % 10;
  if (tens >= 11 && tens <= 14) return many;
  if (units === 1) return one;
  return units >= 2 && units <= 4 ? few : many;
};
/** `3 поворота`, `9 поворотов`, `4.5 поворота`: a rate as it is said. */
const ruTurns = (rate: string) =>
  /\D/.test(rate)
    ? "поворота"
    : ruPlural(Number(rate), "поворот", "поворота", "поворотов");
const ruMoves = (n: number) => `${n} ${ruPlural(n, "ход", "хода", "ходов")}`;
const enMoves = (n: number) => `${n} ${n === 1 ? "move" : "moves"}`;

const en = {
  title: "Practice",
  /** The header's one plate, the round plate at the foot, and the sets behind More. */
  exercise: "Exercise",
  setUp: "Set up",
  moreSets: "More sets",
  tabs: {
    cross: "Cross",
    xcross: "X-cross",
    pair: "Follow a pair",
    f2l: "F2L",
    pll: "PLL",
    oll: "OLL",
    coll: "COLL",
    more: "More",
    slow: "Metronome",
  },
  /** The tab row's own word where the name would not fit 320 px (Cross went under the edge). */
  names: {
    cross: "Cross planning, solved without looking",
    xcross: "X-cross planning",
    pair: "Follow a pair",
    f2l: "F2L: which pair first, free slots, keyhole and the cases",
    pll: "PLL recognition, practice on the cube and a time attack",
    oll: "OLL recognition, and practice on the cube",
    coll: "COLL practice on the cube",
    more: "More sets to practise on the cube",
    slow: "Metronome practice",
  },
  /** PLL and OLL: the look-alike quiz, or the case met on the person's own cube. */
  way: {
    label: "How to train",
    recognise: "Name the case",
    cube: "From a scramble",
    attack: "Time attack",
    predict: "Predict PLL",
  },
  /**
   * PLL prediction (Predict.tsx): an OLL with its edges up, the person's moves for it, and
   * what the corners show after them.
   */
  predict: {
    title: "Predict",
    ask: "Do this OLL in your head. The corners will be:",
    solved: "Solved",
    lights: "Headlights",
    none: "No headlights",
    keys: "1 solved, 2 headlights, 3 no headlights",
    /** The answer in the verdict, after the PLL's name. */
    said: {
      solved: "corners solved",
      lights: "headlights",
      none: "no headlights",
    },
    right: (pll: string, what: string) => `Right: ${pll}, ${what}.`,
    wrong: (pll: string, what: string) => `After it: ${pll}, ${what}.`,
    /** The picture before the OLL, then the one after it, for a screen reader. */
    before: (oll: string) => `${oll}, before the algorithm`,
    after: (pll: string) => `${pll}, after it`,
    next: "Next",
  },
  /** Time attack (Attack.tsx): every case in a row against one clock. */
  attack: {
    order: "Order",
    shuffled: "Shuffled",
    pace: "Pace",
    all: "All at once",
    one: "One by one",
    cases: "Cases",
    again: "Again",
    /** Until there is a time: what is done, and how the clock starts. */
    task: "Do each case's algorithm on your cube, one after another.",
    holdKey: "Hold Space, let go to start",
    holdTouch: "Hold a finger on the screen, lift it to start",
    record: "Record",
    best: (time: string) => `best ${time}`,
    /** The time a case took on average, after the run's time. */
    perCase: (time: string) => `${time} a case`,
    /** One by one, after a run: the slowest cases by name, so they are found in a long set. */
    slowest: (names: string) => `Slowest: ${names}`,
    /** One by one: the case being done, of how many. */
    count: (at: number, of: number) => `${at} / ${of}`,
    next: "Next",
    /** Said once a run ends; the large time is not live. */
    heard: (time: string, record: boolean) =>
      `${time} seconds${record ? ", a record" : ""}`,
  },
  /** The sets behind More (cube-sets.ts), their full names and the plate's short word. */
  sets: {
    label: "Set",
    name: {
      f2l: "F2L, front right slot",
      "f2l-left": "F2L, front left slot",
      "f2l-back": "F2L, back right slot",
      "f2l-back-left": "F2L, back left slot",
      "ls-right": "Winter Variation, R U' R' insert",
      "ls-front": "Winter Variation, F' U F insert",
      cmll: "CMLL",
      "oh-pll": "One-handed PLL, left hand",
      "oh-pll-right": "One-handed PLL, right hand",
      "oh-oll": "One-handed OLL, left hand",
      "oh-oll-right": "One-handed OLL, right hand",
      "two-oll": "2×2 OLL",
      "two-pbl": "2×2 PBL",
      "two-cll": "2×2 CLL",
      "two-adj": "2×2 EG-1",
      "two-diag": "2×2 EG-2",
      "two-anti": "2×2 Anti-CLL",
      "four-parity": "4×4 parity",
      "four-l2c": "4×4 last two centres",
      "four-l2e": "4×4 last two edges",
      "five-l2c": "5×5 last two centres",
      "five-l2e": "5×5 last two edges",
    } as Record<string, string>,
    short: {
      f2l: "F2L FR",
      "f2l-left": "F2L FL",
      "f2l-back": "F2L BR",
      "f2l-back-left": "F2L BL",
      "ls-right": "WV",
      "ls-front": "WV F' U F",
      cmll: "CMLL",
      "oh-pll": "OH PLL L",
      "oh-pll-right": "OH PLL R",
      "oh-oll": "OH OLL L",
      "oh-oll-right": "OH OLL R",
      "two-oll": "2×2 OLL",
      "two-pbl": "2×2 PBL",
      "two-cll": "2×2 CLL",
      "two-adj": "2×2 EG-1",
      "two-diag": "2×2 EG-2",
      "two-anti": "2×2 Anti-CLL",
      "four-parity": "4×4 Parity",
      "four-l2c": "4×4 L2C",
      "four-l2e": "4×4 L2E",
      "five-l2c": "5×5 L2C",
      "five-l2e": "5×5 L2E",
    } as Record<string, string>,
  },
  /** The F2L trainer (F2l.tsx): its parts, the slots and the hand, and each part's words. */
  f2l: {
    stage: "Part",
    stages: {
      cross: "Cross",
      xcross: "X-cross",
      cases: "Any slot",
      free: "Free slots",
      keyhole: "Keyhole",
      first: "Order of the pairs",
      track: "Follow a pair",
    },
    slots: "Slots",
    cards: "Cards",
    openPositions: "Open slots",
    hand: "Hand",
    hands: {
      fast: "Two hands",
      "oh-left": "Left hand",
      "oh-right": "Right hand",
    },
    open: "Pairs left",
    clock: "Clock",
    clockOff: "No clock",
    clockOn: (s: number) => `${s} s`,
    ask: "Which pair first?",
    askFree: "Best way in?",
    askKey: "How would you put this pair in?",
    askCase: "Make these moves on a solved cube, then solve the pair",
    otherWays: "Other solutions",
    show: "Show answer",
    best: "Best pair",
    near: "Good choice too",
    close: "Similar estimated times",
    worse: (s: string) => `About +${s} s`,
    late: "Time is up",
    yours: "your choice",
    /** The base's continuation: the next pair as it lies after the best one. */
    follow: (best: string, slot: string, setup: string) =>
      setup === "solved"
        ? `After ${best}, ${slot} is already in`
        : setup === "joined"
          ? `After ${best}, ${slot} is already paired`
          : `After ${best}, ${slot} is an easy case`,
    front: "Front",
    back: "Back",
    again: "Not yet",
    good: "It worked",
    pictureBack: "The same cube from behind",
    seconds: (s: string) => `≈${s} s`,
    moves: enMoves,
    uses: (slots: readonly string[]) => `through ${slots.join(" and ")}`,
    pseudo: "pseudo pair",
    saves: (moves: number, s: string) =>
      // A time that rounds to nothing is not said: moves alone are the saving.
      moves > 0
        ? Number(s) > 0
          ? `Saves ${enMoves(moves)}, ≈${s} s`
          : `Saves ${enMoves(moves)}`
        : `Saves about ${s} s`,
    same: "No faster than the plain insertion",
    plain: "Plain",
    /** The way that borrows a free slot, beside the plain one. */
    freeWay: "Free slot",
    keyhole: "Keyhole",
    pseudoPair: "Pseudo",
    onlyWins: "Only where it wins",
    allCases: "All",
    after: "After it",
    none: "No position found for these slots. Choose more slots.",
    slotName: {
      FR: "front right",
      FL: "front left",
      BR: "back right",
      BL: "back left",
    } as Record<string, string>,
    picture: (open: string) => `The cube after the cross, open: ${open}`,
    keys: "1–4 pick a slot, Space goes on",
    say: (f: { count: number; best: number; lost: number }) => [
      `${Math.round((f.best / Math.max(1, f.count)) * 100)}% best`,
      // A loss that rounds to nothing is not said.
      ...(f.lost < 0.05
        ? []
        : [`about ${f.lost.toFixed(1)} s slower than the best`]),
    ],
  },
  modes: { practice: "Practice", guide: "Guide" },
  picker: {
    cases: "Cases",
    allCases: "All cases",
    count: (chosen: number, total: number) => `${chosen} of ${total}`,
    title: "Cases",
    all: "All",
    none: "Clear",
    search: "Find a case or group",
    noMatches: "No matches",
    emptyHint: "Choose a case or go back to keep your selection.",
    only: "Only this case",
    states: { new: "New", learning: "Learning", known: "Known" },
    show: "Show",
    hide: "Hide",
  },
  hand: {
    label: "Hand",
    two: "Two hands",
    "oh-left": "One hand, left",
    "oh-right": "One hand, right",
  },
  next: "Next",
  start: "Start",
  stop: "Stop",
  scramble: "Scramble",
  loading: "Preparing a scramble…",
  opening: "Opening…",
  cube: (colour: string) =>
    `The cube after the scramble, the ${colour} cross side at the bottom. Drag to turn it.`,
  cubeHidden: "The cube is hidden.",
  player: {
    earlier: "Previous move",
    later: "Next move",
    play: "Play",
    pause: "Pause",
    again: "Play again",
  },
  colour: {
    U: "white",
    D: "yellow",
    F: "green",
    B: "blue",
    R: "red",
    L: "orange",
  } as Record<FaceLetter, string>,
  slot: {
    FR: "front right",
    FL: "front left",
    BL: "back left",
    BR: "back right",
  },
  pairOf: (a: string, b: string) => `${a}–${b} pair`,
  recent: (n: number) => (n === 1 ? "Last" : `Last ${n}`),
  before: "Before that",
  solvedRate: (rate: number) => `${percent(rate)} solved`,
  rightRate: (rate: number) => `${percent(rate)} right`,
  extra: (value: number) => `${signed(value)} moves over the shortest`,
  median: (ms: number) => `${seconds(ms)} s`,
  seconds,
  c: {
    mode: "What to plan",
    modes: { cross: "Cross, eyes closed", pair: "Cross + pair" } as Record<
      CrossMode,
      string
    >,
    levels: {
      five: "≤5",
      six: "6",
      seven: "7",
      eight: "8",
      any: "Any",
    } as Record<CrossLevel, string>,
    levelNames: {
      five: "The shortest cross takes five moves or fewer",
      six: "The shortest cross takes six moves",
      seven: "The shortest cross takes seven moves",
      eight: "The shortest cross takes eight moves",
      any: "Any scramble",
    } as Record<CrossLevel, string>,
    space: "Space",
    start: "Start inspection",
    ready: "Plan ready",
    done: "Done",
    say: {
      /** The colours a scramble is turned with, and those the cube is then held by. */
      ready: (
        [top, front]: readonly string[],
        held: readonly string[] | null,
      ) =>
        `Scramble your cube with ${top} on top, ${front} in front.${held ? ` Then hold it ${held[0]} on top, ${held[1]} in front.` : ""}`,
      inspect: "Plan the cross.",
      inspectPair: "Plan the cross and track the first pair.",
      execute: "Solve the cross without looking.",
      answer: "Cross solved?",
      answerPair: "What did you solve?",
    },
    solved: "Solved",
    notSolved: "Not solved",
    both: "Cross and pair",
    crossOnly: "Cross only",
    verdict: (answer: string, plan: number, made: number, own: number | null) =>
      `${answer}. Plan\u00a0${seconds(plan)}\u00a0s, cross\u00a0${seconds(made)}\u00a0s${own === null ? "" : `, ${enMoves(own)}`}.`,
    planMedian: (ms: number) => `plan\u00a0${seconds(ms)}\u00a0s`,
    madeMedian: (ms: number) => `cross\u00a0${seconds(ms)}\u00a0s`,
    /** The person's own cross, in moves: a stepper, digits, or the moves typed. */
    length: "Your moves",
    lengthTip: "Your cross in moves · 0–9",
    moves: enMoves,
    fewer: "Fewer",
    more: "More",
    asMoves: "Type moves",
    /** The mean moves over the shortest, since the screen was opened. */
    sitting: (excess: number) =>
      `On average ${excess.toFixed(1)}\u00a0moves over the shortest`,
  },
  /** A connected smart cube, in any exercise. */
  smart: {
    name: "Smart cube",
    connect: "Connect",
    connected: "Connected",
    away: "Reconnecting to the cube…",
    solve: "Solve the cube first",
    back: (moves: readonly string[]) => `To get back: ${moves.join(" ")}`,
    lost: "Cube disconnected. Stop the clock by hand",
    first: "Scramble the cube, and the first turn after that starts the clock",
    inspects: "Scramble the cube, and the inspection starts by itself",
    go: "The first turn starts the clock",
    turning: "turning",
    slip: (n: number, move: string) => `Extra turn before move ${n}, ${move}`,
    off: (n: number, move: string) => `Move ${n} should be ${move}`,
  },
  s: {
    /** On the Practice page, under the metronome's own name. */
    atTempo: "Turn to a beat",
    rate: "Turns per second",
    other: "Other",
    otherLabel: "Another rate, turns per second",
    unit: "TPS",
    inspection: "Inspection",
    previous: "Previous scramble",
    next: "Next scramble",
    cancel: "Cancel",
    /** The run's ticks follow the large figure: `62` `ticks in 20.61 s`. */
    result: (ticks: number, time: string) =>
      `${ticks === 1 ? "tick" : "ticks"} in ${enTime(time)}`,
    /** A smart cube tells how often the hands stood still. */
    stops: (stops: number, longest: string) =>
      stops === 0
        ? "No stops"
        : stops === 1
          ? `One stop, ${enTime(longest)}`
          : `${stops} stops, the longest ${enTime(longest)}`,
    /** Why another pace is lit in the row. */
    faster: (within: number | null) =>
      within === null
        ? "Five in a row on the beat"
        : `Five in a row within ${within} ticks`,
    slower: (over: number | null, lost: number = DOWN) =>
      over === null
        ? `${lost} of the last ${OF} fell behind the beat`
        : `${lost} of the last ${OF} over ${over} ticks`,
    /** How it goes at the pace in use, each name before its figure. */
    median: "Median",
    best: "Best",
    /** Heard once a run ends; the large figure is not live. */
    heard: (ticks: number, rate: string, time: string) =>
      `${ticks} ${ticks === 1 ? "tick" : "ticks"} at ${rate} turns per second, ${time} seconds`,
    /** Before the first run: what the numbers of the row are. */
    pace: (rate: number) =>
      `${rate} ${rate === 1 ? "turn" : "turns"} per second`,
    press: "Press Space",
    hold: "Hold Space, let go to start",
    letGo: "Let go",
  },
  x: {
    level: "Level",
    levels: {
      free: "Free pair",
      plus1: "+1",
      five: "≤5",
      six: "6",
      seven: "7",
      any: "Any",
      worth: "Worth it?",
    } as Record<XLevel, string>,
    levelNames: {
      free: "Free pair: the best X-cross is as short as the cross",
      plus1: "The best X-cross takes one move more than the cross",
      five: "The best X-cross takes five moves or fewer",
      six: "The best X-cross takes six moves",
      seven: "The best X-cross takes seven moves",
      any: "Any scramble",
      worth:
        "Worth it? Decide in 8 seconds whether an X-cross pays: it does when it is at most two moves longer than the cross",
    } as Record<XLevel, string>,
    worth: {
      ask: "X-cross or cross first?",
      xcross: "X-cross",
      plus: "Cross + 1",
      keys: "X for X-cross, C for cross + 1",
      right: (x: number, cross: number) =>
        `Right. The shortest X-cross takes ${enMoves(x)}, the cross ${enMoves(cross)}.`,
      wrong: (x: number, cross: number) =>
        `Wrong. The shortest X-cross takes ${enMoves(x)}, the cross ${enMoves(cross)}.`,
    },
    /** The level on its plate: a length says what it counts. */
    levelWord: (id: XLevel) =>
      ({
        free: "Free pair",
        plus1: "Cross + 1",
        five: "≤5 moves",
        six: "6 moves",
        seven: "7 moves",
        any: "Any scramble",
        worth: "Worth it?",
      })[id],
    cross: "Cross",
    anyColour: "any colour",
    crossOf: (colour: string) => `${colour} cross`,
    inspection: "Inspection",
    limitShort: (id: string) => (id === "0" ? "No limit" : `${id} s`),
    clock: "Inspection time left, in seconds",
    clockUp: "Inspection time spent, in seconds",
    over: "Inspection time is over",
    reveal: "Show solutions",
    pad: "Move keys",
    prime: "Prime",
    erase: "Delete the last move",
    enter: "Enter solution",
    field: "Your cross and pair, as moves",
    check: "Check",
    worked: "It worked",
    missed: "Missed",
    how: "Solve it on your cube, then say how it went.",
    notMoves: "This is not a sequence of moves.",
    empty: "Enter your moves first.",
    noCross: (edges: number, turn: number) =>
      edges === 4
        ? `The cross is not solved: its four edges are together, and ${turn === 2 ? "D2" : turn === 1 ? "D" : "D'"} lines them up with the centres.`
        : `The cross is not solved: ${edges} of 4 cross edges are in place.`,
    crossOnly: (n: number, best: number) =>
      `The cross is solved in ${enMoves(n)}, without a pair. The shortest X-cross takes ${best}.`,
    solved: (pair: string, n: number, own: number, best: number) =>
      n <= best
        ? `Cross and the ${pair} in ${enMoves(n)}: the shortest X-cross.`
        : n <= own
          ? `Cross and the ${pair} in ${enMoves(n)}: the shortest for this pair. Another pair takes ${best}.`
          : `Cross and the ${pair} in ${enMoves(n)}. The shortest for this pair takes ${own}${best < own ? `, for another pair ${best}` : ""}.`,
    solutions: "Solutions",
    crossRow: "Cross",
    inFront: (colour: string) => `${colour} in front`,
    /** The chosen solution begins from another front than the cube was held with. */
    turnTo: (colour: string) => `Turn the cube: ${colour} in front.`,
    startFront: "Front at the start",
    anyFront: "Any",
    xcrossRow: (slot: string) => `X-cross ${slot}`,
    rowName: (kind: string, count: number) => `${kind}, ${enMoves(count)}`,
    best: (n: number) => `Shortest X-cross: ${enMoves(n)}`,
  },
  p: {
    level: "Level",
    levels: {
      piece: "One piece",
      pair: "Pair",
      best: "Best pair",
      after: "After the cross",
    } as Record<PairLevel, string>,
    cross: "Cross",
    own: "Own cross",
    ownField: "Your cross, as moves",
    ownBad: "These moves do not solve the cross.",
    useOwn: "Use",
    shortest: "Shortest cross",
    ask: {
      corner: "Where is this corner after the cross?",
      edge: "Where is this edge after the cross?",
      pair: "Where is this pair after the cross?",
      best: "Which pair is quickest to solve after this cross?",
      after: "Which pair is quickest to solve?",
    },
    corner: "Corner",
    edge: "Edge",
    layer: { top: "Top layer", middle: "Middle layer", bottom: "Bottom layer" },
    layerShort: { top: "Top", middle: "Middle", bottom: "Bottom" },
    place: (layer: string, name: string) => `${layer}, ${name}`,
    faces: (colour: string) => `The ${colour} sticker faces`,
    facing: {
      U: "up",
      D: "down",
      F: "front",
      B: "back",
      R: "right",
      L: "left",
    } as Record<FaceLetter, string>,
    check: "Check",
    pick: "Choose a place first.",
    look: "Look",
    show: (s: number) => `Show the cube for ${s} s`,
    lookTime: (s: number) => `${s} s`,
    verdict: {
      full: "Right.",
      place: "Right place.",
      turned: "Right position. Check the orientation.",
      wrong: "Wrong place.",
    },
    at: (piece: string, name: string, colour: string, facing: string) =>
      `${piece}: ${name}, ${colour} facing ${facing}.`,
    bestRight: (pair: string, n: number) =>
      `Right: the ${pair} takes ${enMoves(n)}.`,
    bestWrong: (pair: string, n: number, yours: number) =>
      `The quickest is the ${pair}: ${enMoves(n)}. Yours takes ${yours}.`,
    pairRow: (slot: string) => `Pair ${slot}`,
    placedRate: (rate: number) => `${percent(rate)} placed`,
    fullRate: (rate: number) => `${percent(rate)} with orientation`,
  },
  look: {
    view: "A last-layer case seen from above the front right corner: the top, the front row and the right row.",
    which: "Which case is it?",
    keysPll: "Type the name: T, Ja, Gc",
    keysOll: "Type the number, then Enter",
    was: (label: string) => `It is ${label}.`,
    chose: (label: string) => `You chose ${label}.`,
    whole: (label: string) => `${label} from above, as it stood`,
    open: (label: string) => `Open ${label}`,
    groups: "Cases",
    groupAll: "All cases",
    answers: "Answer from",
    mode: { near: "Look-alikes", all: "Full set" } as Record<string, string>,
    board: "Your times",
    more: "All cases",
    fewer: "Fewer cases",
    ...lookWords.en,
    missed: (n: number) => `${n} missed`,
    against: (diff: string) => `${diff} against your usual`,
    pattern: "Pattern",
    time: (ms: number) => `${seconds(ms)}`,
  },
  tree: treeWords.en,
  fact(fact: Fact): string {
    const side = (name: "front" | "right") =>
      name === "front" ? "Front" : "Right";
    const shape: Record<SideKind, string> = {
      bar: "a bar",
      lights: "headlights",
      inner: "a block by the near corner",
      outer: "a block at the far end",
      none: "three colours",
    };
    const at = ["left", "middle", "right"];
    switch (fact.kind) {
      case "shape":
        return `${side(fact.side)}: ${shape[fact.shape]}.`;
      case "bookends":
        return fact.on
          ? "The two far ends are one colour."
          : "The two far ends differ.";
      case "colours":
        return `${fact.count} colours in all.`;
      case "odd":
        return `${side(fact.side)}: the third sticker is ${fact.opposite ? "the opposite colour" : "a neighbouring colour"}.`;
      case "ends":
        return `${side(fact.side)}: the ends are ${fact.opposite ? "opposite" : "neighbouring"} colours.`;
      case "match":
        return `The front's ${at[fact.front]} sticker and the right's ${at[fact.right]} one are one colour.`;
    }
  },
};

export type TrainerWords = typeof en;

const ru: TrainerWords = {
  title: "Тренировка",
  exercise: "Упражнение",
  setUp: "Настроить",
  moreSets: "Другие наборы",
  tabs: {
    cross: "Крест",
    xcross: "X-кросс",
    pair: "Следить за парой",
    f2l: "F2L",
    pll: "PLL",
    oll: "OLL",
    coll: "COLL",
    more: "Ещё",
    slow: "Метроном",
  },
  names: {
    cross: "Планирование креста и сборка не глядя",
    xcross: "Планирование X-кросса",
    pair: "Следить за парой",
    f2l: "F2L: порядок пар, свободные слоты, кейхол и случаи",
    pll: "Узнавание PLL, тренировка на кубе и тайм-атака",
    oll: "Узнавание OLL и тренировка на кубе",
    coll: "Тренировка COLL на кубе",
    more: "Другие наборы для тренировки на кубе",
    slow: "Повороты под метроном",
  },
  way: {
    label: "Как тренировать",
    recognise: "Назвать случай",
    cube: "По скрамблу",
    attack: "Тайм-атака",
    predict: "Предсказать PLL",
  },
  predict: {
    title: "Предсказать",
    ask: "Сделайте этот OLL в уме. Углы будут:",
    solved: "Собраны",
    lights: "Фары",
    none: "Без фар",
    keys: "1 — собраны, 2 — фары, 3 — без фар",
    said: { solved: "углы собраны", lights: "фары", none: "без фар" },
    right: (pll: string, what: string) => `Верно: ${pll}, ${what}.`,
    wrong: (pll: string, what: string) => `После него: ${pll}, ${what}.`,
    before: (oll: string) => `${oll} до алгоритма`,
    after: (pll: string) => `${pll} после него`,
    next: "Дальше",
  },
  attack: {
    order: "Порядок",
    shuffled: "Вперемешку",
    pace: "Темп",
    all: "Все сразу",
    one: "По одному",
    cases: "Случаи",
    again: "Ещё раз",
    task: "Делайте алгоритмы случаев на своём кубе один за другим.",
    holdKey: "Зажмите пробел и отпустите",
    holdTouch: "Зажмите экран и отпустите",
    record: "Рекорд",
    best: (time: string) => `лучшее ${time}`,
    perCase: (time: string) => `${time} на случай`,
    slowest: (names: string) => `Дольше всего: ${names}`,
    count: (at: number, of: number) => `${at} / ${of}`,
    next: "Следующий",
    heard: (time: string, record: boolean) =>
      `${time} с${record ? ", рекорд" : ""}`,
  },
  sets: {
    label: "Набор",
    name: {
      f2l: "F2L, передний правый слот",
      "f2l-left": "F2L, передний левый слот",
      "f2l-back": "F2L, задний правый слот",
      "f2l-back-left": "F2L, задний левый слот",
      "ls-right": "Winter Variation, вставка R U' R'",
      "ls-front": "Winter Variation, вставка F' U F",
      cmll: "CMLL",
      "oh-pll": "PLL одной рукой, левой",
      "oh-pll-right": "PLL одной рукой, правой",
      "oh-oll": "OLL одной рукой, левой",
      "oh-oll-right": "OLL одной рукой, правой",
      "two-oll": "2×2 OLL",
      "two-pbl": "2×2 PBL",
      "two-cll": "2×2 CLL",
      "two-adj": "2×2 EG-1",
      "two-diag": "2×2 EG-2",
      "two-anti": "2×2 Anti-CLL",
      "four-parity": "Паритет 4×4",
      "four-l2c": "Последние два центра 4×4",
      "four-l2e": "Последние два ребра 4×4",
      "five-l2c": "Последние два центра 5×5",
      "five-l2e": "Последние два ребра 5×5",
    } as Record<string, string>,
    short: {
      f2l: "F2L FR",
      "f2l-left": "F2L FL",
      "f2l-back": "F2L BR",
      "f2l-back-left": "F2L BL",
      "ls-right": "WV",
      "ls-front": "WV F' U F",
      cmll: "CMLL",
      "oh-pll": "PLL левой",
      "oh-pll-right": "PLL правой",
      "oh-oll": "OLL левой",
      "oh-oll-right": "OLL правой",
      "two-oll": "2×2 OLL",
      "two-pbl": "2×2 PBL",
      "two-cll": "2×2 CLL",
      "two-adj": "2×2 EG-1",
      "two-diag": "2×2 EG-2",
      "two-anti": "2×2 Anti-CLL",
      "four-parity": "4×4 Паритет",
      "four-l2c": "4×4 L2C",
      "four-l2e": "4×4 L2E",
      "five-l2c": "5×5 L2C",
      "five-l2e": "5×5 L2E",
    } as Record<string, string>,
  },
  f2l: {
    stage: "Часть",
    stages: {
      cross: "Крест",
      xcross: "X-кросс",
      cases: "Любой слот",
      free: "Свободные слоты",
      keyhole: "Кейхол",
      first: "Порядок пар",
      track: "Следить за парой",
    },
    slots: "Слоты",
    cards: "Карточки",
    openPositions: "Свободные слоты",
    hand: "Рука",
    hands: { fast: "Две руки", "oh-left": "Левая", "oh-right": "Правая" },
    open: "Осталось пар",
    clock: "Время",
    clockOff: "Без времени",
    clockOn: (s: number) => `${s} с`,
    ask: "С какой пары начать?",
    askFree: "Как лучше вставить?",
    askKey: "Как вставить эту пару?",
    askCase: "Сделайте эти ходы на собранном кубе и соберите пару",
    otherWays: "Другие решения",
    show: "Показать ответ",
    best: "Лучшая пара",
    near: "Тоже хороший вариант",
    close: "По времени примерно одинаково",
    worse: (s: string) => `Примерно +${s} с`,
    late: "Время вышло",
    yours: "ваш выбор",
    follow: (best: string, slot: string, setup: string) =>
      setup === "solved"
        ? `После ${best} пара ${slot} уже на месте`
        : setup === "joined"
          ? `После ${best} пара ${slot} уже соединена`
          : `После ${best} у пары ${slot} простой случай`,
    front: "Спереди",
    back: "Сзади",
    again: "Не вышло",
    good: "Вышло",
    pictureBack: "Тот же куб сзади",
    seconds: (s: string) => `≈${s} с`,
    moves: ruMoves,
    uses: (slots) =>
      `через ${slots.length > 1 ? "слоты" : "слот"} ${slots.join(" и ")}`,
    pseudo: "псевдопара",
    saves: (moves: number, s: string) =>
      moves > 0
        ? Number(s) > 0
          ? `Экономит ${ruMoves(moves)}, ≈${s} с`
          : `Экономит ${ruMoves(moves)}`
        : `Экономия около ${s} с`,
    same: "Не быстрее обычной вставки",
    plain: "Обычно",
    freeWay: "Через слот",
    keyhole: "Кейхол",
    pseudoPair: "Псевдо",
    onlyWins: "Только где быстрее",
    allCases: "Все",
    after: "После неё",
    none: "Для этих слотов позиция не нашлась. Выберите больше слотов.",
    slotName: {
      FR: "передний правый",
      FL: "передний левый",
      BR: "задний правый",
      BL: "задний левый",
    } as Record<string, string>,
    picture: (open: string) => `Куб после креста, свободны: ${open}`,
    keys: "1–4 — слот, пробел — дальше",
    say: (f: { count: number; best: number; lost: number }) => [
      `${Math.round((f.best / Math.max(1, f.count)) * 100)}% лучших`,
      ...(f.lost < 0.05
        ? []
        : [`медленнее лучшего примерно на ${f.lost.toFixed(1)} с`]),
    ],
  },
  modes: { practice: "Тренировка", guide: "Теория" },
  picker: {
    cases: "Случаи",
    allCases: "Все случаи",
    count: (chosen: number, total: number) => `${chosen} из ${total}`,
    title: "Случаи",
    all: "Все",
    none: "Снять выбор",
    search: "Найти случай или группу",
    noMatches: "Ничего не найдено",
    emptyHint: "Выберите случай или вернитесь к прежнему набору.",
    only: "Только этот случай",
    states: { new: "Не знаю", learning: "Учу", known: "Знаю" },
    show: "Показать",
    hide: "Скрыть",
  },
  hand: {
    label: "Рука",
    two: "Две руки",
    "oh-left": "Одной, левой",
    "oh-right": "Одной, правой",
  },
  next: "Дальше",
  start: "Старт",
  stop: "Стоп",
  scramble: "Скрамбл",
  loading: "Готовим скрамбл…",
  opening: "Открываем…",
  cube: (colour: string) =>
    `Куб после скрамбла, сторона креста (${colour}) внизу. Чтобы повернуть, потяните.`,
  cubeHidden: "Куб скрыт.",
  player: {
    earlier: "Предыдущий ход",
    later: "Следующий ход",
    play: "Воспроизвести",
    pause: "Пауза",
    again: "Сначала",
  },
  colour: {
    U: "белый",
    D: "жёлтый",
    F: "зелёный",
    B: "синий",
    R: "красный",
    L: "оранжевый",
  },
  slot: {
    FR: "передний правый",
    FL: "передний левый",
    BL: "задний левый",
    BR: "задний правый",
  },
  pairOf: (a: string, b: string) => `пара ${a}–${b}`,
  recent: (n: number) => (n === 1 ? "Последняя попытка" : `Последние ${n}`),
  before: "До этого",
  solvedRate: (rate: number) => `собрано ${ruPercent(rate)}`,
  rightRate: (rate: number) => `верно ${ruPercent(rate)}`,
  extra: (value: number) => `${signed(value)} хода сверх кратчайшего`,
  median: (ms: number) => `${seconds(ms)} с`,
  seconds,
  c: {
    mode: "Что планировать",
    modes: { cross: "Крест вслепую", pair: "Крест + пара" },
    levels: {
      five: "≤5",
      six: "6",
      seven: "7",
      eight: "8",
      any: "Любой",
    },
    levelNames: {
      five: "Кратчайший крест — не больше пяти ходов",
      six: "Кратчайший крест — шесть ходов",
      seven: "Кратчайший крест — семь ходов",
      eight: "Кратчайший крест — восемь ходов",
      any: "Любой скрамбл",
    },
    space: "Пробел",
    start: "Начать инспекцию",
    ready: "План готов",
    done: "Готово",
    say: {
      ready: ([top, front], held) =>
        `Перемешайте куб: ${top} сверху, ${front} спереди.${held ? ` Потом держите так: ${held[0]} сверху, ${held[1]} спереди.` : ""}`,
      inspect: "Спланируйте крест.",
      inspectPair: "Спланируйте крест и проследите за первой парой.",
      execute: "Соберите крест не глядя.",
      answer: "Крест собран?",
      answerPair: "Что удалось собрать?",
    },
    solved: "Собран",
    notSolved: "Не собран",
    both: "Крест и пара",
    crossOnly: "Только крест",
    verdict: (answer: string, plan: number, made: number, own: number | null) =>
      `${answer}. План\u00a0${seconds(plan)}\u00a0с, крест\u00a0${seconds(made)}\u00a0с${own === null ? "" : `, ${ruMoves(own)}`}.`,
    planMedian: (ms: number) => `план\u00a0${seconds(ms)}\u00a0с`,
    madeMedian: (ms: number) => `крест\u00a0${seconds(ms)}\u00a0с`,
    length: "Ваши ходы",
    lengthTip: "Ваш крест в ходах · 0–9",
    moves: ruMoves,
    fewer: "Меньше",
    more: "Больше",
    asMoves: "Ввести ходы",
    sitting: (excess: number) =>
      `В среднем на ${excess.toFixed(1)}\u00a0хода длиннее кратчайшего`,
  },
  smart: {
    name: "Смарт-куб",
    connect: "Подключить",
    connected: "Подключён",
    away: "Восстанавливаем связь с кубом…",
    solve: "Сначала соберите куб",
    back: (moves: readonly string[]) => `Чтобы вернуться: ${moves.join(" ")}`,
    lost: "Куб отключился. Остановите время вручную",
    first: "Сделайте скрамбл, первый ход после него запустит время",
    inspects: "Сделайте скрамбл, инспекция начнётся сама",
    go: "Первый ход запустит время",
    turning: "повороты",
    slip: (n: number, move: string) =>
      `Лишний поворот перед ${n}-м ходом, ${move}`,
    off: (n: number, move: string) => `${n}-м ходом должен быть ${move}`,
  },
  s: {
    atTempo: "Повороты в такт",
    rate: "Поворотов в секунду",
    other: "Своя",
    otherLabel: "Своя скорость, поворотов в секунду",
    unit: "TPS",
    inspection: "Инспекция",
    previous: "Предыдущий скрамбл",
    next: "Следующий скрамбл",
    cancel: "Отмена",
    result: (ticks: number, time: string) =>
      `${ruPlural(ticks, "щелчок", "щелчка", "щелчков")} за ${ruTime(time)}`,
    stops: (stops: number, longest: string) =>
      stops === 0
        ? "Без остановок"
        : stops === 1
          ? `Одна остановка, ${ruTime(longest)}`
          : `${stops} ${ruPlural(stops, "остановка", "остановки", "остановок")}, самая долгая ${ruTime(longest)}`,
    faster: (within: number | null) =>
      within === null
        ? "Пять сборок подряд в такт"
        : `Пять подряд не дольше ${within} ${ruPlural(within, "щелчка", "щелчков", "щелчков")}`,
    slower: (over, lost = DOWN) =>
      over === null
        ? `${lost} из последних ${OF} отстали от такта`
        : `В ${lost} из последних ${OF} больше ${over} ${ruPlural(over, "щелчка", "щелчков", "щелчков")}`,
    median: "Медиана",
    best: "Лучшее",
    heard: (ticks: number, rate: string, time: string) =>
      `${ticks} ${ruPlural(ticks, "щелчок", "щелчка", "щелчков")} на ${rate} ${ruTurns(rate)} в секунду, ${time} с`,
    pace: (rate: number) =>
      `${rate} ${Number.isInteger(rate) ? ruPlural(rate, "поворот", "поворота", "поворотов") : "поворота"} в секунду`,
    press: "Нажмите пробел",
    hold: "Зажмите пробел и отпустите",
    letGo: "Отпустите",
  },
  x: {
    level: "Уровень",
    levels: {
      free: "Готовая пара",
      plus1: "+1",
      five: "≤5",
      six: "6",
      seven: "7",
      any: "Любой",
      worth: "Стоит ли?",
    },
    levelNames: {
      free: "Готовая пара: лучший X-кросс не длиннее креста",
      plus1: "Лучший X-кросс на один ход длиннее креста",
      five: "Лучший X-кросс — не больше пяти ходов",
      six: "Лучший X-кросс — шесть ходов",
      seven: "Лучший X-кросс — семь ходов",
      any: "Любой скрамбл",
      worth:
        "Стоит ли? За 8 секунд решить, окупается ли X-кросс: да, если он не больше чем на два хода длиннее креста",
    },
    worth: {
      ask: "X-кросс или крест и пара отдельно?",
      xcross: "X-кросс",
      plus: "Крест + 1",
      keys: "Клавиша X: X-кросс, клавиша C: крест + 1",
      right: (x: number, cross: number) =>
        `Верно. Кратчайший X-кросс — ${ruMoves(x)}, крест — ${ruMoves(cross)}.`,
      wrong: (x: number, cross: number) =>
        `Неверно. Кратчайший X-кросс — ${ruMoves(x)}, крест — ${ruMoves(cross)}.`,
    },
    levelWord: (id: XLevel) =>
      ({
        free: "Готовая пара",
        plus1: "Крест + 1",
        five: "≤5 ходов",
        six: "6 ходов",
        seven: "7 ходов",
        any: "Любой",
        worth: "Стоит ли?",
      })[id],
    cross: "Крест",
    anyColour: "любой цвет",
    crossOf: (colour: string) => `${colour} крест`,
    inspection: "Инспекция",
    limitShort: (id: string) => (id === "0" ? "Без лимита" : `${id} с`),
    clock: "Осталось времени инспекции, в секундах",
    clockUp: "Прошло времени инспекции, в секундах",
    over: "Время инспекции вышло",
    reveal: "Показать решения",
    pad: "Клавиши ходов",
    prime: "Штрих",
    erase: "Удалить последний ход",
    enter: "Ввести решение",
    field: "Ваш крест с парой, ходами",
    check: "Проверить",
    worked: "Вышло",
    missed: "Не вышло",
    how: "Соберите на своём кубе и отметьте результат.",
    notMoves: "Это не запись ходов.",
    empty: "Сначала введите ходы.",
    noCross: (edges: number, turn: number) =>
      edges === 4
        ? `Крест не собран: все четыре ребра стоят вместе, и ${turn === 2 ? "D2" : turn === 1 ? "D" : "D'"} совместит их с центрами.`
        : `Крест не собран: на месте ${edges} из 4 рёбер креста.`,
    crossOnly: (n: number, best: number) =>
      `Крест собран за ${ruMoves(n)}, пары нет. Кратчайший X-кросс — ${best}.`,
    solved: (pair: string, n: number, own: number, best: number) =>
      n <= best
        ? `Крест и ${pair} за ${ruMoves(n)}: это кратчайший X-кросс.`
        : n <= own
          ? `Крест и ${pair} за ${ruMoves(n)}: для этой пары короче нельзя. С другой парой — ${best}.`
          : `Крест и ${pair} за ${ruMoves(n)}. Кратчайшее решение для этой пары — ${own}${best < own ? `, для другой — ${best}` : ""}.`,
    solutions: "Решения",
    crossRow: "Крест",
    inFront: (colour: string) => `${colour} спереди`,
    turnTo: (colour) => `Поверните куб: ${colour} спереди.`,
    startFront: "Цвет спереди в начале",
    anyFront: "Любой",
    xcrossRow: (slot: string) => `X-кросс ${slot}`,
    rowName: (kind: string, count: number) => `${kind}, ${ruMoves(count)}`,
    best: (n: number) => `Кратчайший X-кросс: ${ruMoves(n)}`,
  },
  p: {
    level: "Уровень",
    levels: {
      piece: "Одна деталь",
      pair: "Пара",
      best: "Лучшая пара",
      after: "После креста",
    },
    cross: "Крест",
    own: "Свой крест",
    ownField: "Ваш крест, ходами",
    ownBad: "Эти ходы не собирают крест.",
    useOwn: "Применить",
    shortest: "Кратчайший крест",
    ask: {
      corner: "Где окажется этот угол после креста?",
      edge: "Где окажется это ребро после креста?",
      pair: "Где окажется эта пара после креста?",
      best: "Какую пару быстрее всего собрать после этого креста?",
      after: "Какую пару собрать быстрее всего?",
    },
    corner: "Угол",
    edge: "Ребро",
    layer: {
      top: "Верхний слой",
      middle: "Средний слой",
      bottom: "Нижний слой",
    },
    layerShort: { top: "Верх", middle: "Середина", bottom: "Низ" },
    place: (layer: string, name: string) => `${layer}, ${name}`,
    faces: (colour: string) => `Куда смотрит наклейка (${colour})`,
    facing: {
      U: "вверх",
      D: "вниз",
      F: "вперёд",
      B: "назад",
      R: "вправо",
      L: "влево",
    },
    check: "Проверить",
    pick: "Сначала выберите место.",
    look: "Время показа",
    show: (s: number) => `Показать куб на ${s} с`,
    lookTime: (s: number) => `${s} с`,
    verdict: {
      full: "Верно.",
      place: "Место верное.",
      turned: "Позиция верная. Проверьте ориентацию.",
      wrong: "Место неверное.",
    },
    at: (piece: string, name: string, colour: string, facing: string) =>
      `${piece}: ${name}, ${colour} смотрит ${facing}.`,
    bestRight: (pair: string, n: number) =>
      `Верно: ${pair} собирается за ${ruMoves(n)}.`,
    bestWrong: (pair: string, n: number, yours: number) =>
      `Быстрее всего — ${pair}: ${ruMoves(n)}. Ваша — ${yours}.`,
    pairRow: (slot: string) => `Пара ${slot}`,
    placedRate: (rate: number) => `место верно ${ruPercent(rate)}`,
    fullRate: (rate: number) => `с ориентацией ${ruPercent(rate)}`,
  },
  look: {
    view: "Случай последнего слоя, вид сверху от переднего правого угла: верх, передний ряд и правый ряд.",
    which: "Какой это случай?",
    keysPll: "Введите название: T, Ja, Gc",
    keysOll: "Введите номер и нажмите Enter",
    was: (label: string) => `Это ${label}.`,
    chose: (label: string) => `Вы выбрали ${label}.`,
    whole: (label: string) => `${label} сверху, как он стоял`,
    open: (label: string) => `Открыть ${label}`,
    groups: "Случаи",
    groupAll: "Все случаи",
    answers: "Варианты ответа",
    mode: { near: "Похожие", all: "Весь набор" },
    board: "Ваше время",
    more: "Все случаи",
    fewer: "Меньше случаев",
    ...lookWords.ru,
    missed: (n: number) => `ошибок: ${n}`,
    against: (diff: string) => `${diff} к вашему обычному`,
    pattern: "Признак",
    time: (ms: number) => `${seconds(ms)}`,
  },
  tree: treeWords.ru,
  fact(fact: Fact): string {
    const side = (name: "front" | "right") =>
      name === "front" ? "Спереди" : "Справа";
    const shape: Record<SideKind, string> = {
      bar: "полоска",
      lights: "фары",
      inner: "блок у ближнего угла",
      outer: "блок у дальнего края",
      none: "три цвета",
    };
    const front = ["левая", "средняя", "правая"];
    const right = ["левая", "средняя", "правая"];
    switch (fact.kind) {
      case "shape":
        return `${side(fact.side)}: ${shape[fact.shape]}.`;
      case "bookends":
        return fact.on
          ? "Две крайние наклейки одного цвета."
          : "Две крайние наклейки разных цветов.";
      case "colours":
        return `Всего цветов: ${fact.count}.`;
      case "odd":
        return `${side(fact.side)}: третья наклейка ${fact.opposite ? "противоположного" : "соседнего"} цвета.`;
      case "ends":
        return `${side(fact.side)}: крайние наклейки ${fact.opposite ? "противоположных" : "соседних"} цветов.`;
      case "match":
        return `Спереди ${front[fact.front]} и справа ${right[fact.right]} наклейки одного цвета.`;
    }
  },
};

export const trainerWords: Record<Language, TrainerWords> = { en, ru };
