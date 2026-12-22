import type {
  ActualCross,
  Candidate,
  CrossContext,
  CrossReport,
  InspectionCheck,
  PlannedCross,
  SplitReport,
} from "@cubehaus/coach";
import type { SplitPart } from "@cubehaus/core";
import { callCoach } from "../advice/advice-client";

export type { Candidate, CrossReport, GuidedState } from "@cubehaus/coach";
/**
 * The coach's engine as the screens call it. Every function answers from a worker; what a
 * screen needs and the engine does not say yet is worked out here, and nowhere else.
 */
export { callCoach };

/** `ways` stand on the first screen; `more` are the rest, found by typing their moves. */
export type Group = { id: string; ways: Candidate[]; more: Candidate[] };

/** The proposals as `which one, then how`: a colour, a pair or a set, and its ways. */
export function groupsOf(options: readonly Candidate[]): Group[] {
  const groups = new Map<string, Group>();
  for (const option of options) {
    const id =
      option.step === "cross" || option.step === "xcross"
        ? option.colour
        : option.step === "pair"
          ? (option.slot ?? "")
          : option.step;
    const group = groups.get(id) ?? { id, ways: [], more: [] };
    // Two spellings that come out as the same moves here are one way, and a cross that
    // has a pair in it is the X-cross.
    const same = group.ways.findIndex((way) => way.moves === option.moves);
    if (same >= 0) {
      if (option.step === "xcross") group.ways[same] = option;
    } else if (!option.more) group.ways.push(option);
    else if (!group.more.some((way) => way.moves === option.moves))
      group.more.push(option);
    groups.set(id, group);
  }
  return [...groups.values()];
}

/**
 * The starts with the X-cross the coach measures them by in sight, whichever slot it is
 * for. X-crosses stand right after the first cross.
 */
export function withBestX(
  groups: readonly Group[],
  best: CrossReport["xcross"] | undefined,
): Group[] {
  return groups.map(({ id, ways, more }) => {
    const named = (way: Candidate) =>
      best?.colour === id && way.moves === best.moves;
    const [first, ...rest] = [...ways, ...more.filter(named)];
    return {
      id,
      ways: [
        ...(first ? [first] : []),
        ...rest.filter((way) => way.step === "xcross"),
        ...rest.filter((way) => way.step !== "xcross"),
      ],
      more: more.filter((way) => !named(way)),
    };
  });
}

/**
 * What the coach can say of a solve nobody wrote the moves of. A screen gives what it
 * knows and gets a report for each part of it, null where there was nothing to go by:
 *
 * - `cross`: the colour and the count of its turns (`{ colour, moveCount }`), or its moves;
 * - `plan`: what was planned in inspection, a colour or a colour with moves. It is held
 *   against `cross`, so it needs that too;
 * - `splits` with `times`, the person's results in ms, oldest first: fewer than fifty
 *   make no level to compare with.
 */
export async function withoutMoves({
  context,
  cross,
  plan,
  splits,
  times = [],
}: {
  context: CrossContext;
  cross?: ActualCross;
  plan?: PlannedCross;
  splits?: readonly SplitPart[];
  times?: readonly number[];
}): Promise<{
  cross: CrossReport | null;
  inspection: InspectionCheck | null;
  level: SplitReport | null;
}> {
  const { style } = context;
  const hands = style && style !== "fast" ? "one" : "two";
  const [report, inspection, level] = await Promise.all([
    cross ? callCoach("coachCross", context, cross) : null,
    cross && plan ? callCoach("checkInspection", context, plan, cross) : null,
    splits?.length ? callCoach("compareSplits", splits, times, hands) : null,
  ]);
  return { cross: report, inspection, level };
}

/** The starts a colour is priced by: its first cross, and every X-cross on it. */
export const weighedWays = (ways: readonly Candidate[]) =>
  ways.filter((way, n) => n === 0 || way.step === "xcross");

/** The pair most likely made: the quickest to make from here. The rest keep the engine's order. */
export function likeliest(groups: readonly Group[]) {
  if (groups[0]?.ways[0]?.step !== "pair") return 0;
  const cost = ({ ways }: Group) => ways[0]?.seconds ?? Infinity;
  return groups.reduce(
    (best, group, n) => (cost(group) < cost(groups[best] as Group) ? n : best),
    0,
  );
}

/** A start through its first pair, in the model's seconds: what one colour is told from
 * another by. An X-cross has its pair in already. */
export function throughPair({ actual }: CrossReport) {
  if (actual.seconds === null) return null;
  return (
    actual.seconds +
    (actual.slots.length > 0 ? 0 : (actual.first?.seconds ?? 0))
  );
}
