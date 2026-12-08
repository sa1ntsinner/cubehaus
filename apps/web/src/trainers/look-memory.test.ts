import { trainerSet } from "@cubehaus/algs";
import { DAY } from "@cubehaus/algs/memory";
import { groupOf } from "@cubehaus/algs/pll-tree";
import { viewOf } from "@cubehaus/algs/recognition";
import { describe, expect, it } from "vitest";
import { lookAttempt } from "./log";
import { caseBoard, drawView, groupViews, lookTable } from "./look-memory";
import { seeded } from "./plan-work";

const pll = trainerSet("pll");
const looks = lookTable(pll, "pll");
const byLabel = (label: string) => {
  const c = pll.find((each) => each.label === label);
  if (!c) throw new Error(label);
  return c;
};

describe("naming a PLL at one look", () => {
  it("shows every case at every one of its four angles, 84 views, from a fresh start", () => {
    const rng = seeded(11);
    const attempts: ReturnType<typeof lookAttempt>[] = [];
    let now = 1_000_000;
    let shown: string | null = null;
    for (let n = 0; n < 400; n++) {
      const next = drawView({ pool: pll, looks, attempts, shown, now, rng });
      if (!next) throw new Error("nothing drawn");
      attempts.push(
        lookAttempt(
          "pll",
          { caseId: next.c.id, auf: next.angle, ms: 1200, wrong: false },
          now,
        ),
      );
      shown = `${next.c.id}@${looks.get(next.c.id)?.[next.angle]}`;
      now += 4000;
    }
    const views = new Set(attempts.map((a) => `${a.caseId}@${a.auf}`));
    expect(views.size).toBe(84);
    // Each answer keeps its case, its angle, right or wrong and the time to name it.
    for (const a of attempts) {
      expect(a.setId).toBe("tr-pll");
      expect([0, 1, 2, 3]).toContain(a.auf);
      expect(a.recogMs).toBe(1200);
      expect(a.missed).toBe(false);
    }
  });

  it("draws in a PLL group only that group's views, and all of them", () => {
    const rng = seeded(5);
    const { cases, items } = groupViews(pll, "lights-block");
    expect(cases.map((c) => c.label)).toEqual([
      "Aa",
      "Ab",
      "Ga",
      "Gc",
      "Ra",
      "Rb",
      "T",
    ]);
    expect(items.size).toBe(8);
    const attempts: ReturnType<typeof lookAttempt>[] = [];
    let now = 1_000_000;
    for (let n = 0; n < 80; n++) {
      const next = drawView({
        pool: cases,
        looks,
        attempts,
        shown: null,
        now,
        rng,
        only: items,
      });
      if (!next) throw new Error("nothing drawn");
      const item = `${next.c.id}@${looks.get(next.c.id)?.[next.angle]}`;
      expect(items.has(item), item).toBe(true);
      expect(groupOf(viewOf(next.c, next.angle, Math.floor(rng() * 4)))).toBe(
        "lights-block",
      );
      attempts.push(
        lookAttempt(
          "pll",
          { caseId: next.c.id, auf: next.angle, ms: 900, wrong: false },
          now,
        ),
      );
      now += 4000;
    }
    const met = new Set(
      attempts.map((a) => `${a.caseId}@${looks.get(a.caseId)?.[a.auf]}`),
    );
    expect(met).toEqual(items);
  });

  it("lists a case's angles once for each look: four for Ga, two for Z, one for H", () => {
    const { cases } = caseBoard({
      pool: pll,
      looks,
      attempts: [],
      kind: "pll",
      now: 0,
    });
    const of = (label: string) =>
      cases.find((each) => each.c.label === label)?.looks.map((l) => l.angles);
    expect(of("Ga")).toEqual([[0], [1], [2], [3]]);
    expect(of("Z")).toEqual([
      [0, 2],
      [1, 3],
    ]);
    expect(of("H")).toEqual([[0, 1, 2, 3]]);
    expect(cases.every((each) => each.level === "new")).toBe(true);
  });

  it("puts first the case whose angle is slow, and says which angle", () => {
    const ga = byLabel("Ga");
    const attempts = pll.flatMap((c, i) =>
      [0, 1, 2, 3].flatMap((auf) =>
        [0, 1].map((day) =>
          lookAttempt(
            "pll",
            {
              caseId: c.id,
              auf,
              // Ga from the back takes twice as long as everything else.
              ms: c === ga && auf === 2 ? 2600 : 1200,
              wrong: false,
            },
            day * DAY + (i * 4 + auf) * 5000,
          ),
        ),
      ),
    );
    const { cases, typical } = caseBoard({
      pool: pll,
      looks,
      attempts,
      kind: "pll",
      now: 2 * DAY,
    });
    expect(typical).toBe(1200);
    expect(cases[0]?.c.label).toBe("Ga");
    const back = cases[0]?.looks.find((l) => l.look === 2);
    expect(back?.slow).toBe(true);
    expect(back?.ms).toBe(2600);
    expect(cases[0]?.looks.filter((l) => l.slow)).toHaveLength(1);
  });

  it("counts a miss on its angle and keeps the case learning", () => {
    const t = byLabel("T");
    const attempts = [0, 1, 2, 3].map((auf) =>
      lookAttempt(
        "pll",
        { caseId: t.id, auf, ms: 1000, wrong: auf === 1, chose: "x" },
        auf * 1000,
      ),
    );
    const { cases } = caseBoard({
      pool: pll,
      looks,
      attempts,
      kind: "pll",
      now: 5000,
    });
    const row = cases.find((each) => each.c === t);
    expect(row?.level).toBe("learning");
    expect(row?.looks.map((l) => l.missed)).toEqual([0, 1, 0, 0]);
    expect(row?.looks[1]?.ms).toBeNull();
  });
});
