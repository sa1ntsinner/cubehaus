import { trainerSet } from "@cubehaus/algs";
import { groupOf, PLL_GROUP_IDS } from "@cubehaus/algs/pll-tree";
import { randomSetup } from "@cubehaus/algs/random-setup";
import { viewOf } from "@cubehaus/algs/recognition";
import {
  angleFromScramble,
  lookOf,
  startOf,
  turnScramble,
  turnTop,
  yFoldOf,
} from "@cubehaus/algs/trainer";
import { LL_SETUPS } from "@cubehaus/scramble/ll-setups";
import type { TrainerAttempt } from "@cubehaus/storage";
import { describe, expect, it } from "vitest";
import { caseSetup } from "./alg-setup";
import {
  aimAngle,
  attemptLook,
  drillMemory,
  nextDrillCase,
  turnTo,
} from "./drill-angles";
import { thenTurn } from "./learn/case-moves";
import { groupAngles } from "./trainers/look-memory";
import { seeded } from "./trainers/plan-work";

const pll = trainerSet("pll");
const byId = new Map(pll.map((c) => [c.id, c]));
const TURNS = ["", "U", "U2", "U'"];

const row = (
  fields: Partial<TrainerAttempt> & Pick<TrainerAttempt, "caseId" | "at">,
): TrainerAttempt => ({
  id: `${fields.caseId}-${fields.at}`,
  setId: "pll",
  mode: "scramble",
  auf: 0,
  scramble: null,
  recogMs: null,
  execMs: 1500,
  missed: false,
  grade: "good",
  ...fields,
});

describe("the drill on the real cube", () => {
  it("meets every PLL from every angle, knows each attempt's angle, and spreads them evenly", () => {
    const rng = seeded(5);
    const attempts: TrainerAttempt[] = [];
    let at = 1_000_000;
    let last: string | null = null;
    for (let n = 0; n < 500; n++) {
      const memory = drillMemory(attempts, byId, "pll");
      const id = nextDrillCase({
        ids: pll.map((c) => c.id),
        memory,
        last,
        now: at,
        rng,
      });
      const c = byId.get(id ?? "");
      if (!c) throw new Error("nothing drawn");
      const aim = aimAngle({ c, kind: "pll", memory, attempts, now: at, rng });
      // As the drill writes it: a setup between random U turns, held with any side in front.
      const setups = LL_SETUPS[c.id] ?? [];
      const setup = setups[Math.floor(rng() * setups.length)] as string;
      const written = turnScramble(
        [TURNS[Math.floor(rng() * 4)], setup, TURNS[Math.floor(rng() * 4)]]
          .filter(Boolean)
          .join(" "),
        Math.floor(rng() * 4),
      );
      const from = angleFromScramble(c, written, "pll") as number;
      const scramble = turnTop(written, aim - from);
      const met = angleFromScramble(c, scramble, "pll");
      expect(met).toBe(lookOf(c, aim, "pll"));
      attempts.push(
        row({ caseId: c.id, at, scramble, auf: met ?? 0, execMs: 1500 }),
      );
      last = c.id;
      at += 6000;
    }
    const looks = new Map<string, number>();
    for (const attempt of attempts) {
      const c = byId.get(attempt.caseId);
      if (!c) continue;
      const look = attemptLook(attempt, c, "pll");
      expect(look).not.toBeNull();
      const key = `${c.id}@${look}`;
      looks.set(key, (looks.get(key) ?? 0) + 1);
    }
    // 71 different looks: H and the N perms one each, Z and E two, the rest four.
    expect(looks.size).toBe(71);
    // No look of a case is left far behind the others.
    for (const c of pll) {
      const counts = [...looks]
        .filter(([key]) => key.startsWith(`${c.id}@`))
        .map(([, n]) => n);
      expect(
        Math.max(...counts) - Math.min(...counts),
        c.label,
      ).toBeLessThanOrEqual(4);
    }
  });

  it("brings every PLL, OLL and COLL up at the angle chosen, whichever side is in front", async () => {
    const rng = seeded(7);
    const off: string[] = [];
    for (const set of ["pll", "oll", "coll"] as const)
      for (const [i, c] of trainerSet(set).entries()) {
        const alg = c.algs[0];
        if (!alg) continue;
        const made = caseSetup(set, c, alg, () => false);
        const { turns } = startOf(alg, yFoldOf(set));
        for (const colour of [0, 1, 2, 3]) {
          const at = (i + 2 * colour) % 4;
          const moves = thenTurn(made, turnTo(at, turns, colour));
          const scramble = turnScramble(
            await randomSetup({ set, moves }, rng),
            colour,
          );
          const met = angleFromScramble(c, scramble, set);
          if (met !== lookOf(c, at, set))
            off.push(`${c.label}, colour ${colour}: ${met} for ${at}`);
        }
      }
    expect(off).toEqual([]);
  }, 60_000);

  it("reads the angle of a row kept before angles were chosen from its scramble", () => {
    const t = pll.find((c) => c.label === "T");
    if (!t) throw new Error("no T");
    const setup = LL_SETUPS[t.id]?.[0] as string;
    // Its `auf` was drawn at random then and says nothing; the scramble decides.
    const old = row({ caseId: t.id, at: 1, scramble: `${setup} U`, auf: 3 });
    expect(attemptLook(old, t, "pll")).toBe(
      angleFromScramble(t, `${setup} U`, "pll"),
    );
    // A picture row's angle is its `auf`.
    expect(
      attemptLook(
        row({ caseId: t.id, at: 2, mode: "picture", auf: 2 }),
        t,
        "pll",
      ),
    ).toBe(lookOf(t, 2, "pll"));
    // No scramble, no angle.
    expect(attemptLook(row({ caseId: t.id, at: 3 }), t, "pll")).toBeNull();
  });
});

