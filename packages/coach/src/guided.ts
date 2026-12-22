import {
  type Entry,
  handSet,
  type LibrarySet,
  loadBase,
  loadLayer,
  type PersonalSet,
  ranked,
  readLastLayer,
  readPair,
  type Style,
  scoringSet,
} from "@cubehaus/algs/base";
import { frontsOf, turnsFor } from "@cubehaus/algs/cross";
import { algRows } from "@cubehaus/algs/rows";
import { layerSeconds, stepSeconds } from "@cubehaus/algs/steps";
import { loadTrainerSet, type SetId } from "@cubehaus/algs/trainer";
import {
  type CubeState,
  cubeState,
  cubeTurn,
  type Face,
  isSolved,
} from "@cubehaus/cube";
import { holdingWithBottom } from "@cubehaus/cube/holding";
import {
  byCentres,
  crossSolved,
  SLOTS,
  type Slot,
  slotsSolved,
} from "@cubehaus/cube/pieces";
import { crossRoutes } from "./cross-coach";
import {
  AUF,
  combineAuf,
  grip,
  inOrder,
  join,
  outerTurns,
  putDown,
  rotateTo,
  seenTurns,
} from "./grip";
import { checkedMoves } from "./reconstruction";
import type { AdviceRequest } from "./solve-advice";

export type GuidedContext = Pick<
  AdviceRequest,
  "holding" | "colours" | "choices" | "style"
> & {
  oneLook?: readonly ("coll" | "zbll")[];
};

export type GuidedState = {
  scramble: string;
  moves: readonly string[];
  cube: CubeState;
  /** Physical colour confirmed so far. Recheck even this after free text. */
  colour: Face | null;
};

type Layer = "oll" | "pll" | "coll" | "zbll";
export type Candidate = {
  step: "cross" | "xcross" | "pair" | Layer | "auf";
  colour: Face;
  slot: Slot | null;
  set: PersonalSet | null;
  caseId: string | null;
  /** Original writing before adjustments, for matching a trainer pick. */
  algorithm: string | null;
  starred: boolean;
  chosen: boolean;
  /** Not for the first screen: what the case's own page keeps folded, a way that needs a
   * slot open, or an X-cross that is not the quickest of its colour. */
  more?: true;
  /** Complete replayable sequence from the current grip. */
  moves: string;
  /** What the time model gives those moves in the person's hands. */
  seconds: number;
  after: GuidedState;
};

export function beginGuided(scramble: string): GuidedState {
  const word = checkedMoves(scramble).join(" ");
  return { scramble: word, cube: cubeState(3, word), moves: [], colour: null };
}

export function applyTyped(state: GuidedState, text: string): GuidedState {
  const added = checkedMoves(text);
  const cube = cubeState(3, added.join(" "), state.cube);
  return { ...state, cube, moves: [...state.moves, ...added] };
}

function option(
  state: GuidedState,
  colour: Face,
  step: Candidate["step"],
  slot: Slot | null,
  moves: string,
  cube: CubeState,
  seconds: number,
): Candidate {
  return {
    step,
    colour,
    slot,
    set: null,
    caseId: null,
    algorithm: null,
    chosen: false,
    starred: false,
    moves,
    seconds,
    after: {
      scramble: state.scramble,
      moves: [...state.moves, ...moves.split(" ").filter(Boolean)],
      colour,
      cube,
    },
  };
}

function openings(
  state: GuidedState,
  { colours, holding, style }: GuidedContext,
) {
  const turns = outerTurns([
    ...state.scramble.split(" ").filter(Boolean),
    ...state.moves,
  ]);
  // Reconstruction follows the person's grip: after a typed inspection their new front is
  // kept. Before it an X-cross stands as the coach names it, from its quickest front, as
  // its slot is called after that.
  const from = state.moves.length ? grip(state.cube) : holding;
  const answers = [...new Set(colours)].map((colour) => {
    const held = holdingWithBottom(from, colour);
    const word = turnsFor(turns, "UF", held).join(" ");
    const fronts = state.moves.length ? [held] : frontsOf(held);
    const { crosses, xcrosses } = crossRoutes(
      { word, held, fronts, crossFronts: [held] },
      4,
      style,
    );
    const made = (
      answer: (typeof crosses)[number],
      step: "cross" | "xcross",
    ) => {
      const moves = join(
        rotateTo(state.cube, answer.holding),
        answer.moves.join(" "),
      );
      const cube = cubeState(3, moves, state.cube);
      const [slot = null] =
        step === "xcross" ? slotsSolved(byCentres(cube)) : [];
      return option(state, colour, step, slot, moves, cube, answer.seconds);
    };
    const [first] = crosses;
    // A shortest cross that brings a pair is that X-cross, told once.
    const turnsOf = ({ moves }: Candidate) =>
      inOrder(seenTurns(moves.split(" ").filter(Boolean))).join(" ");
    const withPair = xcrosses.map(({ answer, near }, i) => ({
      ...made(answer, "xcross"),
      ...(i > 0 || !near ? { more: true as const } : {}),
    }));
    const told = new Set(withPair.filter((x) => !x.more).map(turnsOf));
    return {
      turns: first?.moves.length ?? 0,
      seconds: first?.seconds ?? 0,
      options: [
        ...crosses
          .map((answer) => made(answer, "cross"))
          .filter((cross) => !told.has(turnsOf(cross))),
        ...withPair,
      ],
    };
  });
  return answers
    .sort((a, b) => a.turns - b.turns || a.seconds - b.seconds)
    .flatMap((a) => a.options);
}

