import type { TrainPuzzle } from "@cubehaus/algs/trainer";
import type { MenuId } from "../menu-visibility";
import { visibleMenus } from "../menu-visibility";
import type { Text } from "../text";
import { FAMILIES, type TrainSet } from "../train-state";
import { exercisesOf } from "../trainers/exercises";
import { listRoute } from "../trainers/practice-stack";
import { parseTrainersRoute, stageOf, tabOf } from "../trainers/route";
import type { TrainerWords } from "../trainers/words";
import { IDEAS, PARTS } from "./parts";
import { isFamily, PUZZLE_SETS, PUZZLES, setNameOf } from "./sets";
import { stepLetters } from "./typed";
import type { LearnWords } from "./words";

/** An exercise by its own name, short enough to stand under a picture. */
export function exerciseOf(
  route: string,
  t: TrainerWords,
  words: Text,
): string {
  const parsed = parseTrainersRoute(route);
  const tab = tabOf(parsed.id);
  if (tab === "slow") return t.tabs.slow;
  if (tab === "more" || (parsed.set && parsed.set !== tab))
    return parsed.set ? setNameOf(parsed.set, words) : t.moreSets;
  // F2L from a scramble is the set itself, not the exercise of any slot.
  if (tab === "f2l" && parsed.set)
    return `${t.tabs.f2l}: ${t.way.cube.toLowerCase()}`;
  const id =
    tab === "cross"
      ? parsed.id === "xcross"
        ? "xcross"
        : (parsed.group ?? "cross")
      : tab === "f2l"
        ? stageOf(parsed)
        : parsed.way;
  const found = exercisesOf(tab, t).find((each) => each.id === id);
  if (!found) return t.tabs[tab];
  // PLL and OLL share their exercises' names: the set is said with them.
  return (tab === "pll" || tab === "oll") && !found.name.includes(t.tabs[tab])
    ? `${t.tabs[tab]}: ${found.name.toLowerCase()}`
    : found.name;
}

export type Entry = {
  id: string;
  name: string;
  route: string;
  /** The set it lists, for its picture; an exercise has none of its own. */
  set: TrainSet | null;
  /** Its name in the other language: cubers type either. */
  also?: string;
  /** The heading it stands under on its own screen: it is found by that too. */
  under?: string;
  /** Only looked for by name: its place is on another screen. */
  quiet?: boolean;
};
export type Section = { id: string; name: string; entries: Entry[] };

const metronome = (tr: TrainerWords): Entry => ({
  id: "slow",
  name: tr.tabs.slow,
  route: "#/trainers/slow/practice",
  set: null,
});

/** Every set of a puzzle that is not hidden, a family as its members. */
const setsOf = (puzzle: TrainPuzzle, hidden: readonly MenuId[]) =>
  visibleMenus(PUZZLE_SETS[puzzle], hidden).flatMap(
    (tab): readonly TrainSet[] =>
      tab === "f2l" ? ["f2l"] : isFamily(tab) ? FAMILIES[tab].members : [tab],
  );
/** The solve's own three, which stand first and on their own. */
const OWN: ReadonlySet<TrainSet> = new Set(["f2l", "oll", "pll"]);

/**
 * Practice's first screen (DESIGN.md section 14c): every set there is, by puzzle, the
 * solve's own four first. The order is always the same, so a set is found by its place.
 */
export function learnSections(
  t: LearnWords,
  words: Text,
  hidden: readonly MenuId[],
): Section[] {
  const entry = (set: TrainSet): Entry => ({
    id: set,
    name: setNameOf(set, words),
    route: listRoute(set),
    set,
  });
  return PUZZLES.map((puzzle) => {
    const sets = setsOf(puzzle, hidden);
    return {
      id: puzzle,
      name: words.train.puzzles[puzzle],
      entries: [
        ...(puzzle === "333"
          ? PARTS.filter((part) => part === "cross" || sets.includes(part)).map(
              (part): Entry =>
                part === "cross"
                  ? {
                      id: part,
                      name: t.part[part],
                      route: listRoute(part),
                      set: null,
                    }
                  : { ...entry(part), name: t.part[part] },
            )
          : []),
        ...sets.filter((set) => !OWN.has(set)).map(entry),
      ],
    };
  }).filter((section) => section.entries.length > 0);
}

