import type { MoreSetId } from "@cubehaus/algs/more";
import type { OllcpEntry } from "@cubehaus/algs/ollcp";
import {
  type AttemptLike,
  antiMoves,
  cllOf,
  type F2lSection,
  type F2lSetId,
  f2lGroups,
  f2lOrder,
  mainAt,
  type SetId,
  slotOf,
  type TrainerCaseData,
} from "@cubehaus/algs/trainer";

/**
 * One drill attempt, from input event timestamps only (a result is the
 * difference of two input events). The case is shown, a key or the screen is held, let
 * go to start, pressed to stop; as on the timer, a hold shorter than HOLD_MS does not
 * start.
 *
 * - Execution: the release that started the clock to the press that stopped it.
 * - Recognition: the frame that first showed the case's picture to the first key down
 *   after it (the frame's timestamp is on the same clock as the events). Only when the
 *   case is shown as a picture: with a scramble the person sees the case on the cube
 *   while scrambling, which nothing here can see.
 *
 * Split (a choice, off by default): the clock starts when the case is there to be seen,
 * the first press marks it recognised and the clock runs on to the stop, so recognition
 * and execution are two parts of one run. With a picture the clock starts at the frame
 * that shows it and there is no hold; with a scramble the hold and release start it as
 * usual (the case is on the cube by then).
 *
 * Without split, a case that came up without the person asking for it (the first of a
 * sitting, shown on arrival) or that waited while the page was hidden has no recognition
 * to measure: the time it stood there is a wait, not reading. (In a split the clock is on
 * screen from the frame, so the wait is seen as it runs.)
 */
export const HOLD_MS = 300;

export type DrillPhase =
  | "shown"
  | "holding"
  /** Split: the clock runs, waiting for the press that says the case is recognised. */
  | "recognising"
  | "running"
  | "stopped";

export type Drill = {
  phase: DrillPhase;
  picture: boolean;
  split: boolean;
  /** False when the time the case stood shown is not recognition (see above). */
  measured: boolean;
  shownAt: number | null;
  firstDownAt: number | null;
  downAt: number | null;
  startAt: number | null;
  /** Split: the press that marked the case recognised. */
  recognisedAt: number | null;
  result: { recogMs: number | null; execMs: number; split: boolean } | null;
};

export type DrillEvent =
  | { type: "cancel" }
  /** The device slept while the clock ran (input/slept.ts): it ran on all the same. */
  | { type: "slept"; ms: number }
  /** The start plate of a phone, let go: `down` is when the finger landed on it. */
  | { type: "start"; down: number; at: number }
  | { type: "shown"; at: number }
  | { type: "down"; at: number }
  | { type: "up"; at: number }
  /** A smart cube's first turn after the set-up, `look` ms after its last one. */
  | { type: "cubeStart"; at: number; look: number | null }
  /** The case is solved on it: the turning alone, by the cube's own clock. */
  | { type: "cubeStop"; look: number | null; exec: number };

export const showCase = (
  picture: boolean,
  split = false,
  measured = true,
): Drill => ({
  phase: "shown",
  picture,
  split,
  measured,
  shownAt: null,
  firstDownAt: null,
  downAt: null,
  startAt: null,
  recognisedAt: null,
  result: null,
});

const ms = (from: number, to: number) => Math.max(0, Math.round(to - from));