let layer: ReturnType<typeof loadLayer> | undefined;
export function zbllBase() {
  layer ??= loadLayer("zbll").catch((error) => {
    layer = undefined;
    throw error;
  });
  return layer;
}

const sides = ["F", "R", "B", "L"] as const;
function finish(cube: CubeState) {
  return AUF.find((u) => isSolved(u ? cubeState(3, u, cube) : cube));
}

type Position = {
  colour: Face;
  rotation: string;
  start: CubeState;
  done: Slot[];
};
type Recognised = { entry: Entry; set: PersonalSet } & (
  | { step: Layer }
  | { step: "pair"; slot: Slot; auf: number; free: Slot[] }
);

/** The writings of a case as its own page lists them: one-handed pairs have no page of
 * their own, so they stand by the time in that hand. */
async function listed(
  set: PersonalSet,
  entry: Entry,
  style: Style,
  free: readonly Slot[],
): Promise<{ moves: string; odd?: true }[]> {
  if (set.startsWith("f2l") && style !== "fast")
    return ranked(set as LibrarySet, entry, style, free).map(
      ({ variant }) => variant,
    );
  const page =
    set === "zbll"
      ? undefined
      : (await loadTrainerSet(set as SetId)).find((c) => c.id === entry.id);
  if (page) return [...page.algs];
  return entry.families.flatMap(({ variants }) =>
    variants.filter(
      (v) => !v.retired && v.requires.every((slot) => free.includes(slot)),
    ),
  );
}

/** The model's seconds for a step, weighed as the coach weighs the person's own. */
function secondsOf(set: PersonalSet, moves: string, style: Style) {
  // A turn of the top and one of the whole cube about it may change places.
  const word = moves.replace(/^(y[2']?) (U[2']?)(?!\S)/, "$2 $1");
  const profile = scoringSet(set);
  return style === "fast"
    ? layerSeconds(profile, word)
    : stepSeconds(word, profile, style).seconds;
}

