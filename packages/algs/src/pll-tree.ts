import { sidesOf, type View } from "./recognition";

/**
 * Telling a PLL from two sides, as a decision tree: the stickers seen from the front
 * right corner (the front's top row, the "left" side, and the right's, the "right"
 * side), a question at each node, an answer read from the stickers, and a case at each
 * leaf. The tree is data, so the trainer can show the way a view went, and a test walks
 * every view the trainer shows through it: each reaches one leaf, and that leaf is the
 * view's own case.
 *
 * The words, as a cuber reads the two sides:
 * - a *3×1 block* is a whole side row of one colour;
 * - a *2×1 block* is two stickers of one colour on a side, *inside* when it holds the
 *   inner corner (the one by the edge between the two sides), *outside* when it holds an
 *   outer corner;
 * - *headlights* are a side whose two corners match and whose edge differs;
 * - colours are *opposite* (green and blue, red and orange) or *adjacent* (any other
 *   pair); an edge or a corner is opposite or adjacent to the sticker beside it on its side;
 * - a *checker pattern* is two adjacent colours alternating over four stickers in a row
 *   (on the left: the left side and the right's first sticker; on the right: the left's
 *   last sticker and the right side; *inside*: the four around the inner corner;
 *   *outside*: the two edges and the two outer corners, the inner corner skipped);
 * - *unique colours* are counted over the six side stickers.
 *
 * The top colour says nothing in a PLL, so only the six side stickers are read.
 */

/** A question at a node, by meaning; the screen words it (`apps/web` words.ts). */
export type Question =
  | "corners"
  | "bars"
  | "bar-where"
  | "edge-right"
  | "edge-left"
  | "opposite-edges"
  | "checker"
  | "blocks"
  | "which"
  | "block-where"
  | "see"
  | "block-side"
  | "lights-edge"
  | "colours"
  | "lights-side"
  | "outer-corner"
  | "corner-beside"
  | "odd-corner";

export type Leaf = { leaf: string };
export type TreeNode = {
  ask: Question;
  /** The answer this view gives; one of the branches' answers. */
  read: (look: Look) => string;
  branches: readonly { answer: string; to: TreeNode | Leaf }[];
};

type Kind = "bar" | "lights" | "inner" | "outer" | "none";

/** What the six side stickers show, read once for every question. */
export type Look = {
  /** Left side (the front): outer corner, edge, inner corner. Right side: inner, edge, outer. */
  s: readonly string[];
  left: Kind;
  right: Kind;
  /** On a side with headlights or a 2×1 block: the odd sticker is the opposite colour. */
  leftOdd: boolean;
  rightOdd: boolean;
  colours: number;
};

/** The side colours in the order a turn of the top carries them. */
const RING = "FLBR";
export const isOpposite = (a: string, b: string) =>
  (RING.indexOf(a) - RING.indexOf(b) + 4) % 4 === 2;

function kindOf(outer: string, edge: string, inner: string): Kind {
  if (outer === edge && edge === inner) return "bar";
  if (outer === inner) return "lights";
  if (edge === inner) return "inner";
  if (outer === edge) return "outer";
  return "none";
}

/** The odd sticker of headlights or a 2×1 block against the pair. */
function oddOf(kind: Kind, outer: string, edge: string, inner: string) {
  if (kind === "lights") return isOpposite(outer, edge);
  if (kind === "inner") return isOpposite(inner, outer);
  if (kind === "outer") return isOpposite(outer, inner);
  return false;
}

export function lookOf(view: View): Look {
  const s = [...sidesOf(view)];
  const [a, b, c, d, e, f] = s as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const left = kindOf(a, b, c);
  const right = kindOf(f, e, d);
  return {
    s,
    left,
    right,
    leftOdd: oddOf(left, a, b, c),
    rightOdd: oddOf(right, f, e, d),
    colours: new Set(s).size,
  };
}

/** Two adjacent colours alternating over four stickers. */
const checker = (w: string, x: string, y: string, z: string) =>
  w === y && x === z && w !== x && !isOpposite(w, x);
