import { EVENTS, eventInfo, type RoundFormat } from "@cubehaus/core";
import type { CsvIssueCode, FileProblem } from "./import";
import { dateFormat, plainYear } from "./intl";

/** Keeps `EG-2`, a move sequence and a figure with its unit on one line. */
const whole = (line: string) =>
  line
    .replace(/EG-2/g, "EG\u20112")
    .replace(/R2 F2 R2/g, "R2\u00a0F2\u00a0R2")
    .replace(/(CLL) (\w+) (\d)/g, "$1\u00a0$2\u00a0$3")
    .replace(/(\d) (s|с|turns?|ход[а-я]*)(?=[ ,.])/g, "$1\u00a0$2");

/**
 * What Anti-CLL costs over EG-2 on a case: whole turns, and the model's seconds to a tenth.
 * Under a twentieth of a second nobody can tell the two apart.
 */
const swapCost = (turns: number, seconds: number): string => {
  const count = `${Math.abs(turns)} ${Math.abs(turns) === 1 ? "turn" : "turns"}`;
  const time = Math.abs(seconds).toFixed(1);
  const more =
    turns > 0 ? `${count} longer` : turns < 0 ? `${count} shorter` : "";
  if (Math.abs(seconds) < 0.05)
    return more ? `${more}, about as quick as EG-2.` : "As quick as EG-2.";
  const slower = `about ${time} s ${seconds > 0 ? "slower" : "quicker"}`;
  const line = more
    ? `${more} and ${slower} than EG-2.`
    : `${slower} than EG-2.`;
  return line.charAt(0).toUpperCase() + line.slice(1);
};
const swapCostRu = (turns: number, seconds: number): string => {
  const count = Math.abs(turns);
  const moves = `${count} ${plural(count, "ход", "хода", "ходов")}`;
  const time = Math.abs(seconds).toFixed(1).replace(".", ",");
  const more = turns > 0 ? `на ${moves} длиннее` : `на ${moves} короче`;
  if (Math.abs(seconds) < 0.05)
    return turns
      ? `${more.replace("на", "На")}, по времени так же.`
      : "Так же быстро, как EG-2.";
  const slower = `примерно на ${time} с ${seconds > 0 ? "медленнее" : "быстрее"}`;
  const line = turns
    ? `${more} и ${slower}, чем EG-2.`
    : `${slower}, чем EG-2.`;
  return line.charAt(0).toUpperCase() + line.slice(1);
};

