import type { TrainerCaseData, TrainPuzzle } from "@cubehaus/algs/trainer";
import { catalogueGroups, groupName } from "../catalogue";
import { isF2l } from "../screens/case-picture";
import type { Text } from "../text";
import {
  choiceOf,
  FAMILIES,
  type Family,
  familyOf,
  setWord,
  type TrainSet,
} from "../train-state";
import type { Know } from "./know";
import type { LearnWords } from "./words";

/** A row of sets: a set, or a family of them (F2L's four slots, the 2×2's CLL). */
export type Tab = TrainSet | Family;
export const isFamily = (tab: Tab): tab is Family => tab in FAMILIES;

/** Every set of algorithms, by puzzle, in the order they are listed. */
export const PUZZLES: readonly TrainPuzzle[] = [
  "333",
  "333oh",
  "222",
  "444",
  "555",
];
export const PUZZLE_SETS: Record<TrainPuzzle, readonly Tab[]> = {
  "333": ["pll", "oll", "coll", "f2l", "ls", "vls", "zbll", "sb"],
  "333oh": ["oh-pll", "oh-oll"],
  "222": ["two-oll", "two-pbl", "two-cll"],
  "444": ["four-parity", "four-l2c", "four-l2e"],
  "555": ["five-l2c", "five-l2e"],
};
export const ROUTE_SETS: readonly TrainSet[] = PUZZLES.flatMap(
  (puzzle) => PUZZLE_SETS[puzzle],
).flatMap((tab) => (isFamily(tab) ? [...FAMILIES[tab].members] : [tab]));

/**
 * A set's name: the interface's own where it is a word (`Parity`), a member of a family
 * by its own (`OLLCP`, `EG-1`), else its letters.
 */
export function setNameOf(id: TrainSet, words: Text): string {
  const t = words.train;
  const tab = familyOf(id);
  const word =
    (t.setWords as Partial<Record<string, string>>)[tab] ?? setWord(tab);
  if (!isFamily(tab) || tab === "f2l") return word;
  if (tab === "oll" || tab === "coll" || tab === "two-cll") return setWord(id);
  const member = choiceOf(tab, id);
  // One-handed: `PLL left hand`, not a bare `left` that says nothing after a name.
  if (tab === "oh-pll" || tab === "oh-oll")
    return `${word} ${t.hands[member as "left" | "right"]}`;
  // Winter Variation is the R U' R' insert's own name.
  return tab === "ls" && member === "right"
    ? word
    : `${word} ${t.memberWords[tab][member as never]}`;
}

/**
 * The set's name where no heading over it says the puzzle: the 2×2 has an OLL too, and
 * two cubes have the same last centres and edges.
 */
export function titleOf(id: TrainSet, words: Text): string {
  const name = setNameOf(id, words);
  const [size] = id.split("-");
  if (id === "two-oll") return `2×2 ${name}`;
  return /-l2[ce]$/.test(id)
    ? `${size === "four" ? "4×4" : "5×5"} ${name}`
    : name;
}

/** The name of a group of a set whose first list is groups. */
export function groupTitleOf(set: TrainSet, id: string, words: Text): string {
  if (set === "ollcp") return id === "0" ? words.train.skip : `OLL ${id}`;
  if (set === "vls")
    return id === "none"
      ? words.train.noEdges
      : id.toUpperCase().replace("-", " ");
  return groupName(
    set,
    { pi: "Pi" }[id] ?? id.toUpperCase(),
    words.language === "ru",
  );
}

/** The same group where its set is not beside it: `ZBLL T`, `VLS no edges`, `OLLCP 27`. */
export function groupNameOf(set: TrainSet, id: string, words: Text): string {
  const title = groupTitleOf(set, id, words).replace(/^OLL /, "");
  return `${setNameOf(set, words)} ${id === "none" ? title.toLowerCase() : title}`;
}

/** A case by its set's names, with the words of theirs that are the interface's. */
export const caseNameOf = (
  labels: ReadonlyMap<string, string> | null,
  c: { id: string; label: string },
  words: Text,
): string =>
  (labels?.get(c.id) ?? c.label)
    .replace(/^none(?= )/, words.train.noEdges)
    .replace(/^OLL skip-(?=\d+$)/, `${words.train.skip} `);

export type WallGroup = {
  id: string;
  name: string | null;
  cases: readonly TrainerCaseData[];
};
/**
 * The first cases of the last layer in the order they are learnt: the two that make the
 * cross, then the ones met most often; of PLL the swap of two corners before all.
 */
const FIRST_ORDER = {
  oll: [45, 44, 27, 26, 23, 24, 25, 22, 21, 2].map((n) => `OLL ${n}`),
  pll: ["T", "Ua", "Ub", "Y", "Z", "H"],
};
/** The cases OLL or PLL begins with, in the order they are learnt. */
export function firstCases(
  set: "oll" | "pll",
  cases: readonly TrainerCaseData[],
): TrainerCaseData[] {
  const order = FIRST_ORDER[set];
  const place = (c: TrainerCaseData) => {
    const at = order.indexOf(c.label);
    return at < 0 ? order.length : at;
  };
  return cases
    .filter((c) => c.subsets.includes("2-look"))
    .sort((a, b) => place(a) - place(b));
}
/**
 * Whether OLL or PLL opens on the few cases that are enough to begin with. They are for a
 * person who has none of the others yet: one case known past them, or solves nobody makes
 * with so few algorithms, and the set is simply its groups. The first of them learnt does
 * not take the rest of them away; the last one does.
 */
export function startsHere(
  set: TrainSet,
  cases: readonly TrainerCaseData[],
  know: (id: string) => Know,
  swift: boolean,
): boolean {
  if ((set !== "oll" && set !== "pll") || swift) return false;
  const first = new Set(firstCases(set, cases).map((c) => c.id));
  const known = (c: TrainerCaseData) => know(c.id) === "known";
  return (
    cases.some((c) => first.has(c.id) && !known(c)) &&
    !cases.some((c) => !first.has(c.id) && known(c))
  );
}
/** The cases of a set by its groups; on the short path OLL and PLL open on their 2-look. */
export function wallGroups(
  set: TrainSet,
  cases: readonly TrainerCaseData[],
  ru: boolean,
  t: Pick<LearnWords, "startHere">,
  starter: boolean,
): WallGroup[] {
  const groups = catalogueGroups(set, cases, ru);
  if (!starter || (set !== "oll" && set !== "pll")) return groups;
  const first = firstCases(set, cases);
  return [
    { id: "2-look", name: t.startHere[set], cases: first },
    ...groups
      .map((group) => ({
        ...group,
        cases: group.cases.filter((c) => !c.subsets.includes("2-look")),
      }))
      .filter((group) => group.cases.length > 0),
  ];
}
export const isSlotSet = isF2l;
