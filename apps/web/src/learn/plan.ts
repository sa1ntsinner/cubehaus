import type { TrainerCaseData } from "@cubehaus/algs/trainer";
import { type CrossColour, isCrossColour } from "@cubehaus/core";
import type { TrainerAttempt } from "@cubehaus/storage";
import type { AppView } from "../app-state";
import { ownEntries } from "../db/personal-algs";
import { readOwn } from "../paste/paste-client";
import { isF2l } from "../screens/case-picture";
import {
  isGrouped,
  loadGroupedSet,
  loadPlainSet,
} from "../screens/grouped-sets";
import {
  type AlgChoices,
  caseLabels,
  choiceKey,
  learntChoices,
  type TrainSet,
} from "../train-state";
import { choicesFor, ownOf, withOwn } from "../trainers/algorithms";
import { LOG } from "../trainers/log";
import { chance } from "../trainers/shared";
import { type CrossTask, drawStep } from "./cross-steps";
import { f2lCrossKey } from "./held-for";
import {
  dayStart,
  type Know,
  type Knowledge,
  RESTS_AT,
  rightToday,
  shortSet,
  type Try,
  type Worst,
  worstOf,
} from "./know";
import {
  type LessonId,
  type Place,
  readPlace,
  readSet,
  type SetPlace,
} from "./lesson-place";
import {
  CROSS_SET,
  CROSS_STEPS,
  type CrossStep,
  frontRight,
  IDEAS,
  type IdeaId,
  ideaKnow,
  ideaMet,
  ideaTries,
  type Lesson,
  type PartId,
  stepKnow,
  stepMoves,
  UNDERSTOOD,
} from "./parts";
import { type App, knowSet, readCross, readSets, type SetKnow } from "./read";
import { ROUTE_SETS, wallGroups } from "./sets";
import { learnWords } from "./words";

/** A set's cases with everything a screen needs to show and try one. */
export type SetCases = {
  set: TrainSet;
  cases: readonly TrainerCaseData[];
  choices: AlgChoices;
  own: ReadonlySet<string>;
  labels: ReadonlyMap<string, string>;
  /** F2L: the cross colour its pictures are drawn for, when it is not the person's own. */
  cross: CrossColour | null;
};
export async function loadCases(
  app: App,
  set: TrainSet,
  tries: readonly Try[],
  group: string | null = null,
  /**
   * Only these cases are asked for. Of a set that comes a group at a time their groups are
   * enough, and of the person's own algorithms the ones in use: to read one takes the whole
   * library, which nobody should wait for to see a picture it does not change.
   */
  only?: ReadonlySet<string>,
): Promise<SetCases> {
  const stored = app.storedSettings();
  const store = app.trainer();
  let cases: readonly TrainerCaseData[];
  if (isGrouped(set)) {
    const index = await loadGroupedSet(set);
    const groups = group
      ? [group]
      : [
          ...new Set(
            [...(only ?? [])].flatMap((id) => index.groupOf.get(id) ?? []),
          ),
        ];
    cases = (await Promise.all(groups.map((id) => index.loadGroup(id)))).flat();
  } else cases = await loadPlainSet(set);
  const choices = store ? await choicesFor(set, stored, store) : {};
  const cross =
    stored && isF2l(set)
      ? await stored.get(f2lCrossKey).catch(() => null)
      : null;
  const own = stored
    ? await ownEntries(stored)
        .then((all) =>
          readOwn(
            all.filter(ownOf(set)).filter(
              (each) =>
                !only ||
                // Anti-CLL is played with CLL's: which one is in use its own cases say.
                set === "two-anti" ||
                choices[choiceKey(each.set, each.caseId)] === each.moves,
            ),
          ),
        )
        .catch(() => [])
    : [];
  return {
    set,
    cases: withOwn(cases, own),
    choices: learntChoices(choices, set, tries),
    own: new Set(own.map((each) => `${each.caseId}/${each.moves}`)),
    labels: caseLabels(set, cases),
    cross: isCrossColour(cross) ? cross : null,
  };
}