const en = {
  language: "en" as "en" | "ru",
  events: EVENTS,
  defaultSession: eventInfo("333").label,
  noScramble: "No scramble",
  pictureEnlarge: "Enlarge the scramble picture",
  pictureClose: "Close the picture",
  close: "Close",
  retry: "Retry",
  sessions: "Sessions",
  newSession: "New session",
  renameSession: "Rename session",
  sessionActions: "Session actions",
  deleteSession: "Delete session",
  sessionName: "Session title",
  event: "Event",
  save: "Save",
  cancel: "Cancel",
  comment: "Comment",
  commentPrefix: "// ",
  solveNo: (n: number) => `Solve ${n}`,
  ofCount: (count: number) => `of ${count}`,
  solveOf: (n: number, count: number) => `Solve ${n} of ${count}`,
  repeat: {
    action: "Solve again",
    of: (n: number) => `No. ${n} again`,
    leave: "Back to new scrambles",
    attempts: "Attempts on this scramble",
    count: (n: number) => `${n} attempts`,
    first: "This is the first attempt",
    last: "This is the last attempt",
  },
  // One solve, opened (screens/SolveWindow.tsx).
  solveWindow: {
    copy: "Copy",
    share: "Share",
    inspection: "inspection",
    // The one plate that holds the solve's rarer actions and its date.
    more: "More",
  },
  // What the algorithm base would have done after a 3×3 solve (advice/SolveAdvice.tsx).
  advice: {
    title: "Analysis",
    working: "Looking…",
    clean: "Clean solve",
    /** After the title, in the way back's own name. */
    back: "back to the solve",
    /** The closed line's word for a solve the cube does not read as CFOP. */
    unreadShort: "not read as CFOP",
    /** The cell's steps, each in its shortest form: `cross, pairs, PLL`. */
    names: {
      cross: "cross",
      xcross: "X-cross",
      pairs: "pairs",
      oll: "OLL",
      pll: "PLL",
    },
    cross: "Cross",
    xcross: "X-cross",
    pair: (n: number) => `Pair ${n}`,
    oll: "OLL",
    pll: "PLL",
    /** Under a row that is open: the person's own moves, and a quicker algorithm. */
    you: "You",
    option: "Option",
    alreadySolved: "already solved",
    moves: (n: number) => `${n} ${n === 1 ? "move" : "moves"}`,
    seconds: (s: string) => `${s} s`,
    keyhole: "keyhole",
    through: (slots: string) => `through ${slots}`,
    inFront: (colour: string) => `${colour} in front`,
    pseudo: "pseudo pair",
    /** A step slower than the person's level allows: `3.9 s, your level 2.7 s`. */
    level: (own: string, level: string) => `${own}, your level ${level}`,
  },
  // A solve entered by confirming each step (coach/Guide.tsx).
  guide: {
    /** What the Analysis cell asks before anything is entered, and half way through. */
    first: "Which cross?",
    next: (step: string) => `Next: ${step}`,
    steps: "Steps of the solve",
    pair: (n: number) => `pair ${n}`,
    pairOf: (a: string, b: string, slot: string) => `${a} and ${b}, ${slot}`,
    best: "best",
    over: (s: string) => `+${s} s`,
    leaves: "then",
    bestCross: "One of the best here",
    /** Instead of the moves of a cross: how many there were (advice/Moveless.tsx). */
    count: "Move count",
    made: (n: number) => `you made ${n} moves`,
    crossOn: (colour: string) => `cross on ${colour}`,
    inSight: "in sight at inspection",
    /** From the analysis of a solve without moves to entering them. */
    enter: "Enter the moves",
    quicker: {
      cross: (colour: string, s: string) => `${colour} was ${s} s quicker`,
      xcross: (slot: string, s: string) => `X-cross ${slot} was ${s} s quicker`,
      same: (turns: number, s: string) =>
        `${turns} ${turns === 1 ? "move was" : "moves were"} enough, ${s} s quicker`,
    },
    other: "Other moves",
    unread: "These are not moves",
    looking: "Looking…",
    nothing: "Type the next moves",
    undo: "One step back",
    back: "Back to the solve",
    /** What the analysis sends to train: `Practise pair 2`. */
    train: {
      cross: "cross",
      xcross: "X-cross",
      pair: (n?: number) => (n ? `pair ${n}` : "F2L"),
    },
  },
  // Many algorithms pasted at once, each sorted into its case (paste/Paste.tsx).
  paste: {
    title: "Paste algorithms",
    open: "Paste algorithms",
    field: "Algorithms, one per line",
    placeholder: "One algorithm per line",
    read: "Preview",
    reading: (read: number, total: number) =>
      `Reading line ${read} of ${total}`,
    forCase: (name: string) => `For ${name}`,
    lines: (n: number) => `${n} ${n === 1 ? "line" : "lines"}`,
    picked: (n: number) => `${n} ticked`,
    seconds: (s: string) => `${s} s`,
    best: "best",
    place: (rank: number, of: number) => {
      const tail =
        rank % 100 >= 11 && rank % 100 <= 13
          ? "th"
          : (["th", "st", "nd", "rd"][rank % 10] ?? "th");
      return `${rank}${tail} of ${of}`;
    },
    slower: (s: string) => `${s} s slower than yours`,
    faster: (s: string) => `${s} s faster than yours`,
    same: "as quick as yours",
    fresh: "new variant",
    known: "already in the list",
    mine: "already yours",
    yourMain: "your main now",
    repeat: (line: number) => `Same as line ${line}`,
    unreadable: "Unrecognised moves",
    unknown: "Unknown case",
    breaksCross: "breaks the cross",
    keepsAll: "keeps the cross and the pairs",
    moves: (slots: string) =>
      `moves the ${slots} ${slots.includes(",") ? "pairs" : "pair"}`,
    other: "Other lines",
    /** A row's quiet second choice: the same line in a set inside the shown one, or around it. */
    also: (name: string) => `also ${name}`,
    keep: "Keep",
    main: "Make it my main",
    keepPicked: "Keep selected",
    nothing: "Nothing ticked.",
    kept: (n: number) =>
      n === 1
        ? "1 algorithm kept. It is in its case's algorithm list."
        : `${n} algorithms kept. Each is in its case's algorithm list.`,
    mainSet: (n: number) =>
      n === 1 ? "1 case has a new main." : `${n} cases have a new main.`,
    failed: "Could not read the lines. Try again.",
    back: "Algorithms",
  },
  // How a solve was solved, move by move (screens/Reconstruction.tsx).
  recon: {
    title: "Reconstruction",
    back: "Back to the solve",
    // The way back's word where the head names no solve (an own scramble).
    backWord: "Solve",
    solved: "Solved",
    notSolved: "Not solved",
    off: (n: number) => (n === 1 ? "1 piece off" : `${n} pieces off`),
    tps: "TPS",
    step: "Step",
    noStep: "No name",
    method: "Method",
    methods: { cfop: "CFOP", roux: "Roux", zz: "ZZ" },
    metric: "How moves are counted",
    cube: "The cube at this move",
    earlier: "Move back",
    later: "Move on",
    play: "Play",
    pause: "Pause",
    replay: "Replay",
    speed: "Replay speed",
    realTime: "Real time",
    elapsed: "Time in the replay",
    pad: "Moves",
    erase: "Erase",
    newStep: "New step",
    keyboard: "Keyboard",
    movePad: "Move keys",
    lineMoves: (n: number, metric: string) => `${n} ${metric}`,
  },
  // A reconstruction for one's own scramble (screens/OwnRecon.tsx).
  own: {
    title: "Own scramble",
    scramble: "Scramble",
    time: "Time",
    puzzle: "Puzzle",
    notMoves: (words: readonly string[], cube: string) =>
      words.length === 1
        ? `“${words[0]}” is not a move of a ${cube}.`
        : `${words.map((word) => `“${word}”`).join(", ")} are not moves of a ${cube}.`,
    badTime: "Write the time as 12.34 or 1:02.34.",
    needTime: "The time is needed to add it to the session.",
    save: "Add to session",
    clear: "Clear",
    added: (name: string) => `Added to “${name}”.`,
  },
  spokenRecord: "session best",
  spokenDeleted: "Deleted.",
  /** Said after a picked line or session, which the eye tells by its fill. */
  spokenPicked: "picked",
  noSolve: "No solve yet",
  noEarlier: "No earlier solve",
  noEarlierScramble: "No earlier scramble",
  solveHistory: "Solve history",
  // A phone's long press on the session name (screens/Sessions.tsx).
  sessionMenu: {
    history: "All solves",
    own: "Own scramble",
    rename: "Rename",
    scrambles: "Scrambles",
    hidePicture: "Hide picture",
    showPicture: "Show picture",
  },
  // A phone's whole session, opened from the file's strip (screens/SolveHistory.tsx).
  history: {
    back: "Solves",
    copyScramble: "Copy scramble",
    copied: "Copied",
    copyFailed: "Not copied",
    find: "Find a solve",
    clear: "Clear",
    none: "No solves match",
  },
  averageDetail: {
    unavailable: "These solves are unavailable.",
  },
  averageWindow: {
    solves: "Solves of the average",
    worst: "worst",
    deviation: "standard deviation",
    dropped: { best: "best, not counted", worst: "worst, not counted" },
    copied: "Average copied",
    fallback: "Copy the selected text",
    possible: {
      needs: (target: string) => `sub-${target} needs`,
      sub: (target: string) => `sub-${target}`,
      safe: "is safe",
      out: "out of reach",
    },
  },
  earlierSolve: "Earlier solve",
  laterSolve: "Later solve",
  previousScramble: "Previous scramble",
  /** A long scramble read part by part (DESIGN.md section 18a). */
  reading: {
    open: "Read the scramble part by part",
    title: "Scramble",
    part: (n: number, count: number) => `Part ${n} of ${count}`,
  },
  nextScramble: "Next scramble",
  scrambleCopied: "Scramble copied",
  scrambleCopyFailed: "Could not copy scramble",
  solveCopied: "Solve copied",
  solveCopyFailed: "Could not copy the solve",
  noLater: "This is the newest solve",
  movedTo: (n: number, name: string) =>
    n === 1 ? `Moved to ${name}` : `${n} solves moved to ${name}`,
  notMoved: {
    missing: "Not moved: a solve is no longer here.",
    destination: "Not moved: that session is gone.",
    event: "Not moved: that session is another event.",
    changed: "Not moved: the solves changed meanwhile. Try again.",
  },
  moveCount: (n: number) => `Move ${n}`,
  splitHere: "Divide session here",
  splitName: (name: string, at: number) =>
    `${name} until ${dayOf("en-GB", at)}`,
  splitDone: (n: number, name: string) =>
    n === 1
      ? `1 earlier solve is now in “${name}”`
      : `${n} earlier solves are now in “${name}”`,
  notSplit: {
    missing: "Not divided: that solve is no longer here.",
    first: "No earlier solve",
    changed: "Not divided: the solves changed meanwhile. Try again.",
    gone: "Not divided.",
  },
  deleteCount: (n: number) => `Delete ${n}`,
  clearSelection: "Cancel",
  penaltyOk: "No penalty",
  /** The three-way choice's first value, drawn short; heard as `penaltyOk`. */
  penaltyOkShort: "OK",
  /** The three-way choice's name for a screen reader. */
  penaltyChoice: "Penalty",
  penaltyPlus2: "+2",
  penaltyDnf: "DNF",
  // The status line's action (DESIGN.md section 17): the solve is the one on screen.
  deleteSolve: "Delete",
  undo: "Undo",
  stats: "Session statistics",
  chooseStat: "Choose statistic",
  customAverage: "Custom average",
  averageLength: "Number of solves",
  averageLengthError: "Enter a whole number of at least 5",
  resetAverages: "Show default statistics",
  count: "Solves",
  best: "best",
  /** The timer's own figures are the open session's; Progress and the profile show the best of all. */
  sessionBest: (average?: string) =>
    average ? `session best ${average}` : "session best",
  sessionMean: "session mean",
  mean: "mean",
  single: "single",
  ao5: "ao5",
  ao12: "ao12",
  mo3: "mo3",
  ao100: "ao100",
  undoSession: "Delete session",
  undoArchive: "Archive session",
  undoOrder: "Session order",
  undoPenalty: "Change penalty",
  undoComment: "Change comment",
  undoMark: "Change mark",
  mark: {
    // The mark's one word (owner, 2026-12-14): the solve window's plate before a mark is
    // set, and its name for a screen reader; Today counts them under the plural.
    label: "Mistake",
    ask: "Mistake",
    heading: "Mistakes",
    names: {
      cross: "Cross",
      f2l: "F2L",
      oll: "OLL",
      pll: "PLL",
      lockup: "Lockup",
    },
    which: "Which case?",
    // The exercise of a solve's mark, beside Solve again (screens/SolveWindow.tsx).
    practise: {
      cross: "Practise cross",
      f2l: "Practise F2L",
      oll: "Practise OLL",
      pll: "Practise PLL",
    },
    practiseCase: (name: string) => `Practise ${name}`,
    // The way back to the solve's window from the F2L cases or an exercise.
    backTo: (no: number) => `Solve ${no}`,
    caseTitle: "Choose an F2L case",
    today: "Today",
    week: "This week",
    added: (name: string) => `${name} is in Mine`,
    removed: (name: string) => `${name} taken out of Mine`,
  },
  undoReconstruction: "Change reconstruction",
  undoSolve: "Delete solve",
  undoSolves: "Delete solves",
  undoMove: "Move solves",
  undoMerge: "Merge sessions",
  undoSplit: "Divide session",
  timer: "Timer",
  // The way back from Progress, Settings, the palette and the key list.
  backToTimer: "Timer",
  /** The tour's way in on the timer, after it was skipped (screens/TourEntry.tsx). */
  tourEntry: "Quick tour",
  tourEntryHide: "Hide the tour",
  // Dates and counts on screen (Intl locale).
  locale: "en-GB",
  train: {
    crossOn: (colour: string) => `F2L for a ${colour} cross`,
    title: "Algorithms",
    // The phone app: a long press on a set's word, for the Home Screen widget.
    widgetShow: "Show in widget",
    widgetRemove: "Remove from widget",
    // The narrowest phone: the sets' list opened from the open set's word.
    sets: "Sets",
    modes: { learn: "Learn", drill: "Drill", review: "Review" },
    // The drill's foot: which cases, and the panel of what is set once.
    pool: "Cases",
    drawn: "Which",
    start: "Start",
    stop: "Stop",
    recognised: "Recognised",
    setUp: "Set up",
    shownBy: "Shown as",
    splitLong: "Time recognition",
    open: "Open",
    // What the drills hold: the choice over the list, and a case's own toggle.
    inDrills: "In drills",
    held: {
      all: "In drills: all",
      two: "In drills: 2-look",
      own: "In drills: mine",
      none: "In drills: none",
    },
    heldLong: {
      all: "All cases",
      two: "2-look",
      own: "The ones ticked",
      none: "None",
    },
    all: "All",
    twoLook: "2-look",
    // The other puzzle, one word at the bar's far end.
    // The puzzle choice at the bar's far end, in the short labels the switcher uses.
    puzzle: "Puzzle",
    // The trainers (section 14c): the name of their picture in the timer's row.
    trainers: "Practice",
    puzzles: {
      "333": "3×3",
      "333oh": "OH",
      "222": "2×2",
      "444": "4×4",
      "555": "5×5",
    },
    // A set whose name in the row is a word, not letters.
    setWords: { "four-parity": "Parity", sb: "Second block" },
    // F2L's slot, as cubers write it.
    slots: { fr: "FR", fl: "FL", br: "BR", bl: "BL" },
    slotNames: {
      fr: "Front right slot",
      fl: "Front left slot",
      br: "Back right slot",
      bl: "Back left slot",
    },
    // A family's member, quiet words at the far end of Learn's All line (F2L's are `slots`):
    // the insert that puts the last pair in (last slot), the 2×2's bottom under its top in
    // one go.
    memberWords: {
      oll: { oll: "OLL", ollcp: "OLLCP" },
      coll: { coll: "COLL", cmll: "CMLL" },
      ls: { right: "R U' R'", front: "F' U F" },
      "two-cll": {
        solved: "CLL",
        adj: "EG-1",
        diag: "EG-2",
        anti: "Anti-CLL",
      },
      // One-handed: the hand that turns.
      "oh-pll": { left: "left", right: "right" },
      "oh-oll": { left: "left", right: "right" },
    },
    members: {
      oll: {
        oll: "Orient the top layer",
        ollcp: "Orient the top layer and place its corners",
      },
      coll: {
        coll: "Top corners over the first two layers, edges oriented",
        cmll: "Top corners over two side blocks",
      },
      ls: {
        right: "Last pair in with R U' R'",
        front: "Last pair in with F' U F",
      },
      "two-cll": {
        solved: "Bottom solved",
        adj: "Bottom corners swapped side by side",
        diag: "Bottom corners swapped across",
        anti: "Bottom corners swapped across, solved with CLL",
      },
      "oh-pll": {
        left: "Algorithms for the left hand",
        right: "The same in the mirror, for the right hand",
      },
      "oh-oll": {
        left: "Algorithms for the left hand",
        right: "The same in the mirror, for the right hand",
      },
    },
    // OLLCP's group with nothing to orient, and its cases (`Skip 1`).
    skip: "Skip",
    // VLS's group with no top edge up yet, and its cases (`No edges 5`).
    noEdges: "No edges",
    // EG-2 and Anti-CLL, on a case's page: the other way to solve it and what it costs.
    // `cll` is the CLL case's name; `turns` and `seconds` how much longer Anti-CLL is.
    withoutEg2: (cll: string, turns: number, seconds: number) =>
      whole(
        `Without learning EG-2: play CLL ${cll}, then R2 F2 R2 (Anti-CLL). ${swapCost(turns, seconds)}`,
      ),
    playedAsCll: (cll: string, turns: number, seconds: number) =>
      whole(
        `Play CLL ${cll}, then R2 F2 R2. No EG-2 to learn. ${swapCost(turns, seconds)}`,
      ),
    // COLL's Sune and Anti-Sune cases: what to do instead (coll-shapes.ts).
    collNotes: {
      S: "Keep Sune and finish with PLL: COLL gains little here. If you learn one case, take S 5. Learn the rest later, as ZBLL.",
      AS: "Keep Antisune and finish with PLL: COLL gains little here. If you learn one case, take AS 4. Learn the rest later, as ZBLL.",
      worth: "If you learn one COLL case of this shape, take this one.",
    },
    // The 3×3's longer sets, after the ones most people learn.
    further: "3×3 advanced",
    add: "Add to drills",
    remove: "Remove from drills",
    // The case page's primary, and the drill it opens: its case named, the way on.
    drillCase: "Drill case",
    drillingCase: (name: string) => `Drilling ${name}`,
    drillPool: "All cases",
    moves: (n: number) => `${n} ${n === 1 ? "move" : "moves"}`,
    picture: "Picture",
    scramble: "Scramble",
    nothing: "Choose cases in Learn.",
    drillAll: "Drill all",
    mine: "Mine",
    everyCase: "All",
    noWeak: "Nothing to review yet.",
    // What Review holds today, said once before its first case.
    today: ({
      due,
      slow,
      missed,
    }: {
      due: number;
      slow: number;
      missed: number;
    }) =>
      [
        due > 0 && `${due} due`,
        slow > 0 && `${slow} slow`,
        missed > 0 && `${missed} often missed`,
      ]
        .filter(Boolean)
        .join(", "),
    noAlg: "No algorithm yet.",
    // The algorithm list's last line, and the person's own algorithms in it.
    addOwn: "Add your own…",
    catalogue: "Default",
    own: "yours",
    // On each of the person's own lines in the list, and the line left after it.
    removeOwn: "Remove",
    moreAlgs: (n: number) => `${n} more`,
    ownRemoved: "Removed from your algorithms.",
    // The name of the case's algorithm choice, read before the line it shows.
    algorithm: "Algorithm",
    setup: "Setup",
    defaultAlg: "Default",
    preparing: "// preparing a scramble",
    recognition: "recognition",
    median: "median",
    // A case's own figures in Learn, one line once it has an attempt.
    /** The figure beside a case's name: its median, as Results has it. */
    usual: "median",
    next: "Next",
    missed: "Missed",
    // The sitting so far, under the time before a hold (drill-session.ts).
    session: (n: number, mean: string | null) =>
      `${n} this sitting${mean === null ? "" : ` · mean ${mean}`}`,
    slowest: "slowest",
    repeatSlow: "Repeat slow",
    repeating: (n: number) => `${n} slow ${n === 1 ? "one" : "ones"} to go`,
    back: "Cases",
    // A quiet choice at the drill's foot: the first press marks the case recognised.
    holdKey: "Hold Space, release to start",
    holdTouch: "Hold, then lift to start",
    split: "Split",
    execution: "execution",
    splitHint: {
      pictureKey: "Space when you know the case, again to stop",
      pictureTouch: "Tap when you know the case, again to stop",
      scrambleKey: "Hold Space, let go, Space once you know the case",
      scrambleTouch: "Hold, let go, tap once you know the case",
    },
    keys: [
      ["Space", "Hold, let go: start"],
      ["Space", "Split: the case is recognised"],
      ["Space", "Stop"],
      ["Space Enter", "Next case"],
      ["ArrowLeft", "Previous scramble"],
      ["ArrowRight", "Next scramble"],
      ["KeyM", "Missed"],
      ["KeyS", "Repeat the slow ones"],
      ["KeyR", "Results"],
      ["Escape", "Back"],
      ["Shift+Slash", "Keyboard shortcuts"],
    ] as readonly (readonly [string, string])[],
  },
  progress: {
    // DESIGN.md section 14, the calm view: names, numbers and the trend, no sentences.
    title: "Progress",
    solves: "Solves",
    // The signed differences after the current average: what each is measured against.
    since: { 30: "in 30 days", 365: "in a year", best: "from best" } as Record<
      30 | 365 | "best",
      string
    >,
    /** The native tip on a difference: the value it is measured against. */
    against: (key: 30 | 365 | "best", name: string, value: string) =>
      key === "best"
        ? `Best ${name}: ${value}`
        : `${name} ${key === 30 ? "30 days" : "a year"} ago: ${value}`,
    single: "single",
    official: { single: "WCA single", average: "WCA average" },
    /**
     * The days of the scope and today's solves. Days in a row are the person's, of every
     * puzzle, and stand in one place: the flame (social/ProfileChip.tsx).
     */
    practice: {
      days: (n: number): string => (n === 1 ? "day" : "days"),
      today: (_n: number): string => "today",
    },
    /** Under the trend: averages that are DNF and so left out of the line. */
    needs: (n: number) => `An average needs ${n} solves.`,
    trendNeeds: (n: number) => `The trend line needs ${n} solves.`,
    /** Under the average of a session that is mostly drills. */
    drills: "Solves on drill scrambles. Personal bests leave them out.",
    colours: "By cross colour",
    colourNeeds: (n: number) => `An average needs ${n} solves of the colour`,
    none: "Times show here after the first solve.",
    solveAt: (solve: string, date: string) => `Solve ${solve} · ${date}`,
    trend: (average: string, from: string, to: string, best: string | null) =>
      `${average} trend, from ${from} to ${to}${best ? `, best ${best}` : ""}.`,
    calendar: "Days with solves",
    today: "today",
    distribution: "Distribution",
    views: {
      bests: "PBs",
      days: "Days",
      when: "When",
    },
    /** The best average and the target, named on the trend where they stand. */
    bestMark: (value: string) => `best ${value}`,
    /** The same where the PB lies outside what the line shows: whose best it is. */
    scopeBest: {
      session: "session best",
      folder: "folder best",
      selection: "best of these",
    },
    fromScopeBest: {
      session: "from session best",
      folder: "from folder best",
      selection: "from the best of these",
    },
    goalMark: (value: string) => `target ${value}`,
    hours: "Time of day",
    weekdays: "Weekdays",
    warm: "Warm-up",
    dnf: "DNF",
    mean: "mean",
    median: "median",
    best: "best",
    /** The share of results under a round time, and the count over the last bar. */
    under: (limit: string) => `under ${limit}`,
    over: (limit: string) => `over ${limit}`,
    /** A solve by its place in a sitting, and how many sittings reached that place. */
    place: (n: number) => `Solve ${n}`,
    sittings: (n: number) => `${n} ${n === 1 ? "sitting" : "sittings"}`,
    firstSolve: "first solve",
    fastest: "fastest",
    /** The calendar's pages. */
    earlier: "Earlier",
    later: "Later",
    /** The days the spread, the warm-up, the hours and the weekdays are counted over. */
    period: {
      name: "Period",
      30: "30 days",
      90: "90 days",
      365: "Year",
      all: "All time",
    } as Record<"name" | 30 | 90 | 365 | "all", string>,
    /** Each chart in a sentence, for a reader that cannot see it. */
    said: {
      spread: (count: string, median: string, mean: string) =>
        `Distribution of ${count}: median ${median}, mean ${mean}.`,
      volume: (title: string) => `${title}: solve counts.`,
      hours: (name: string, mean: string) =>
        `Mean by hour of the day. Fastest ${name}, ${mean}.`,
      weekdays: (name: string, mean: string) =>
        `Mean by weekday. Fastest ${name}, ${mean}.`,
      warm: (sittings: string, first: string) =>
        `Solves of a sitting against its median, by their order, over ${sittings}. First solve ${first}.`,
    },
    solveCount: (n: number) =>
      `${n.toLocaleString("en-GB")} ${n === 1 ? "solve" : "solves"}`,
    noSolves: "no solves",
    target: {
      title: "Target",
      /** How far the average on show is from the target. */
      left: (time: string) => `${time} to go`,
      about: (date: string) => `about ${date}`,
      reasons: {
        already: "reached",
        sparse: "needs 7 days of 5 solves in the last 90",
        flat: "no change lately",
        stale: "no practice in 30 days",
        rising: "slower lately",
        distant: "more than a year away",
      },
    },
    /** How much of the history the trend draws (progress-range.ts). */
    range: {
      label: "Range",
      last100: "Last 100",
      days30: "30 days",
      all: "All",
    },
    loading: "Loading progress…",
    failed: "Progress could not be loaded.",
    scope: {
      scope: "Solves",
      session: "One session",
      folder: "Folder",
      /** The tip on Folder while there is none: why it cannot be chosen. */
      noFolder: "No folder yet",
      selection: "Several",
      puzzle: "Event",
      average: "Average",
      /** An average the solves are too few for, in the list: why it cannot be chosen. */
      /** `inOne`: several sessions are on show, and an average is of one. */
      needs: (name: string, n: number, inOne = false) =>
        `${name} · needs ${n} solves${inOne ? " in one session" : ""}`,
      noneTicked: "Tick a session to count its solves.",
      count: (n: number) =>
        `${n.toLocaleString("en-GB")} ${n === 1 ? "solve" : "solves"}`,
    },
  },
  updateAction: "Update cubehaus",
  updateFailed: "Update failed. You can keep using this version.",
  dbMemory: "Reloading or closing this tab will erase your solves.",
  dbEarlier:
    "Solves from the earlier version are kept apart. Settings › Data can add them.",
  dbCopy:
    "A backup of your solves is on this device: Settings › Data › Import or restore.",
  siteMove: {
    moved: "cubehaus moved to cubehaus.app",
    title: "Moving solves",
    action: "Move my solves",
    sending: "Moving solves…",
    done: "Done.",
    open: "Open cubehaus.app",
    save: "Save backup",
    saved: "Backup saved.",
    openRestore: "cubehaus.app › Settings › Data",
    saveFailed: "Backup could not be saved.",
    restoreFile: "Restore at cubehaus.app › Settings › Data.",
    received: (n: number) => `Moved ${n} ${n === 1 ? "solve" : "solves"}`,
  },
  safety: {
    copy: "Your solves are kept only in this browser.",
    home: "Safari may clear your solves after 7 days away. Add cubehaus to the Home Screen to keep them.",
    save: "Save backup",
    wiped:
      "The browser cleared the solves kept here. A saved backup brings them back: Settings › Data › Import or restore.",
  },
  unsaved: (n: number) =>
    n === 1
      ? "1 solve is not saved anywhere: the browser refused to store it."
      : `${n} solves are not saved anywhere: the browser refused to store them.`,
  unsavedDownload: "Download",
  dbBusy:
    "Open in another tab that is not answering. Solves made here are saved as soon as it answers or closes.",
  dbOlder:
    "An older version is open in another tab. Solves made here are saved once you reload or close it.",
  dbOpenFailed: "Your solve history would not open. New solves wait here.",
  dbNewer: "Update cubehaus to open your history.",
  dbRestoreLatest: "Restore the latest backup",
  dbRestoreFile: "Restore from backup",
  dbSaveReadable: "Save recoverable data",
  dbRestoring: "Restoring…",
  dbRecoveryFeedback: {
    newer: "Update cubehaus to restore this backup.",
    format: "This file is not a cubehaus backup.",
    reference: "This backup is incomplete.",
    restore: "The backup could not be restored.",
    save: "Nothing could be read.",
  },
  dbFailed:
    "Your solve history could not be opened or written. New solves wait in this browser until it opens.",
  // Official terms (WCA Regulations; research A2) and DESIGN.md section 17.
  inspection: "Inspection",
  formats: {
    ao5: "Average of 5",
    mo3: "Mean of 3",
    bo1: "Best of 1",
    bo2: "Best of 2",
    bo3: "Best of 3",
    bo5: "Best of 5",
  } as Record<RoundFormat, string>,
  scramble: "Scramble",
  attempt: "Attempt",
  penalty: "Penalty",
  emptyHintKey: "Hold Space, let go to start",
  leftHand: "Left Ctrl",
  rightHand: "Right Ctrl",
  emptyHintTouch: "Hold the screen, let go to start",
  /** The start keys when they are not Space alone. */
  emptyHintKeys: (keys: string) => `Hold ${keys}, let go to start`,
  emptyHintHands: "Hold both keys, let go to start",
  /** The first solves on a device (DESIGN.md section 7): one quiet line under the count. */
  cue: {
    letGo: "Let go",
    /** The start key in a sentence: Space, or the key the person chose. */
    space: "Space",
    bothKeys: "both keys",
    press: (key: string) => `Press ${key}`,
    hold: (key: string) => `hold ${key}, let go to start`,
    overTime: "DNF: over 17 seconds",
  },
  drill: {
    title: "Scrambles",
    kind: {
      official: "WCA",
      "easy-cross": "Easy cross",
      "easy-xcross": "Easy X-cross",
      "cross-solved": "Cross solved",
      "edges-only": "Edges only",
      "corners-only": "Corners only",
      "two-gen": "2-gen, R and U",
      oll: "OLL cases",
      pll: "PLL cases",
      coll: "COLL cases",
      ll: "Last-layer cases",
      "cross-choice": "Choosing the cross",
    },
    turns: "Moves",
    cross: "Cross",
    colour: {
      U: "white",
      D: "yellow",
      F: "green",
      B: "blue",
      R: "red",
      L: "orange",
    },
    crossIn: (n: number, colour: string) =>
      `${colour} cross in ${n} ${n === 1 ? "move" : "moves"}`,
    xcrossIn: (n: number, colour: string) =>
      `${colour} x-cross in ${n} ${n === 1 ? "move" : "moves"}`,
    crossSolvedOn: (colour: string) => `${colour} cross solved`,
    anyCrossIn: (n: number) => `cross in ${n} ${n === 1 ? "move" : "moves"}`,
    anyXcrossIn: (n: number) => `x-cross in ${n} ${n === 1 ? "move" : "moves"}`,
    anyCrossSolved: "cross solved",
    choose: "choose the cross",
    edgesOnly: "edges only",
    cornersOnly: "corners only",
    twoGen: "2-gen, R and U",
    cases: (set: string, n: number) =>
      n === 0
        ? `${set}, no case picked`
        : `${set}, ${n} ${n === 1 ? "case" : "cases"}`,
    line: "Drill",
    change: "Change",
    find: "Find a case",
    all: "All",
    none: "None",
    pickOne: "Pick at least one case.",
    group: { cross: "Cross", dot: "Dot", line: "Line", L: "L shape" },
    solution: "Solution",
    hide: "Hide",
    searching: "searching",
    notFound: "none within 14 moves",
    failed: "Not found.",
    retry: "Try again",
    slotOf: (slot: string) => `${slot} slot`,
    solved: "already solved",
    open: "Scrambles",
    showSolution: "Show the cross solution",
    setting: "Scrambles",
    official: "WCA",
  },
  cross: {
    name: {
      white: "white",
      yellow: "yellow",
      green: "green",
      blue: "blue",
      red: "red",
      orange: "orange",
    },
    /** The mark by the scramble. */
    mark: (colour: string) => `${colour} cross`,
    /** The line after a solve: `cross  white 6 · yellow 4`. */
    line: "cross",
    lineLabel: "Shortest cross by colour",
    alwaysShown: "Cross lengths stay on while the app sets the cross colour",
    /** V outside a cross drill: why nothing came. */
    solutionDrill: "The cross solution comes with a cross drill",
    // Said once when the plan changes: a block of the colour furthest behind begins, or
    // every colour is close enough to the best to mix.
    nextBlock: (cross: string) => `Next 12: ${cross}`,
    mixed: "Colours mixed from here",
    pickLabel: "Colour to start on",
    overTip: (n: number) =>
      n === 0
        ? "The shortest cross"
        : `${n} ${n === 1 ? "move" : "moves"} longer than the shortest`,
  },
  waiting: (event: string) => `// preparing a ${event} scramble`,
  toGo: (n: number) => `in ${n}`,
  /** The waiting count's tip: what the number counts. */
  toGoTip: (n: number) => `After ${n} more ${n === 1 ? "solve" : "solves"}`,
  themeEditor: {
    title: "Custom theme",
    base: "Based on",
    token: {
      ground: "Background",
      ink: "Text",
      dim: "Secondary text",
      gutter: "Muted text",
      line: "Highlight",
      prime: "Prime moves",
      double: "Double moves",
      wide: "Wide moves",
      warn: "+2 and warnings",
      error: "DNF and errors",
      pb: "PBs",
    },
    picture: "Background picture",
    choose: "Choose",
    remove: "Remove",
    strength: "Picture strength",
    file: "Theme file",
    export: "Export",
    import: "Import",
    resetColours: "Reset colours",
    unreadable: (list: string) =>
      `Hard to read: ${list}. The last readable colours stay on.`,
    pictureRefused:
      "Choose a PNG, JPEG or WebP picture up to 2 MB and 4096 px.",
    importRefused: "Not a cubehaus theme.",
    saveFailed: "Could not save the theme.",
  },
  sizes: {
    title: "Sizes",
    part: {
      scramble: "Scramble",
      picture: "Picture",
      time: "Time",
      averages: "Averages",
      times: "Solve list",
    },
    note: (part: string, percent: number) => `${part} ${percent} %`,
    where: "Point at what to resize",
    reset: "Reset sizes",
    resetDone: "Sizes reset",
  },
  inspectionOn: "Inspection on",
  inspectionOff: "Inspection off",
  inspectionCancelled: "Inspection cancelled",
  solveDiscarded: "Solve discarded",
  tooShort: "Under 0.06 s. Attempt not saved.",
  cubeInterrupted: "Cube connection lost. Stop the timer yourself.",
  cubeEstimated: "The cube's first or last turn was lost. Check this time.",
  plus2Sum: (raw: string, added: number, result: string) =>
    `+2: ${raw} + ${added} = ${result}`,
  inspectionPenalty: (penalty: "+2" | "DNF", seconds: string) =>
    `${penalty}: inspection ran ${seconds} s`,
  handPlus2: "+2 set by hand",
  dnfAt: (raw: string) => `DNF. Stopped at ${raw}`,
  entry: {
    typing: "Typing",
    solution: "Solution",
    time: "Time",
    attempted: "Attempted",
    solved: "Solved",
    scrambles: "Show scrambles",
    check: "Check solution",
    startClock: "Start timer",
    invalidTime: "Enter a time, such as 12.34.",
    invalidCount: "Enter a whole number from zero to the number attempted.",
    invalidAttempted: "Enter at least two cubes.",
    countFirst: (shown: number, typed: number) =>
      `The scrambles shown are for ${shown} cubes. Press Show scrambles for ${typed}.`,
    invalidMove: (move: string) => `Invalid move: ${move}`,
    unsolved: "Solution does not solve the cube",
    checkFailed: "The solution could not be checked. Try again.",
  },
  fmcHint: "Type the number of moves, Enter. D: DNF",
  fmcOver: "Over 80 moves: DNF",
  mbfHint: (cubes: number) =>
    `How many of the ${cubes} cubes are solved? Enter. Esc removes the attempt`,
  mbfPoints: (points: number) =>
    `${points} ${points === 1 ? "point" : "points"}`,
  mbfDnf: "DNF: fewer than 2 solved, or more unsolved than solved",
  notYet: (title: string) => `${title} is not available yet`,
  paletteTitle: "Commands",
  palettePlaceholder: "Type a command",
  paletteEmpty: "No commands found",
  keysTitle: "Keyboard shortcuts",
  /** Touch gestures: the hint said where each works, and the list in place of the keys. */
  gestures: {
    title: "Gestures",
    /** Settings › Timer: the first-run pictures again (the key list where there are keys). */
    guide: "Controls",
    /** The first run on a touch screen: the controls as small moving pictures. */
    welcome: {
      title: "Controls",
      start: "Start",
      done: "Done",
      words: [
        "Start",
        "Stop",
        "Delete",
        "+2",
        "DNF",
        "Comment",
        "Scramble",
        "Sessions",
      ] as readonly string[],
    },
    deleted: "Deleted.",
    /** Beside Undo on a phone, after a swipe or a tap changed the solve on show. */
    offer: {
      deleted: "Deleted.",
      plus2: "Marked +2.",
      dnf: "Marked DNF.",
      "plus2-off": "+2 removed.",
      "dnf-off": "DNF removed.",
      clean: "Penalty removed.",
    },
    undo: "Undo",
    comment: ["Swipe the time ↑", "Comment on the solve"] as readonly [
      string,
      string,
    ],
    phoneSession: [
      "Hold the session name",
      "All solves, rename, scrambles, picture",
    ] as readonly [string, string],
    hint: {
      "time-left": "Swipe the time left to delete it",
      "time-right": "Swipe the time right for +2",
      "time-down": "Swipe the time down for DNF",
      "time-up": "Swipe the time up to comment",
      scramble: "Swipe the scramble for the next one",
      "row-left": "Swipe a time in the list left to delete it",
      session: "Swipe the session name for the next session",
      drill: "Swipe left for the next case, right for missed",
      learn: "Swipe a case to add it to drills or remove it",
    },
    /** The rows of the list: what to do, what it does. */
    list: [
      ["Hold the screen, let go", "Start (inspection first when it is on)"],
      ["Touch the screen", "Stop"],
      ["Swipe the time ←", "Delete the solve"],
      ["Swipe the time →", "+2 on or off"],
      ["Swipe the time ↓", "DNF on or off"],
      ["Swipe the scramble ← →", "Next or previous scramble"],
      [
        "Touch a move of the scramble, slide along it",
        "The cube after that move",
      ],
      ["Tap a time in the list", "Open that solve"],
      ["Hold a time in the list", "Select solves"],
      ["Swipe a time in the list ←", "Delete the solve"],
      ["Tap the session name", "All sessions"],
      ["Swipe the session name ← →", "Next or previous session"],
    ] as readonly (readonly [string, string])[],
    /** The key list on a touch screen: the gestures under what they act on. */
    on: {
      screen: "Screen",
      time: "The time",
      scramble: "Scramble",
      list: "Solve list",
      session: "Session name",
      algorithms: "Algorithms",
    },
    algorithms: [
      ["Algorithms: swipe ← after a case", "Next case"],
      ["Algorithms: swipe → after a case", "Missed"],
      ["Algorithms: swipe a case in Learn", "Add to drills or remove"],
    ] as readonly (readonly [string, string])[],
  },
  switcher: {
    newSession: "New session",
    /** A card's `…` plate: its menu (rename, move, merge, archive, delete). */
    more: (name: string) => `More for ${name}`,
    find: "Find",
    moveTo: "Move to…",
    ungroup: "Ungroup",
    deletePicked: (n: number) => `Delete ${n}`,
    folderTile: (name: string, n: number) =>
      `${name}, folder of ${n} ${n === 1 ? "session" : "sessions"}`,
    query: "Find or create",
    clearFind: "Clear · Esc",
    create: (name: string) => `Create “${name}”`,
    rename: "Rename",
    delete: "Delete",
    event: (label: string) => `Event: ${label}. Next event`,
    folder: "Folder",
    newFolder: "New folder",
    moveOut: "Remove from folder",
    folderActions: "Folder actions",
    moved: "Order changed.",
    folderMade: "Folder made.",
    undo: "Undo",
    archive: "Archive",
    unarchive: "Unarchive",
    archived: "Archived.",
    unarchived: "Back in the list.",
    archivedMark: "archived",
    trashed: "In the trash for 30 days.",
    archiveView: "Archive",
    trashView: "Trash",
    competition: "Competition",
    back: "Back to sessions",
    restored: (name: string) => `Restored: ${name}`,
    trashEmpty: "The trash is empty.",
    solves: (n: number) => `${countEn(n)} ${n === 1 ? "solve" : "solves"}`,
    /** A folder card's figure. */
    sessions: (n: number) => `${n} ${n === 1 ? "session" : "sessions"}`,
    left: (span: string) => `${span} left`,
    restore: "Restore",
    deleteForever: "Delete forever",
    deleteForeverQuestion: (name: string) =>
      `Delete “${name}” forever? This cannot be undone.`,
    emptyTrash: "Empty trash",
    emptyTrashQuestion:
      "Delete everything in the trash forever? This cannot be undone.",
    deletedForever: "Deleted forever.",
    moveTitle: "Move solves",
    moveQuery: (n: number) =>
      n === 1 ? "Move this solve to…" : `Move ${n} solves to…`,
    moveNone: (event: string) =>
      `No other ${event} session yet. Type a name to make one.`,
    merge: "Merge",
    mergeTitle: "Merge sessions",
    mergeQuery: (names: readonly string[]) =>
      names.length === 1
        ? `Merge “${names[0]}” into…`
        : `Merge ${names.length} sessions into…`,
    mergePicked: (n: number) => (n === 1 ? "Merge into…" : `Merge ${n} into…`),
    mergeNone: (event: string) => `No other ${event} session to merge into.`,
    merged: (name: string) => `Merged into “${name}”.`,
    notMerged: {
      missing: "Not merged: a session is no longer here.",
      target: "Not merged: that session is gone.",
      event: "Only sessions of the same event can be merged.",
      changed: "Not merged: a session changed meanwhile. Try again.",
      gone: "Not merged.",
      nothing: "Not merged.",
    } as Record<
      "missing" | "target" | "event" | "changed" | "gone" | "nothing",
      string
    >,
  },
  splits: {
    title: "Splits",
    off: "Off",
    custom: "Custom",
    part: (number: number) => `Part ${number}`,
    add: "Add part",
    remove: (number: number) => `Remove part ${number}`,
  },
  settings: {
    data: "Data",
    privacy: "Privacy",
    rules: "Rules",
    licences: "Licences",
    phoneApp: "iPhone app",
    phoneAppBeta: "Beta",
    support: "Support",
    supportProblem: "Report a problem or suggest a feature",
    supportStar: "Star on GitHub",
    supportCoffee: "Buy me a coffee",
    version: "Version",
    backup: "Backup",
    backupSave: "Save",
    backupFailed: "Couldn’t save backup.",
    restoreChoose: "Choose file",
    restoring: "Restoring…",
    restored: (r: {
      added: number;
      skipped: number;
      updated: number;
      created: number;
    }) =>
      `Restored. ${importedEn(r)}${r.updated > 0 ? ` Updated: ${countEn(r.updated)}.` : ""}`,
    restoreProblem: {
      format: "Choose a cubehaus backup. Nothing changed.",
      newer: "Update cubehaus, then open the backup again.",
      reference: "Some sessions are missing from the backup. Nothing changed.",
    } as Record<"format" | "newer" | "reference", string>,
    restoreFailed: "Couldn’t restore backup. Nothing changed.",
    earlier: "Solves from the earlier version",
    earlierAdd: "Add",
    earlierAdded: "Added. Where both had the same solve, the newer edit stays.",
    earlierFailed: "They could not be read. Nothing was changed.",
    backups: "Backups",
    backupFolder: "Folder",
    backupFolderChange: "Change",
    backupFolderFailed: "Folder unavailable. Choose another.",
    backupLast: "Latest backup",
    backupNone: "None yet",
    backupNow: "Back up now",
    backupRetry: "Try again",
    backupDone: "Backed up.",
    backupError: (reason: string) => `The last backup failed: ${reason}`,
    backupRestore: "Restore",
    backupConfirm: (when: string) =>
      `Replace the history with the backup from ${when}? The current history is backed up first.`,
    backupCancel: "Cancel",
    importFrom: "Import or restore",
    importReading: "Reading the file…",
    importing: "Importing…",
    importFailed: "The import could not finish. Nothing was changed.",
    importProblem: {
      empty: "The file is empty.",
      "no-times": "No solve times found.",
      "too-large": "Choose a file up to 256 MB.",
      "unsupported-shape":
        "cubehaus can’t read this file. It reads its own backups and exports, files from csTimer, CubeTime, Twisty Timer and CubeDesk, and tables or lists of times.",
      json: "The file looks like JSON but can’t be read.",
      object: "The file has no csTimer sessions.",
      sessions: "The file has no csTimer sessions.",
      "cubetime-csv":
        "This CubeTime CSV can’t be read. Check the header and quoting.",
      "cubetime-selection": "Choose CSV files with distinct names.",
      "twisty-backup": "This Twisty Timer backup can’t be read.",
      cubedesk: "This CubeDesk export can’t be read.",
      newer: "Update cubehaus, then open the backup again.",
      reference: "The backup is damaged: some solves have no session in it.",
      damaged: "Backup damaged. Choose another.",
    } as Record<FileProblem, string>,
    importSessions: "Sessions in the file",
    importConfirm: (n: number, penalized = 0) =>
      n > 0
        ? `Import ${countEn(n)} ${n === 1 ? "solve" : "solves"}`
        : penalized > 0
          ? `Add ${penalized} ${penalized === 1 ? "penalty" : "penalties"}`
          : "Import",
    importCancel: "Cancel",
    importClose: "Close",
    importHere: (n: number) =>
      n === 1
        ? "1 of them is already here."
        : `${countEn(n)} of them are already here.`,
    importAllHere: (n: number) =>
      n === 1
        ? "This solve is already here."
        : `All ${countEn(n)} solves are already here.`,
    importInto: (session: string, already: boolean) =>
      `${already ? "already in" : "into"} “${session}”`,
    importPenalized: (n: number) =>
      `${n} of them ${n === 1 ? "gets" : "get"} the +2 or DNF the CSV left out.`,
    importIsBackup: "This backup restores both solves and settings.",
    importNamed: (name: string) =>
      `The file names no session: its solves go into “${name}”, named after the file.`,
    importUndated: (n: number) =>
      `The file has no dates: ${n === 1 ? "the solve gets" : `${countEn(n)} solves get`} today’s, in the file’s order.`,
    importCsvPenalties:
      "CubeTime CSV omits +2 and DNF. Export as csTimer to keep penalties.",
    importCsvZone: (zone: string) =>
      `Times without a zone are read as ${zone}.`,
    importCsvRows: (
      name: string,
      rows: number[],
      code: CsvIssueCode,
      puzzle?: string,
    ) =>
      `“${name}”${aside(puzzle)}: ${rowList(rows, "row", "rows", "and", (n) => `${n} more`)} ${rows.length === 1 ? "stays" : "stay"} out. ${
        {
          "invalid-time": "The time can’t be read.",
          "invalid-date": "The date can’t be read.",
          "ambiguous-local-date":
            "That hour came twice when the clocks went back.",
          "nonexistent-local-date":
            "That hour was skipped when the clocks went forward.",
          "missing-dnf-time": "A DNF in CSV keeps no time.",
          "ambiguous-plus2": "A +2 in CSV can’t be split from the time.",
        }[code]
      }`,
    importUnknownEvent: (
      name: string,
      type: string | undefined,
      from: string,
    ) =>
      type
        ? `“${name}” becomes a 3×3 session: cubehaus has no puzzle for ${from}’s “${type}”.`
        : `“${name}” names no puzzle, so it becomes a 3×3 session.`,
    importMissingSession: (name: string, puzzle?: string) =>
      `“${name}”${aside(puzzle)} is not among the file’s sessions: its solves come in under that name.`,
    importUnreadRows: (name: string, rows: number[], puzzle?: string) =>
      `“${name}”${aside(puzzle)}: ${rowList(rows, "row", "rows", "and", (n) => `${n} more`)} can’t be read and will stay out.`,
    exportCsTimer: "Export for csTimer",
    exportCsv: "Export as CSV",
    exportSession: "This session",
    exportAll: "All",
    savedToDownloads: "Saved to Downloads.",
    exported: (r: { solves: number; fields: string[] }, saved = "Saved.") =>
      r.solves === 0
        ? saved
        : `${saved} For ${r.solves} ${r.solves === 1 ? "solve" : "solves"} the file leaves out ${joinList(
            lost(r.fields, {
              started_at: "the date’s milliseconds",
              inspection_ms: "inspection times",
              moves: "move counts",
              solution: "solutions",
              cubes_solved: "cube counts",
              cubes_attempted: "cube counts",
              import_extra: "split times",
            }),
            "and",
          )}. A backup keeps everything.`,
    imported: (r: ImportCounts) => importedEn(r),
    theme: "Theme",
    accent: "Accent",
    accentChoices: {
      green: "Green",
      cyan: "Cyan",
      blue: "Blue",
      violet: "Violet",
      coral: "Coral",
      ink: "No colour",
    },
    themeChoices: {
      system: "System",
      dark: "Dark",
      light: "Light",
      custom: "Custom",
    },
    title: "Settings",
    busy: "Open in another tab that is not answering. Settings can be changed there, or here once it answers or closes.",
    busyOlder:
      "An older version is open in another tab. Settings can be changed here once you reload or close it.",
    language: "Language",
    languages: { en: "English", ru: "Русский" },
    inspection: "Inspection",
    inspectionChoices: {
      official: "15 seconds",
      off: "Off",
    },
    calls: "Inspection alerts",
    callChoices: { tick: "Click", voice: "Voice", off: "Off" },
    keysChange: "Change",
    keysRemove: "Remove",
    keysReset: "Reset",
    keysResetDone: "Shortcuts reset",
    keysAll: "All shortcuts",
    keysOpen: "Open",
    keysDone: "Done",
    keysPress: "Press a key",
    keysCancel: "No changes",
    keysUnbound: "None",
    keysReserved: "Reserved by the system or browser",
    keysInvalid: "Choose a different key",
    keysFailed: "Couldn’t save shortcut",
    keysConflict: (binding: string, names: string) =>
      `${binding} is used by ${names}`,
    startMode: "Start key",
    startSpace: "Space",
    startTwoHandKeys: (left: string, right: string) =>
      `Two hands: ${left} and ${right}`,
    holdMs: "Hold duration",
    holdValue: (ms: number) => `${(ms / 1000).toFixed(2)} s`,
    running: "Time while solving",
    runningChoices: {
      tenths: "Tenths",
      hundredths: "Hundredths",
      seconds: "Seconds",
      hidden: "Hidden",
    },
    precision: "Final time",
    holdingTop: "Cube top",
    holdingFront: "Cube front",
    holdingAny: "Any side",
    cross: "Cross colour",
    thisSession: "This session",
    apart: "Separate for this session",
    sections: {
      timer: "Timer",
      look: "Appearance",
      keys: "Shortcuts",
      data: "Data",
    },
    crossChoices: { any: "Any", assigned: "Auto" },
    crossColours: "Colours to practise",
    layout: "Timer layout",
    layouts: { lift: "Detailed", times: "Compact", focus: "Focus" },
    recordCue: "Highlight session bests",
    advice: "Solve analysis",
    onOff: { on: "On", off: "Off" },
    today: "Solves today",
    awake: "Keep the screen on",
    vibration: "Vibration",
    /** The last settings row: every setting back to its default, after a question. */
    resetAll: "All settings",
    resetAllAction: "Reset",
    resetAllAsk: "Reset all settings? Your solves will stay.",
    resetAllCancel: "Cancel",
    resetAllDone: "Settings are back to their defaults.",
    /** The pages behind a row: what is set once and left. */
    pages: {
      device: "This device",
      shown: "What’s shown",
      sizes: "Sizes",
      about: "About",
    },
    timerButton: "Timer button without holding",
    smartCube: "Smart cube",
    trainerMenus: { more: "More sets", slow: "Metronome" },
    minimalToolbar: "Timer only",
    algorithmsRow: "Algorithms and trainers",
    /** What to show: the headings of its three groups. */
    shownGroups: {
      buttons: "Buttons under the timer",
      timer: "On the timer",
      practice: "Practice",
    },
    entry: "Time entry",
    startTwoHand: "Two keys",
    startHandsNote: "Hold both keys, then release.",
    statsLabel: "Statistics",
    statsReset: "Show defaults",
    sizeLess: "Smaller",
    sizeMore: "Larger",
    about: "About",
    groups: {
      theme: "Theme",
    },
  },
  officialFrom: (date: string) => `Joins the WCA events on ${date}`,
  officialUntil: (date: string) => `WCA event until ${date}`,
};

