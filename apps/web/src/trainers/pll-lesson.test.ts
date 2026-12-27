import { trainerSet } from "@cubehaus/algs";
import { groupOf, PLL_GROUP_IDS } from "@cubehaus/algs/pll-tree";
import { sidesOf, viewOf } from "@cubehaus/algs/recognition";
import { expect, test } from "vitest";
import {
  CORNER_SIGNS,
  CORNERS,
  LOOK_SIGNS,
  LOOKS,
  type LookId,
  lookAt,
  looksOf,
  spokenOf,
  TOKENS,
  type Token,
} from "./pll-lesson";
import { lessonWords } from "./pll-lesson-words";

// The lesson's screens, held against the cube: what each heading says is counted here from
// the six stickers themselves, for every case, at every angle, in every colour.

const pll = trainerSet("pll");
const shown = pll.flatMap((c) =>
  [0, 1, 2, 3].flatMap((auf) =>
    [0, 1, 2, 3].map((colour) => ({ c, view: viewOf(c, auf, colour) })),
  ),
);
type Six = [string, string, string, string, string, string];
const six = (view: string) => [...sidesOf(view)] as Six;
const OPPOSITE: Record<string, string> = { F: "B", B: "F", L: "R", R: "L" };
/** The two sides, each from the corner they share outwards: near, middle, far. */
const sides = (view: string) => {
  const [a, b, c, d, e, f] = six(view);
  return [
    [c, b, a],
    [d, e, f],
  ] as [string, string, string][];
};
const shape = ([near, middle, far]: string[]) =>
  near === middle && middle === far
    ? "bar"
    : near === far
      ? "lights"
      : near === middle
        ? "near"
        : middle === far
          ? "far"
          : "none";
const shapes = (view: string) => sides(view).map(shape).sort().join(" ");
const matching = (view: string) =>
  sides(view).filter(([near, , far]) => near === far).length;
const farAlike = (view: string) => six(view)[0] === six(view)[5];
const insideOpposite = (view: string) =>
  sides(view).some(
    (side) => shape(side) === "lights" && OPPOSITE[side[0]] === side[1],
  );
const SAYS: Record<LookId, (view: string) => boolean> = {
  edges: (v) => matching(v) === 2,
  bar: (v) => matching(v) === 1 && shapes(v).includes("bar"),
  "lights-block": (v) =>
    shapes(v) === "far lights" || shapes(v) === "lights near",
  "lights-opposite": (v) => shapes(v) === "lights none" && insideOpposite(v),
  "lights-neighbour": (v) => shapes(v) === "lights none" && !insideOpposite(v),
  "two-blocks": (v) => /^(near|far) (near|far)$/.test(shapes(v)) && farAlike(v),
  "block-near": (v) => shapes(v) === "near none" && farAlike(v),
  "block-far": (v) => shapes(v) === "far none" && farAlike(v),
  nothing: (v) => shapes(v) === "none none" && farAlike(v),
  "far-blocks": (v) =>
    matching(v) === 0 && !farAlike(v) && /near|far/.test(shapes(v)),
  "far-plain": (v) => shapes(v) === "none none" && !farAlike(v),
};

test("every look at every PLL is on exactly the one screen whose name describes it", () => {
  for (const { c, view } of shown) {
    const fits = LOOKS.filter(({ id }) => SAYS[id](view)).map(({ id }) => id);
    expect(fits, `${c.label} ${sidesOf(view)}`).toEqual([lookAt(view)]);
  }
});

test("the four first answers are what the corners say", () => {
  for (const { view } of shown) {
    const look = LOOKS.find(({ id }) => id === lookAt(view));
    expect(look?.corners).toBe(
      matching(view) === 2
        ? "both"
        : matching(view) === 1
          ? "one"
          : farAlike(view)
            ? "alike"
            : "differ",
    );
  }
});

const alternate = (four: string[]) =>
  four[0] === four[2] &&
  four[1] === four[3] &&
  four[0] !== four[1] &&
  OPPOSITE[four[0] as string] !== four[1];
const pairAt = (view: string, of: string) =>
  sides(view).filter((side) => shape(side) === of);
