import type { Entry, Family } from "./catalog";
import { turnsId } from "./family";
import { MAIN_BEFORE_SOLVES } from "./replaced";
import { usesOf } from "./solves";
import { counter, MIN_SOLVERS, TIMES_STAR } from "./used";

/** For checks of the order the lists give: which families the count of solvers placed. */
export async function placedByUse(c: Entry) {
  const live = c.families.filter((f) => f.variants.some((v) => !v.retired));
  // used.test.ts replays the counts. Here a frame that is off matches no family.
  const used = counter(
    await usesOf(
      c.id,
      "two",
      live.flatMap((f) => f.variants.map((v) => v.moves)),
      () => true,
    ),
  );
  const first = (f: Family) => f.variants[0]?.moves ?? "";
  const solvers = (f: Family) => used.least(first(f));
  const lead = live.find((f) =>
    f.variants.some((v) => v.moves === c.preferred),
  ) as Family;
  const earned = live.filter(
    (f) =>
      f !== lead &&
      solvers(f) >= MIN_SOLVERS &&
      solvers(f) >= TIMES_STAR * used.most(c.preferred),
  );
  const was = MAIN_BEFORE_SOLVES[c.id];
  const replaced = !!was || (c.tags.includes("open") && solvers(lead) >= 5);
  const placed = new Set(earned);
  if (replaced) {
    placed.add(lead);
    // The old star follows the new one and what earned a second place.
    const next = live.find((f) => !placed.has(f));
    if (next) placed.add(next);
  }
  // Under the star the same turns count once.
  const credited = new Set(
    [c.preferred, ...[...placed].map(first)].map(turnsId),
  );
  const counts = new Map<Family, number>();
  for (const f of live) {
    const id = turnsId(first(f));
    if (!placed.has(f)) counts.set(f, credited.has(id) ? 0 : solvers(f));
    credited.add(id);
  }
  return { placed, solvers, count: (f: Family) => counts.get(f) ?? 0 };
}