const at = (look: Look, i: number) => look.s[i] as string;
const leftChecker = (l: Look) =>
  checker(at(l, 0), at(l, 1), at(l, 2), at(l, 3));
const rightChecker = (l: Look) =>
  checker(at(l, 2), at(l, 3), at(l, 4), at(l, 5));
const insideChecker = (l: Look) =>
  checker(at(l, 1), at(l, 2), at(l, 3), at(l, 4));
const outsideChecker = (l: Look) =>
  checker(at(l, 0), at(l, 1), at(l, 4), at(l, 5));

const isBlock = (kind: Kind) => kind === "inner" || kind === "outer";
const matches = (kind: Kind) => kind === "bar" || kind === "lights";
/** The side that has `test`, when one side has it. */
const sideWith = (look: Look, test: (kind: Kind) => boolean) =>
  test(look.left) ? "left" : "right";
const where = (kind: Kind) => (kind === "inner" ? "inside" : "outside");
const leaf = (label: string): Leaf => ({ leaf: label });
/** A last question that only says on which side something is. */
const bySide = (
  ask: Question,
  side: (look: Look) => "left" | "right",
  left: string,
  right: string,
): TreeNode => ({
  ask,
  read: side,
  branches: [
    { answer: "left", to: leaf(left) },
    { answer: "right", to: leaf(right) },
  ],
});
const blockSide = (look: Look) => sideWith(look, isBlock);
const lightsSide = (look: Look) => sideWith(look, (kind) => kind === "lights");
const barSide = (look: Look) => sideWith(look, (kind) => kind === "bar");
/** The odd sticker of the side with the block, or with the headlights. */
const blockOdd = (look: Look) =>
  (blockSide(look) === "left" ? look.leftOdd : look.rightOdd)
    ? "opposite"
    : "adjacent";
const lightsOdd = (look: Look) =>
  (lightsSide(look) === "left" ? look.leftOdd : look.rightOdd)
    ? "opposite"
    : "adjacent";
const colours = (three: TreeNode | Leaf, four: TreeNode | Leaf): TreeNode => ({
  ask: "colours",
  read: (look) => String(look.colours),
  branches: [
    { answer: "3", to: three },
    { answer: "4", to: four },
  ],
});

const EPLL: TreeNode = {
  ask: "bars",
  read: (look) =>
    ["none", "one", "two"][
      Number(look.left === "bar") + Number(look.right === "bar")
    ] as string,
  branches: [
    { answer: "two", to: leaf("solved") },
    {
      answer: "one",
      to: {
        ask: "bar-where",
        read: barSide,
        branches: [
          {
            answer: "left",
            to: {
              ask: "edge-right",
              read: (look) => (look.rightOdd ? "opposite" : "adjacent"),
              branches: [
                { answer: "opposite", to: leaf("Ub") },
                { answer: "adjacent", to: leaf("Ua") },
              ],
            },
          },
          {
            answer: "right",
            to: {
              ask: "edge-left",
              read: (look) => (look.leftOdd ? "opposite" : "adjacent"),
              branches: [
                { answer: "opposite", to: leaf("Ua") },
                { answer: "adjacent", to: leaf("Ub") },
              ],
            },
          },
        ],
      },
    },
    {
      answer: "none",
      to: {
        ask: "opposite-edges",
        read: (look) =>
          look.leftOdd && look.rightOdd
            ? "both"
            : look.rightOdd
              ? "right-only"
              : look.leftOdd
                ? "left-only"
                : "none",
        branches: [
          { answer: "right-only", to: leaf("Ua") },
          { answer: "left-only", to: leaf("Ub") },
          { answer: "both", to: leaf("H") },
          {
            answer: "none",
            to: {
              ask: "checker",
              read: (look) => {
                const left = leftChecker(look);
                const right = rightChecker(look);
                return left && !right
                  ? "left-only"
                  : right && !left
                    ? "right-only"
                    : "otherwise";
              },
              branches: [
                { answer: "left-only", to: leaf("Ua") },
                { answer: "right-only", to: leaf("Ub") },
                { answer: "otherwise", to: leaf("Z") },
              ],
            },
          },
        ],
      },
    },
  ],
};

