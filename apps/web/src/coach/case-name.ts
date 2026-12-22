import { useEffect, useState } from "react";
import { caseLabels, type TrainSet } from "../train-state";

/** A case's name as its set's list shows it (`OLL 27`, `Ga`), once that list is read. */
export function useCaseName(set: string | null, caseId: string | null) {
  const [read, setRead] = useState<{
    set: string;
    names: ReadonlyMap<string, string>;
  } | null>(null);
  useEffect(() => {
    if (!set || !caseId) return;
    let live = true;
    void import("@cubehaus/algs/trainer")
      .then(({ loadTrainerSet }) =>
        loadTrainerSet(set as Parameters<typeof loadTrainerSet>[0]),
      )
      .then(
        (cases) =>
          live && setRead({ set, names: caseLabels(set as TrainSet, cases) }),
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [set, caseId]);
  return caseId && read?.set === set ? (read.names.get(caseId) ?? null) : null;
}