/** The third sticker of the side with the one block is the opposite of the block. */
const third = (view: string) => {
  const [side] = sides(view).filter((each) =>
    ["near", "far"].includes(shape(each)),
  );
  if (!side) return null;
  return shape(side) === "near"
    ? OPPOSITE[side[1]] === side[2]
    : OPPOSITE[side[1]] === side[0];
};
const middles = (view: string) =>
  sides(view).filter(
    (side) => shape(side) === "lights" && OPPOSITE[side[0]] === side[1],
  ).length;
const runs = (view: string) => {
  const s = six(view);
  return {
    first: alternate(s.slice(0, 4)),
    last: alternate(s.slice(2, 6)),
    middle: alternate(s.slice(1, 5)),
    ends: alternate([s[0], s[1], s[4], s[5]]),
  };
};
const meets = (view: string, place: 0 | 2) =>
  sides(view).filter((side) => OPPOSITE[side[place]] === side[1]).length;
const colours = (view: string) => new Set(six(view)).size;
/** What each condition says, counted from the stickers. */
const TRUE: Record<Token, (view: string) => boolean> = {
  bar: (v) => pairAt(v, "bar").length === 1,
  "no-bar-both": (v) => pairAt(v, "bar").length === 0 && middles(v) === 2,
  "no-bar-one": (v) => pairAt(v, "bar").length === 0 && middles(v) === 1,
  "no-bar-none": (v) => pairAt(v, "bar").length === 0 && middles(v) === 0,
  "run-one": (v) => runs(v).first !== runs(v).last,
  "run-all": (v) => runs(v).first && runs(v).last,
  "run-none": (v) => !runs(v).first && !runs(v).last,
  "middle-opposite": (v) => middles(v) === 1,
  "middle-neighbour": (v) => middles(v) === 0,
  "no-block": (v) => !/near|far/.test(shapes(v)),
  near: (v) => pairAt(v, "near").length === 1,
  far: (v) => pairAt(v, "far").length === 1,
  "both-near": (v) => pairAt(v, "near").length === 2,
  "both-far": (v) => pairAt(v, "far").length === 2,
  "near-and-far": (v) => shapes(v) === "far near",
  "one-near": (v) =>
    pairAt(v, "near").length === 1 && pairAt(v, "far").length === 0,
  "one-far": (v) =>
    pairAt(v, "far").length === 1 && pairAt(v, "near").length === 0,
  "run-middle": (v) => runs(v).middle,
  "run-ends": (v) => runs(v).ends,
  "no-run": (v) => !runs(v).middle && !runs(v).ends,
  "inside-opposite": insideOpposite,
  "inside-neighbour": (v) => !insideOpposite(v),
  three: (v) => colours(v) === 3,
  four: (v) => colours(v) === 4,
  "third-opposite": (v) => third(v) === true,
  "third-neighbour": (v) => third(v) === false,
  run: (v) => Object.values(runs(v)).some(Boolean),
  "no-run-at-all": (v) => !Object.values(runs(v)).some(Boolean),
  "meet-far": (v) => meets(v, 2) === 1 && meets(v, 0) === 0,
  "meet-near": (v) => meets(v, 0) === 1 && meets(v, 2) === 0,
};

test("every picture stands under conditions that are true of it, once in the lesson", () => {
  const seen = new Set<string>();
  for (const { id } of LOOKS)
    for (const { tokens, pictures } of looksOf(id, pll)) {
      expect(pictures.length, id).toBeGreaterThan(0);
      // As many as one looks over at once.
      expect(pictures.length, id).toBeLessThanOrEqual(4);
      for (const { label, view } of pictures) {
        for (const token of tokens)
          expect(TRUE[token](view), `${label} ${sidesOf(view)}: ${token}`).toBe(
            true,
          );
        expect(lookAt(view)).toBe(id);
        expect(seen.has(view), `${label} ${view}`).toBe(false);
        seen.add(view);
      }
    }
  // As many as there are looks that differ by more than their colours.
  expect(seen.size).toBe(71);
});