// Verify the result on the actual position. A saved writing can be custom
// or retired, require an occupied slot, or leave the cube in another grip.
async function algorithms(
  state: GuidedState,
  context: GuidedContext,
  { colour, rotation, start }: Position,
  recognised: Recognised,
) {
  const { step, set, entry } = recognised;
  const pair = recognised.step === "pair" ? recognised : null;
  const result: Candidate[] = [];
  const choice = context.choices?.[`${set}/${entry.id}`];
  const style = context.style ?? "fast";
  const variants = entry.families
    .flatMap((f) => f.variants)
    .filter(
      (v) =>
        !v.retired && (!pair || v.requires.every((s) => pair.free.includes(s))),
    );
  const page = await listed(set, entry, style, pair?.free ?? []);
  const star = { moves: entry.preferred };
  const rows = [star, ...page.filter((alg) => alg.moves !== star.moves)];
  const { folded, all } = algRows(entry.id, rows, star, () => false);
  const shown = new Set(folded.map(({ alg }) => alg.moves));
  // The person's own first, then the star and the page's order, never the fewest moves.
  const writings = new Set([
    choice,
    ...shown,
    ...all.map(({ alg }) => alg.moves),
    ...variants.map((v) => v.moves),
  ]);
  for (const algorithm of writings) {
    if (!algorithm) continue;
    const variant = variants.find((v) => v.moves === algorithm);
    if (!variant && algorithm !== choice) continue;
    if (!variant && !algorithm.split(" ").every((t) => cubeTurn(t, 3)))
      continue;
    const setups =
      pair && variant
        ? [AUF[(pair.auf + (variant.setup ?? 0)) % 4] as string]
        : AUF;
    // A symmetric case can be started from two or four angles.
    const ways: { moves: string; cube: CubeState }[] = [];
    for (const setup of setups) {
      const word = join(setup, algorithm);
      let cube = cubeState(3, word, start);
      const adjust = putDown(cube, colour);
      if (adjust) cube = cubeState(3, adjust, cube);
      let end = "";
      if (pair) {
        // The base already certifies insertion, setup and required slots.
        // Only a saved writing outside this safe list needs a full rescan.
        if (!variant) {
          const held = byCentres(
            cubeState(3, rotateTo(cube, grip(start)), cube),
          );
          const done = slotsSolved(held);
          if (
            !crossSolved(held) ||
            SLOTS.some((s) => !pair.free.includes(s) && !done.includes(s))
          )
            continue;
        }
      } else if (step === "pll" || step === "zbll") {
        const auf = finish(cube);
        if (auf === undefined) continue;
        end = auf;
        if (end) cube = cubeState(3, end, cube);
      } else {
        if (!cube.U.every((c) => c === cube.U[4])) continue;
        if (step === "coll" && !sides.every((f) => cube[f][0] === cube[f][2]))
          continue;
        const held = byCentres(cube);
        if (!crossSolved(held) || slotsSolved(held).length !== 4) continue;
      }
      ways.push({ moves: combineAuf(join(word, adjust, end)), cube });
    }
    const [first, ...others] = ways;
    if (!first) continue;
    // Take the one that costs least, its closing turn of the top included.
    let best = first;
    if (others.length) {
      const cost = ({ moves }: typeof first) => secondsOf(set, moves, style);
      best = ways.reduce((a, b) => (cost(b) < cost(a) - 1e-9 ? b : a));
    }
    const moves = combineAuf(join(rotation, best.moves));
    result.push({
      ...option(
        state,
        colour,
        step,
        pair?.slot ?? null,
        moves,
        best.cube,
        secondsOf(set, moves, style),
      ),
      ...(shown.has(algorithm) || algorithm === choice ? {} : { more: true }),
      set,
      caseId: entry.id,
      algorithm,
      starred: algorithm === entry.preferred,
      chosen: algorithm === choice,
    });
  }
  return result;
}

export async function proposeNext(
  state: GuidedState,
  context: GuidedContext,
): Promise<Candidate[]> {
  if (isSolved(state.cube)) return [];
  if (!state.moves.length && !state.colour) return openings(state, context);
  // A free sequence can jump over any number of steps or undo the cross.
  const allowed = new Set(context.colours);
  const colours =
    state.colour && allowed.has(state.colour)
      ? [state.colour, ...allowed]
      : [...allowed];
  const ready: Position[] = [];
  for (const colour of new Set(colours)) {
    const rotation = putDown(state.cube, colour);
    const start = cubeState(3, rotation, state.cube);
    const held = byCentres(start);
    if (crossSolved(held)) {
      ready.push({ colour, rotation, start, done: slotsSolved(held) });
      if (colour === state.colour) break;
    }
  }
  const current = ready.sort((a, b) => b.done.length - a.done.length)[0];
  if (!current) return openings(state, context);
  const { colour, rotation, start, done } = current;
  const items: Candidate[] = [];
  if (done.length < 4) {
    for (const slot of SLOTS) {
      if (done.includes(slot)) continue;
      const pair = await readPair(start, slot);
      if (!pair) continue;
      const entry = (await loadBase(pair.set)).byId(pair.id);
      if (entry)
        items.push(
          ...(await algorithms(state, context, current, {
            ...pair,
            slot,
            step: "pair",
            entry,
          })),
        );
    }
  } else {
    const cases = readLastLayer(start, context.style);
    if (!cases) return [];
    const steps = new Set<Layer>([
      ...(context.oneLook ?? []),
      cases.oll ? "oll" : "pll",
    ]);
    for (const step of steps) {
      const id = cases[step];
      if (!id) continue;
      const set =
        step === "oll" || step === "pll"
          ? handSet(step, context.style ?? "fast")
          : step;
      const db = set === "zbll" ? await zbllBase() : await loadBase(set);
      const entry = db.byId(id);
      if (entry)
        items.push(
          ...(await algorithms(state, context, current, { step, set, entry })),
        );
    }
    const auf = finish(start);
    if (auf)
      items.push(
        option(
          state,
          colour,
          "auf",
          null,
          join(rotation, auf),
          cubeState(3, auf, start),
          secondsOf("pll", auf, "fast"),
        ),
      );
  }
  return items;
}
