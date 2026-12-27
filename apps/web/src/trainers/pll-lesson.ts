import { type PllGroup, pathOf, type Step } from "@cubehaus/algs/pll-tree";
import { canonOf, type View, viewOf } from "@cubehaus/algs/recognition";
import type { TrainerCaseData } from "@cubehaus/algs/trainer";

/**
 * PLL told from two sides, as it is taught (DESIGN.md section 14c): first whether the two
 * corners of each side match, then the shape one sees, each shape a screen of its own with
 * what tells its cases apart. The screens and their conditions are read off the tree the
 * exercise uses (`@cubehaus/algs` pll-tree.ts), so the lesson and the drill can never say
 * two things; pll-lesson.test.ts counts each from the stickers. No React here.
 */
export type Corners = "both" | "one" | "alike" | "differ";
export const CORNERS: readonly Corners[] = ["both", "one", "alike", "differ"];

/** The screens in the order of learning; `root` is the way in the tree that leads to each. */
export const LOOKS = [
  { id: "edges", corners: "both", group: "epll", roots: [["both"]] },
  {
    id: "bar",
    corners: "one",
    group: "bars",
    roots: [
      ["adjacent", "bar-block"],
      ["adjacent", "bar"],
    ],
  },
  {
    id: "lights-block",
    corners: "one",
    group: "lights-block",
    roots: [["adjacent", "lights-block"]],
  },
  {
    id: "lights-opposite",
    corners: "one",
    group: "lights-opposite",
    roots: [["adjacent", "lights", "opposite"]],
  },
  {
    id: "lights-neighbour",
    corners: "one",
    group: "lights-adjacent",
    roots: [["adjacent", "lights", "adjacent"]],
  },
  {
    id: "two-blocks",
    corners: "alike",
    group: "two-blocks",
    roots: [["adjacent", "two-blocks"]],
  },
  {
    id: "block-near",
    corners: "alike",
    group: "block-inside",
    roots: [["adjacent", "block", "inside"]],
  },
  {
    id: "block-far",
    corners: "alike",
    group: "block-outside",
    roots: [["adjacent", "block", "outside"]],
  },
  {
    id: "nothing",
    corners: "alike",
    group: "plain",
    roots: [["adjacent", "nothing"]],
  },
  {
    id: "far-blocks",
    corners: "differ",
    group: "diag-blocks",
    roots: [
      ["diagonal", "two"],
      ["diagonal", "one"],
    ],
  },
  {
    id: "far-plain",
    corners: "differ",
    group: "diag-plain",
    roots: [["diagonal", "none"]],
  },
] as const satisfies readonly {
  id: string;
  corners: Corners;
  /** The group of the exercise that asks these. */
  group: PllGroup;
  roots: readonly (readonly string[])[];
}[];
export type LookId = (typeof LOOKS)[number]["id"];
export const isLook = (value: string | null | undefined): value is LookId =>
  LOOKS.some(({ id }) => id === value);

/**
 * The stickers a name is about, the rest grey (`x`): the front's row left to right, then
 * the right's.
 */
export const LOOK_SIGNS: Record<LookId, string> = {
  edges: "BFBLRL",
  bar: "FFFxxx",
  "lights-block": "xFFRxR",
  "lights-opposite": "LRLxxx",
  "lights-neighbour": "LBLxxx",
  "two-blocks": "BFFRRB",
  "block-near": "xBBxxx",
  "block-far": "BBxxxx",
  nothing: "RLBLBR",
  "far-blocks": "FFxxRR",
  "far-plain": "LFRBRF",
};
/** The four corners a first look compares, as each answer shows them. */
export const CORNER_SIGNS: Record<Corners, string> = {
  both: "BxBLxL",
  one: "LxLFxR",
  alike: "RxBLxR",
  differ: "LxRBxF",
};

/** One thing a heading says. */
export const TOKENS = [
  "bar",
  "no-bar-both",
  "no-bar-one",
  "no-bar-none",
  "run-one",
  "run-all",
  "run-none",
  "middle-opposite",
  "middle-neighbour",
  "no-block",
  "near",
  "far",
  "both-near",
  "both-far",
  "near-and-far",
  "one-near",
  "one-far",
  "run-middle",
  "run-ends",
  "no-run",
  "inside-opposite",
  "inside-neighbour",
  "three",
  "four",
  "third-opposite",
  "third-neighbour",
  "run",
  "no-run-at-all",
  "meet-far",
  "meet-near",
] as const;
export type Token = (typeof TOKENS)[number];
type Side = "left" | "right";
/** What an answer of the tree says, and the side it names, where it only names a side. */
type Said = { token?: Token; side?: Side };
const both = (token: Token) => ({
  left: { token, side: "left" as const },
  right: { token, side: "right" as const },
});
const SAID: Record<string, Said> = {
  "bars:one": { token: "bar" },
  "opposite-edges:both": { token: "no-bar-both" },
  "opposite-edges:left-only": both("no-bar-one").left,
  "opposite-edges:right-only": both("no-bar-one").right,
  "opposite-edges:none": { token: "no-bar-none" },
  "checker:left-only": both("run-one").left,
  "checker:right-only": both("run-one").right,
  "edge-left:opposite": { token: "middle-opposite" },
  "edge-right:opposite": { token: "middle-opposite" },
  "edge-left:adjacent": { token: "middle-neighbour" },
  "edge-right:adjacent": { token: "middle-neighbour" },
  "see:bar": { token: "no-block" },
  "block-where:inside": { token: "near" },
  "block-where:outside": { token: "far" },
  "which:both-inside": { token: "both-near" },
  "which:both-outside": { token: "both-far" },
  // The side is the one whose block is at the near corner.
  "which:inside-left": both("near-and-far").left,
  "which:outside-left": both("near-and-far").right,
  "which:left-inside": both("near-and-far").left,
  "which:right-inside": both("near-and-far").right,
  "checker:inside": { token: "run-middle" },
  "checker:outside": { token: "run-ends" },
  "checker:none": { token: "no-run" },
  "checker:yes": { token: "run" },
  "checker:no": { token: "no-run-at-all" },
  "lights-edge:opposite": { token: "inside-opposite" },
  "lights-edge:adjacent": { token: "inside-neighbour" },
  "colours:3": { token: "three" },
  "colours:4": { token: "four" },
  "corner-beside:opposite": { token: "third-opposite" },
  "corner-beside:adjacent": { token: "third-neighbour" },
  "odd-corner:outer-left": both("meet-far").left,
  "odd-corner:outer-right": both("meet-far").right,
  "odd-corner:inner-left": both("meet-near").left,
  "odd-corner:inner-right": both("meet-near").right,
};
/** These name a side and nothing else. */
const SIDES: readonly Step["ask"][] = [
  "bar-where",
  "block-side",
  "lights-side",
  "outer-corner",
];