export type CaseItem = {
  kind: "case";
  key: string;
  of: SetCases;
  c: TrainerCaseData;
  /** Right tries it is asked for in this set, and how many it has. */
  need: number;
  right: number;
  asked: number;
  /** Its moves are shown before it is asked for. */
  see: boolean;
  /** Just missed: it is shown again with its moves played, and then asked for again. */
  missed?: boolean;
  /** Behind without having gone right, in a lesson left half done. */
  skipped?: boolean;
  /** The idea the case is an example of. */
  idea?: IdeaId;
  /** The set begins here: what is taught stands in place of the case's own sentence. */
  lesson?: Lesson;
};
export type CrossItem = {
  kind: "cross";
  key: string;
  step: CrossStep;
  task: CrossTask;
  need: number;
  right: number;
  asked: number;
  see: boolean;
  missed?: boolean;
  /** Behind without having gone right, in a lesson left half done. */
  skipped?: boolean;
};
export type Item = CaseItem | CrossItem;
export type Plan = {
  items: Item[];
  /** What the set teaches: the part's word for the way back and the end. */
  part: PartId | null;
  set: TrainSet | null;
  /** The worst cases, named on the button. */
  worst?: boolean;
  /** Only the cases of this word. */
  only?: Know | null;
  /** The cases it was drawn from: the set's, or its group's. */
  listed?: readonly string[];
  /** The person is learning how to hold the cube: it is said by the first set-up. */
  hold?: boolean;
  /** A lesson keeps its place (lesson-place.ts); `path` is the place's own word. */
  lesson?: { id: LessonId; path: boolean };
  /** A set keeps its place for the day under this name (lesson-place.ts). */
  keep?: string;
  /** What is left of a set gone on with, in the order it was asked for. */
  order?: readonly string[];
  /** The cross's steps as they stand after what was done in it. */
  steps?(
    done: readonly TrainerAttempt[],
  ): readonly { step: CrossStep; know: Know }[];
  /** What was known of its sets when it was drawn. */
  read: ReadonlyMap<string, SetKnow>;
};

/** What is still asked for: of a lesson left half done, what is behind is not. */
export const leftOf = ({ items, order }: Plan): Item[] => {
  const left = items.filter((each) => each.right < each.need);
  const at = (item: Item) => order?.indexOf(item.key) ?? 0;
  return order ? left.sort((a, b) => at(a) - at(b)) : left;
};

/** A set as it was left: what went right in it stands, the case it stood on comes first. */
function wentOn(
  items: readonly CaseItem[],
  place: SetPlace | null,
): Pick<Plan, "order"> & { items: CaseItem[] } {
  if (!place) return { items: [...items] };
  const right = new Map(place.items.map((each) => [each.key, each.right]));
  const [now] = place.left;
  return {
    order: place.left,
    items: items.map((each) => {
      if (!place.left.includes(each.key))
        return {
          ...each,
          right: each.need,
          skipped: place.skipped.includes(each.key),
        };
      const went = Math.max(each.right, right.get(each.key) ?? 0);
      return {
        ...each,
        right: Math.min(went, each.need),
        ...(went > 0 ? { see: false } : {}),
        ...(each.key === now && place.missed
          ? { see: true, missed: true }
          : {}),
      };
    }),
  };
}
/**
 * Whether a case of this word may still be in the set. A new one never rests, so an empty
 * set of new ones has none.
 */
export function wordLeft(plan: Plan, set: string, only: Know): boolean {
  const read = plan.read.get(set);
  if (!read || only === "new") return false;
  return (plan.listed ?? []).some((id) => read.know.of(id) === only);
}

/** The place of a set, as far as what is read of its cases bears it out. */
function placeOf(
  name: string,
  read: ReadonlyMap<string, SetKnow>,
): SetPlace | null {
  const now = Date.now();
  const today = new Map(
    [...read].map(([set, { tries }]) => [set, rightToday(tries, now)] as const),
  );
  const of = (key: string) => {
    const cut = key.lastIndexOf("/");
    return [key.slice(0, cut), key.slice(cut + 1)] as const;
  };
  return readSet(
    name,
    dayStart(now),
    (key) => {
      const [set, id] = of(key);
      return read.get(set)?.said.get(id)?.at;
    },
    (key) => {
      const [set, id] = of(key);
      return today.get(set)?.get(id) ?? 0;
    },
  );
}
/** The worst are named on their button: a set of others is not gone on with under it. */
const sameCases = (place: SetPlace | null, keys: readonly string[]) =>
  place?.items.length === keys.length &&
  place.items.every(({ key }) => keys.includes(key))
    ? place
    : null;

