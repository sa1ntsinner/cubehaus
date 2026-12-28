import { mainAt } from "@cubehaus/algs/replaced";
import { type AlgChoices, choiceKey, LOG, SINCE } from "./train-state";

// In a file of its own: the main algorithms of every earlier version come with it, and the
// timer, which reads names and groups from train-state.ts as the page opens, needs none.

/**
 * The choices to show with: the person's own, and for each case whose main algorithm was
 * replaced, drilled before the change went live and with no choice of theirs, the main
 * algorithm of that time (the earliest attempt's), which is what they learnt. It is still among the case's algorithms,
 * so the new one leads the others. Read from the attempts alone, so the same data always
 * gives the same answer.
 */
export function learntChoices(
  choices: AlgChoices,
  set: string,
  attempts: readonly { caseId: string; at: number }[],
): AlgChoices {
  // Each case's first attempt: the algorithm it was learnt with was the main one then.
  const first = new Map<string, number>();
  for (const { caseId, at } of attempts)
    if (caseId.startsWith(`${set}-`) && at < (first.get(caseId) ?? Infinity))
      first.set(caseId, at);
  let next: Record<string, string> | null = null;
  for (const [caseId, at] of first) {
    const key = choiceKey(set, caseId);
    const old = mainAt(caseId, at);
    if (!old || key in choices) continue;
    next ??= { ...choices };
    next[key] = old;
    // Gone back to it from another: no choice was the one they learnt.
    for (const kept of [LOG + key, SINCE + key])
      if (choices[kept])
        next[kept] = choices[kept].replace(/^(\d+) $/gm, `$1 ${old}`);
  }
  return next ?? choices;
}