export function drillStep(state: Drill, event: DrillEvent): Drill {
  switch (event.type) {
    case "cancel":
      return state.phase === "holding"
        ? {
            ...state,
            phase: "shown",
            downAt: null,
            firstDownAt: null,
            measured: false,
          }
        : state;
    case "slept":
      if (state.phase === "running" && state.recognisedAt !== null)
        // What was recognised before the sleep keeps its time.
        return {
          ...state,
          // A smart cube's look may be unknown, and stays so.
          startAt: state.startAt === null ? null : state.startAt - event.ms,
          recognisedAt: state.recognisedAt - event.ms,
        };
      return state.phase === "running" || state.phase === "recognising"
        ? { ...state, startAt: (state.startAt as number) - event.ms }
        : state;
    case "start":
      if (state.phase !== "shown" || (state.split && state.picture))
        return state;
      return {
        ...state,
        phase: state.split ? "recognising" : "running",
        downAt: event.down,
        firstDownAt: state.firstDownAt ?? event.down,
        startAt: event.at,
      };
    // The frame may come after a quick first press; it still marks when the case showed.
    case "shown":
      if (state.shownAt !== null || state.phase === "stopped") return state;
      if (state.split && state.picture && state.phase === "shown")
        return {
          ...state,
          shownAt: event.at,
          phase: "recognising",
          startAt: event.at,
        };
      return { ...state, shownAt: event.at };
    case "down":
      if (state.phase === "recognising")
        return { ...state, phase: "running", recognisedAt: event.at };
      if (state.phase === "shown") {
        // Split with a picture: nothing to recognise before the frame shows it.
        if (state.split && state.picture) return state;
        return {
          ...state,
          phase: "holding",
          downAt: event.at,
          firstDownAt: state.firstDownAt ?? event.at,
        };
      }
      if (state.phase === "running") {
        const startAt = state.startAt as number;
        // A smart cube's first turn parts the two as the press does.
        if (state.recognisedAt !== null) {
          const { recognisedAt } = state;
          return {
            ...state,
            phase: "stopped",
            result: {
              recogMs:
                state.startAt === null ? null : ms(startAt, recognisedAt),
              execMs: ms(recognisedAt, event.at),
              split: true,
            },
          };
        }
        const recogMs =
          state.picture &&
          state.measured &&
          state.shownAt !== null &&
          state.firstDownAt !== null
            ? ms(state.shownAt, state.firstDownAt)
            : null;
        return {
          ...state,
          phase: "stopped",
          result: { recogMs, execMs: ms(startAt, event.at), split: false },
        };
      }
      return state;
    case "cubeStart":
      // A clock the person started by hand runs on.
      if (state.phase === "running" || state.phase === "stopped") return state;
      return {
        ...state,
        phase: "running",
        startAt: event.look === null ? null : event.at - event.look,
        recognisedAt: event.at,
      };
    case "cubeStop":
      if (state.phase !== "running") return state;
      return {
        ...state,
        phase: "stopped",
        result: {
          recogMs: event.look,
          execMs: event.exec,
          // The turning alone, whether or not the look before it is known.
          split: true,
        },
      };
    case "up":
      if (state.phase !== "holding") return state;
      if (event.at - (state.downAt as number) < HOLD_MS)
        return { ...state, phase: "shown", downAt: null };
      return {
        ...state,
        phase: state.split ? "recognising" : "running",
        startAt: event.at,
      };
  }
}

/** The case stood shown through a wait (the page hidden): its recognition is not read. */
export function unmeasured(state: Drill): Drill {
  return state.phase === "shown" && state.measured
    ? { ...state, measured: false }
    : state;
}

/**
 * What the clock on screen reads at `now` (same clock as the events), or null when it
 * does not run. Only for display: results come from drillStep. In a split the count
 * starts again at the press that marks the case recognised, so the figures that stop are
 * the execution the result gives.
 */
export function drillElapsed(state: Drill, now: number): number | null {
  if (state.phase !== "running" && state.phase !== "recognising") return null;
  const from = state.recognisedAt ?? state.startAt;
  return from === null ? null : Math.max(0, now - from);
}

/**
 * The algorithm a person chose as theirs for a case, by set and case (`pll/<id>`): what
 * Learn shows first and the drill's answer gives. Stored as the setting `trainer.algs`,
 * so it is in the backup; a choice of an algorithm no longer shipped falls back to the
 * best one.
 */
export type AlgChoices = Readonly<Record<string, string>>;
type WithAlgs<A> = {
  id: string;
  algs: readonly A[];
  retiredAlgs?: readonly A[];
  swap?: TrainerCaseData["swap"];
};

export const choiceKey = (set: string, caseId: string) => `${set}/${caseId}`;

