import type { SetupAsk } from "@cubehaus/algs/random-setup";
import { loadTrainerSet, setupOf } from "@cubehaus/algs/trainer";
import type { CaseRequest } from "./training-client";

const random = () => {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return (value[0] as number) / 2 ** 32;
};

const U_TURNS = ["", "U", "U2", "U'"];
/**
 * A drill of a set's cases: one of them, from any side, and what its scramble is asked
 * for with. Picked on the page, which has the sets: the worker would bring its own copy.
 */
export async function drillCase({
  kind,
  caseIds,
}: CaseRequest): Promise<{ ask: SetupAsk; caseId: string }> {
  const cases = await loadTrainerSet(kind);
  const chosen = cases.filter(
    (c) => !caseIds?.length || caseIds.includes(c.id),
  );
  const c = chosen[Math.floor(random() * chosen.length)];
  const alg = c?.algs[0];
  if (!c || !alg) throw new RangeError("Choose at least one case");
  // A last slot case's pair stands where its insert wants it.
  const turn = kind.startsWith("ls-")
    ? ""
    : (U_TURNS[Math.floor(random() * 4)] as string);
  return {
    ask: {
      set: kind,
      moves: [setupOf(kind, alg), turn].filter(Boolean).join(" "),
      algs: c.algs.map((one) => one.moves),
    },
    caseId: c.id,
  };
}
