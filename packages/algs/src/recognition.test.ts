import { cubeState } from "@cubehaus/cube";
import { Alg } from "cubing/alg";
import { describe, expect, it } from "vitest";
import { trainerSet } from "./index";
import {
  type Answer,
  canonOf,
  caseWeights,
  drawCase,
  FAMILIES,
  factsOf,
  familyOf,
  identifyingFacts,
  sidesOf,
  sightings,
  twoSides,
  twoSideTable,
  viewOf,
  weakest,
} from "./recognition";

const pll = trainerSet("pll");
const oll = trainerSet("oll");
const TURNS = ["", "U", "U2", "U'"] as const;

/** What the cube model shows from the fixed angle: the top, then the front's and the right's top rows. */
function seen(alg: string): string {
  const state = cubeState(3, alg);
  return [...state.U, ...state.F.slice(0, 3), ...state.R.slice(0, 3)].join("");
}
const mask = (view: string) =>
  [...view].map((letter) => (letter === "U" ? "U" : "x")).join("");
/** The cube a case's first algorithm solves, a U turn before and after. */
const met = (moves: string, before: string, after: string) =>
  `${before} ${new Alg(moves).invert().toString()} ${after}`;

describe("the view from one angle", () => {
  it("shows, for every PLL at every turn and in every colouring, what the cube shows", () => {
    for (const c of pll) {
      const alg = c.algs[0];
      if (!alg) throw new Error(`${c.id} has no algorithm`);
      const model = new Set(
        TURNS.flatMap((before) =>
          TURNS.map((after) => seen(met(alg.moves, before, after))),
        ),
      );
      const views = new Set(
        [0, 1, 2, 3].flatMap((auf) =>
          [0, 1, 2, 3].map((colour) => viewOf(c, auf, colour)),
        ),
      );
      expect(views, c.label).toEqual(model);
      // A permutation never shows a side colour on top.
      for (const view of views) expect(view.slice(0, 9)).toBe("UUUUUUUUU");
    }
  });

  it("shows, for every OLL at every turn, where the cube's top colour is", () => {
    for (const c of oll) {
      const alg = c.algs[0];
      if (!alg) throw new Error(`${c.id} has no algorithm`);
      const model = new Set(
        TURNS.map((after) => mask(seen(met(alg.moves, "", after)))),
      );
      const views = new Set([0, 1, 2, 3].map((auf) => viewOf(c, auf, 0, true)));
      expect(views, c.label).toEqual(model);
    }
  });

  it("tells every OLL apart from one angle, as the OLL guide says", () => {
    // The guide: "no two cases look the same from any angle".
    const owner = new Map<string, string>();
    for (const c of oll)
      for (let auf = 0; auf < 4; auf++) {
        const view = viewOf(c, auf, 0, true);
        const other = owner.get(view);
        expect(other ?? c.id, view).toBe(c.id);
        owner.set(view, c.id);
      }
  });
});

describe("the two-side table of PLL", () => {
  const table = twoSideTable(pll);
  const patterns = table.flatMap((row) => row.patterns);

  it("gives every pattern exactly one case, and every case its patterns", () => {
    for (const pattern of patterns)
      expect(pattern.cases, pattern.canon).toHaveLength(1);
    expect(new Set(patterns.map((pattern) => pattern.canon)).size).toBe(
      patterns.length,
    );
    // Every way a case is met is a row of the table, under that case.
    for (const sighting of sightings(pll)) {
      const pattern = patterns.find((each) => each.canon === sighting.canon);
      expect(pattern?.cases).toEqual([sighting.caseId]);
    }
    expect(new Set(patterns.flatMap((pattern) => pattern.cases)).size).toBe(
      pll.length,
    );
  });

  it("reads a pattern the same in any colours", () => {
    for (const c of pll)
      for (let auf = 0; auf < 4; auf++) {
        const first = canonOf(viewOf(c, auf, 0));
        for (let colour = 1; colour < 4; colour++) {
          expect(canonOf(viewOf(c, auf, colour))).toBe(first);
          expect(twoSides(viewOf(c, auf, colour))).toEqual(
            twoSides(viewOf(c, auf, 0)),
          );
        }
      }
  });

  it("files each pattern under the family of its two shapes", () => {
    for (const row of table) {
      expect(FAMILIES).toContain(row.family);
      for (const pattern of row.patterns) {
        expect(familyOf(pattern.view)).toBe(row.family);
        const { front, right } = pattern.sides;
        if (row.family === "bar")
          expect(front === "bar" || right === "bar").toBe(true);
        else
          expect([front, right].sort()).toEqual(row.family.split("-").sort());
      }
    }
  });

  it("names the shapes as the stickers stand", () => {
    // Front F F F: a bar. Right R B R: lights. L F F with the corner at the end: by the corner.
    const view = (sides: string) => `UUUUUUUUU${sides}`;
    expect(twoSides(view("FFFRBR"))).toMatchObject({
      front: "bar",
      right: "lights",
    });
    expect(twoSides(view("LFFRRB"))).toMatchObject({
      front: "inner",
      right: "inner",
    });
    expect(twoSides(view("FFLBRR"))).toMatchObject({
      front: "outer",
      right: "outer",
    });
    expect(twoSides(view("FLBRFL")).colours).toBe(4);
    expect(sidesOf(view("FLBRFL"))).toBe("FLBRFL");
  });

  it("singles every pattern out with the facts it is told by", () => {
    const keys = (view: string) =>
      new Set(factsOf(view).map((fact) => JSON.stringify(fact)));
    for (const pattern of patterns) {
      const facts = identifyingFacts(pattern.view, table);
      expect(facts.length).toBeGreaterThanOrEqual(2);
      expect(facts.length).toBeLessThanOrEqual(5);
      const fitting = patterns.filter((other) => {
        const own = keys(other.view);
        return facts.every((fact) => own.has(JSON.stringify(fact)));
      });
      expect(
        fitting.map((each) => each.canon),
        pattern.canon,
      ).toEqual([pattern.canon]);
    }
  });
});