/**
 * Which algorithms a case had, and since when, stands beside the choices, `log/` before its
 * key: a line for each, the time and the moves, nothing for the case's first one. So the
 * tries made with an algorithm are told from another's, and one come back to has its own
 * again: a press on another row costs a case nothing. The first line's time is 0 where the
 * person had that one since before this was kept. `since/` holds the last line alone, which
 * is all an older build reads and writes; a change made there does not match the log, and
 * what it says is then all that is known.
 */
const LOG = "log/";
const SINCE = "since/";
const LOG_MAX = 12;
/** A row pressed by mistake: in use no longer than this, it was not in use. */
const STRAY_MS = 3000;
type Had = { at: number; moves: string };

function logOf(choices: AlgChoices, key: string): Had[] {
  const now = choices[key] ?? "";
  const read = (line: string): Had[] => {
    const [, at, moves = ""] = /^(\d+) (.*)$/.exec(line) ?? [];
    return at ? [{ at: Number(at), moves }] : [];
  };
  const log = (choices[LOG + key] ?? "").split("\n").flatMap(read);
  const [since] = read(choices[SINCE + key] ?? "");
  const last = log.at(-1);
  if (last?.moves === now && (since?.at ?? 0) <= last.at) return log;
  return since?.moves === now ? [since] : [];
}

export function changedNow(
  was: AlgChoices,
  next: Record<string, string>,
  key: string,
  at: number,
): Record<string, string> {
  if (was[key] === next[key]) return next;
  const log = logOf(was, key);
  if (!log.length) log.push({ at: 0, moves: was[key] ?? "" });
  if (at - (log.at(-1) as Had).at < STRAY_MS) log.pop();
  const to = next[key] ?? "";
  if (log.at(-1)?.moves !== to) log.push({ at, moves: to });
  const line = (had: Had) => `${had.at} ${had.moves}`;
  const kept = {
    ...next,
    [LOG + key]: log.slice(-LOG_MAX).map(line).join("\n"),
  };
  const last = log.at(-1) as Had;
  if (last.at) kept[SINCE + key] = line(last);
  else delete kept[SINCE + key];
  return kept;
}

/** When the person used the algorithm `myAlg` gives; undefined when nothing is known. */
export type AlgUse = {
  /** Whether a try of that time was made with it. */
  used(at: number): boolean;
  /** They had it when this began to be kept: its first tries may be of another. */
  early: boolean;
};
export function myAlgUse(
  c: { id: string; swap?: TrainerCaseData["swap"] },
  choices: AlgChoices,
  set: string,
): AlgUse | undefined {
  const own = choiceKey(set, c.id);
  // Anti-CLL follows CLL's while it has no choice of its own.
  const cll = own in choices ? undefined : cllOf(c);
  const logs = [own, ...(cll ? [choiceKey("two-cll", cll)] : [])]
    .map((key) => logOf(choices, key))
    .filter((log) => log.length > 0);
  if (!logs.length) return undefined;
  const usedIn = (log: readonly Had[], at: number) => {
    // The time of a change belongs to what was there before it.
    const had = log.findLast((each) => each.at < at);
    return had !== undefined && had.moves === log.at(-1)?.moves;
  };
  return {
    used: (at) => logs.every((log) => usedIn(log, at)),
    early: logs.every(
      ([first, ...rest]) =>
        first?.at === 0 && first.moves === (rest.at(-1) ?? first).moves,
    ),
  };
}

type ChoiceAlg = { moves: string; aliases?: readonly string[] };

function storedAlg<A extends ChoiceAlg>(
  c: WithAlgs<A>,
  moves: string | undefined,
) {
  if (!moves) return undefined;
  // A personal addition can still use the original spelling. Otherwise
  // follow a merged choice to the live row before trying older retirements.
  return (
    c.algs.find((a) => a.moves === moves) ??
    c.algs.find((a) => a.aliases?.includes(moves)) ??
    c.retiredAlgs?.find((a) => a.moves === moves) ??
    c.retiredAlgs?.find((a) => a.aliases?.includes(moves))
  );
}