export type Text = typeof en;

// Russian forms: 1 сборка, 2 сборки, 5 сборок; 21 сборка, 11 сборок.
/** The words for the fields a file left out, each once, in the given order. */
function lost(fields: readonly string[], words: Record<string, string>) {
  return [
    ...new Set(
      Object.keys(words)
        .filter((field) => fields.includes(field))
        .map((field) => words[field] as string),
    ),
  ];
}

/** "18 Nov", with the year when it is not this one. */
function dayOf(locale: string, at: number) {
  const year = new Date(at).getFullYear() !== new Date().getFullYear();
  return plainYear(
    dateFormat(locale, {
      day: "numeric",
      month: "short",
      ...(year ? { year: "numeric" } : {}),
    }),
  ).format(new Date(at));
}

/** "a, b and c". */
function joinList(items: readonly string[], and: string) {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} ${and} ${items.at(-1)}`;
}

/** What an import or restore came to: solves added and already here, sessions made. */
interface ImportCounts {
  added: number;
  skipped: number;
  created: number;
  penalized?: number;
}

function importedEn(r: ImportCounts): string {
  const penalized = r.penalized ?? 0;
  const here = r.skipped > 0 ? ` Already here: ${countEn(r.skipped)}.` : "";
  const solves =
    r.added > 0
      ? `Added ${countEn(r.added)} ${r.added === 1 ? "solve" : "solves"}${
          r.created > 0
            ? ` in ${r.created} new ${r.created === 1 ? "session" : "sessions"}`
            : ""
        }.${here}`
      : r.created > 0
        ? `Added ${r.created} empty ${r.created === 1 ? "session" : "sessions"}.${here}`
        : penalized > 0
          ? here.trim()
          : r.skipped === 1
            ? "Nothing new: the solve is already here."
            : r.skipped > 1
              ? `Nothing new: all ${countEn(r.skipped)} solves are already here.`
              : "Nothing new.";
  if (penalized === 0) return solves;
  const penalties = `Added ${penalized} ${penalized === 1 ? "penalty" : "penalties"}.`;
  return solves ? `${solves} ${penalties}` : penalties;
}

function importedRu(r: ImportCounts): string {
  const penalized = r.penalized ?? 0;
  const here = r.skipped > 0 ? ` Уже здесь: ${groupedCount(r.skipped)}.` : "";
  const solves =
    r.added > 0
      ? `${plural(r.added, "Добавлена", "Добавлены", "Добавлено")} ${groupedCount(r.added)} ${plural(r.added, "сборка", "сборки", "сборок")}${
          r.created > 0
            ? ` в ${r.created} ${plural(r.created, "новую сессию", "новые сессии", "новых сессий")}`
            : ""
        }.${here}`
      : r.created > 0
        ? `${plural(r.created, "Добавлена", "Добавлены", "Добавлено")} ${r.created} ${plural(r.created, "пустая сессия", "пустые сессии", "пустых сессий")}.${here}`
        : penalized > 0
          ? here.trim()
          : r.skipped === 1
            ? "Ничего нового: сборка уже здесь."
            : r.skipped > 1
              ? `Ничего нового: все ${groupedCount(r.skipped)} ${plural(r.skipped, "сборка", "сборки", "сборок")} уже здесь.`
              : "Ничего нового.";
  if (penalized === 0) return solves;
  const penalties = `${plural(penalized, "Добавлен", "Добавлены", "Добавлено")} ${penalized} ${plural(penalized, "штраф", "штрафа", "штрафов")}.`;
  return solves ? `${solves} ${penalties}` : penalties;
}

/** " (2×2)" after a session name that another session in the same file also has. */
function aside(puzzle: string | undefined) {
  return puzzle ? ` (${puzzle})` : "";
}

/** "rows 4, 17 and 30", at most five numbers and a count of the rest. */
function rowList(
  rows: readonly number[],
  one: string,
  several: string,
  and: string,
  more: (n: number) => string,
) {
  if (rows.length === 1) return `${one} ${rows[0]}`;
  const shown = rows.slice(0, rows.length > 6 ? 5 : rows.length);
  const rest = rows.length - shown.length;
  const tail = rest > 0 ? more(rest) : String(shown.pop());
  return `${several} ${shown.join(", ")} ${and} ${tail}`;
}

/**
 * "1,240": the English counts as the rest of the English text writes them (Progress, the
 * solve counts in the import's table), not with the Russian space.
 */
function countEn(n: number) {
  return n.toLocaleString("en-GB");
}

/** "1 240": thousands apart by a no-break space, as Russian writes them. */
function groupedCount(n: number) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
}

export function plural(n: number, one: string, few: string, many: string) {
  const tens = Math.abs(n) % 100;
  const ones = tens % 10;
  if (tens >= 11 && tens <= 14) return many;
  if (ones === 1) return one;
  if (ones >= 2 && ones <= 4) return few;
  return many;
}

const ru: Text = {
  language: "ru",
  events: EVENTS,
  defaultSession: eventInfo("333").label,
  noScramble: "Нет скрамбла",
  pictureEnlarge: "Увеличить картинку скрамбла",
  pictureClose: "Закрыть картинку",
  close: "Закрыть",
  retry: "Ещё раз",
  sessions: "Сессии",
  newSession: "Новая сессия",
  renameSession: "Переименовать сессию",
  sessionActions: "Действия с сессией",
  deleteSession: "Удалить сессию",
  sessionName: "Название сессии",
  event: "Дисциплина",
  save: "Сохранить",
  cancel: "Отмена",
  comment: "Комментарий",
  commentPrefix: "// ",
  solveNo: (n) => `№ ${n}`,
  ofCount: (count) => `из ${count}`,
  solveOf: (n, count) => `Сборка ${n} из ${count}`,
  repeat: {
    action: "Ещё раз",
    of: (n) => `Снова № ${n}`,
    leave: "К новым скрамблам",
    attempts: "Попытки на этом скрамбле",
    count: (n) => `${n} ${plural(n, "попытка", "попытки", "попыток")}`,
    first: "Это первая попытка",
    last: "Это последняя попытка",
  },
  solveWindow: {
    copy: "Копировать",
    share: "Поделиться",
    inspection: "инспекция",
    more: "Ещё",
  },
  advice: {
    title: "Разбор",
    working: "Считаю…",
    clean: "Чисто",
    back: "назад к сборке",
    unreadShort: "не читается как CFOP",
    names: {
      cross: "крест",
      xcross: "x-кросс",
      pairs: "пары",
      oll: "OLL",
      pll: "PLL",
    },
    cross: "Крест",
    xcross: "X-кросс",
    pair: (n: number) => `Пара ${n}`,
    oll: "OLL",
    pll: "PLL",
    you: "У вас",
    option: "Вариант",
    alreadySolved: "уже собрана",
    moves: (n: number) => `${n} ${plural(n, "ход", "хода", "ходов")}`,
    seconds: (s: string) => `${s} с`,
    keyhole: "кейхол",
    through: (slots: string) => `через ${slots}`,
    inFront: (colour: string) => `${colour} спереди`,
    pseudo: "псевдопара",
    level: (own: string, level: string) => `${own}, ваш уровень ${level}`,
  },
  guide: {
    first: "Какой крест?",
    next: (step: string) => `Дальше ${step}`,
    steps: "Шаги сборки",
    pair: (n: number) => `пара ${n}`,
    pairOf: (a: string, b: string, slot: string) => `${a} и ${b}, ${slot}`,
    best: "лучший",
    over: (s: string) => `+${s} с`,
    leaves: "затем",
    bestCross: "Один из лучших здесь",
    count: "Число ходов",
    made: (n: number) => `у вас ${n} ${plural(n, "ход", "хода", "ходов")}`,
    crossOn: (colour: string) => `цвет креста: ${colour}`,
    inSight: "видно на инспекции",
    enter: "Ввести ходы",
    quicker: {
      cross: (colour: string, s: string) => `${colour} быстрее на ${s} с`,
      xcross: (slot: string, s: string) => `X-кросс ${slot} быстрее на ${s} с`,
      same: (turns: number, s: string) =>
        `Хватило бы ${turns} ${plural(turns, "хода", "ходов", "ходов")}, быстрее на ${s} с`,
    },
    other: "Другие ходы",
    unread: "Это не ходы",
    looking: "Считаю…",
    nothing: "Впишите следующие ходы",
    undo: "На шаг назад",
    back: "Назад к сборке",
    train: {
      cross: "крест",
      xcross: "x-кросс",
      pair: (n?: number) => (n ? `пару ${n}` : "F2L"),
    },
  },
  paste: {
    title: "Вставить алгоритмы",
    open: "Вставить алгоритмы",
    field: "Алгоритмы, по одному на строку",
    placeholder: "По одному алгоритму на строку",
    read: "Проверить",
    reading: (read: number, total: number) =>
      `Разбираю строку ${read} из ${total}`,
    forCase: (name: string) => `Для ${name}`,
    lines: (n: number) => `${n} ${plural(n, "строка", "строки", "строк")}`,
    picked: (n: number) => `отмечено: ${n}`,
    seconds: (s: string) => `${s} с`,
    best: "лучший",
    place: (rank: number, of: number) => `${rank}-й из ${of}`,
    slower: (s: string) => `на ${s} с медленнее вашего`,
    faster: (s: string) => `на ${s} с быстрее вашего`,
    same: "как ваш",
    fresh: "новый вариант",
    known: "уже в списке",
    mine: "уже ваш",
    yourMain: "сейчас основной",
    repeat: (line: number) => `Как строка ${line}`,
    unreadable: "Ходы не распознаны",
    unknown: "Случай не найден",
    breaksCross: "ломает крест",
    keepsAll: "крест и пары на месте",
    moves: (slots: string) =>
      `${slots.includes(",") ? "двигает пары" : "двигает пару"} ${slots}`,
    other: "Остальные строки",
    also: (name: string) => `также ${name}`,
    keep: "Сохранить",
    main: "Сделать основным",
    keepPicked: "Сохранить выбранные",
    nothing: "Ничего не отмечено.",
    kept: (n: number) =>
      `Сохранено: ${n}. ${n === 1 ? "Алгоритм — в списке своего случая." : "Каждый — в списке своего случая."}`,
    mainSet: (n: number) =>
      `Новый основной: ${n} ${plural(n, "случай", "случая", "случаев")}.`,
    failed: "Не удалось разобрать строки. Попробуйте ещё раз.",
    back: "Алгоритмы",
  },
  recon: {
    title: "Реконструкция",
    back: "Назад к сборке",
    backWord: "Сборка",
    solved: "Собрано",
    notSolved: "Не собрано",
    off: (n) => `Не на месте: ${n}`,
    tps: "TPS",
    step: "Этап",
    noStep: "Без названия",
    method: "Метод",
    methods: { cfop: "CFOP", roux: "Roux", zz: "ZZ" },
    metric: "Как считаются ходы",
    cube: "Куб на этом ходу",
    earlier: "Ход назад",
    later: "Ход вперёд",
    play: "Воспроизвести",
    pause: "Пауза",
    replay: "Повтор",
    speed: "Скорость повтора",
    realTime: "Реальное время",
    elapsed: "Время в повторе",
    pad: "Ходы",
    erase: "Стереть",
    newStep: "Новый этап",
    keyboard: "Клавиатура",
    movePad: "Кнопки ходов",
    lineMoves: (n, metric) => `${n} ${metric}`,
  },
  own: {
    title: "Свой скрамбл",
    scramble: "Скрамбл",
    time: "Время",
    puzzle: "Головоломка",
    notMoves: (words, cube) =>
      words.length === 1
        ? `«${words[0]}» — не ход для ${cube}.`
        : `${words.map((word) => `«${word}»`).join(", ")} — не ходы для ${cube}.`,
    badTime: "Время пишется так: 12.34 или 1:02.34.",
    needTime: "Чтобы добавить в сессию, нужно время.",
    save: "Добавить в сессию",
    clear: "Очистить",
    added: (name) => `Добавлено в «${name}».`,
  },
  spokenRecord: "лучшее в сессии",
  spokenDeleted: "Удалено.",
  spokenPicked: "выбрано",
  noSolve: "Сборок ещё нет",
  noEarlier: "Раньше сборок нет",
  noEarlierScramble: "Раньше скрамблов нет",
  previousScramble: "Предыдущий скрамбл",
  reading: {
    open: "Читать скрамбл по частям",
    title: "Скрамбл",
    part: (n: number, count: number) => `Часть ${n} из ${count}`,
  },
  solveHistory: "История сборок",
  sessionMenu: {
    history: "Все сборки",
    own: "Свой скрамбл",
    rename: "Переименовать",
    scrambles: "Скрамблы",
    hidePicture: "Скрыть картинку",
    showPicture: "Показать картинку",
  },
  history: {
    back: "Сборки",
    copyScramble: "Копировать скрамбл",
    copied: "Скопировано",
    copyFailed: "Не скопировано",
    find: "Найти сборку",
    clear: "Очистить",
    none: "Ничего не найдено",
  },
  averageDetail: {
    unavailable: "Эти сборки недоступны.",
  },
  averageWindow: {
    solves: "Сборки среднего",
    worst: "худшее",
    deviation: "стандартное отклонение",
    dropped: { best: "лучшая, не в счёт", worst: "худшая, не в счёт" },
    copied: "Среднее скопировано",
    fallback: "Скопируйте выделенный текст",
    possible: {
      needs: (target: string) => `для sub-${target} нужно`,
      sub: (target: string) => `sub-${target}`,
      safe: "гарантировано",
      out: "недостижимо",
    },
  },
  earlierSolve: "Предыдущая сборка",
  laterSolve: "Следующая сборка",
  nextScramble: "Следующий скрамбл",
  scrambleCopied: "Скрамбл скопирован",
  scrambleCopyFailed: "Не удалось скопировать скрамбл",
  solveCopied: "Сборка скопирована",
  solveCopyFailed: "Не удалось скопировать сборку",
  noLater: "Это последняя сборка",
  movedTo: (n, name) =>
    n === 1
      ? `Перенесена в «${name}»`
      : `${n} ${plural(n, "сборка перенесена", "сборки перенесены", "сборок перенесено")} в «${name}»`,
  notMoved: {
    missing: "Не перенесено: одной из сборок уже нет.",
    destination: "Не перенесено: этой сессии уже нет.",
    event: "Не перенесено: в этой сессии другая дисциплина.",
    changed: "Не перенесено: сборки успели измениться. Попробуйте ещё раз.",
  },
  moveCount: (n) => `Перенести: ${n}`,
  splitHere: "Разделить сессию здесь",
  splitName: (name, at) => `${name} по ${dayOf("ru-RU", at)}`,
  splitDone: (n, name) =>
    `${n} ${plural(n, "ранняя сборка", "ранние сборки", "ранних сборок")} теперь в «${name}»`,
  notSplit: {
    missing: "Не разделено: этой сборки уже нет.",
    first: "Раньше сборок нет",
    changed: "Не разделено: сборки успели измениться. Попробуйте ещё раз.",
    gone: "Не разделено.",
  },
  deleteCount: (n) => `Удалить: ${n}`,
  clearSelection: "Отмена",
  penaltyOk: "Без штрафа",
  penaltyOkShort: "OK",
  penaltyChoice: "Штраф",
  penaltyPlus2: "+2",
  penaltyDnf: "DNF",
  deleteSolve: "Удалить",
  undo: "Отменить",
  stats: "Статистика сессии",
  chooseStat: "Выбрать показатель",
  customAverage: "Своё среднее",
  averageLength: "Число сборок",
  averageLengthError: "Введите целое число от 5",
  resetAverages: "Показать стандартные показатели",
  count: "Сборок",
  best: "лучшее",
  sessionBest: (average?: string) =>
    average ? `лучшее ${average} сессии` : "лучшее сессии",
  sessionMean: "среднее сессии",
  mean: "среднее",
  single: "сингл",
  ao5: "ao5",
  ao12: "ao12",
  mo3: "mo3",
  ao100: "ao100",
  undoSession: "Удаление сессии",
  undoArchive: "Архивация сессии",
  undoOrder: "Порядок сессий",
  undoPenalty: "Смена штрафа",
  undoComment: "Смена комментария",
  undoMark: "Смена отметки",
  mark: {
    label: "Ошибка",
    ask: "Ошибка",
    heading: "Ошибки",
    names: {
      cross: "Крест",
      f2l: "F2L",
      oll: "OLL",
      pll: "PLL",
      lockup: "Локап",
    },
    which: "Какой случай?",
    practise: {
      cross: "Отработать крест",
      f2l: "Отработать F2L",
      oll: "Отработать OLL",
      pll: "Отработать PLL",
    },
    practiseCase: (name) => `Отработать ${name}`,
    backTo: (no) => `Сборка ${no}`,
    caseTitle: "Выбрать случай F2L",
    today: "Сегодня",
    week: "Эта неделя",
    added: (name: string) => `${name} в моих`,
    removed: (name: string) => `${name} убран из моих`,
  },
  undoReconstruction: "Смена реконструкции",
  undoSolve: "Удаление сборки",
  undoSolves: "Удаление сборок",
  undoMove: "Перенос сборок",
  undoMerge: "Объединение сессий",
  undoSplit: "Разделение сессии",
  timer: "Таймер",
  backToTimer: "Таймер",
  tourEntry: "Краткий обзор",
  tourEntryHide: "Скрыть обзор",
  locale: "ru-RU",
  train: {
    crossOn: (colour: string) => `F2L для креста: ${colour}`,
    title: "Алгоритмы",
    widgetShow: "Показывать в виджете",
    widgetRemove: "Убрать из виджета",
    sets: "Наборы",
    modes: { learn: "Изучение", drill: "Отработка", review: "Повтор" },
    pool: "Случаи",
    drawn: "Какие",
    start: "Старт",
    stop: "Стоп",
    recognised: "Узнал случай",
    setUp: "Настроить",
    shownBy: "Показывать",
    splitLong: "Время узнавания",
    open: "Открыть",
    inDrills: "В отработке",
    held: {
      all: "В отработке: все",
      two: "В отработке: 2-look",
      own: "В отработке: свои",
      none: "В отработке: нет",
    },
    heldLong: {
      all: "Все случаи",
      two: "2-look",
      own: "Отмеченные",
      none: "Ни одного",
    },
    all: "Все",
    twoLook: "2-look",
    puzzle: "Головоломка",
    trainers: "Практика",
    puzzles: {
      "333": "3×3",
      "333oh": "OH",
      "222": "2×2",
      "444": "4×4",
      "555": "5×5",
    },
    setWords: { "four-parity": "Паритет", sb: "Второй блок" },
    slots: { fr: "FR", fl: "FL", br: "BR", bl: "BL" },
    slotNames: {
      fr: "Передний правый слот",
      fl: "Передний левый слот",
      br: "Задний правый слот",
      bl: "Задний левый слот",
    },
    memberWords: {
      oll: { oll: "OLL", ollcp: "OLLCP" },
      coll: { coll: "COLL", cmll: "CMLL" },
      ls: { right: "R U' R'", front: "F' U F" },
      "two-cll": {
        solved: "CLL",
        adj: "EG-1",
        diag: "EG-2",
        anti: "Anti-CLL",
      },
      "oh-pll": { left: "левая", right: "правая" },
      "oh-oll": { left: "левая", right: "правая" },
    },
    members: {
      oll: {
        oll: "Ориентация верхнего слоя",
        ollcp: "Ориентация верхнего слоя с расстановкой углов",
      },
      coll: {
        coll: "Углы верха над двумя слоями, рёбра ориентированы",
        cmll: "Углы верха над двумя боковыми блоками",
      },
      ls: {
        right: "Последняя пара через R U' R'",
        front: "Последняя пара через F' U F",
      },
      "two-cll": {
        solved: "Низ собран",
        adj: "Внизу переставлены соседние углы",
        diag: "Внизу переставлены углы по диагонали",
        anti: "Внизу переставлены углы по диагонали, решение через CLL",
      },
      "oh-pll": {
        left: "Алгоритмы для левой руки",
        right: "Те же зеркально, для правой руки",
      },
      "oh-oll": {
        left: "Алгоритмы для левой руки",
        right: "Те же зеркально, для правой руки",
      },
    },
    skip: "Скип",
    noEdges: "Без рёбер",
    withoutEg2: (cll: string, turns: number, seconds: number) =>
      whole(
        `Можно не учить EG-2: сыграйте CLL ${cll}, затем R2 F2 R2 (Anti-CLL). ${swapCostRu(turns, seconds)}`,
      ),
    playedAsCll: (cll: string, turns: number, seconds: number) =>
      whole(
        `Сыграйте CLL ${cll}, затем R2 F2 R2. EG-2 учить не нужно. ${swapCostRu(turns, seconds)}`,
      ),
    collNotes: {
      S: "Делайте Суне и PLL: COLL даёт мало. Если учить один случай, то S 5, остальные позже в ZBLL.",
      AS: "Делайте Антисуне и PLL: COLL даёт мало. Если учить один случай, то AS 4, остальные позже в ZBLL.",
      worth: "Если учить в COLL один случай этой формы, то этот.",
    },
    further: "3×3, продвинутые",
    add: "В отработку",
    remove: "Убрать из отработки",
    drillCase: "Отработать",
    drillingCase: (name: string) => `Отработка: ${name}`,
    drillPool: "Все случаи",
    moves: (n: number) => `${n} ${plural(n, "ход", "хода", "ходов")}`,
    picture: "Картинка",
    scramble: "Скрамбл",
    nothing: "Выберите случаи в разделе «Изучение».",
    drillAll: "Отработать все",
    mine: "Мои",
    everyCase: "Все",
    noWeak: "Пока нечего повторять.",
    today: ({
      due,
      slow,
      missed,
    }: {
      due: number;
      slow: number;
      missed: number;
    }) =>
      [
        due > 0 && `${due} к повтору`,
        slow > 0 &&
          `${slow} ${plural(slow, "медленный", "медленных", "медленных")}`,
        missed > 0 && `${missed} с частыми ошибками`,
      ]
        .filter(Boolean)
        .join(", "),
    noAlg: "Алгоритма пока нет.",
    addOwn: "Добавить свой…",
    catalogue: "По умолчанию",
    own: "ваш",
    removeOwn: "Убрать",
    moreAlgs: (n: number) => `Ещё ${n}`,
    ownRemoved: "Убран из ваших алгоритмов.",
    algorithm: "Алгоритм",
    setup: "Сетап",
    defaultAlg: "Основной",
    preparing: "// готовлю скрамбл",
    recognition: "узнавание",
    median: "медиана",
    usual: "медиана",
    next: "Дальше",
    missed: "Ошибка",
    session: (n: number, mean: string | null) =>
      `${n} за подход${mean === null ? "" : ` · среднее ${mean}`}`,
    slowest: "медленные",
    repeatSlow: "Повторить медленные",
    repeating: (n: number) =>
      `ещё ${n} ${plural(n, "медленный", "медленных", "медленных")}`,
    back: "Случаи",
    holdKey: "Зажмите пробел и отпустите для старта",
    holdTouch: "Удерживайте экран и отпустите для старта",
    split: "Сплит",
    execution: "исполнение",
    splitHint: {
      pictureKey: "Пробел, когда узнали случай, ещё раз — стоп",
      pictureTouch: "Коснитесь, когда узнали случай, ещё раз — стоп",
      scrambleKey: "Отпустите пробел для старта. Узнали случай — нажмите снова",
      scrambleTouch: "Отпустите для старта. Узнали случай — коснитесь экрана",
    },
    keys: [
      ["Space", "Зажать и отпустить: старт"],
      ["Space", "Сплит: случай узнан"],
      ["Space", "Стоп"],
      ["Space Enter", "Следующий случай"],
      ["ArrowLeft", "Предыдущий скрамбл"],
      ["ArrowRight", "Следующий скрамбл"],
      ["KeyM", "Ошибка"],
      ["KeyS", "Повторить медленные"],
      ["KeyR", "Результаты"],
      ["Escape", "Назад"],
      ["Shift+Slash", "Клавиши"],
    ],
  },
  progress: {
    title: "Прогресс",
    solves: "Сборки",
    since: { 30: "за 30 дней", 365: "за год", best: "от лучшего" },
    against: (key: 30 | 365 | "best", name: string, value: string) =>
      key === "best"
        ? `Лучшее ${name}: ${value}`
        : `${name} ${key === 30 ? "30 дней" : "год"} назад: ${value}`,
    single: "сингл",
    official: { single: "WCA сингл", average: "WCA среднее" },
    practice: {
      days: (n) => plural(n, "день", "дня", "дней"),
      today: (n) =>
        plural(n, "сборка сегодня", "сборки сегодня", "сборок сегодня"),
    },
    colours: "По цвету креста",
    colourNeeds: (n: number) =>
      `Для среднего нужно ${n} ${plural(n, "сборка", "сборки", "сборок")} этого цвета`,
    needs: (n: number) =>
      `Для среднего ${plural(n, "нужна", "нужны", "нужно")} ${n} ${plural(n, "сборка", "сборки", "сборок")}.`,
    drills: "Сборки на учебных скрамблах. В рекорды они не идут.",
    trendNeeds: (n: number) =>
      `Для линии тренда ${plural(n, "нужна", "нужны", "нужно")} ${n} ${plural(n, "сборка", "сборки", "сборок")}.`,
    none: "Здесь появится время после первой сборки.",
    solveAt: (solve: string, date: string) => `Сборка ${solve} · ${date}`,
    trend: (average: string, from: string, to: string, best: string | null) =>
      `Тренд ${average}: от ${from} до ${to}${best ? `, лучшее ${best}` : ""}.`,
    calendar: "Дни со сборками",
    today: "сегодня",
    distribution: "Разброс",
    views: {
      bests: "Рекорды",
      days: "Дни",
      when: "Когда",
    },
    bestMark: (value: string) => `лучшее ${value}`,
    scopeBest: {
      session: "лучшее в сессии",
      folder: "лучшее в папке",
      selection: "лучшее из этих",
    },
    fromScopeBest: {
      session: "от лучшего в сессии",
      folder: "от лучшего в папке",
      selection: "от лучшего из этих",
    },
    goalMark: (value: string) => `цель ${value}`,
    hours: "Время суток",
    weekdays: "Дни недели",
    warm: "Разогрев",
    dnf: "DNF",
    mean: "среднее",
    median: "медиана",
    best: "лучшая",
    under: (limit: string) => `быстрее ${limit}`,
    over: (limit: string) => `дольше ${limit}`,
    place: (n: number) => `Сборка ${n}`,
    sittings: (n: number) =>
      `${n} ${plural(n, "подход", "подхода", "подходов")}`,
    firstSolve: "первая сборка",
    fastest: "быстрее всего",
    earlier: "Раньше",
    later: "Позже",
    period: {
      name: "Период",
      30: "30 дней",
      90: "90 дней",
      365: "Год",
      all: "Всё время",
    },
    said: {
      spread: (count: string, median: string, mean: string) =>
        `Разброс, ${count}: медиана ${median}, среднее ${mean}.`,
      volume: (title: string) => `${title}: число сборок.`,
      hours: (name: string, mean: string) =>
        `Среднее по часам суток. Быстрее всего ${name}: ${mean}.`,
      weekdays: (name: string, mean: string) =>
        `Среднее по дням недели. Быстрее всего ${name}: ${mean}.`,
      warm: (sittings: string, first: string) =>
        `Сборки подхода относительно его медианы, по порядку, за ${sittings}. Первая сборка ${first}.`,
    },
    solveCount: (n: number) =>
      `${n.toLocaleString("ru-RU")} ${plural(n, "сборка", "сборки", "сборок")}`,
    noSolves: "нет сборок",
    target: {
      title: "Цель",
      left: (time: string) => `ещё ${time}`,
      about: (date: string) => `примерно к ${date}`,
      reasons: {
        already: "уже достигнуто",
        sparse: "нужно 7 дней по 5 сборок за 90 дней",
        flat: "без изменений",
        stale: "30 дней без тренировок",
        rising: "в последнее время медленнее",
        distant: "больше чем через год",
      },
    },
    range: {
      label: "Отрезок",
      last100: "100 сборок",
      days30: "30 дней",
      all: "Всё",
    },
    loading: "Загрузка прогресса…",
    failed: "Не удалось загрузить прогресс.",
    scope: {
      scope: "Сборки",
      session: "Одна сессия",
      folder: "Папка",
      noFolder: "Папок пока нет",
      selection: "Несколько",
      puzzle: "Дисциплина",
      average: "Среднее",
      needs: (name: string, n: number, inOne = false) =>
        `${name} · нужно ${n} ${plural(n, "сборка", "сборки", "сборок")}${inOne ? " в одной сессии" : ""}`,
      noneTicked: "Отметьте сессию, чтобы посчитать её сборки.",
      count: (n: number) =>
        `${n.toLocaleString("ru-RU")} ${plural(n, "сборка", "сборки", "сборок")}`,
    },
  },
  updateAction: "Обновить cubehaus",
  updateFailed: "Не удалось обновить cubehaus. Текущая версия доступна.",
  dbMemory: "При обновлении или закрытии вкладки сборки исчезнут.",
  dbEarlier:
    "Сборки из прежней версии хранятся отдельно. Добавить их можно в Настройках › Данные.",
  dbCopy:
    "На устройстве есть копия сборок: Настройки › Данные › Импорт и восстановление.",
  siteMove: {
    moved: "cubehaus переехал на cubehaus.app",
    title: "Перенос сборок",
    action: "Перенести сборки",
    sending: "Перенос сборок…",
    done: "Готово.",
    open: "Открыть cubehaus.app",
    save: "Сохранить копию",
    saved: "Копия сохранена.",
    openRestore: "cubehaus.app › Настройки › Данные",
    saveFailed: "Не удалось сохранить копию.",
    restoreFile: "Восстановите на cubehaus.app › Настройки › Данные.",
    received: (n: number) =>
      `${plural(n, "Перенесена", "Перенесены", "Перенесено")} ${n} ${plural(n, "сборка", "сборки", "сборок")}`,
  },
  safety: {
    copy: "Сборки хранятся только в этом браузере.",
    home: "Safari может удалить сборки, если не открывать сайт 7 дней. Добавьте cubehaus на экран «Домой», чтобы их сохранить.",
    save: "Сохранить копию",
    wiped:
      "Браузер удалил сборки, хранившиеся здесь. Сохранённая копия вернёт их: Настройки › Данные › Импорт и восстановление.",
  },
  unsaved: (n: number) =>
    `${n} ${plural(n, "сборка", "сборки", "сборок")} пока нигде не ${plural(n, "сохранена", "сохранены", "сохранены")}: браузер отказался ${plural(n, "её", "их", "их")} записать.`,
  unsavedDownload: "Скачать",
  dbBusy:
    "Открыто в другой вкладке, которая не отвечает. Сборки отсюда сохранятся, как только она ответит или закроется.",
  dbOlder:
    "В другой вкладке открыта старая версия. Сборки отсюда сохранятся, когда вы обновите или закроете её.",
  dbOpenFailed: "История сборок не открылась. Новые сборки ждут здесь.",
  dbNewer: "Обновите cubehaus, чтобы открыть историю.",
  dbRestoreLatest: "Восстановить последнюю копию",
  dbRestoreFile: "Восстановить из копии",
  dbSaveReadable: "Сохранить доступные данные",
  dbRestoring: "Восстановление…",
  dbRecoveryFeedback: {
    newer: "Обновите cubehaus, чтобы восстановить копию.",
    format: "Это не копия cubehaus.",
    reference: "Копия неполная.",
    restore: "Копию не удалось восстановить.",
    save: "Прочитать ничего не удалось.",
  },
  dbFailed:
    "Историю сборок не удалось открыть или записать. Новые сборки ждут в браузере, пока она не откроется.",
  inspection: "Инспекция",
  formats: {
    ao5: "Среднее из 5",
    mo3: "Среднее из 3",
    bo1: "Лучшая из 1",
    bo2: "Лучшая из 2",
    bo3: "Лучшая из 3",
    bo5: "Лучшая из 5",
  },
  scramble: "Скрамбл",
  attempt: "Попытка",
  penalty: "Штраф",
  emptyHintKey: "Зажмите пробел и отпустите",
  leftHand: "Левый Ctrl",
  rightHand: "Правый Ctrl",
  emptyHintTouch: "Зажмите экран и отпустите",
  emptyHintKeys: (keys: string) => `Зажмите ${keys} и отпустите`,
  emptyHintHands: "Зажмите обе клавиши и отпустите",
  cue: {
    letGo: "Отпустите",
    space: "пробел",
    bothKeys: "обе клавиши",
    press: (key: string) => `Нажмите ${key}`,
    hold: (key: string) => `зажмите ${key} и отпустите`,
    overTime: "DNF: больше 17 секунд",
  },
  drill: {
    title: "Скрамблы",
    kind: {
      official: "WCA",
      "easy-cross": "Лёгкий крест",
      "easy-xcross": "Лёгкий X-кросс",
      "cross-solved": "Крест собран",
      "edges-only": "Только рёбра",
      "corners-only": "Только углы",
      "two-gen": "2-gen, R и U",
      oll: "Случаи OLL",
      pll: "Случаи PLL",
      coll: "Случаи COLL",
      ll: "Случаи последнего слоя",
      "cross-choice": "Выбор креста",
    },
    turns: "Ходов",
    cross: "Крест",
    colour: {
      U: "белый",
      D: "жёлтый",
      F: "зелёный",
      B: "синий",
      R: "красный",
      L: "оранжевый",
    },
    crossIn: (n: number, colour: string) =>
      `${colour} крест, ${n} ${plural(n, "ход", "хода", "ходов")}`,
    xcrossIn: (n: number, colour: string) =>
      `${colour} x-кросс, ${n} ${plural(n, "ход", "хода", "ходов")}`,
    crossSolvedOn: (colour: string) => `${colour} крест собран`,
    anyCrossIn: (n: number) =>
      `крест, ${n} ${plural(n, "ход", "хода", "ходов")}`,
    anyXcrossIn: (n: number) =>
      `x-кросс, ${n} ${plural(n, "ход", "хода", "ходов")}`,
    anyCrossSolved: "крест собран",
    choose: "выбор креста",
    edgesOnly: "только рёбра",
    cornersOnly: "только углы",
    twoGen: "2-gen, R и U",
    cases: (set: string, n: number) =>
      n === 0
        ? `${set}, случаи не выбраны`
        : `${set}, ${n} ${plural(n, "случай", "случая", "случаев")}`,
    line: "Отработка",
    change: "Изменить",
    find: "Найти случай",
    all: "Все",
    none: "Ни одного",
    pickOne: "Выберите хотя бы один случай.",
    group: {
      cross: "Крест",
      dot: "Точка",
      line: "Палка линия",
      L: "Галка уголок",
    },
    solution: "Решение",
    hide: "Скрыть",
    searching: "поиск…",
    notFound: "нет за 14 ходов",
    failed: "Не найдено.",
    retry: "Ещё раз",
    slotOf: (slot: string) => `слот ${slot}`,
    solved: "уже собран",
    open: "Скрамблы",
    showSolution: "Показать решение креста",
    setting: "Скрамблы",
    official: "WCA",
  },
  cross: {
    name: {
      white: "белый",
      yellow: "жёлтый",
      green: "зелёный",
      blue: "синий",
      red: "красный",
      orange: "оранжевый",
    },
    mark: (colour: string) => `${colour} крест`,
    line: "крест",
    lineLabel: "Самый короткий крест по цветам",
    alwaysShown: "Длины крестов видны, пока цвет креста задаёт приложение",
    solutionDrill: "Решение креста показывается в тренировке креста",
    nextBlock: (cross: string) => `Следующие 12: ${cross}`,
    mixed: "Дальше цвета вперемешку",
    pickLabel: "Цвет, с которого начать",
    overTip: (n: number) =>
      n === 0
        ? "Самый короткий крест"
        : `На ${n} ${plural(n, "ход", "хода", "ходов")} длиннее самого короткого`,
  },
  waiting: (event: string) => `// готовлю скрамбл: ${event}`,
  toGo: (n: number) => `через ${n}`,
  toGoTip: (n: number) =>
    `Ещё через ${n} ${plural(n, "сборку", "сборки", "сборок")}`,
  themeEditor: {
    title: "Своя тема",
    base: "Основа",
    token: {
      ground: "Фон",
      ink: "Текст",
      dim: "Второстепенный текст",
      gutter: "Приглушённый текст",
      line: "Подсветка",
      prime: "Ходы со штрихом",
      double: "Двойные ходы",
      wide: "Широкие ходы",
      warn: "+2 и предупреждения",
      error: "DNF и ошибки",
      pb: "Рекорды",
    },
    picture: "Фоновая картинка",
    choose: "Выбрать",
    remove: "Убрать",
    strength: "Заметность картинки",
    file: "Файл темы",
    export: "Экспорт",
    import: "Импорт",
    resetColours: "Сбросить цвета",
    unreadable: (list: string) =>
      `Плохо читается: ${list}. Остаются прежние читаемые цвета.`,
    pictureRefused:
      "Выберите картинку PNG, JPEG или WebP до 2 МБ и 4096 пикселей.",
    importRefused: "Это не тема cubehaus.",
    saveFailed: "Не удалось сохранить тему.",
  },
  sizes: {
    title: "Размеры",
    part: {
      scramble: "Скрамбл",
      picture: "Картинка",
      time: "Время",
      averages: "Средние",
      times: "Список сборок",
    },
    note: (part: string, percent: number) => `${part} ${percent} %`,
    where: "Наведите на то, что изменить",
    reset: "Сбросить размеры",
    resetDone: "Размеры сброшены",
  },
  inspectionOn: "Инспекция включена",
  inspectionOff: "Инспекция выключена",
  inspectionCancelled: "Инспекция отменена",
  solveDiscarded: "Сборка отменена",
  tooShort: "Меньше 0.06 с. Попытка не записана.",
  cubeInterrupted: "Связь с кубиком потеряна. Остановите таймер сами.",
  cubeEstimated:
    "Первый или последний ход кубика потерян. Проверьте это время.",
  plus2Sum: (raw: string, added: number, result: string) =>
    `+2: ${raw} + ${added} = ${result}`,
  inspectionPenalty: (penalty: "+2" | "DNF", seconds: string) =>
    `${penalty}: инспекция длилась ${seconds} с`,
  handPlus2: "+2 поставлен вручную",
  dnfAt: (raw: string) => `DNF. Остановлено на ${raw}`,
  entry: {
    typing: "Вручную",
    solution: "Решение",
    time: "Время",
    attempted: "В попытке",
    solved: "Собрано",
    scrambles: "Показать скрамблы",
    check: "Проверить решение",
    startClock: "Запустить таймер",
    invalidTime: "Введите время, например 12.34.",
    invalidCount: "Введите целое число от нуля до числа кубиков в попытке.",
    invalidAttempted: "Введите число кубиков, не меньше двух.",
    countFirst: (shown: number, typed: number) =>
      `Скрамблы на экране для ${shown} ${plural(shown, "кубика", "кубиков", "кубиков")}. Нажмите «Показать скрамблы» для ${typed}.`,
    invalidMove: (move: string) => `Недопустимый ход: ${move}`,
    unsolved: "Решение не собирает кубик",
    checkFailed: "Не удалось проверить решение. Попробуйте ещё раз.",
  },
  fmcHint: "Введите число ходов, Enter. D: DNF",
  fmcOver: "Больше 80 ходов: DNF",
  mbfHint: (cubes: number) =>
    `Сколько из ${cubes} кубиков собрано? Enter. Esc удаляет попытку`,
  mbfPoints: (points: number) =>
    `${points} ${plural(points, "очко", "очка", "очков")}`,
  mbfDnf: "DNF: собрано меньше 2 или несобранных больше, чем собранных",
  notYet: (title: string) => `${title}: пока недоступно`,
  paletteTitle: "Команды",
  palettePlaceholder: "Введите команду",
  paletteEmpty: "Команд не найдено",
  keysTitle: "Клавиши",
  gestures: {
    title: "Жесты",
    guide: "Управление",
    welcome: {
      title: "Управление",
      start: "Начать",
      done: "Готово",
      words: [
        "Старт",
        "Стоп",
        "Удалить",
        "+2",
        "DNF",
        "Комментарий",
        "Скрамбл",
        "Сессии",
      ],
    },
    deleted: "Удалено.",
    offer: {
      deleted: "Удалено.",
      plus2: "Отмечено +2.",
      dnf: "Отмечено DNF.",
      "plus2-off": "+2 снят.",
      "dnf-off": "DNF снят.",
      clean: "Штраф снят.",
    },
    undo: "Отменить",
    comment: ["Смахните время ↑", "Оставить комментарий к сборке"] as const,
    phoneSession: [
      "Зажмите название сессии",
      "Все сборки, имя, скрамблы, картинка",
    ] as const,
    hint: {
      "time-left": "Смахните время влево, чтобы удалить",
      "time-right": "Смахните время вправо: +2",
      "time-down": "Смахните время вниз: DNF",
      "time-up": "Смахните время вверх, чтобы оставить комментарий",
      scramble: "Смахните скрамбл, чтобы сменить его",
      "row-left": "Смахните время в списке влево, чтобы удалить",
      session: "Смахните название сессии, чтобы перейти к соседней",
      drill: "Смахните влево — следующий случай, вправо — ошибка",
      learn: "Смахните случай вбок, чтобы добавить его в отработку или убрать",
    },
    list: [
      [
        "Зажмите экран и отпустите",
        "Старт (сначала инспекция, если она включена)",
      ],
      ["Коснитесь экрана", "Стоп"],
      ["Смахните время ←", "Удалить сборку"],
      ["Смахните время →", "+2 или снять"],
      ["Смахните время ↓", "DNF или снять"],
      ["Смахните скрамбл ← →", "Следующий или предыдущий скрамбл"],
      ["Коснитесь хода в скрамбле, ведите по ходам", "Куб после этого хода"],
      ["Коснитесь времени в списке", "Открыть эту сборку"],
      ["Зажмите время в списке", "Выбрать сборки"],
      ["Смахните время в списке ←", "Удалить сборку"],
      ["Коснитесь названия сессии", "Все сессии"],
      ["Смахните название сессии ← →", "Следующая или предыдущая сессия"],
    ] as readonly (readonly [string, string])[],
    on: {
      screen: "Экран",
      time: "Время",
      scramble: "Скрамбл",
      list: "Список сборок",
      session: "Название сессии",
      algorithms: "Алгоритмы",
    },
    algorithms: [
      ["Алгоритмы: смахните ← после случая", "Следующий случай"],
      ["Алгоритмы: смахните → после случая", "Ошибка"],
      ["Алгоритмы: смахните случай в «Изучении»", "В отработку или убрать"],
    ],
  },
  switcher: {
    newSession: "Новая сессия",
    more: (name) => `Ещё: ${name}`,
    find: "Найти",
    moveTo: "Перенести в…",
    ungroup: "Разгруппировать",
    deletePicked: (n) => `Удалить: ${n}`,
    folderTile: (name, n) =>
      `${name}, папка: ${n} ${plural(n, "сессия", "сессии", "сессий")}`,
    query: "Найти или создать",
    clearFind: "Очистить · Esc",
    create: (name) => `Создать «${name}»`,
    rename: "Переименовать",
    delete: "Удалить",
    event: (label) => `Дисциплина: ${label}. Следующая`,
    folder: "Папка",
    newFolder: "Новая папка",
    moveOut: "Убрать из папки",
    folderActions: "Действия с папкой",
    moved: "Порядок изменён.",
    folderMade: "Папка создана.",
    undo: "Отменить",
    archive: "В архив",
    unarchive: "Вернуть из архива",
    archived: "В архиве.",
    unarchived: "Снова в списке.",
    archivedMark: "в архиве",
    trashed: "В корзине 30 дней.",
    archiveView: "Архив",
    trashView: "Корзина",
    competition: "Соревнование",
    back: "Назад к сессиям",
    restored: (name) => `Восстановлено: ${name}`,
    trashEmpty: "Корзина пуста.",
    solves: (n) =>
      `${groupedCount(n)} ${plural(n, "сборка", "сборки", "сборок")}`,
    sessions: (n) => `${n} ${plural(n, "сессия", "сессии", "сессий")}`,
    left: (span) => `ещё ${span}`,
    restore: "Восстановить",
    deleteForever: "Удалить навсегда",
    deleteForeverQuestion: (name) =>
      `Удалить «${name}» навсегда? Это нельзя отменить.`,
    emptyTrash: "Очистить корзину",
    emptyTrashQuestion: "Удалить всё из корзины навсегда? Это нельзя отменить.",
    deletedForever: "Удалено навсегда.",
    moveTitle: "Перенос сборок",
    moveQuery: (n) =>
      n === 1
        ? "Перенести сборку в…"
        : `Перенести ${n} ${plural(n, "сборку", "сборки", "сборок")} в…`,
    moveNone: (event) =>
      `Другой сессии ${event} пока нет. Введите название, чтобы создать.`,
    merge: "Объединить",
    mergeTitle: "Объединить сессии",
    mergeQuery: (names) =>
      names.length === 1
        ? `Объединить «${names[0]}» с…`
        : `Объединить ${names.length} ${plural(names.length, "сессию", "сессии", "сессий")} с…`,
    mergePicked: (n) => (n === 1 ? "Объединить с…" : `Объединить ${n} с…`),
    mergeNone: (event) => `Нет другой сессии ${event} для объединения.`,
    merged: (name) => `Объединено с «${name}».`,
    notMerged: {
      missing: "Не объединено: одной из сессий уже нет.",
      target: "Не объединено: этой сессии уже нет.",
      event: "Объединить можно только сессии одной дисциплины.",
      changed: "Не объединено: сессии изменились. Попробуйте ещё раз.",
      gone: "Не объединено.",
      nothing: "Не объединено.",
    },
  },
  splits: {
    title: "Сплиты",
    off: "Выкл.",
    custom: "Свои",
    part: (number) => `Этап ${number}`,
    add: "Добавить этап",
    remove: (number) => `Удалить этап ${number}`,
  },
  settings: {
    data: "Данные",
    privacy: "Приватность",
    rules: "Правила",
    licences: "Лицензии",
    phoneApp: "Приложение для iPhone",
    phoneAppBeta: "Бета",
    support: "Поддержка",
    supportProblem: "Проблемы и идеи",
    supportStar: "Поставить звезду на GitHub",
    supportCoffee: "Угостить кофе",
    version: "Версия",
    backup: "Резервная копия",
    backupSave: "Сохранить",
    backupFailed: "Не удалось сохранить копию.",
    restoreChoose: "Выбрать файл",
    restoring: "Восстановление…",
    restored: (r) =>
      `Восстановлено. ${importedRu(r)}${r.updated > 0 ? ` Обновлено: ${groupedCount(r.updated)}.` : ""}`,
    restoreProblem: {
      format: "Выберите копию cubehaus. Данные не изменились.",
      newer: "Обновите cubehaus и снова откройте копию.",
      reference: "В копии не хватает сессий. Данные не изменились.",
    },
    restoreFailed: "Не удалось восстановить копию. Данные не изменились.",
    earlier: "Сборки из прежней версии",
    earlierAdd: "Добавить",
    earlierAdded:
      "Добавлено. Где сборка была в обоих местах, осталась более новая правка.",
    earlierFailed: "Их не удалось прочитать. Ничего не изменено.",
    backups: "Копии",
    backupFolder: "Папка",
    backupFolderChange: "Изменить",
    backupFolderFailed: "Папка недоступна. Выберите другую.",
    backupLast: "Последняя копия",
    backupNone: "Пока нет",
    backupNow: "Создать копию",
    backupRetry: "Ещё раз",
    backupDone: "Копия создана.",
    backupError: (reason) => `Последняя копия не удалась: ${reason}`,
    backupRestore: "Восстановить",
    backupConfirm: (when) =>
      `Заменить историю копией от ${when}? Сначала текущая история сохранится в копию.`,
    backupCancel: "Отмена",
    importFrom: "Импорт и восстановление",
    importReading: "Чтение файла…",
    importing: "Импорт…",
    importFailed: "Не удалось завершить импорт. Ничего не изменено.",
    importProblem: {
      empty: "Файл пуст.",
      "no-times": "В файле нет результатов.",
      "too-large": "Выберите файл до 256 МБ.",
      "unsupported-shape":
        "Файл не читается. cubehaus понимает свои копии, файлы csTimer, CubeTime, Twisty Timer, CubeDesk, таблицы и списки времён.",
      json: "Файл похож на JSON, но не читается.",
      object: "В файле нет сессий csTimer.",
      sessions: "В файле нет сессий csTimer.",
      "cubetime-csv":
        "Не удалось прочитать CSV из CubeTime. Проверьте заголовок и кавычки.",
      "cubetime-selection": "Выберите CSV-файлы с разными именами.",
      "twisty-backup": "Резервная копия Twisty Timer не читается.",
      cubedesk: "Экспорт CubeDesk не читается.",
      newer: "Обновите cubehaus и снова откройте копию.",
      reference: "Файл копии повреждён: у части сборок в нём нет сессий.",
      damaged: "Копия повреждена. Выберите другую.",
    },
    importSessions: "Сессии в файле",
    importConfirm: (n, penalized = 0) =>
      n > 0
        ? `Импортировать ${groupedCount(n)} ${plural(n, "сборку", "сборки", "сборок")}`
        : penalized > 0
          ? `Добавить ${penalized} ${plural(penalized, "штраф", "штрафа", "штрафов")}`
          : "Импортировать",
    importCancel: "Отмена",
    importClose: "Закрыть",
    importHere: (n) => `Из них ${groupedCount(n)} уже здесь.`,
    importAllHere: (n) =>
      n === 1
        ? "Эта сборка уже здесь."
        : `Все ${groupedCount(n)} ${plural(n, "сборка", "сборки", "сборок")} уже здесь.`,
    importInto: (session, already) => `${already ? "уже в" : "в"} «${session}»`,
    importPenalized: (n) =>
      `${n} из них ${plural(n, "получит", "получат", "получат")} +2 или DNF, которых не было в CSV.`,
    importIsBackup: "Копия cubehaus восстановит и сборки, и настройки.",
    importNamed: (name) =>
      `В файле не указана сессия: сборки войдут в «${name}», по имени файла.`,
    importUndated: (n) =>
      n === 1
        ? "Дат в файле нет: сборка получит сегодняшнюю дату."
        : `Дат в файле нет: ${groupedCount(n)} ${plural(n, "сборка получит", "сборки получат", "сборок получат")} сегодняшнюю дату по порядку.`,
    importCsvPenalties:
      "CSV из CubeTime не содержит +2 и DNF. Чтобы их сохранить, экспортируйте в формате csTimer.",
    importCsvZone: (zone) => `Время без пояса читается как ${zone}.`,
    importCsvRows: (name, rows, code, puzzle) =>
      `«${name}»${aside(puzzle)}: ${rowList(rows, "строка", "строки", "и", (n) => `ещё ${n}`)} не ${rows.length === 1 ? "войдёт" : "войдут"}. ${
        {
          "invalid-time": "Время не читается.",
          "invalid-date": "Дата не читается.",
          "ambiguous-local-date":
            "Этот час был дважды, когда переводили часы назад.",
          "nonexistent-local-date":
            "Этого часа не было, когда переводили часы вперёд.",
          "missing-dnf-time": "У DNF в CSV нет времени.",
          "ambiguous-plus2": "В CSV +2 не отделить от времени.",
        }[code]
      }`,
    importUnknownEvent: (name, type, from) =>
      type
        ? `«${name}» станет сессией 3×3: в cubehaus нет головоломки для «${type}» из ${from}.`
        : `У «${name}» не указана головоломка, она станет сессией 3×3.`,
    importMissingSession: (name, puzzle) =>
      `«${name}»${aside(puzzle)} нет среди сессий файла: её сборки войдут под этим названием.`,
    importUnreadRows: (name, rows, puzzle) =>
      `«${name}»${aside(puzzle)}: ${rowList(rows, "строка", "строки", "и", (n) => `ещё ${n}`)} не ${rows.length === 1 ? "читается и не войдёт" : "читаются и не войдут"}.`,
    exportCsTimer: "Экспорт для csTimer",
    exportCsv: "Экспорт в CSV",
    exportSession: "Эта сессия",
    exportAll: "Все",
    savedToDownloads: "Сохранено в Загрузки.",
    exported: (r, saved = "Сохранено.") =>
      r.solves === 0
        ? saved
        : `${saved} У ${r.solves} ${plural(r.solves, "сборки", "сборок", "сборок")} в файл не вошли ${joinList(
            lost(r.fields, {
              started_at: "миллисекунды даты",
              inspection_ms: "время инспекции",
              moves: "число ходов",
              solution: "решения",
              cubes_solved: "число кубиков",
              cubes_attempted: "число кубиков",
              import_extra: "сплиты",
            }),
            "и",
          )}. Резервная копия хранит всё.`,
    imported: (r) => importedRu(r),
    theme: "Тема",
    accent: "Акцент",
    accentChoices: {
      green: "Зелёный",
      cyan: "Бирюзовый",
      blue: "Синий",
      violet: "Фиолетовый",
      coral: "Коралловый",
      ink: "Без цвета",
    },
    themeChoices: {
      system: "Системная",
      dark: "Тёмная",
      light: "Светлая",
      custom: "Своя",
    },
    title: "Настройки",
    busy: "Открыто в другой вкладке, которая не отвечает. Настройки можно изменить там или здесь, когда она ответит или закроется.",
    busyOlder:
      "В другой вкладке открыта старая версия. Настройки можно изменить здесь, когда вы обновите или закроете её.",
    language: "Язык",
    languages: { en: "English", ru: "Русский" },
    inspection: "Инспекция",
    inspectionChoices: {
      official: "15 секунд",
      off: "Выкл.",
    },
    calls: "Сигналы на инспекции",
    callChoices: { tick: "Щелчок", voice: "Голос", off: "Выкл." },
    keysChange: "Изменить",
    keysRemove: "Убрать",
    keysReset: "Сбросить",
    keysResetDone: "Назначения сброшены",
    keysAll: "Все клавиши",
    keysOpen: "Открыть",
    keysDone: "Готово",
    keysPress: "Нажмите клавишу",
    keysCancel: "Без изменений",
    keysUnbound: "Не назначено",
    keysReserved: "Занято системой или браузером",
    keysInvalid: "Выберите другую клавишу",
    keysFailed: "Не удалось сохранить назначение",
    keysConflict: (binding: string, names: string) =>
      `${binding} уже используется: ${names}`,
    startMode: "Клавиша старта",
    startSpace: "Пробел",
    startTwoHandKeys: (left: string, right: string) =>
      `Две руки: ${midSentence(left)} и ${midSentence(right)}`,
    holdMs: "Удержание",
    holdValue: (ms: number) => `${(ms / 1000).toFixed(2)} с`,
    running: "Время при сборке",
    runningChoices: {
      tenths: "Десятые",
      hundredths: "Сотые",
      seconds: "Секунды",
      hidden: "Скрыто",
    },
    precision: "Результат",
    holdingTop: "Куб сверху",
    holdingFront: "Куб спереди",
    holdingAny: "Любая",
    cross: "Цвет креста",
    thisSession: "Эта сессия",
    apart: "Отдельно для этой сессии",
    sections: {
      timer: "Таймер",
      look: "Оформление",
      keys: "Клавиши",
      data: "Данные",
    },
    crossChoices: { any: "Любой", assigned: "Авто" },
    crossColours: "Цвета для тренировки",
    layout: "Вид таймера",
    layouts: { lift: "Подробный", times: "Компактный", focus: "Фокус" },
    recordCue: "Выделять лучшее в сессии",
    advice: "Разбор после сборки",
    onOff: { on: "Вкл.", off: "Выкл." },
    today: "Сборки за сегодня",
    awake: "Не гасить экран",
    vibration: "Вибрация",
    resetAll: "Все настройки",
    resetAllAction: "Сбросить",
    resetAllAsk: "Сбросить настройки? Сборки останутся.",
    resetAllCancel: "Отмена",
    resetAllDone: "Настройки сброшены.",
    pages: {
      device: "Это устройство",
      shown: "Что показывать",
      sizes: "Размеры",
      about: "О приложении",
    },
    timerButton: "Кнопка таймера без удержания",
    smartCube: "Смарт-куб",
    trainerMenus: { more: "Другие наборы", slow: "Метроном" },
    minimalToolbar: "Только таймер",
    algorithmsRow: "Алгоритмы и тренажёры",
    shownGroups: {
      buttons: "Кнопки под таймером",
      timer: "На таймере",
      practice: "Практика",
    },
    entry: "Ввод времени",
    startTwoHand: "Две клавиши",
    startHandsNote: "Зажмите обе клавиши и отпустите.",
    statsLabel: "Показатели",
    statsReset: "Стандартные",
    sizeLess: "Мельче",
    sizeMore: "Крупнее",
    about: "О приложении",
    groups: {
      theme: "Тема",
    },
  },
  officialFrom: (date: string) => `войдёт в программу WCA ${date}`,
  officialUntil: (date: string) => `в программе WCA до ${date}`,
};