const DIAGONAL: TreeNode = {
  ask: "blocks",
  read: (look) =>
    ["none", "one", "two"][
      Number(isBlock(look.left)) + Number(isBlock(look.right))
    ] as string,
  branches: [
    {
      answer: "two",
      to: {
        ask: "which",
        read: (look) =>
          look.left === look.right
            ? look.left === "inner"
              ? "both-inside"
              : "both-outside"
            : look.left === "inner"
              ? "left-inside"
              : "right-inside",
        branches: [
          { answer: "both-inside", to: leaf("V") },
          { answer: "both-outside", to: leaf("Y") },
          { answer: "left-inside", to: leaf("Na") },
          { answer: "right-inside", to: leaf("Nb") },
        ],
      },
    },
    {
      answer: "one",
      to: {
        ask: "block-where",
        read: (look) => where(isBlock(look.left) ? look.left : look.right),
        branches: [
          { answer: "outside", to: leaf("V") },
          { answer: "inside", to: leaf("Y") },
        ],
      },
    },
    {
      answer: "none",
      to: {
        ask: "checker",
        read: (look) =>
          insideChecker(look)
            ? "inside"
            : outsideChecker(look)
              ? "outside"
              : "none",
        branches: [
          { answer: "inside", to: leaf("V") },
          { answer: "outside", to: leaf("Y") },
          { answer: "none", to: leaf("E") },
        ],
      },
    },
  ],
};

/** What an adjacent-swap view shows first. */
function seeOf(look: Look): string {
  const { left, right } = look;
  const kinds = [left, right];
  const bar = kinds.includes("bar");
  const blocks = kinds.filter(isBlock).length;
  const lights = kinds.includes("lights");
  if (bar) return blocks ? "bar-block" : "bar";
  if (blocks === 2) return "two-blocks";
  if (lights) return blocks ? "lights-block" : "lights";
  return blocks ? "block" : "nothing";
}

