import { pictureOf } from "./pictures";
import { recolour } from "./show";
import type { TrainerCaseData } from "./types";

/**
 * Recognising a last-layer case at one look, without turning the cube: what a solver
 * sees from one angle is the top face and the top rows of the two sides that face them,
 * the front and the right. Everything here is read from the sticker model (`pictureOf`),
 * so a view, a pattern's name and a table's row can never disagree with the cube.
 *
 * A view is 15 letters: the top face row by row from the back left (9), then the front's
 * top row left to right (3), then the right's top row left to right as seen from the
 * right (3). The front's last sticker and the right's first belong to one corner.
 */
export type View = string;

/** A side's three stickers as one shape. `inner` and `outer`: two alike, toward or away from the corner the two sides share. */
export type SideKind = "bar" | "lights" | "inner" | "outer" | "none";

/**
 * The view of a case after `auf` U turns with the side colours moved round `colour`
 * times. An orientation case (OLL) keeps only where the top colour shows: every other
 * sticker is `x`.
 */
export function viewOf(
  c: TrainerCaseData,
  auf: number,
  colour = 0,
  orientationOnly = false,
): View {
  const picture = recolour(pictureOf(c, auf), colour).slice(0, 15);
  return orientationOnly
    ? [...picture].map((letter) => (letter === "U" ? "U" : "x")).join("")
    : picture;
}

/** The six side stickers of a view: the front's three, then the right's. */
export const sidesOf = (view: View) => view.slice(9, 15);

/** The side colours in the order a turn of the top carries them. */
const RING = "FLBR";
const opposite = (a: string, b: string) =>
  (RING.indexOf(a) - RING.indexOf(b) + 4) % 4 === 2;

/**
 * The side stickers with the colours renamed by where they stand round the cube from the
 * first one (0 the same colour, 2 the opposite one, 1 and 3 its neighbours): two views
 * read alike exactly when one is the other in other colours.
 */
export function canonOf(view: View): string {
  const sides = sidesOf(view);
  const first = RING.indexOf(sides[0] as string);
  return [...sides]
    .map((letter) => (RING.indexOf(letter) - first + 4) % 4)
    .join("");
}

function kindOf(a: string, b: string, c: string, cornerAtEnd: boolean) {
  if (a === b && b === c) return "bar";
  if (a === c) return "lights";
  if (a === b) return cornerAtEnd ? "outer" : "inner";
  if (b === c) return cornerAtEnd ? "inner" : "outer";
  return "none";
}

/** What two sides show, as cubers name it. */
export type TwoSides = {
  front: SideKind;
  right: SideKind;
  /** The two far ends, the front's left and the right's right, are one colour. */
  bookends: boolean;
  /** How many colours the six stickers show: 2, 3 or 4. */
  colours: number;
  /**
   * On a side with lights or two alike: the third sticker is the opposite colour of the
   * two. Null on a bar or a side of three colours.
   */
  frontOpposite: boolean | null;
  rightOpposite: boolean | null;
  /**
   * On a side of three colours: its two end stickers are opposite colours. Null
   * elsewhere.
   */
  frontEnds: boolean | null;
  rightEnds: boolean | null;
};

export function twoSides(view: View): TwoSides {
  const [a, b, c, d, e, f] = sidesOf(view) as unknown as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const front = kindOf(a, b, c, true);
  const right = kindOf(d, e, f, false);
  const odd = (kind: SideKind, x: string, y: string, z: string) =>
    kind === "lights"
      ? opposite(x, y)
      : kind === "inner" || kind === "outer"
        ? x === y
          ? opposite(x, z)
          : opposite(x, y)
        : null;
  return {
    front,
    right,
    bookends: a === f,
    colours: new Set([a, b, c, d, e, f]).size,
    frontOpposite: odd(front, a, b, c),
    rightOpposite: odd(right, d, e, f),
    frontEnds: front === "none" ? opposite(a, c) : null,
    rightEnds: right === "none" ? opposite(d, f) : null,
  };
}