/**
 * Every exercise there is (DESIGN.md section 14c, *Exercises*), by what it trains: the
 * parts of the solve, the whole of it, then each puzzle's other sets met on the cube.
 */
export function exerciseSections(
  t: LearnWords,
  tr: TrainerWords,
  words: Text,
  hidden: readonly MenuId[],
): (Section & { long?: true })[] {
  const shown = (part: "cross" | "f2l" | "oll" | "pll") =>
    part === "cross" || !hidden.includes(part);
  const parts = PARTS.filter(shown).map((part) => ({
    id: part as string,
    name: t.part[part],
    entries: exercisesOf(part, tr, [], part === "f2l" ? "f2l" : null).map(
      ({ id, route, name }) => ({
        id: `${part}-${id}`,
        name,
        route,
        set: null,
      }),
    ),
  }));
  const whole = {
    id: "whole",
    name: t.wholeSolve,
    entries: hidden.includes("slow") ? [] : [metronome(tr)],
  };
  // The other sets have one exercise each: the case met on the cube after a scramble.
  const others = PUZZLES.map((puzzle) => ({
    id: puzzle as string,
    name: t.scrambled(words.train.puzzles[puzzle]),
    long: true as const,
    entries: setsOf(puzzle, hidden)
      .filter((set) => !OWN.has(set))
      .map((set) => ({
        id: `${set}-cube`,
        name: setNameOf(set, words),
        route: `#/trainers/${set}/practice`,
        set,
      })),
  }));
  return [...parts, whole, ...others].filter(
    (section) => section.entries.length > 0,
  );
}

/** The sets of every puzzle beside the path's own, the puzzle being timed first. */
function setSections(
  words: Text,
  hidden: readonly MenuId[],
  timed?: string,
): Section[] {
  const all = PUZZLES.map((puzzle) => ({
    id: puzzle as string,
    name: words.train.puzzles[puzzle],
    entries: setsOf(puzzle, hidden)
      .filter((set) => !OWN.has(set))
      .map((set) => ({
        id: set,
        name: setNameOf(set, words),
        route: listRoute(set),
        set,
      })),
  })).filter((section) => section.entries.length > 0);
  const first = (section: Section) =>
    section.id === timed && section.id !== "333";
  return [...all.filter(first), ...all.filter((each) => !first(each))];
}

/**
 * Everything there is to practise, by part of the solve and then by puzzle: the lists of
 * cases, then the exercises made of them. A person timing another puzzle has that
 * puzzle's sets first.
 */
export function everythingIn(
  t: LearnWords,
  tr: TrainerWords,
  words: Text,
  hidden: readonly MenuId[],
  /** The puzzle of the open session. */
  timed?: string,
): Section[] {
  const list = (set: TrainSet): Entry => ({
    id: set,
    name: setNameOf(set, words),
    route: listRoute(set),
    set,
  });
  const exercises = (tab: "cross" | "f2l" | "oll" | "pll"): Entry[] =>
    // F2L's own set on the real cube is one of them, as on its page.
    exercisesOf(tab, tr, [], tab === "f2l" ? "f2l" : null).map((each) => ({
      id: `${tab}-${each.id}`,
      name: each.name,
      route: each.route,
      set: null,
    }));
  const path: Section[] = [
    {
      id: "cross",
      name: t.part.cross,
      entries: [
        {
          id: "cross",
          name: t.crossTitle,
          route: "#/train/cross/learn",
          set: null,
        },
        ...exercises("cross"),
      ],
    },
    ...(["f2l", "oll", "pll"] as const)
      .filter((part) => !hidden.includes(part))
      .map((part) => ({
        id: part,
        name: t.part[part],
        entries: [
          { ...list(part), name: t.allCases, set: null },
          ...(part === "f2l"
            ? IDEAS.map((idea) => ({
                id: `f2l-${idea}`,
                name: t.ideas[idea],
                route: `#/train/f2l/learn/i/${idea}`,
                set: null,
                under: t.ideasTitle,
                quiet: true,
              }))
            : [
                {
                  id: `${part}-first`,
                  name: t.first[part],
                  route: `#/train/${part}/learn/i/${part}`,
                  set: null,
                  quiet: true,
                },
              ]),
          ...exercises(part),
        ],
      })),
  ];
  const others = setSections(words, hidden, timed);
  const first = (section: Section) =>
    section.id === timed && section.id !== "333";
  return [
    ...others.filter(first),
    ...path,
    ...others.filter((section) => !first(section)),
    {
      id: "turning",
      name: t.wholeSolve,
      entries: hidden.includes("slow") ? [] : [metronome(tr)],
    },
    {
      id: "practice",
      name: t.title,
      entries: [
        ...(hidden.includes("today")
          ? []
          : [{ id: "today", name: t.plan, route: "#/today", set: null }]),
      ],
    },
  ];
}