const ADJACENT: TreeNode = {
  ask: "see",
  read: seeOf,
  branches: [
    {
      answer: "bar-block",
      to: {
        ask: "bar-where",
        read: barSide,
        branches: [
          {
            answer: "left",
            to: {
              ask: "block-where",
              read: (look) => where(look.right),
              branches: [
                { answer: "inside", to: leaf("Ja") },
                { answer: "outside", to: leaf("Jb") },
              ],
            },
          },
          {
            answer: "right",
            to: {
              ask: "block-where",
              read: (look) => where(look.left),
              branches: [
                { answer: "inside", to: leaf("Jb") },
                { answer: "outside", to: leaf("Ja") },
              ],
            },
          },
        ],
      },
    },
    {
      answer: "two-blocks",
      to: {
        ask: "which",
        read: (look) =>
          look.left === "outer" && look.right === "inner"
            ? "outside-left"
            : look.left === "inner" && look.right === "outer"
              ? "inside-left"
              : look.left === "inner"
                ? "both-inside"
                : "both-outside",
        branches: [
          { answer: "outside-left", to: leaf("Ja") },
          { answer: "inside-left", to: leaf("Jb") },
          {
            answer: "both-inside",
            to: bySide(
              "outer-corner",
              (look) => (look.rightOdd ? "right" : "left"),
              "Ab",
              "Aa",
            ),
          },
        ],
      },
    },
    {
      answer: "lights-block",
      to: {
        ask: "block-where",
        read: (look) => where(isBlock(look.left) ? look.left : look.right),
        branches: [
          {
            answer: "inside",
            to: {
              ask: "lights-edge",
              read: lightsOdd,
              branches: [
                { answer: "opposite", to: leaf("T") },
                {
                  answer: "adjacent",
                  to: bySide("block-side", blockSide, "Rb", "Ra"),
                },
              ],
            },
          },
          {
            answer: "outside",
            to: colours(
              bySide("block-side", blockSide, "Ab", "Aa"),
              bySide("block-side", blockSide, "Gc", "Ga"),
            ),
          },
        ],
      },
    },
    {
      answer: "lights",
      to: {
        ask: "lights-edge",
        read: lightsOdd,
        branches: [
          {
            answer: "opposite",
            to: colours(
              bySide("lights-side", lightsSide, "Gd", "Gb"),
              bySide("lights-side", lightsSide, "Gb", "Gd"),
            ),
          },
          {
            answer: "adjacent",
            to: colours(bySide("lights-side", lightsSide, "Rb", "Ra"), {
              ask: "checker",
              read: (look) =>
                leftChecker(look) ||
                rightChecker(look) ||
                insideChecker(look) ||
                outsideChecker(look)
                  ? "yes"
                  : "no",
              branches: [
                {
                  answer: "yes",
                  to: bySide("lights-side", lightsSide, "Gc", "Ga"),
                },
                {
                  answer: "no",
                  to: bySide("lights-side", lightsSide, "Ab", "Aa"),
                },
              ],
            }),
          },
        ],
      },
    },
    { answer: "bar", to: leaf("F") },
    {
      answer: "block",
      to: {
        ask: "block-where",
        read: (look) => where(isBlock(look.left) ? look.left : look.right),
        branches: [
          {
            answer: "inside",
            to: {
              ask: "corner-beside",
              read: blockOdd,
              branches: [
                {
                  answer: "adjacent",
                  to: bySide("block-side", blockSide, "Ga", "Gc"),
                },
                {
                  answer: "opposite",
                  to: bySide("block-side", blockSide, "Gb", "Gd"),
                },
              ],
            },
          },
          {
            answer: "outside",
            to: {
              ask: "corner-beside",
              read: blockOdd,
              branches: [
                {
                  answer: "opposite",
                  to: colours(
                    bySide("block-side", blockSide, "Gd", "Gb"),
                    bySide("block-side", blockSide, "Aa", "Ab"),
                  ),
                },
                {
                  answer: "adjacent",
                  to: colours(
                    bySide("block-side", blockSide, "Ra", "Rb"),
                    leaf("T"),
                  ),
                },
              ],
            },
          },
        ],
      },
    },
    {
      answer: "nothing",
      to: colours(leaf("F"), {
        ask: "odd-corner",
        read: (look) => {
          const [a, b, c, d, e, f] = look.s as string[];
          const found = [
            isOpposite(f as string, e as string) && "outer-right",
            isOpposite(a as string, b as string) && "outer-left",
            isOpposite(d as string, e as string) && "inner-right",
            isOpposite(c as string, b as string) && "inner-left",
          ].filter((answer): answer is string => answer !== false);
          return found.length === 1 ? (found[0] as string) : "unclear";
        },
        branches: [
          { answer: "outer-right", to: leaf("Ga") },
          { answer: "outer-left", to: leaf("Gc") },
          { answer: "inner-right", to: leaf("Ra") },
          { answer: "inner-left", to: leaf("Rb") },
        ],
      }),
    },
  ],
};

export const PLL_TREE: TreeNode = {
  ask: "corners",
  read: (look) =>
    matches(look.left) && matches(look.right)
      ? "both"
      : !matches(look.left) &&
          !matches(look.right) &&
          at(look, 0) !== at(look, 5)
        ? "diagonal"
        : "adjacent",
  branches: [
    { answer: "both", to: EPLL },
    { answer: "diagonal", to: DIAGONAL },
    { answer: "adjacent", to: ADJACENT },
  ],
};

/** One question on the way, with the answer this view gives. */
export type Step = { ask: Question; answer: string };