/** The family a two-side view belongs to: its two shapes, as a key and in a fixed order. */
export const FAMILIES = [
  "bar",
  "lights-lights",
  "lights-inner",
  "lights-outer",
  "lights-none",
  "inner-inner",
  "outer-outer",
  "inner-outer",
  "inner-none",
  "outer-none",
  "none-none",
] as const;
export type Family = (typeof FAMILIES)[number];
const RANK: Record<SideKind, number> = {
  bar: 0,
  lights: 1,
  inner: 2,
  outer: 3,
  none: 4,
};
export function familyOf(view: View): Family {
  const { front, right } = twoSides(view);
  if (front === "bar" || right === "bar") return "bar";
  const [x, y] = RANK[front] <= RANK[right] ? [front, right] : [right, front];
  return `${x}-${y}` as Family;
}

/** One way a case is met: the U turn it stands at, and what is seen then. */
export type Sighting = {
  caseId: string;
  label: string;
  auf: number;
  view: View;
  canon: string;
};

/** Every way each case can be met from one angle: four U turns, in the case's own colours. */
export function sightings(
  cases: readonly TrainerCaseData[],
  orientationOnly = false,
): Sighting[] {
  return cases.flatMap((c) =>
    [0, 1, 2, 3].map((auf) => {
      const view = viewOf(c, auf, 0, orientationOnly);
      return {
        caseId: c.id,
        label: c.label,
        auf,
        view,
        canon: orientationOnly ? view : canonOf(view),
      };
    }),
  );
}

/** A row of the two-side table: one family, and each pattern in it with the cases that show it. */
export type FamilyRow = {
  family: Family;
  patterns: {
    canon: string;
    /** A view that shows the pattern, to draw. */
    view: View;
    sides: TwoSides;
    /** The cases that show it; a test holds this to exactly one. */
    cases: string[];
    labels: string[];
  }[];
};

/**
 * The two-side table of a permutation set: every pattern the set can show from one
 * angle, grouped by family, each with the case it means.
 */
export function twoSideTable(cases: readonly TrainerCaseData[]): FamilyRow[] {
  const byCanon = new Map<string, FamilyRow["patterns"][number]>();
  for (const seen of sightings(cases)) {
    const known = byCanon.get(seen.canon);
    if (known) {
      if (!known.cases.includes(seen.caseId)) {
        known.cases.push(seen.caseId);
        known.labels.push(seen.label);
      }
    } else
      byCanon.set(seen.canon, {
        canon: seen.canon,
        view: seen.view,
        sides: twoSides(seen.view),
        cases: [seen.caseId],
        labels: [seen.label],
      });
  }
  const order = new Map(cases.map((c, index) => [c.id, index]));
  return FAMILIES.map((family) => ({
    family,
    patterns: [...byCanon.values()]
      .filter((pattern) => familyOf(pattern.view) === family)
      .sort(
        (x, y) =>
          (order.get(x.cases[0] as string) ?? 0) -
            (order.get(y.cases[0] as string) ?? 0) ||
          x.canon.localeCompare(y.canon),
      ),
  })).filter((row) => row.patterns.length > 0);
}

/** One answer, as the schedule reads it. */
export type Answer = { caseId: string; ms: number; wrong: boolean };

const RECENT = 6;

/** A case's figures over its last six answers, for the list of weak cases. */
export type CaseFigure = {
  caseId: string;
  seen: number;
  missed: number;
  /** The median time of its right answers among those, or null with none. */
  ms: number | null;
  weight: number;
};

/**
 * How often a case should come up, from its last six answers: 1 for a case answered
 * right at the person's usual speed; up to 3 more for misses (the share missed); up to 2
 * more for slowness (how far its median time is over the median of all right answers,
 * capped at twice); a case not yet seen counts 2. Plain enough to say in one line.
 */
export function caseWeights(
  ids: readonly string[],
  answers: readonly Answer[],
): Map<string, number> {
  return new Map(
    caseFigures(ids, answers).map((each) => [each.caseId, each.weight]),
  );
}

function caseFigures(
  ids: readonly string[],
  answers: readonly Answer[],
): CaseFigure[] {
  const recent = new Map(ids.map((id) => [id, [] as Answer[]]));
  const right: number[] = [];
  for (const answer of answers) {
    if (!answer.wrong) right.push(answer.ms);
    const own = recent.get(answer.caseId);
    if (!own) continue;
    if (own.length === RECENT) own.shift();
    own.push(answer);
  }
  const usual = medianOf(right);
  return ids.map((caseId) => {
    const own = recent.get(caseId) ?? [];
    const seen = own.length;
    const times = own.filter((a) => !a.wrong).map((a) => a.ms);
    const missed = seen - times.length;
    const ms = medianOf(times);
    const slow = usual && ms ? Math.min(2, Math.max(0, ms / usual - 1) * 2) : 0;
    return {
      caseId,
      seen,
      missed,
      ms,
      weight: seen ? 1 + 3 * (missed / seen) + slow : 2,
    };
  });
}

function medianOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** The next case: drawn by weight, never the one just shown when another is there. */
export function drawCase(
  ids: readonly string[],
  answers: readonly Answer[],
  last: string | null,
  rng: () => number,
): string | null {
  const pool = ids.length > 1 ? ids.filter((id) => id !== last) : [...ids];
  if (pool.length === 0) return null;
  const weights = caseWeights(pool, answers);
  let total = 0;
  for (const id of pool) total += weights.get(id) ?? 1;
  let at = rng() * total;
  for (const id of pool) {
    at -= weights.get(id) ?? 1;
    if (at < 0) return id;
  }
  return pool.at(-1) as string;
}

/** The cases that come up most, heaviest first: those above the weight of a clean case. */
export function weakest(
  ids: readonly string[],
  answers: readonly Answer[],
  most = 5,
): CaseFigure[] {
  return caseFigures(ids, answers)
    .filter((figure) => figure.seen > 0 && figure.weight > 1.25)
    .sort((x, y) => y.weight - x.weight)
    .slice(0, most);
}

/** One thing a two-side view shows, plain enough to say in a few words. */
export type Fact =
  | { kind: "shape"; side: "front" | "right"; shape: SideKind }
  | { kind: "bookends"; on: boolean }
  | { kind: "colours"; count: number }
  /** The third sticker beside lights or two alike: the opposite colour, or a neighbouring one. */
  | { kind: "odd"; side: "front" | "right"; opposite: boolean }
  /** A side of three colours: its two ends are opposite colours, or neighbouring ones. */
  | { kind: "ends"; side: "front" | "right"; opposite: boolean }
  /** A front sticker and a right sticker (each 0 to 2, left to right) are one colour. */
  | { kind: "match"; front: number; right: number };

const factKey = (fact: Fact) => JSON.stringify(fact);

/** Everything sayable about a view, plainest first. */
export function factsOf(view: View): Fact[] {
  const sides = twoSides(view);
  const letters = sidesOf(view);
  const facts: Fact[] = [
    { kind: "shape", side: "front", shape: sides.front },
    { kind: "shape", side: "right", shape: sides.right },
    { kind: "bookends", on: sides.bookends },
    { kind: "colours", count: sides.colours },
  ];
  if (sides.frontOpposite !== null)
    facts.push({ kind: "odd", side: "front", opposite: sides.frontOpposite });
  if (sides.rightOpposite !== null)
    facts.push({ kind: "odd", side: "right", opposite: sides.rightOpposite });
  if (sides.frontEnds !== null)
    facts.push({ kind: "ends", side: "front", opposite: sides.frontEnds });
  if (sides.rightEnds !== null)
    facts.push({ kind: "ends", side: "right", opposite: sides.rightEnds });
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      // The two stickers of the shared corner never match, and the far ends are the bookends.
      if ((i === 2 && j === 0) || (i === 0 && j === 2)) continue;
      if (letters[i] === letters[3 + j])
        facts.push({ kind: "match", front: i, right: j });
    }
  return facts;
}

/**
 * The fewest facts that single a view's pattern out among every pattern of the table:
 * the two shapes always, then whichever fact rules out the most of what is left, until
 * nothing else fits. A test holds that this ends on one case for every pattern.
 */
export function identifyingFacts(
  view: View,
  table: readonly FamilyRow[],
): Fact[] {
  const own = factsOf(view);
  const others = table
    .flatMap((row) => row.patterns)
    .filter((pattern) => pattern.canon !== canonOf(view))
    .map((pattern) => new Set(factsOf(pattern.view).map(factKey)));
  const chosen = own.slice(0, 2);
  let left = others.filter((facts) =>
    chosen.every((fact) => facts.has(factKey(fact))),
  );
  const rest = own.slice(2);
  while (left.length > 0) {
    let best: Fact | null = null;
    let bestLeft = left;
    for (const fact of rest) {
      const key = factKey(fact);
      const after = left.filter((facts) => facts.has(key));
      if (after.length < bestLeft.length) {
        best = fact;
        bestLeft = after;
      }
    }
    if (!best) break;
    chosen.push(best);
    left = bestLeft;
  }
  return chosen;
}