/** A lesson as it was left: what is behind stands done, what was missed is shown again. */
function resumed<I extends Item>(
  items: readonly I[],
  place: Place | null,
): readonly I[] {
  const left = new Map(place?.left.map((each) => [each.key, each]));
  const first = items.find((each) => left.has(each.key));
  if (!place || !first) return items;
  return items.map((each) => {
    const kept = left.get(each.key);
    if (!kept)
      return {
        ...each,
        right: each.need,
        skipped: place.skipped?.includes(each.key) ?? false,
      };
    const task = kept.task ? { task: kept.task } : {};
    return each === first && place.missed
      ? { ...each, ...task, see: true, missed: true }
      : { ...each, ...task };
  });
}

const crossItems = (step: CrossStep, know: Know): CrossItem[] => {
  const moves = stepMoves(step);
  if (moves === null) return [];
  return Array.from({ length: UNDERSTOOD }, (_, i) => ({
    kind: "cross" as const,
    key: `${step}/${i}`,
    step,
    task: drawStep(moves, chance),
    need: 1,
    right: 0,
    asked: 0,
    see: i === 0 && know === "new",
  }));
};

/** The cross: the first step not known yet, or the one asked for. */
export async function crossPlan(
  app: App,
  view: AppView,
  asked: CrossStep | null,
): Promise<Plan> {
  const { own, tries, fluent } = await readCross(app, view);
  const of = (step: CrossStep, done: readonly TrainerAttempt[] = []) =>
    stepKnow(
      [...(tries.get(step) ?? []), ...done.filter((d) => d.caseId === step)],
      own.said.get(step),
      fluent,
    );
  const open = CROSS_STEPS.filter((step) => stepMoves(step) !== null);
  const step = asked ?? open.find((each) => of(each) !== "known") ?? "cross-6";
  return {
    items: [
      ...resumed(crossItems(step, of(step)), readPlace(step, own.said, [step])),
    ],
    lesson: { id: step, path: true },
    hold: step === "cross-3",
    part: "cross",
    set: null,
    read: new Map([[CROSS_SET, own]]),
    steps: (done) =>
      CROSS_STEPS.map((each) => ({ step: each, know: of(each, done) })),
  };
}

const item = (
  of: SetCases,
  c: TrainerCaseData,
  rest: Partial<CaseItem>,
): CaseItem => ({
  kind: "case",
  key: `${of.set}/${c.id}`,
  of,
  c,
  need: RESTS_AT,
  right: 0,
  asked: 0,
  see: false,
  ...rest,
});

/** Whether a case was never met here: it is shown before it is asked for. */
const unmet = (know: Knowledge | undefined, id: string) =>
  !know || (know.memory(id) === null && know.of(id) !== "known");

const placeIn = (idea: IdeaId, f2l: SetKnow | undefined) =>
  readPlace(idea, f2l?.said ?? new Map(), ideaTries(idea));

/** One idea of F2L on four cases of its kind, each shown before it is first asked for. */
export async function ideaPlan(
  app: App,
  view: AppView,
  idea: IdeaId,
): Promise<Plan> {
  const f2l = (await readSets(app, view, ["f2l"])).get("f2l");
  const tries = f2l?.tries ?? [];
  // Taught with its own algorithms, whatever is chosen for its cases.
  const of = await loadCases(app, "f2l", tries, null, new Set(ideaTries(idea)));
  const byId = new Map(of.cases.map((c) => [c.id, c]));
  const place = placeIn(idea, f2l);
  // Not met yet after its end (some were skipped): it goes on with those alone.
  const goingOn = f2l !== undefined && !place && !ideaMet(idea, f2l.know);
  const items = ideaTries(idea).flatMap((id, i) => {
    const c = byId.get(id);
    const memory = f2l?.know.of(id) === "new" ? null : f2l?.know.memory(id);
    const behind = goingOn && memory != null && !memory.lastWrong;
    return c
      ? [
          item(of, c, {
            need: 1,
            right: behind ? 1 : 0,
            see: i === 0 || unmet(f2l?.know, id) || goingOn,
            idea,
            ...(i === 0 ? { lesson: idea } : {}),
          }),
        ]
      : [];
  });
  return {
    items: [...resumed(items, place)],
    lesson: {
      id: idea,
      path: place?.path ?? !(f2l && ideaMet(idea, f2l.know)),
    },
    hold: true,
    part: "f2l",
    set: "f2l",
    read: new Map(f2l ? [["f2l", f2l]] : []),
  };
}

const partOf = (set: TrainSet): PartId | null =>
  set.startsWith("f2l")
    ? "f2l"
    : set === "oll"
      ? "oll"
      : set === "pll"
        ? "pll"
        : null;

