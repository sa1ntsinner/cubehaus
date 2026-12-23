import { expect, test } from "vitest";
import curated from "./candidates/curated.json";
import alternatives from "./candidates/public-alternatives.json";
import { trainerSet } from "./index";
import { trainerSetIds } from "./load-set";
import { loadOllcp } from "./ollcp-set";
import { PICKED_LEADS } from "./rank";
import { MAIN_BEFORE_LIST_ORDER, MAIN_BEFORE_SOLVES } from "./replaced";

// Compare moves, not rendered notation: the diagram can absorb the starting turn.
// These are the project's dated lists, not a claim about a changing live ranking.
test("the previous two-handed defaults still resolve to the original first listing", () => {
  for (const set of ["pll", "oll", "coll"] as const) {
    const list: Record<string, string[]> = curated[set];
    const cases = trainerSet(set);
    expect(cases.length).toBe(Object.keys(list).length);
    for (const c of cases)
      expect(
        MAIN_BEFORE_LIST_ORDER[c.id] ??
          MAIN_BEFORE_SOLVES[c.id] ??
          c.algs[0]?.moves,
        c.id,
      ).toBe(list[c.label]?.[0]);
  }
});
test("all indexed public alternatives still have their case and preferred execution", async () => {
  const cases = [...trainerSetIds.flatMap(trainerSet), ...(await loadOllcp())];
  const byId = new Map(cases.map((c) => [c.id, c]));
  for (const [id, moves] of Object.entries(alternatives)) {
    const c = byId.get(id);
    if (id.startsWith("f2l-")) {
      expect(
        [...(c?.algs ?? []), ...(c?.retiredAlgs ?? [])].flatMap((a) => [
          a.moves,
          ...(a.aliases ?? []),
        ]),
        id,
      ).toContain(moves[0]);
      continue;
    }
    const lead = c?.algs[0];
    const listed = PICKED_LEADS[id] ?? moves[0];
    // A 2×2's closing turn of the top is left out of the row, which keeps it as an alias.
    if (listed && lead?.aliases?.includes(listed) && id.startsWith("two-"))
      expect(listed.replace(/ U['2]?$/, ""), id).toBe(lead.moves);
    else expect(MAIN_BEFORE_LIST_ORDER[id] ?? lead?.moves, id).toBe(listed);
    if (PICKED_LEADS[id])
      expect(
        c?.algs.some((a) => a.moves === moves[0]),
        id,
      ).toBe(true);
  }
});