/** The way a view goes through the tree: each question with its answer, and the case at the end. */
export function pathOf(view: View): { steps: Step[]; leaf: string } {
  const look = lookOf(view);
  const steps: Step[] = [];
  let node: TreeNode = PLL_TREE;
  for (;;) {
    const answer = node.read(look);
    const branch = node.branches.find((each) => each.answer === answer);
    if (!branch)
      throw new Error(
        `No branch "${answer}" for ${node.ask} at ${look.s.join("")}`,
      );
    steps.push({ ask: node.ask, answer });
    if ("leaf" in branch.to) return { steps, leaf: branch.to.leaf };
    node = branch.to;
  }
}

/**
 * The training groups: sets of two-side views by what is seen (a case belongs to several
 * groups from different angles), each the views under one or more nodes of the tree,
 * named by the answers that lead there. In the order they are learnt best: what is seen
 * and decided at once first (the corners all solved; a whole 3×1 block or two 2×1
 * blocks), then the diagonal swaps (few cases, blocks that stand out), then headlights
 * with a block, a 2×1 block alone, headlights alone (colours to count, a checker to find),
 * and last the views with nothing to hold on to. `number` is the group's number in the
 * plan the groups come from.
 */
export const PLL_GROUPS = [
  { id: "epll", number: "8", paths: [["both"]] },
  {
    id: "bars",
    number: "7",
    paths: [
      ["adjacent", "bar-block"],
      ["adjacent", "two-blocks"],
      ["adjacent", "bar"],
    ],
  },
  {
    id: "diag-blocks",
    number: "6",
    paths: [
      ["diagonal", "two"],
      ["diagonal", "one"],
    ],
  },
  { id: "diag-plain", number: "4", paths: [["diagonal", "none"]] },
  { id: "lights-block", number: "5", paths: [["adjacent", "lights-block"]] },
  {
    id: "block-inside",
    number: "2a",
    paths: [["adjacent", "block", "inside"]],
  },
  {
    id: "block-outside",
    number: "2b",
    paths: [["adjacent", "block", "outside"]],
  },
  {
    id: "lights-opposite",
    number: "1a",
    paths: [["adjacent", "lights", "opposite"]],
  },
  {
    id: "lights-adjacent",
    number: "1b",
    paths: [["adjacent", "lights", "adjacent"]],
  },
  { id: "plain", number: "3", paths: [["adjacent", "nothing"]] },
] as const satisfies readonly {
  id: string;
  number: string;
  paths: readonly (readonly string[])[];
}[];

export type PllGroup = (typeof PLL_GROUPS)[number]["id"];
export const PLL_GROUP_IDS: readonly PllGroup[] = PLL_GROUPS.map((g) => g.id);
export const isPllGroup = (value: string): value is PllGroup =>
  (PLL_GROUP_IDS as readonly string[]).includes(value);

const begins = (steps: readonly Step[], path: readonly string[]) =>
  path.every((answer, i) => steps[i]?.answer === answer);

/** The group a view is trained in. */
export function groupOf(view: View): PllGroup {
  const { steps } = pathOf(view);
  const found = PLL_GROUPS.find((group) =>
    group.paths.some((path) => begins(steps, path)),
  );
  if (!found) throw new Error(`No group for ${sidesOf(view)}`);
  return found.id;
}

/** The cases a group's views can be: every case at a leaf under its nodes. */
export function casesOf(group: PllGroup): string[] {
  const own = PLL_GROUPS.find((each) => each.id === group);
  const found = new Set<string>();
  const collect = (to: TreeNode | Leaf) => {
    if ("leaf" in to) {
      if (to.leaf !== "solved") found.add(to.leaf);
      return;
    }
    for (const branch of to.branches) collect(branch.to);
  };
  for (const path of own?.paths ?? []) {
    let node: TreeNode | Leaf = PLL_TREE;
    for (const answer of path) {
      if ("leaf" in node) break;
      const next: TreeNode["branches"][number] | undefined = node.branches.find(
        (each) => each.answer === answer,
      );
      if (!next) throw new Error(`No branch ${answer} in ${group}`);
      node = next.to;
    }
    collect(node);
  }
  return [...found];
}
