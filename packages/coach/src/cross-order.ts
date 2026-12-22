import type { Plan } from "./solve-advice";

/** A planned xcross at most this many turns over the cross leads, the cross under it. */
export const XCROSS_LEADS = 1;

/**
 * Which of the plan's cross and xcross leads: the cross first (the xcross after it), the
 * xcross first with the cross as a quiet line under it, or the xcross alone where it costs
 * no turn over the cross.
 */
export function crossOrder(
  plan: Pick<Plan, "cross" | "xcross">,
): "cross" | "xcross-first" | "xcross-only" {
  const { cross, xcross } = plan;
  if (!xcross) return "cross";
  if (!cross || xcross.turns <= cross.turns) return "xcross-only";
  return xcross.turns - cross.turns <= XCROSS_LEADS ? "xcross-first" : "cross";
}