describe("the one-look views of OLL", () => {
  it("never shows two cases alike", () => {
    const owner = new Map<string, string>();
    for (const sighting of sightings(oll, true)) {
      const known = owner.get(sighting.canon);
      if (known !== undefined)
        expect(known, sighting.canon).toBe(sighting.caseId);
      owner.set(sighting.canon, sighting.caseId);
    }
    expect(new Set(owner.values()).size).toBe(oll.length);
  });
});

describe("which case comes next", () => {
  const ids = ["a", "b", "c"];
  const answer = (caseId: string, ms: number, wrong = false): Answer => ({
    caseId,
    ms,
    wrong,
  });

  it("weighs a missed or slow case above a clean one, and an unseen one between", () => {
    const answers = [
      ...Array.from({ length: 6 }, () => answer("a", 900)),
      ...Array.from({ length: 3 }, () => answer("b", 900)),
      ...Array.from({ length: 3 }, () => answer("b", 900, true)),
    ];
    const weights = caseWeights(ids, answers);
    expect(weights.get("a")).toBe(1);
    expect(weights.get("b")).toBe(2.5);
    expect(weights.get("c")).toBe(2);
    const slow = caseWeights(
      ["a", "d"],
      [
        ...Array.from({ length: 6 }, () => answer("a", 1000)),
        ...Array.from({ length: 2 }, () => answer("d", 1500)),
      ],
    );
    expect(slow.get("d")).toBeGreaterThan(slow.get("a") as number);
    expect(slow.get("d")).toBeLessThanOrEqual(3);
  });

  it("reads only the last six answers of a case", () => {
    const answers = [
      ...Array.from({ length: 4 }, () => answer("a", 900, true)),
      ...Array.from({ length: 6 }, () => answer("a", 900)),
    ];
    expect(caseWeights(["a"], answers).get("a")).toBe(1);
  });

  it("never repeats the case just shown, and draws by weight", () => {
    let seed = 5;
    const rng = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const answers = [
      ...Array.from({ length: 6 }, () => answer("a", 900)),
      ...Array.from({ length: 6 }, () => answer("b", 900, true)),
      ...Array.from({ length: 6 }, () => answer("c", 900)),
    ];
    const counts = { a: 0, b: 0, c: 0 };
    let last: string | null = null;
    for (let n = 0; n < 3000; n++) {
      const next = drawCase(ids, answers, last, rng) as "a" | "b" | "c";
      expect(next).not.toBe(last);
      counts[next]++;
      last = next;
    }
    expect(counts.b).toBeGreaterThan(counts.a);
    expect(counts.b).toBeGreaterThan(counts.c);
    expect(drawCase(["a"], answers, "a", rng)).toBe("a");
    expect(drawCase([], answers, null, rng)).toBeNull();
  });

  it("lists the weak cases heaviest first, and no clean one", () => {
    const answers = [
      ...Array.from({ length: 6 }, () => answer("a", 900)),
      ...Array.from({ length: 6 }, () => answer("b", 900, true)),
      answer("c", 900, true),
      answer("c", 900),
    ];
    const weak = weakest(ids, answers);
    expect(weak.map((figure) => figure.caseId)).toEqual(["b", "c"]);
    expect(weak[0]).toMatchObject({ seen: 6, missed: 6, ms: null });
  });

  it("reads a long recognition history once when listing weak cases", () => {
    const cases = Array.from({ length: 57 }, (_, index) => `oll-${index + 1}`);
    let reads = 0;
    const answers = Array.from({ length: 100_000 }, (_, index) => {
      const id = cases[index % cases.length] as string;
      return {
        get caseId() {
          reads++;
          return id;
        },
        ms: 900,
        wrong: index % cases.length === 2,
      };
    });
    expect(weakest(cases, answers)).toEqual([
      { caseId: "oll-3", seen: 6, missed: 6, ms: null, weight: 4 },
    ]);
    expect(reads).toBeLessThanOrEqual(answers.length);
  });
});
