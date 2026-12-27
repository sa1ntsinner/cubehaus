import type { AppView } from "../app-state";
import { loadPlainSet } from "../screens/grouped-sets";
import { FAMILIES } from "../train-state";
import { LOG } from "../trainers/log";
import { failed, type Know } from "./know";
import { handNow, readOpened } from "./part-place";
import {
  CROSS_SET,
  CROSS_STEPS,
  type CrossStep,
  type Hand,
  IDEA_WEIGHT,
  IDEAS,
  ideaKnow,
  ideaMet,
  type PartId,
  type Standing,
  shareOf,
  slotsOf,
  stepKnow,
  stepMoves,
} from "./parts";
import { type App, readCross, readSets, type SetKnow, setHolds } from "./read";

const RANK: Record<Know, number> = { new: 0, learning: 1, known: 2 };

const F2L = FAMILIES.f2l.members;

/** What is known of the cross's steps, in their order, and whether any was begun. */
async function readOwnSteps(app: App, view: AppView) {
  const { own, tries, fluent } = await readCross(app, view);
  return {
    steps: new Map<CrossStep, Know>(
      CROSS_STEPS.map((step) => [
        step,
        stepKnow(tries.get(step) ?? [], own.said.get(step), fluent),
      ]),
    ),
    touched: CROSS_STEPS.some(
      (step) => tries.get(step)?.length || own.said.get(step),
    ),
  };
}
export const readSteps = async (
  app: App,
  view: AppView,
): Promise<ReadonlyMap<CrossStep, Know>> =>
  (await readOwnSteps(app, view)).steps;

/** A pair goes in under a made cross: whoever has put one in makes a cross. */
const pairsMade = (sets: ReadonlyMap<string, SetKnow>) =>
  F2L.some((set) => sets.get(set)?.tries.some((each) => !failed(each)));

/** The part last tried or marked. */
function readTried(
  sets: ReadonlyMap<string, SetKnow>,
  isFirst: (id: string) => boolean,
): (Hand & { at: number }) | null {
  let last: { at: number; set: string; id: string } | null = null;
  for (const [set, { tries, said }] of sets) {
    const tried = tries.at(-1);
    if (tried && (!last || tried.at > last.at))
      last = { at: tried.at, set, id: tried.caseId };
    // Taking a word back to New is no step into the part.
    for (const [id, word] of said)
      if (word.as !== "new" && (!last || word.at > last.at))
        last = { at: word.at, set, id };
  }
  if (!last) return null;
  const { set, id, at } = last;
  const part =
    set === "oll" || set === "pll"
      ? set
      : set.startsWith("f2l")
        ? "f2l"
        : "cross";
  return { part, first: isFirst(id), at };
}

export type Standings = Standing & {
  /** When something of the path was tried, marked or begun last; null for never. */
  at: number | null;
  /** How far each part is coloured in. */
  share: Record<PartId, number>;
  /** Whether anything of a part has been begun. */
  begun: Record<PartId, boolean>;
};

/** How far the person is on the path, from everything that is kept. */
export async function readStanding(
  app: App,
  view: AppView,
): Promise<Standings> {
  const [sets, cross, oll, pll] = await Promise.all([
    readSets(app, view, [...F2L, "oll", "pll"]),
    readSets(app, view, [CROSS_SET, LOG.cross]),
    loadPlainSet("oll"),
    loadPlainSet("pll"),
  ]);
  const { steps, touched } = await readOwnSteps(app, view);
  const f2l = sets.get("f2l")?.know;
  const ideas = IDEAS.map((idea) => (f2l ? ideaKnow(idea, f2l) : "new"));
  // A number known in any slot counts: the slots are four places for one case.
  const pairs = Array.from({ length: 41 }, (_, i) =>
    slotsOf(i + 1)
      .map((id) => {
        const set = F2L.find((member) => setHolds(member, id));
        return (set && sets.get(set)?.know.of(id)) || "new";
      })
      .reduce<Know>(
        (best, know) => (RANK[know] > RANK[best] ? know : best),
        "new",
      ),
  );
  const firsts = new Set(
    [...oll, ...pll]
      .filter((c) => c.subsets.includes("2-look"))
      .map((c) => c.id),
  );
  const of = (set: "oll" | "pll", cases: typeof oll) => {
    const know = sets.get(set)?.know;
    const all = cases.map((c) => know?.of(c.id) ?? "new");
    return {
      all,
      first: all.filter((_, i) => firsts.has(cases[i]?.id ?? "")),
    };
  };
  const seeing = CROSS_STEPS.filter((step) => stepMoves(step) !== null).map(
    (step) => steps.get(step) ?? "new",
  );
  const [ollAt, pllAt] = [of("oll", oll), of("pll", pll)];
  const plain = (knows: readonly Know[]) => knows.map((know) => ({ know }));
  const begun = (knows: readonly Know[]) =>
    knows.some((know) => know !== "new");
  const tried = readTried(new Map([...sets, ...cross]), (id) => firsts.has(id));
  const now = handNow(tried, readOpened());
  // Opened and not tried yet: its first cases, while they are not all known.
  const firstOf = (part: PartId) =>
    (part === "oll" ? ollAt : pllAt).first.some((know) => know !== "known");
  return {
    cross: seeing,
    made: !touched && pairsMade(sets),
    ideas,
    met: f2l !== undefined && IDEAS.every((idea) => ideaMet(idea, f2l)),
    pairs,
    oll: ollAt,
    pll: pllAt,
    at: now?.at ?? null,
    hand: now && {
      part: now.part,
      first: "first" in now ? now.first : firstOf(now.part),
    },
    share: {
      cross: shareOf(plain(seeing)),
      f2l: shareOf([
        ...ideas.map((know) => ({ know, weight: IDEA_WEIGHT })),
        ...plain(pairs),
      ]),
      oll: shareOf(plain(ollAt.all)),
      pll: shareOf(plain(pllAt.all)),
    },
    begun: {
      cross: begun(seeing),
      f2l: begun([...ideas, ...pairs]),
      oll: begun(ollAt.all),
      pll: begun(pllAt.all),
    },
  };
}
