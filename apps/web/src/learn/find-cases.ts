import {
  type F2lSlot,
  slotOf,
  type TrainerCaseData,
} from "@cubehaus/algs/trainer";
import { type CrossColour, isCrossColour } from "@cubehaus/core";
import type { AppView } from "../app-state";
import { previewFace } from "../catalogue";
import { learntChoices } from "../learnt-choices";
import { stickersOf } from "../screens/case-picture";
import { loadGroupedSet, loadPlainSet } from "../screens/grouped-sets";
import type { Text } from "../text";
import {
  type AlgChoices,
  caseLabels,
  caseNickname,
  type TrainSet,
} from "../train-state";
import { choicesFor } from "../trainers/algorithms";
import { caseRoute, listRoute } from "../trainers/practice-stack";
import { pictureNow } from "./algs";
import { keepsTurn } from "./case-moves";
import { f2lCrossKey } from "./held-for";
import type { Know, Knowledge } from "./know";
import { type App, readSets, type SetKnow } from "./read";
import { groupNameOf, wallGroups } from "./sets";
import { stepLetters } from "./typed";
import { learnWords } from "./words";

/** What the field of Find finds by name: `Jb`, `J perm`, `OLL 27`, `Sune`, `ZBLL T 1-1`. */
export type FoundCase = {
  /** The set its picture is drawn as. */
  set: TrainSet;
  c: TrainerCaseData;
  /** The set it is known in, and the cases it stands for: one, or a group's. */
  of: TrainSet;
  ids: readonly string[];
  /** A group is drawn by its own picture. */
  stickers?: string;
  name: string;
  route: string;
  /** A heading of its set's page, which opens at it. */
  group?: string;
};
export type Named = FoundCase & { keys: string[] };

/** What the person knows of a set and the algorithms they chose, for its cases found. */
export type FoundLook = ReadonlyMap<
  TrainSet,
  { know: Knowledge; choices: AlgChoices; cross: CrossColour | null }
>;
export async function readLook(
  app: App,
  view: AppView,
  /** The set Find was opened in. */
  of: TrainSet | null = null,
): Promise<FoundLook> {
  const sets = [...new Set([...NAMED, ...GROUPED, ...(of ? [of] : [])])];
  const read = await readSets(app, view, sets);
  const store = app.trainer();
  const stored = app.storedSettings();
  const chosen = await stored?.get(f2lCrossKey).catch(() => null);
  const cross = isCrossColour(chosen) ? chosen : null;
  return new Map(
    await Promise.all(
      sets.map(async (set) => {
        const { know, tries } = read.get(set) as SetKnow;
        const choices = store ? await choicesFor(set, stored, store) : {};
        return [
          set,
          { know, choices: learntChoices(choices, set, tries), cross },
        ] as const;
      }),
    ),
  );
}
/** A case found is drawn as its list draws it: as far as it is known, from the same side. */
export function lookOf(
  each: FoundCase,
  look: FoundLook,
): { know: Know; stickers: string } {
  const at = look.get(each.of);
  const knows = each.ids.map((id) => at?.know.of(id) ?? "new");
  const know = knows.every((as) => as === "known")
    ? "known"
    : knows.some((as) => as !== "new")
      ? "learning"
      : "new";
  const own = keepsTurn(each.of) || each.of === "oll" || each.of === "pll";
  return {
    know,
    stickers:
      each.stickers ??
      (own
        ? pictureNow(each.of, each.c, at?.choices ?? {})
        : (previewFace(each.of, each.c) ?? stickersOf(each.of, each.c))),
  };
}

const NAMED: readonly TrainSet[] = [
  "pll",
  "oll",
  "f2l",
  "f2l-left",
  "f2l-back",
  "f2l-back-left",
  "coll",
];
/** The sets that come in groups: a group is found by its name, and a case under it. */
const GROUPED: readonly TrainSet[] = ["zbll", "ollcp", "vls"];