/** A set's short set: what is being learnt and two new ones, or its worst cases. */
export async function setPlan(
  app: App,
  view: AppView,
  set: TrainSet,
  options: {
    group?: string | null;
    worst?: boolean;
    /** Only the cases of this word (the words over a part's cases). */
    only?: Know | null;
    /** What OLL or PLL is, on its first case alone. */
    lesson?: boolean;
  } = {},
): Promise<Plan> {
  const named = set === "pll" ? LOG.pll : set === "oll" ? LOG.oll : null;
  const read = await readSets(app, view, named ? [set, named] : [set]);
  const mine = read.get(set);
  if (!mine) throw new Error(`Nothing read of ${set}`);
  if (set === "f2l" && !options.worst && !options.only) {
    // The idea begun and not finished comes before the next one, though three of its
    // cases have met it; not one told to be known since.
    const next = IDEAS.find(
      (idea) =>
        !ideaMet(idea, mine.know) ||
        (placeIn(idea, mine)?.path && ideaKnow(idea, mine.know) !== "known"),
    );
    if (next) return ideaPlan(app, view, next);
  }
  const now = Date.now();
  const language = view.settings.language === "ru" ? "ru" : "en";
  const listed = isGrouped(set)
    ? (await loadGroupedSet(set)).groups
        .filter((g) => !options.group || g.id === options.group)
        .flatMap((g) => g.cases)
    : wallGroups(
        set,
        await loadPlainSet(set),
        language === "ru",
        learnWords[language],
      ).flatMap((g) => g.cases);
  const today = rightToday(mine.tries, now);
  const worst = options.worst
    ? worstOf(mine.tries, named ? read.get(named)?.tries : []).slice(0, WORST)
    : [];
  const keep = options.lesson
    ? null
    : [set, options.group, options.only, worst.length > 0 && "worst"]
        .filter(Boolean)
        .join("/");
  const was = keep ? placeOf(keep, new Map([[set, mine]])) : null;
  // What was left in it went right on its own pages since: there is nothing to go on with,
  // and a new set is drawn.
  const over =
    was !== null &&
    !options.only &&
    was.left.every(
      (key) => (today.get(key.slice(set.length + 1)) ?? 0) >= RESTS_AT,
    );
  const place =
    worst.length > 0
      ? sameCases(
          was,
          worst.map(({ id }) => `${set}/${id}`),
        )
      : over
        ? null
        : was;
  const ids = options.lesson
    ? listed.slice(0, 1).map((c) => c.id)
    : place
      ? place.items.map(({ key }) => key.slice(set.length + 1))
      : worst.length > 0
        ? worst.map(({ id }) => id)
        : shortSet({
            ids: listed.map((c) => c.id),
            know: mine.know,
            today,
            now,
            only: options.only ?? null,
            worst: worstOf(mine.tries, named ? read.get(named)?.tries : []).map(
              ({ id }) => id,
            ),
          });
  const of = await loadCases(
    app,
    set,
    mine.tries,
    options.group ?? null,
    new Set(ids),
  );
  const byId = new Map(of.cases.map((c) => [c.id, c]));
  // Nothing of OLL or PLL met yet: the set begins with what it is.
  const lesson =
    (set === "oll" || set === "pll") &&
    (options.lesson || listed.every((c) => unmet(mine.know, c.id)))
      ? set
      : null;
  const items = ids.flatMap((id, i) => {
    const c = byId.get(id);
    const rested = (today.get(id) ?? 0) >= RESTS_AT;
    return c?.algs.length
      ? [
          item(of, c, {
            // Asked for by its word or as one of the worst, a case that rests is asked anew.
            right:
              worst.length > 0 || (rested && options.only)
                ? 0
                : (today.get(id) ?? 0),
            see: unmet(mine.know, id) || (lesson !== null && i === 0),
            ...(options.lesson ? { need: 1, right: 0 } : {}),
            ...(lesson && i === 0 ? { lesson } : {}),
          }),
        ]
      : [];
  });
  return {
    ...wentOn(items, place),
    ...(keep ? { keep } : {}),
    worst: worst.length > 0,
    only: options.only ?? null,
    listed: listed.map((c) => c.id),
    ...(lesson ? { hold: true } : {}),
    part: partOf(set),
    set,
    read: new Map([[set, mine]]),
  };
}

/**
 * A set gone back to (from the page of one of its cases, from the list): the same things
 * in the same order, with the algorithm chosen and the word said there in the meantime.
 */