/** What cubers call some of them, where the app has another word. Only looked for by it. */
const CALLED: Readonly<Record<string, string>> = {
  f2l: "first two layers первые два слоя",
  "cross-cross": "blind вслепую",
  "pll-recognise": "recognition узнавание",
  "oll-recognise": "recognition узнавание",
  "oll-first": "2-look OLL",
  "pll-first": "2-look PLL",
  "ls-right": "Winter Variation",
  "ls-front": "Winter Variation",
  cmll: "Roux",
  sb: "Roux",
  "four-parity": "OLL parity PLL parity паритет",
};
/** The same list with each name in the other language beside it, to be found by both. */
export function withAlso(
  sections: readonly Section[],
  other: readonly Section[],
): Section[] {
  const names = new Map(
    other.flatMap((section) =>
      section.entries.map(
        ({ id, name, under = "" }) => [id, `${name} ${under}`] as const,
      ),
    ),
  );
  return sections.map((section) => ({
    ...section,
    entries: section.entries.map((entry) => ({
      ...entry,
      also: names.get(entry.id) ?? "",
    })),
  }));
}

/**
 * What a typed word finds: any part of a name, of its section, or a puzzle's. A hyphen is
 * no letter: `xcross`, `x-cross` and `X cross` are one name, and `eg1` is EG-1.
 */
export function findIn(sections: readonly Section[], typed: string): Section[] {
  const letters = (text: string) =>
    text.toLowerCase().replace(/ё/g, "е").replace(/[×х]/g, "x");
  const plain = (text: string) => letters(text).replace(/[\s-]/g, "");
  const words = stepLetters(letters(typed))
    .split(/\s+/)
    .map(plain)
    .filter(Boolean)
    // A word in another case is the same word: «пара» finds «Порядок пар», and not
    // «Паритет», which only begins like it.
    .map((word) => {
      const [, stem] = /^([а-я]{3,}?)[аеийоуыьюя]+$/.exec(word) ?? [];
      return { word, same: stem && new RegExp(`^${stem}[а-я]{0,3}$`) };
    });
  // A short word stands at the beginning of one of the name's: "oll" is not in "Follow".
  const begins = (name: string, word: string) => {
    const each = letters(name)
      .split(/[^а-яa-z0-9]+/)
      .filter(Boolean);
    return each.some((_, from) => each.slice(from).join("").startsWith(word));
  };
  if (words.length === 0)
    return sections.map((section) => ({
      ...section,
      entries: section.entries.filter((entry) => !entry.quiet),
    }));
  return sections.flatMap((section) => {
    const entries = section.entries.filter((entry) => {
      const text = [
        section.name,
        entry.name,
        entry.also ?? "",
        entry.under ?? "",
        CALLED[entry.id] ?? "",
      ];
      return words.every(({ word, same }) =>
        text.some(
          (name) =>
            (word.length > 3 && plain(name).includes(word)) ||
            begins(name, word) ||
            (same &&
              letters(name)
                .split(/[^а-яa-z0-9]+/)
                .some((each) => same.test(each))),
        ),
      );
    });
    return entries.length > 0 ? [{ ...section, entries }] : [];
  });
}