/**
 * Anti-CLL plays a person's own CLL algorithm: with no choice made here, the choice they
 * made for that CLL case, with the swap of both layers after it.
 */
function followedAlg<A extends ChoiceAlg>(c: WithAlgs<A>, choices: AlgChoices) {
  const cll = cllOf(c);
  const moves = cll && choices[choiceKey("two-cll", cll)];
  return moves ? storedAlg(c, antiMoves(moves)) : undefined;
}

export function myAlg<A extends ChoiceAlg>(
  c: WithAlgs<A>,
  choices: AlgChoices,
  set = "",
): A {
  const chosen = choices[choiceKey(set, c.id)];
  return (storedAlg(c, chosen) ?? followedAlg(c, choices) ?? c.algs[0]) as A;
}

/**
 * What the person used before the algorithm in use and must find again: the one `learnt`
 * keeps, and those of the change log that have left the catalogue since.
 */
export function hadAlgs<A extends ChoiceAlg>(
  c: WithAlgs<A>,
  choices: AlgChoices,
  learnt: AlgChoices,
  set: string,
): A[] {
  const key = choiceKey(set, c.id);
  const usual = storedAlg(c, learnt[key]);
  const left = logOf(choices, key)
    .flatMap(({ moves }) => storedAlg(c, moves) ?? [])
    .filter((alg) => !c.algs.includes(alg));
  return [...new Set([...(usual ? [usual] : []), ...left])];
}

/** Show a way back to the catalogue without overriding a learnt or personal choice. */
export function catalogueAlternative<A extends { moves: string }>(
  c: WithAlgs<A>,
  choices: AlgChoices,
  set: string,
) {
  const first = c.algs[0];
  return first && first !== myAlg(c, choices, set) ? first : undefined;
}

/** The case's other algorithms, best first. */
export function otherAlgs<A extends { moves: string }>(
  c: WithAlgs<A>,
  choices: AlgChoices,
  set = "",
): A[] {
  const mine = myAlg(c, choices, set);
  return c.algs.filter((a) => a !== mine);
}

/**
 * The choices after choosing `moves`; choosing what the case shows with no choice (the
 * best one, the one `learnt` keeps, or the one that follows CLL's) forgets the choice.
 */
export function chooseAlg<A extends { moves: string }>(
  choices: AlgChoices,
  set: string,
  c: WithAlgs<A>,
  moves: string,
  learnt: AlgChoices = {},
): Record<string, string> {
  const next: Record<string, string> = { ...choices };
  const key = choiceKey(set, c.id);
  const unchosen =
    storedAlg(c, learnt[key]) ??
    followedAlg(c, { ...learnt, ...choices }) ??
    c.algs[0];
  if (moves === unchosen?.moves) delete next[key];
  else next[key] = moves;
  return next;
}

/**
 * The choices to show with: the person's own, and for each case whose main algorithm was
 * replaced, drilled before the change went live and with no choice of theirs, the main
 * algorithm of that time (the earliest attempt's), which is what they learnt. It is still among the case's algorithms,
 * so the new one leads the others. Read from the attempts alone, so the same data always
 * gives the same answer.
 */
export function learntChoices(
  choices: AlgChoices,
  set: string,
  attempts: readonly { caseId: string; at: number }[],
): AlgChoices {
  // Each case's first attempt: the algorithm it was learnt with was the main one then.
  const first = new Map<string, number>();
  for (const { caseId, at } of attempts)
    if (caseId.startsWith(`${set}-`) && at < (first.get(caseId) ?? Infinity))
      first.set(caseId, at);
  let next: Record<string, string> | null = null;
  for (const [caseId, at] of first) {
    const key = choiceKey(set, caseId);
    const old = mainAt(caseId, at);
    if (!old || key in choices) continue;
    next ??= { ...choices };
    next[key] = old;
    // Gone back to it from another: no choice was the one they learnt.
    for (const kept of [LOG + key, SINCE + key])
      if (choices[kept])
        next[kept] = choices[kept].replace(/^(\d+) $/gm, `$1 ${old}`);
  }
  return next ?? choices;
}