test("the pictures of one place that share their conditions differ in what is said of them", () => {
  for (const { id } of LOOKS)
    for (const { tokens, pictures, hint } of looksOf(id, pll)) {
      const labels = new Set(pictures.map(({ label }) => label));
      // Two cases under one heading are told apart by the side it stands on.
      if (labels.size > 1)
        expect(
          pictures.every(({ side }) => side !== null),
          `${id} ${tokens}`,
        ).toBe(true);
      // And the screen says what stands on that side.
      if (labels.size > 1) expect(hint, `${id} ${tokens}`).not.toBeNull();
      if (hint)
        for (const { hint: words } of [lessonWords.en, lessonWords.ru])
          expect(words[hint]).toBeTruthy();
    }
});

test("both languages have words for all of it, and every screen a group to practise", () => {
  for (const language of ["en", "ru"] as const) {
    const t = lessonWords[language];
    for (const token of TOKENS) expect(t.token[token], token).toBeTruthy();
    for (const { id, corners, group } of LOOKS) {
      expect(t.name[id], id).toBeTruthy();
      expect(t.corners[corners]).toBeTruthy();
      expect(PLL_GROUP_IDS).toContain(group);
    }
  }
});

const fits = (sign: string, view: string) =>
  [...sign].every((letter, i) => letter === "x" || view[9 + i] === letter);

test("each name's picture is a look of its own screen, and each answer's of its own answer", () => {
  for (const { id } of LOOKS)
    expect(
      shown.some(
        ({ view }) => fits(LOOK_SIGNS[id], view) && lookAt(view) === id,
      ),
      id,
    ).toBe(true);
  for (const corners of CORNERS) {
    const found = shown.filter(({ view }) => fits(CORNER_SIGNS[corners], view));
    expect(found.length, corners).toBeGreaterThan(0);
    for (const { view } of found)
      expect(LOOKS.find(({ id }) => id === lookAt(view))?.corners).toBe(
        corners,
      );
  }
});

test("the side after a case is the side of what the heading names", () => {
  const at = (view: string, is: (side: string[]) => boolean) =>
    sides(view).findIndex(is);
  const blocks = ["near", "far"];
  const named: Record<LookId, (view: string, hint: string | null) => number> = {
    edges: (v) =>
      shapes(v).includes("bar")
        ? at(v, (s) => shape(s) === "bar")
        : middles(v) === 1
          ? at(v, (s) => OPPOSITE[s[0] as string] === s[1])
          : runs(v).first
            ? 0
            : 1,
    bar: (v) => at(v, (s) => shape(s) === "bar"),
    "lights-block": (v) => at(v, (s) => blocks.includes(shape(s))),
    "lights-opposite": (v) => at(v, (s) => shape(s) === "lights"),
    "lights-neighbour": (v) => at(v, (s) => shape(s) === "lights"),
    "two-blocks": (v, hint) =>
      hint === "far-opposite"
        ? at(v, (s) => OPPOSITE[s[2] as string] === s[1])
        : at(v, (s) => shape(s) === "near"),
    "block-near": (v) => at(v, (s) => shape(s) === "near"),
    "block-far": (v) => at(v, (s) => shape(s) === "far"),
    nothing: (v) =>
      at(
        v,
        (s) =>
          OPPOSITE[s[0] as string] === s[1] ||
          OPPOSITE[s[2] as string] === s[1],
      ),
    "far-blocks": (v) => at(v, (s) => shape(s) === "near"),
    "far-plain": () => -1,
  };
  for (const { id } of LOOKS)
    for (const { hint, pictures } of looksOf(id, pll))
      for (const { label, view, side } of pictures)
        if (side)
          expect(
            ["left", "right"][named[id](view, hint)],
            `${id} ${label} ${sidesOf(view)}`,
          ).toBe(side);
});

test("every group of the exercise is one screen of the lesson, in its order", () => {
  expect(LOOKS.map(({ group }) => group)).toEqual(PLL_GROUP_IDS);
  for (const { view } of shown)
    expect(LOOKS.find(({ id }) => id === lookAt(view))?.group).toBe(
      groupOf(view),
    );
});

test("a heading of two conditions reads as one phrase", () => {
  expect(spokenOf(["far", "three"], lessonWords.en.token)).toBe(
    "Block at the far corner, three side colours",
  );
});