describe("a PLL group on the real cube", () => {
  it("splits every case at every angle among the groups, once each", () => {
    const seen = new Map<string, string>();
    for (const group of PLL_GROUP_IDS)
      for (const [id, angles] of groupAngles(pll, group))
        for (const angle of angles) {
          const key = `${id}@${angle}`;
          expect(seen.get(key), key).toBeUndefined();
          seen.set(key, group);
        }
    expect(seen.size).toBe(pll.length * 4);
  });

  it("meets only the group's cases, always showing the group's two sides, and each of its looks", () => {
    for (const group of PLL_GROUP_IDS) {
      const within = groupAngles(pll, group);
      const wanted = new Set<string>();
      for (const [id, angles] of within) {
        const c = byId.get(id);
        if (!c) throw new Error(`no case ${id}`);
        for (const a of angles) wanted.add(`${id}@${lookOf(c, a, "pll")}`);
      }
      const rng = seeded(7);
      const attempts: TrainerAttempt[] = [];
      const met = new Set<string>();
      let at = 1_000_000;
      let last: string | null = null;
      for (let n = 0; n < 12 * wanted.size; n++) {
        const memory = drillMemory(attempts, byId, "pll");
        const id = nextDrillCase({
          ids: [...within.keys()],
          memory,
          last,
          now: at,
          rng,
          newEvery: 1,
        });
        const c = byId.get(id ?? "");
        if (!c) throw new Error("nothing drawn");
        expect(within.has(c.id)).toBe(true);
        const aim = aimAngle({
          c,
          kind: "pll",
          memory,
          attempts,
          now: at,
          rng,
          angles: within.get(c.id),
        });
        const setups = LL_SETUPS[c.id] ?? [];
        const setup = setups[Math.floor(rng() * setups.length)] as string;
        const written = turnScramble(
          [TURNS[Math.floor(rng() * 4)], setup, TURNS[Math.floor(rng() * 4)]]
            .filter(Boolean)
            .join(" "),
          Math.floor(rng() * 4),
        );
        const from = angleFromScramble(c, written, "pll") as number;
        const scramble = turnTop(written, aim - from);
        const angle = angleFromScramble(c, scramble, "pll") as number;
        // What the person sees on the cube: the front and right sides are the group's.
        expect(groupOf(viewOf(c, angle)), `${group} ${c.label}@${angle}`).toBe(
          group,
        );
        met.add(`${c.id}@${lookOf(c, angle, "pll")}`);
        attempts.push(row({ caseId: c.id, at, scramble, auf: angle }));
        last = c.id;
        at += 6000;
      }
      expect([...met].sort(), group).toEqual([...wanted].sort());
    }
  });
});
