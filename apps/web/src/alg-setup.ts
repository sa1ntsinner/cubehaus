import {
  setupOf,
  startOf,
  type TrainerCaseData,
  yFoldOf,
} from "@cubehaus/algs/trainer";

type Alg = TrainerCaseData["algs"][number];

/**
 * The moves that bring a solved cube to a case as its picture shows it at the angle an
 * algorithm starts from. They come with the algorithm data, checked there for each one.
 * A person's own algorithm has none: the case at the same angle is the same position, so
 * it takes those of one that starts there too.
 */
export function caseSetup(
  set: string,
  c: Pick<TrainerCaseData, "algs">,
  alg: Alg,
  own: (alg: Alg) => boolean,
): string {
  const at = (one: Alg) => {
    const { turns, rotation } = startOf(one, yFoldOf(set));
    return `${turns}/${rotation}`;
  };
  const beside = own(alg)
    ? c.algs.find((one) => !own(one) && at(one) === at(alg))
    : undefined;
  return setupOf(set as Parameters<typeof setupOf>[0], beside ?? alg);
}