/** The letters of the PLLs as they are said and typed in Russian. */
const LETTERS: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  е: "e",
  ж: "j",
  з: "z",
  н: "n",
  р: "r",
  т: "t",
  у: "u",
  ф: "f",
  х: "h",
};
const plain = (text: string) =>
  stepLetters(text)
    .replace(/ё/g, "е")
    .replace(/[\s.,#№_-]/g, "");
const latin = (word: string) => [...word].map((x) => LETTERS[x] ?? x).join("");
/** What was typed: `J perm` and `т-перм` are a J and a T of PLL. */
function asked(typed: string): { word: string; perm: boolean } {
  const word = plain(typed);
  const said = /^(.*?)(perms?|перм\p{L}*)$/u.exec(word);
  // The set said and its letter typed on the same keyboard: «плл т».
  if (!said)
    return {
      word: word.startsWith("pll") ? `pll${latin(word.slice(3))}` : word,
      perm: false,
    };
  return { word: latin(said[1] as string), perm: true };
}

/** A set's cases, each with everything it is called. */
function namedIn(
  set: TrainSet,
  cases: readonly TrainerCaseData[],
  words: Text,
): Named[] {
  const labels = caseLabels(set, cases, words.train.skip, words.train.noEdges);
  const slot = slotOf(set) as F2lSlot | null;
  return cases.map((c): Named => {
    const label = labels.get(c.id) ?? c.label;
    const number = /(\d+)$/.exec(label)?.[1];
    const name =
      slot && slot !== "fr"
        ? `F2L ${number} ${slot.toUpperCase()}`
        : set === "coll"
          ? `COLL ${label}`
          : label;
    const nick = [caseNickname(set, c), caseNickname(set, c, true)];
    return {
      set,
      c,
      of: set,
      ids: [c.id],
      name,
      route: caseRoute(set, null, c.id),
      keys: [
        name,
        label,
        ...(set === "pll" ? [`PLL ${label}`] : []),
        ...(slot === "fr" ? [`${label} FR`, number ?? ""] : []),
        ...(set === "oll" ? [number ?? "", ...nick] : []),
        // Sune as it is mostly called in Russian.
        ...(label === "OLL 27" ? ["рыбка"] : []),
      ].flatMap((key) => (key ? [plain(key)] : [])),
    };
  });
}

/** The groups of a set that comes in groups, and the cases of each. */
async function groupsNamed(set: TrainSet, words: Text): Promise<Named[]> {
  const index = await loadGroupedSet(set);
  const labels = caseLabels(
    set,
    index.listed,
    words.train.skip,
    words.train.noEdges,
  );
  const over = set.toUpperCase();
  return index.groups.flatMap((g): Named[] => {
    const name = groupNameOf(set, g.id, words);
    const [first] = g.cases;
    if (!first) return [];
    return [
      {
        set: set === "vls" ? set : "oll",
        c: first,
        of: set,
        ids: g.cases.map((c) => c.id),
        stickers: g.stickers,
        name,
        route: listRoute(set, g.id),
        keys: [plain(name)],
      },
      ...g.cases.map((c): Named => {
        const label = labels.get(c.id) ?? c.label;
        return {
          set,
          c,
          of: set,
          ids: [c.id],
          name: `${over} ${label}`,
          route: caseRoute(set, g.id, c.id),
          keys: [plain(`${over} ${label}`)],
        };
      }),
    ];
  });
}

/** What Find opened inside a set has before anything is typed: its page, picture by picture. */
export type FoundGroup = { id: string; name: string | null; cases: Named[] };
export async function loadInside(
  set: TrainSet,
  words: Text,
): Promise<FoundGroup[]> {
  if (GROUPED.includes(set))
    return [
      {
        id: set,
        name: null,
        cases: (await groupsNamed(set, words)).filter((each) => each.stickers),
      },
    ];
  const cases = await loadPlainSet(set);
  const named = new Map(
    namedIn(set, cases, words).map((each) => [each.c.id, each]),
  );
  const ru = words.language === "ru";
  return wallGroups(set, cases, ru, learnWords[ru ? "ru" : "en"], false).map(
    (group) => ({
      id: group.id,
      name: group.name,
      cases: group.cases.flatMap((c) => named.get(c.id) ?? []),
    }),
  );
}

/**
 * The cases of one set a typed word begins: `n` leaves Na and Nb, and `2` of OLL 2, 20 and
 * the rest, for the list narrows as it is typed.
 */
export function inside(all: readonly Named[], typed: string): Named[] {
  const { word, perm } = asked(typed);
  if (!word) return [...all];
  const either = [word, latin(word)];
  const has = (test: (key: string, one: string) => boolean) =>
    all.filter(({ keys }) =>
      keys.some((key) =>
        either.some(
          (one) =>
            test(key, one) ||
            // By its number, or by its name after the set's: `27`, `Pi 2`.
            test(key.replace(/^\D*(?=\d+$)/, ""), one),
        ),
      ),
    );
  // `J perm` is said of a J; a whole name is that case alone.
  const whole = perm ? [] : has((key, one) => key === one);
  return whole.length > 0 && /\D/.test(word)
    ? whole
    : has((key, one) => key.startsWith(one));
}

/** The cases that have names people say, once each with everything it is called. */
export async function loadNamed(words: Text): Promise<Named[]> {
  const plains = NAMED.map(async (set) =>
    namedIn(set, await loadPlainSet(set), words),
  );
  // The headings of the path's lists: `Угол в слоте`, `Corner in the slot`.
  const headings = (["f2l", "oll", "pll", "coll"] as const).map(async (set) => {
    const cases = await loadPlainSet(set);
    // As the set's own page has them: by its groups, the short path left out.
    const [en, ru] = [false, true].map((as) =>
      wallGroups(set, cases, as, learnWords[as ? "ru" : "en"], false),
    );
    const shown = words.language === "ru" ? ru : en;
    return (shown ?? []).flatMap((group, i): Named[] => {
      const [first] = group.cases;
      // Said with their set, so none is taken for a case or for another part: `COLL Pi`.
      const over = set === "coll" ? "COLL " : `${set.toUpperCase()} · `;
      const names = [en, ru].flatMap((all) =>
        all?.[i]?.name ? [`${over}${all[i].name}`, all[i].name] : [],
      );
      if (!first || !group.name) return [];
      return [
        {
          set,
          c: first,
          of: set,
          ids: group.cases.map((c) => c.id),
          name: `${over}${group.name}`,
          route: listRoute(set),
          group: group.id,
          keys: names.map(plain),
        },
      ];
    });
  });
  const groups = GROUPED.map((set) => groupsNamed(set, words));
  return (await Promise.all([...plains, ...headings, ...groups])).flat();
}

/** The cases a typed word names: a whole name first, then the names it begins. */
export function casesNamed(all: readonly Named[], typed: string): FoundCase[] {
  const { word, perm } = asked(typed);
  if (!word) return [];
  const of = perm ? all.filter((each) => each.set === "pll") : all;
  const whole = of.filter((each) => each.keys.includes(word));
  // A number is meant as a whole: 2 is not 20 to 29.
  if (/\d$/.test(word)) return whole;
  const begun = of.filter(
    (each) =>
      !whole.includes(each) &&
      // A set's name alone is the set, not the first few of its cases.
      !NAMED.some((set) => set === word) &&
      !GROUPED.some((set) => set.startsWith(word)) &&
      each.keys.some(
        (key) =>
          key.startsWith(word) && !/\d/.test(key.slice(0, word.length + 1)),
      ),
  );
  return [...whole, ...begun].slice(0, 12);
}