export function parseChoices(json: string | null): Record<string, string> {
  try {
    const value: unknown = JSON.parse(json ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

/** F2L's slot sets: front right, front left, back right, back left. */
export type F2lSlot = "fr" | "fl" | "br" | "bl";
const SLOT_SETS = {
  fr: "f2l",
  fl: "f2l-left",
  br: "f2l-back",
  bl: "f2l-back-left",
} as const;
export const setOfSlot = (slot: F2lSlot) => SLOT_SETS[slot];

/** The slot last chosen (setting `trainer.slot`); `left` and `right` from before. */
export function storedSlot(value: string | null): F2lSlot {
  if (value === "left") return "fl";
  if (value === "fr" || value === "fl" || value === "br" || value === "bl")
    return value;
  return "fr";
}

/**
 * A set the trainer shows: the sets `@cubehaus/algs/trainer` loads whole; OLLCP, whose
 * 331 cases are listed from an index and loaded a group at a time (`@cubehaus/algs/ollcp`);
 * and VLS, ZBLL and Roux's second block (`@cubehaus/algs/more`).
 */
export type TrainSet = SetId | "ollcp" | MoreSetId;

/**
 * Sets that stand as one word in the set row, with a quiet choice of member at the far
 * end of Learn's `All` line: F2L's four slots, the last layer oriented alone (OLL) or with
 * its corners placed (OLLCP), one-handed PLL and OLL for the left hand or the right, the
 * last layer's corners over whole first
 * two layers (COLL) or over two side blocks (CMLL), Winter Variation's two inserts (the
 * pair goes in with R U' R' or with F' U F), and the 2×2's top in one go over a bottom that is
 * solved (CLL), swapped side by side (EG-1) or across (EG-2, and Anti-CLL for the same
 * states with CLL's algorithms). Each remembers the member last chosen.
 */
export const FAMILIES = {
  f2l: {
    key: "trainer.slot",
    choices: ["fr", "fl", "br", "bl"],
    members: ["f2l", "f2l-left", "f2l-back", "f2l-back-left"],
  },
  oll: {
    key: "trainer.oll",
    choices: ["oll", "ollcp"],
    members: ["oll", "ollcp"],
  },
  coll: {
    key: "trainer.corners",
    choices: ["coll", "cmll"],
    members: ["coll", "cmll"],
  },
  ls: {
    key: "trainer.ls",
    choices: ["right", "front"],
    members: ["ls-right", "ls-front"],
  },
  "two-cll": {
    key: "trainer.bottom",
    choices: ["solved", "adj", "diag", "anti"],
    members: ["two-cll", "two-adj", "two-diag", "two-anti"],
  },
  // One hand: the lists are written for the left hand; the right hand's are their mirror.
  // One choice for both sets: a person turns with one hand.
  "oh-pll": {
    key: "trainer.hand",
    choices: ["left", "right"],
    members: ["oh-pll", "oh-pll-right"],
  },
  "oh-oll": {
    key: "trainer.hand",
    choices: ["left", "right"],
    members: ["oh-oll", "oh-oll-right"],
  },
} as const satisfies Record<
  string,
  { key: string; choices: readonly string[]; members: readonly TrainSet[] }
>;
export type Family = keyof typeof FAMILIES;
export type Choice<F extends Family> = (typeof FAMILIES)[F]["choices"][number];

/**
 * A set's or a family's word in the set row: `OLL`, `F2L`, the 2×2's `CLL`, the 4×4's
 * `L2C`. The puzzle is said beside the row, so the word leaves it out. `Parity` is a word,
 * not letters: the interface's own (text.ts, `setWords`) where there is one.
 */
const TWO_NAMES: Readonly<Record<string, string>> = {
  "two-adj": "EG-1",
  "two-diag": "EG-2",
  "two-anti": "Anti-CLL",
};
export const setWord = (tab: string): string => {
  // The last slot's set is Winter Variation by its cubers' name.
  if (tab === "ls" || tab === "ls-right") return "WV";
  const named = TWO_NAMES[tab];
  if (named) return named;
  const word = tab.replace(/^(two|oh|four|five)-/, "");
  return word === "parity" ? "Parity" : word.toUpperCase();
};

/**
 * The set whose cases a set's are, and a case's id there: a one-handed set drills PLL's or
 * OLL's own cases (its scrambles are theirs), with other algorithms.
 */
export const plainSet = (set: TrainSet): TrainSet =>
  set.startsWith("oh-pll") ? "pll" : set.startsWith("oh-oll") ? "oll" : set;
export const plainCaseId = (set: TrainSet, id: string): string =>
  plainSet(set) === set ? id : `${plainSet(set)}-${id.slice(set.length + 1)}`;

/** The word in the set row a set stands under: its family, or itself. */
export function familyOf(set: TrainSet): Family | TrainSet {
  for (const [family, { members }] of Object.entries(FAMILIES))
    if ((members as readonly TrainSet[]).includes(set)) return family as Family;
  return set;
}

export function memberOf<F extends Family>(
  family: F,
  choice: Choice<F>,
): TrainSet {
  const f = FAMILIES[family];
  return f.members[
    (f.choices as readonly string[]).indexOf(choice)
  ] as TrainSet;
}

/** The choice a set is in its family. */
export function choiceOf(family: Family, set: TrainSet): string {
  const f = FAMILIES[family];
  return f.choices[(f.members as readonly TrainSet[]).indexOf(set)] as string;
}

/** The member last chosen, as stored; the first when nothing (or nothing known) is. */
export function storedMember<F extends Family>(
  family: F,
  value: string | null,
): Choice<F> {
  if (family === "f2l") return storedSlot(value) as Choice<F>;
  const choices = FAMILIES[family].choices as readonly string[];
  return (
    value !== null && choices.includes(value) ? value : choices[0]
  ) as Choice<F>;
}

/**
 * Case names as Learn and the drill show them: F2L numbered in the learner's order;
 * OLLCP's two cases with nothing to orient by the interface's word for that group
 * (`skip`) in the same form.
 */
export function caseLabels(
  set: TrainSet,
  cases: readonly TrainerCaseData[],
  skip?: string,
  /** VLS's group with no edge up, by the interface's word (`No edges 5`). */
  noEdges?: string,
): ReadonlyMap<string, string> {
  if (set === "vls")
    return new Map(
      cases.map((c) => [
        c.id,
        noEdges ? c.label.replace(/^none(?= )/, noEdges) : c.label,
      ]),
    );
  // `LS-R 4` is Winter Variation's fourth case, `LS-F 4` its other insert's.
  if (set === "ls-right" || set === "ls-front")
    return new Map(
      cases.map((c) => [
        c.id,
        c.label.replace("LS-R", "WV").replace("LS-F", "WV-F"),
      ]),
    );
  if (set === "ollcp")
    return new Map(
      cases.map((c) => [
        c.id,
        skip ? c.label.replace(/^OLL skip-(?=\d+$)/, `${skip} `) : c.label,
      ]),
    );
  if (slotOf(set) !== null)
    return new Map(
      f2lOrder(set as F2lSetId).map((place) => [place.id, place.label]),
    );
  return new Map(cases.map((c) => [c.id, c.label]));
}

/**
 * The names cubers give the seven OLL cases that orient corners only (OCLL), said after
 * the number in the open case. The other OLL cases have no name everyone shares.
 */
const OLL_NAMES: Readonly<Record<string, string>> = {
  "OLL 21": "H",
  "OLL 22": "Pi",
  "OLL 23": "U",
  "OLL 24": "T",
  "OLL 25": "L",
  "OLL 26": "Antisune",
  "OLL 27": "Sune",
};

/** A case's common name beside its number, where cubers share one. */
export const caseNickname = (
  set: TrainSet,
  c: TrainerCaseData,
  ru = false,
): string | undefined => {
  const name =
    set === "oll"
      ? OLL_NAMES[c.label]
      : /^two-(cll|adj|diag|anti)$/.test(set)
        ? { S: "Sune", AS: "Antisune" }[c.label.split(" ")[0] ?? ""]
        : undefined;
  return ru && name
    ? name.replace("Antisune", "Антисуне").replace("Sune", "Суне")
    : name;
};

/** F2L's list in Learn: the learner's order in four groups. Other sets: one list. */
export function learnGroups(set: TrainSet): F2lSection[] | null {
  return slotOf(set) !== null ? f2lGroups(set as F2lSetId) : null;
}

/**
 * A case's number in its group, the name of its tile under the group's heading:
 * `OLL 27-3` is `3`, `UB UL 12` is `12`.
 */
export const groupMember = (label: string): string =>
  /(\d+)$/.exec(label)?.[1] ?? label;

/**
 * An OLLCP case from the index alone, in the shape every set's cases have: listed, drawn
 * and kept in the drills by its id before its group's algorithms are loaded.
 */
export const ollcpListed = (entry: OllcpEntry): TrainerCaseData => ({
  ...entry,
  algs: [],
  recognise: null,
  subsets: [],
});

/** The OLLCP group a route names (`#/train/ollcp/learn/27`; 0 is the skip), or null. */
export function ollcpGroupOf(segment: string | undefined): number | null {
  if (segment === undefined || !/^\d{1,2}$/.test(segment)) return null;
  const oll = Number(segment);
  return oll <= 57 ? oll : null;
}

const EDGES: readonly string[] = [
  "none",
  "ub",
  "ul",
  "ur",
  "ub-ul",
  "ub-ur",
  "ul-ur",
];
const SHAPES: readonly string[] = ["t", "u", "l", "pi", "h", "s", "as"];
/** The group a route names in a set that lists its groups first; null for its first list. */
export function groupIn(
  set: TrainSet,
  segment: string | undefined,
): string | null {
  if (set === "ollcp") {
    const oll = ollcpGroupOf(segment);
    return oll === null ? null : String(oll);
  }
  const known = set === "vls" ? EDGES : set === "zbll" ? SHAPES : [];
  return segment !== undefined && known.includes(segment) ? segment : null;
}

/** The group a loaded case stands in, for a link to it; null in a set that is one list. */
export function groupOfCase(
  set: TrainSet,
  c: TrainerCaseData | undefined,
): string | null {
  if (!c) return null;
  if (set === "ollcp") return String((c as unknown as OllcpEntry).oll);
  // ZBLL's cases stand under COLL's (`Pi 3`), whose shape is the group.
  return groupIn(set, c.group.toLowerCase().split(" ")[0]);
}

const FIRST_KEY = "cubehaus.drill.first";

/** Asks the drill of `set` to draw `caseId` first when it next opens (this tab only). */
export function askFirstCase(set: string, caseId: string): void {
  try {
    sessionStorage.setItem(FIRST_KEY, JSON.stringify({ set, caseId }));
  } catch {
    // The drill then draws as it always does.
  }
}

/** The case asked to come first in the drill of `set`, taken once; null for none. */
export function takeFirstCase(
  set: string,
  known: (caseId: string) => boolean,
): string | null {
  try {
    const text = sessionStorage.getItem(FIRST_KEY);
    if (!text) return null;
    const asked = JSON.parse(text) as { set?: unknown; caseId?: unknown };
    if (asked.set !== set) return null;
    sessionStorage.removeItem(FIRST_KEY);
    return typeof asked.caseId === "string" && known(asked.caseId)
      ? asked.caseId
      : null;
  } catch {
    return null;
  }
}

/**
 * The attempts timed as this one was. With the recognition apart (told by a press or by a
 * smart cube) the time is the turning alone, and is no measure of one that holds both.
 */
export const sameClock = <A extends { split?: boolean | undefined }>(
  attempts: readonly A[],
  split: boolean | undefined,
): A[] => attempts.filter((each) => Boolean(each.split) === Boolean(split));
