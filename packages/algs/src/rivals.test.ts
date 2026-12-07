import { describe, expect, it } from "vitest";
import { trainerSet } from "./index";
import { pictureOf } from "./pictures";
import {
  confusions,
  difference,
  MOST_OPTIONS,
  mirrorPicture,
  mirrorsOf,
  optionsFor,
  ownRivals,
  type Pick,
  rivalsOf,
  rivalTiers,
  swapShape,
} from "./rivals";

const oll = trainerSet("oll");
const pll = trainerSet("pll");
const none = confusions([]);
const ollId = (n: number) =>
  oll.find((c) => c.label === `OLL ${n}`)?.id as string;
const pllId = (name: string) => pll.find((c) => c.label === name)?.id as string;
const labels = (set: typeof oll, list: readonly string[]) =>
  list.map((id) => set.find((c) => c.id === id)?.label);
const numbers = (list: readonly string[]) =>
  labels(oll, list).map((label) => Number(label?.replace("OLL ", "")));

describe("OLL rivals", () => {
  const tiers = rivalTiers("oll", oll);

  it("puts the owner's examples together: 19 with 18 alone, 8 with 11 and then 7 and 12", () => {
    expect(numbers(tiers.get(ollId(19))?.same ?? [])).toEqual([18]);
    expect(numbers(tiers.get(ollId(18))?.same ?? [])).toEqual([19]);
    expect(numbers(optionsFor(ollId(19), tiers, none))).toEqual([19, 18]);
    expect(numbers(tiers.get(ollId(8))?.same ?? [])).toEqual([11]);
    expect(
      numbers(tiers.get(ollId(8))?.mirror ?? []).sort((a, b) => a - b),
    ).toEqual([7, 12]);
    expect(numbers(optionsFor(ollId(8), tiers, none))).toEqual([8, 11, 7, 12]);
  });

  it("groups the tops that are one shape turned", () => {
    const groups = new Set(
      oll.map((c) =>
        numbers([c.id, ...(tiers.get(c.id)?.same ?? [])])
          .sort((a, b) => a - b)
          .join(" "),
      ),
    );
    expect(groups).toContain("47 48 49 50 53 54");
    expect(groups).toContain("51 52 55 56");
    expect(groups).toContain("17");
    expect(groups).toContain("20");
    expect(groups).toContain("57");
  });

  it("reads mirrors from the stickers", () => {
    const mirrors = mirrorsOf("oll", oll);
    expect(numbers([mirrors.get(ollId(7)) as string])).toEqual([8]);
    expect(numbers([mirrors.get(ollId(39)) as string])).toEqual([40]);
    expect(mirrors.get(ollId(57))).toBe(ollId(57));
    // A mirror twice is the picture itself.
    for (const c of oll)
      expect(mirrorPicture(mirrorPicture(pictureOf(c)))).toBe(pictureOf(c));
  });

  it("gives a top seen once its nearest: OLL 17 the dot with one corner", () => {
    expect(numbers(optionsFor(ollId(17), tiers, none))).toEqual([17, 3, 4]);
    expect(numbers(optionsFor(ollId(28), tiers, none)).slice(0, 3)).toEqual([
      28, 20, 57,
    ]);
  });
});

describe("PLL rivals", () => {
  const tiers = rivalTiers("pll", pll);
  const same = (name: string) =>
    labels(pll, tiers.get(pllId(name))?.same ?? []).sort();

  it("groups the cases that swap the same kind of pieces the same way", () => {
    expect(same("Ga")).toEqual(["Gb", "Gc", "Gd"]);
    expect(same("Ja")).toEqual(["Jb", "Ra", "Rb"]);
    expect(same("Na")).toEqual(["Nb"]);
    expect(same("Aa")).toEqual(["Ab"]);
    expect(same("Ua")).toEqual(["Ub"]);
    expect(same("V")).toEqual(["Y"]);
    expect(same("T")).toEqual(["F"]);
    expect(
      swapShape(pictureOf(pll.find((c) => c.label === "Aa") as never)),
    ).toBe("three/none");
  });

  it("reads mirrors from the stickers, with the colours renamed", () => {
    const mirrors = mirrorsOf("pll", pll);
    const of = (name: string) =>
      labels(pll, [mirrors.get(pllId(name)) as string])[0];
    expect(of("Ja")).toBe("Jb");
    expect(of("Ra")).toBe("Rb");
    expect(of("Aa")).toBe("Ab");
    expect(of("Ga")).toBe("Gc");
    expect(of("T")).toBe("T");
  });

  it("gives E, H and Z their nearest by the two sides seen", () => {
    expect(
      labels(pll, optionsFor(pllId("E"), tiers, none)).slice(0, 3),
    ).toEqual(["E", "V", "Y"]);
    expect(
      labels(pll, optionsFor(pllId("H"), tiers, none)).slice(0, 3),
    ).toEqual(["H", "Ua", "Ub"]);
  });
});