export const texts: Record<"en" | "ru", Text> = { en, ru };

/** A key's side (`Левый Ctrl`) inside a sentence: `левый Ctrl`. */
function midSentence(key: string): string {
  return key.replace(/^(Левый|Правый) /, (side) => side.toLowerCase());
}

export function textFor(language: "en" | "ru"): Text {
  return texts[language];
}

// The English table, for code that does not know the language yet.
export const text: Text = en;

/** What a gesture is (its drawn mark) and what it acts on (its group in the list). */
export type GestureMark = {
  kind:
    | "tap"
    | "hold"
    | "left"
    | "right"
    | "up"
    | "down"
    | "sideways"
    | "slide";
  on: keyof Text["gestures"]["on"];
};
const timerMarks: readonly GestureMark[] = [
  { kind: "hold", on: "screen" },
  { kind: "tap", on: "screen" },
  { kind: "left", on: "time" },
  { kind: "right", on: "time" },
  { kind: "down", on: "time" },
  { kind: "sideways", on: "scramble" },
  { kind: "slide", on: "scramble" },
  { kind: "tap", on: "list" },
  { kind: "hold", on: "list" },
  { kind: "left", on: "list" },
  { kind: "tap", on: "session" },
  { kind: "sideways", on: "session" },
];
/** The marks of `gestureList`'s lines, in the same order. */
export function gestureMarks(phone: boolean, algorithms = false) {
  const timer: readonly GestureMark[] = phone
    ? timerMarks
        .toSpliced(11, 0, { kind: "hold", on: "session" })
        .toSpliced(5, 0, { kind: "up", on: "time" })
    : timerMarks;
  return algorithms
    ? [
        ...timer,
        { kind: "left", on: "algorithms" } as const,
        { kind: "right", on: "algorithms" } as const,
        { kind: "sideways", on: "algorithms" } as const,
      ]
    : timer;
}

/** The phone has a fourth direction on the time, after the three solve actions. */
export function gestureList(words: Text, phone: boolean, algorithms = false) {
  const { list, comment, phoneSession } = words.gestures;
  // A phone's session name also takes a hold: the whole session is there.
  const timer = phone
    ? list.toSpliced(11, 0, phoneSession).toSpliced(5, 0, comment)
    : list;
  return algorithms ? [...timer, ...words.gestures.algorithms] : timer;
}
