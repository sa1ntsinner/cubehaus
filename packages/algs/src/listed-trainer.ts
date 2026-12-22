import { type BuiltAlg, type BuiltSet, buildSet } from "./build";
import scrambles from "./candidates/cmll-scrambles.json";
import searched from "./candidates/cmll-search.json";
import type { Entry, Variant } from "./catalog";
import { type BuiltCmll, buildCmll } from "./cmll";
import { drags } from "./list-order";
import { appendLists, familyOf } from "./listings";
import { trainerAliases } from "./merge-variants";
import { metricsOf } from "./metrics";
import { isListed, publicMoves } from "./rank";
import type { LastLayerSet } from "./types";
import { measure } from "./variant";
import { kpuzzle } from "./verify";
import { layerFault } from "./written";

type ListedSet = LastLayerSet | "cmll";
export const hasTrainerLists = (set: string): set is ListedSet =>
  ["pll", "oll", "coll", "cmll"].includes(set);

function choice(v: Variant): BuiltAlg {
  return {
    moves: v.moves,
    auf: v.auf,
    metrics: metricsOf(v.moves),
    ...trainerAliases(v),
    ...(layerFault(v.moves) ? { odd: true as const } : {}),
  };
}

// Rebuild the old selection first. Its pictures, recognition notes, drills
// and saved executions are inputs, independent of the current list order.
export async function buildListed(set: LastLayerSet) {
  return rankTrainer(set, await buildSet(set));
}

export async function buildListedCmll() {
  return rankTrainer("cmll", buildCmll(await kpuzzle(), searched, scrambles));
}

async function rankTrainer<T extends BuiltSet | BuiltCmll>(
  set: ListedSet,
  old: T,
) {
  const rows = new Map<string, Entry>();
  for (const c of old.cases) {
    const key = c.id.slice(set.length + 1);
    const row: Entry = {
      id: c.id,
      key,
      label: c.label,
      state: c.state,
      tags: [...new Set([c.group, ...c.subsets])],
      recognise: c.recognise,
      preferred: c.algs[0]?.moves ?? "",
      families: [],
    };
    rows.set(key, row);
    for (const a of [...c.algs, ...(c.retiredAlgs ?? [])]) {
      const v = measure(set, a.moves, a.auf, "catalogue", !c.algs.includes(a));
      // Historic public selections overlap the reference. Their original
      // chapter is unknown, so credit them to that same publisher only.
      if (
        set === "cmll" ? publicMoves(c.id).includes(a.moves) : isListed(a.moves)
      )
        v.listed = true;
      familyOf(row, a.moves).variants.push(v);
    }
  }
  const outused = await appendLists(set, rows);
  const history: Record<string, string> = {};
  for (const c of old.cases) {
    const row = rows.get(c.id.slice(set.length + 1));
    const previous = c.algs[0];
    if (!row || !previous) throw Error(c.id);
    // The star the lists chose, until the count of solvers (solves.ts) took it down.
    const before = outused[c.id] ?? row.preferred;
    if (previous.moves !== before) history[c.id] = previous.moves;
    const star = row.families
      .flatMap((f) => f.variants)
      .find((v) => v.moves === row.preferred);
    if (!star) throw Error(c.id);
    const heads: BuiltAlg[] = [],
      other: BuiltAlg[] = [],
      saved: BuiltAlg[] = [];
    for (const f of row.families)
      for (const [i, v] of f.variants.entries()) {
        if (v.retired || drags(v, star)) saved.push(choice(v));
        else (i === 0 ? heads : other).push(choice(v));
      }
    const options = [...heads, ...other];
    const lead = options.findIndex((a) => a.moves === row.preferred);
    if (lead < 0) throw Error(c.id);
    c.algs = [...options.splice(lead, 1), ...options];
    if (saved.length) c.retiredAlgs = saved;
    else delete c.retiredAlgs;
  }
  return { rows, history, outused, built: old };
}