export async function reread(
  app: App,
  view: AppView,
  plan: Plan,
  left: readonly Item[],
  done: readonly TrainerAttempt[],
): Promise<{ plan: Plan; left: Item[] }> {
  const here = new Set(done.map((each) => each.id));
  const sets = await readSets(app, view, [...plan.read.keys()]);
  // What was tried in the set is told apart from what was known when it was drawn.
  const read = new Map(
    [...sets].map(([set, { tries, inTurn, said, fluent }]) => [
      set,
      knowSet(
        set,
        tries.filter((each) => !here.has(each.id)),
        inTurn,
        said,
        fluent,
      ),
    ]),
  );
  const ids = new Map<TrainSet, Set<string>>();
  for (const each of plan.items)
    if (each.kind === "case")
      ids.set(
        each.of.set,
        (ids.get(each.of.set) ?? new Set<string>()).add(each.c.id),
      );
  const loaded = new Map(
    await Promise.all(
      [...ids].map(
        async ([set, only]) =>
          [
            set,
            await loadCases(app, set, sets.get(set)?.tries ?? [], null, only),
          ] as const,
      ),
    ),
  );
  const now = <I extends Item>(each: I): I => {
    if (each.kind !== "case") return each;
    const of = loaded.get(each.of.set);
    const c = of?.cases.find(({ id }) => id === each.c.id);
    return of && c ? { ...each, of, c } : each;
  };
  return {
    plan: { ...plan, read, items: plan.items.map(now) },
    left: left.map(now),
  };
}

/** How many of the worst cases a set holds. */
export const WORST = 3;
/** Cases tried before a set can say which of them are the worst. */
const JUDGED = 6;
export type WorstCase = Worst & { set: TrainSet };

/**
 * The worst cases over every set the person works on. A set still being learnt is left
 * out while another is through: its new cases are slow because they are new.
 */
export function worstCases(
  read: ReadonlyMap<
    string,
    { tries: readonly Try[]; know: { of(id: string): Know } }
  >,
  size: (set: TrainSet) => number,
): WorstCase[] {
  const sets = ROUTE_SETS.flatMap((set) => {
    const tries = read.get(set)?.tries ?? [];
    const tried = new Set(tries.map((each) => each.caseId)).size;
    return tried >= JUDGED
      ? [{ set, tries, through: tried >= 0.9 * size(set) }]
      : [];
  });
  const through = sets.filter((each) => each.through);
  return (through.length > 0 ? through : sets)
    .flatMap(({ set, tries }) =>
      worstOf(
        tries,
        set === "pll" || set === "oll" ? read.get(LOG[set])?.tries : [],
      ).map((row) => ({ ...row, set })),
    )
    .sort((a, b) => b.score - a.score);
}

const WORST_KEEP = "worst";
/** The set the first screen's button runs for a person past the path. */
export async function worstPlan(
  app: App,
  view: AppView,
  chosen: readonly { set: TrainSet; id: string }[],
): Promise<Plan> {
  const sets = [...new Set(chosen.map(({ set }) => set))];
  const read = await readSets(app, view, sets);
  const loaded = new Map(
    await Promise.all(
      sets.map(
        async (set) =>
          [
            set,
            await loadCases(
              app,
              set,
              read.get(set)?.tries ?? [],
              null,
              new Set(chosen.filter((c) => c.set === set).map((c) => c.id)),
            ),
          ] as const,
      ),
    ),
  );
  const items = chosen.flatMap(({ set, id }) => {
    const of = loaded.get(set);
    const c = of?.cases.find((each) => each.id === id);
    return of && c?.algs.length ? [item(of, c, {})] : [];
  });
  return {
    ...wentOn(
      items,
      sameCases(
        placeOf(WORST_KEEP, read),
        items.map(({ key }) => key),
      ),
    ),
    keep: WORST_KEEP,
    worst: true,
    part: null,
    set: null,
    read,
  };
}

/**
 * What comes after a try. A miss changes nothing but this: the same case is shown again,
 * its moves played, and then asked for again; another case never comes of failing. A right
 * one goes to the end of the line until it has its three.
 */
export function after(items: readonly Item[], worked: boolean): Item[] {
  const [now, ...rest] = items;
  if (!now) return [];
  const asked = now.asked + 1;
  if (!worked) return [{ ...now, asked, see: true, missed: true }, ...rest];
  const right = now.right + 1;
  if (right >= now.need) return rest;
  return [...rest, { ...now, right, asked, see: false, missed: false }];
}
/** The numbered case an idea is shown on. */
export const ideaCase = (idea: IdeaId) => ideaTries(idea)[0] ?? frontRight(1);