describe("every round", () => {
  for (const [set, cases] of [
    ["oll", oll],
    ["pll", pll],
  ] as const)
    it(`${set}: has two to nine options, the case first, and the same order every time`, () => {
      const tiers = rivalTiers(set, cases);
      const again = rivalTiers(set, [...cases]);
      for (const c of cases) {
        const options = optionsFor(c.id, tiers, none);
        expect(options[0]).toBe(c.id);
        expect(options.length).toBeGreaterThanOrEqual(2);
        expect(options.length).toBeLessThanOrEqual(MOST_OPTIONS);
        expect(new Set(options).size).toBe(options.length);
        expect(optionsFor(c.id, again, none)).toEqual(options);
        // Every other case once, in one order.
        const all = rivalsOf(c.id, tiers, none);
        expect(new Set(all).size).toBe(cases.length - 1);
      }
    });

  for (const [set, cases] of [
    ["oll", oll],
    ["pll", pll],
  ] as const)
    it(`${set}: a rival with the same top or swap, or a mirror, is so both ways`, () => {
      const tiers = rivalTiers(set, cases);
      for (const c of cases) {
        const own = tiers.get(c.id);
        for (const other of own?.same ?? [])
          expect(tiers.get(other)?.same).toContain(c.id);
        for (const other of own?.mirror ?? [])
          expect(tiers.get(other)?.mirror).toContain(c.id);
      }
    });
});

describe("the person's own confusions", () => {
  const tiers = rivalTiers("oll", oll);
  const picks = (...pairs: [number, number | null][]): Pick[] =>
    pairs.map(([shown, chose]) => ({
      caseId: ollId(shown),
      chose: chose === null ? null : ollId(chose),
    }));

  it("count either way, most often first, then latest", () => {
    const confused = confusions(
      picks([18, 17], [17, 18], [18, 20], [18, null], [18, 18], [21, 22]),
    );
    expect(numbers(ownRivals(ollId(18), confused))).toEqual([17, 20]);
    expect(numbers(ownRivals(ollId(17), confused))).toEqual([18]);
    expect(numbers(ownRivals(ollId(22), confused))).toEqual([21]);
    expect(
      numbers(ownRivals(ollId(18), confusions(picks([18, 20], [18, 17])))),
    ).toEqual([17, 20]);
  });

  it("join the round ahead of the plain rivals, up to four options", () => {
    const confused = confusions(picks([18, 17], [18, 17], [18, 20], [18, 1]));
    expect(numbers(optionsFor(ollId(18), tiers, confused))).toEqual([
      18, 17, 1, 19,
    ]);
    expect(numbers(rivalsOf(ollId(18), tiers, confused).slice(0, 4))).toEqual([
      17, 1, 20, 19,
    ]);
    // A case already among the plain rivals adds nothing.
    expect(
      numbers(optionsFor(ollId(8), tiers, confusions(picks([8, 11])))),
    ).toEqual([8, 11, 7, 12]);
    // Four plain rivals and more take one of the person's own.
    expect(
      optionsFor(ollId(47), tiers, confusions(picks([47, 21], [47, 22]))),
    ).toHaveLength(7);
  });

  it("stay within the cases practised when there are rivals there", () => {
    const dots = new Set(oll.filter((c) => c.group === "dot").map((c) => c.id));
    const confused = confusions(picks([18, 21]));
    expect(numbers(optionsFor(ollId(18), tiers, confused, dots))).toEqual([
      18, 19,
    ]);
    // A mirror stays whatever is practised.
    expect(numbers(optionsFor(ollId(39), tiers, none, dots))).toEqual([39, 40]);
    // A near one comes from the cases practised.
    expect(numbers(optionsFor(ollId(17), tiers, none, dots))).toEqual([
      17, 3, 4,
    ]);
  });

  it("read only the latest answers", () => {
    const old = picks(
      ...Array.from({ length: 400 }, () => [18, 17] as [number, number]),
    );
    const recent = picks(
      ...Array.from({ length: 300 }, () => [1, 2] as [number, number]),
    );
    expect(ownRivals(ollId(18), confusions([...old, ...recent]))).toEqual([]);
  });
});

describe("a wrong answer beside the right one", () => {
  it("turns the chosen case to stand closest, and names the stickers that differ", () => {
    const o18 = oll.find((c) => c.label === "OLL 18");
    const o19 = oll.find((c) => c.label === "OLL 19");
    if (!o18 || !o19) throw new Error("missing");
    const seen = difference("oll", o18, o19);
    // The same top: only side stickers differ.
    expect(seen.differ.length).toBeGreaterThan(0);
    expect(seen.differ.every((i) => i >= 9)).toBe(true);
    const ja = pll.find((c) => c.label === "Ja");
    const jb = pll.find((c) => c.label === "Jb");
    if (!ja || !jb) throw new Error("missing");
    const j = difference("pll", ja, jb);
    expect(j.differ.every((i) => i >= 9)).toBe(true);
    expect(difference("pll", ja, ja).differ).toEqual([]);
  });
});
