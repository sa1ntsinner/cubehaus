import type { SetId } from "@cubehaus/algs/trainer";
import type { AppView } from "../app-state";
import { type MenuId, visibleMenus } from "../menu-visibility";
import {
  isGrouped,
  loadGroupedSet,
  loadPlainSet,
} from "../screens/grouped-sets";
import type { Text } from "../text";
import { familyOf, type TrainSet } from "../train-state";
import { LOG } from "../trainers/log";
import { RESTS_AT, rightToday } from "./know";
import { noteListed } from "./lists-ahead";
import { partOf } from "./part-place";
import { isExpert, nextStep, type PartId } from "./parts";
import { type App, isFluent, readSets, type SetKnow } from "./read";
import { runRoute } from "./routes";
import { groupNameOf, ROUTE_SETS, titleOf } from "./sets";
import { readStanding, type Standings } from "./standing";
import type { LearnWords } from "./words";

/** What the one filled button of Practice does, and what it is called by. */
export type GoOn =
  | { kind: "learn" | "goOn" | "practise"; part: PartId }
  | { kind: "goOn"; set: TrainSet; group: string | null };

/** The set tried last, or the one a case was last told to be learnt in. */
export type LastSet = { set: TrainSet; id: string; at: number };

/** The set in hand of all there are; one that is hidden is nobody's. */
export function lastSet(
  read: ReadonlyMap<string, Pick<SetKnow, "tries" | "said">>,
  hidden: readonly MenuId[],
): LastSet | null {
  let last: LastSet | null = null;
  const later = (set: TrainSet, id: string, at: number) => {
    if (!last || at > last.at) last = { set, id, at };
  };
  for (const set of ROUTE_SETS) {
    if (visibleMenus([familyOf(set)], hidden).length === 0) continue;
    // Naming a case and doing PLL in the head are PLL as well.
    const logs =
      set === "pll"
        ? [set, LOG.pll, LOG.pllPredict]
        : set === "oll"
          ? [set, LOG.oll]
          : [set];
    for (const log of logs) {
      const mine = read.get(log);
      const tried = mine?.tries.at(-1);
      if (tried) later(set, tried.caseId, tried.at);
    }
    for (const [id, { as, at }] of read.get(set)?.said ?? [])
      if (as === "learning") later(set, id, at);
  }
  return last;
}

/**
 * The step on (DESIGN.md section 14c, *The first screen*): the set tried last, whichever
 * it is. Whoever learns the solve is led along its path, and leaves it for another set
 * until that one is known; whoever solves already is never told to learn a part of it.
 */
export function goOnWith({
  standing,
  expert,
  last,
  group = null,
  through = false,
  rested = false,
  hidden,
}: {
  standing: Standings;
  expert: boolean;
  last: LastSet | null;
  /** The group of `last`, where its set comes in groups. */
  group?: string | null;
  /** All of `last` is known. */
  through?: boolean;
  /** Everything in `last` went right as often as a day asks: today it has nothing left. */
  rested?: boolean;
  hidden: readonly MenuId[];
}): GoOn {
  const part = last && partOf(last.set);
  if (last && !rested) {
    // A slot of F2L is a set of its own: its cases go on, not those of the first slot.
    const own = part !== last.set && (expert || part === null);
    if (own && (expert || (!through && last.at > (standing.at ?? 0))))
      return { kind: "goOn", set: last.set, group };
    if (expert && part) return { kind: "goOn", part };
  }
  const step = expert ? null : nextStep(standing);
  if (step)
    return {
      kind: standing.begun[step.part] ? "goOn" : "learn",
      part: step.part,
    };
  const first = (["pll", "oll", "f2l"] as const).find(
    (each) => !hidden.includes(each) && !(rested && each === part),
  );
  return { kind: "practise", part: first ?? "cross" };
}

export const goOnRoute = (to: GoOn): string =>
  "part" in to ? `#/train/${to.part}/drill` : runRoute(to.set, to.group);

export function goOnWord(to: GoOn, t: LearnWords, words: Text): string {
  if (!("part" in to))
    return t.goOnSet(
      to.group === null
        ? titleOf(to.set, words)
        : groupNameOf(to.set, to.group, words),
    );
  return to.kind === "practise"
    ? t.practiseSet(t.part[to.part])
    : t[to.kind][to.part];
}

export type Going = { standing: Standings; expert: boolean; go: GoOn };
export async function readGoing(app: App, view: AppView): Promise<Going> {
  const { hiddenMenus: hidden } = view.settings;
  const [standing, read, fluent] = await Promise.all([
    readStanding(app, view),
    readSets(app, view, [...ROUTE_SETS, LOG.pll, LOG.oll, LOG.pllPredict]),
    isFluent(app.store()),
  ]);
  /** Past the beginner's path, by what is known or by the solves themselves. */
  const expert = fluent || isExpert(standing);
  const last = lastSet(read, hidden);
  let group: string | null = null;
  let through = false;
  let rested = false;
  if (last) {
    const { set, id } = last;
    if (!isGrouped(set) && set !== "sb") noteListed(set as SetId);
    const index = isGrouped(set) ? await loadGroupedSet(set) : null;
    group = index?.groupOf.get(id) ?? null;
    const cases = index
      ? (index.groups.find((each) => each.id === group)?.cases ?? [])
      : await loadPlainSet(set);
    const know = read.get(set)?.know;
    through = cases.every((c) => know?.of(c.id) === "known");
    const today = rightToday(read.get(set)?.tries ?? [], Date.now());
    rested = cases.every((c) => (today.get(c.id) ?? 0) >= RESTS_AT);
  }
  return {
    standing,
    expert,
    go: goOnWith({ standing, expert, last, group, through, rested, hidden }),
  };
}