function rootOf(steps: readonly Step[]) {
  for (const look of LOOKS)
    for (const root of look.roots)
      if (root.every((answer, i) => steps[i]?.answer === answer))
        return { look, depth: root.length };
  throw new Error(`No screen for ${steps.map((s) => s.answer).join(" ")}`);
}
/** The screen a view is on. */
export const lookAt = (view: View): LookId =>
  rootOf(pathOf(view).steps).look.id;

export type LookPicture = {
  caseId: string;
  label: string;
  view: View;
  /** The side what is seen stands on, where that tells the case. */
  side: Side | null;
};
/** What `left` and `right` after a case are the side of. */
export type Hint =
  | "bar-side"
  | "block-side"
  | "lights-side"
  | "middle-side"
  | "end-side"
  | "near-side"
  | "corner-side"
  | "far-opposite";
/** By the last question that named a side. */
const HINTS: Partial<Record<Step["ask"], Hint>> = {
  "bar-where": "bar-side",
  "block-side": "block-side",
  "lights-side": "lights-side",
  "opposite-edges": "middle-side",
  checker: "end-side",
  which: "near-side",
  "odd-corner": "corner-side",
  "outer-corner": "far-opposite",
};
export type LookPart = {
  tokens: readonly Token[];
  pictures: LookPicture[];
  /** What the side is said of, where a side tells the cases apart. */
  hint: Hint | null;
};

/** A screen's parts: its conditions in the order of the tree, each with its pictures. */
export function looksOf(
  id: LookId,
  cases: readonly TrainerCaseData[],
): LookPart[] {
  const parts = new Map<string, LookPart>();
  const seen = new Set<string>();
  for (const c of cases)
    for (const auf of [0, 1, 2, 3]) {
      const view = viewOf(c, auf, 0);
      const canon = canonOf(view);
      if (seen.has(canon)) continue;
      const { steps } = pathOf(view);
      const { look, depth } = rootOf(steps);
      if (look.id !== id) continue;
      seen.add(canon);
      const tokens: Token[] = [];
      let side: Side | null = null;
      let hint: LookPart["hint"] = null;
      // `One block` and `No block` are said, though they are the last word of a root.
      const from =
        look.id === "bar" || look.id === "far-blocks" ? depth - 1 : depth;
      for (const step of steps.slice(from)) {
        if (SIDES.includes(step.ask)) {
          side = step.answer as Side;
          hint = HINTS[step.ask] ?? null;
          continue;
        }
        // That it is the only one is said with its place.
        const only = look.id === "far-blocks" && step.ask === "block-where";
        // From both ends is all six alternating, a sight of its own.
        const six = view.slice(9, 15);
        if (`${step.ask}:${step.answer}` === "checker:otherwise") {
          tokens.push(
            six.slice(0, 4) === six.slice(2) ? "run-all" : "run-none",
          );
          continue;
        }
        const said = only
          ? ({
              token: step.answer === "inside" ? "one-near" : "one-far",
            } as Said)
          : SAID[`${step.ask}:${step.answer}`];
        if (said?.token) tokens.push(said.token);
        if (said?.side) {
          side = said.side;
          hint = HINTS[step.ask] ?? null;
        }
      }
      const key = tokens.join(" ");
      const part = parts.get(key) ?? { tokens, pictures: [], hint };
      part.pictures.push({ caseId: c.id, label: c.label, view, side });
      parts.set(key, part);
    }
  for (const { pictures } of parts.values())
    pictures.sort(
      (a, b) =>
        (a.side ?? "").localeCompare(b.side ?? "") ||
        a.label.localeCompare(b.label),
    );
  return [...parts.values()].sort((a, b) => order(a.tokens) - order(b.tokens));
}
const order = (tokens: readonly Token[]) =>
  tokens.reduce((sum, token) => sum * 100 + TOKENS.indexOf(token) + 1, 0) *
  100 ** (3 - tokens.length);

/** A heading: its conditions as one phrase. */
export function spokenOf(
  tokens: readonly Token[],
  words: Readonly<Record<Token, string>>,
): string {
  return tokens
    .map((token, i) => {
      const said = words[token];
      const first = said.charAt(0);
      return (
        (i ? first.toLocaleLowerCase() : first.toLocaleUpperCase()) +
        said.slice(1)
      );
    })
    .join(", ");
}
