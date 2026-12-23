import { cubeState } from "@cubehaus/cube";
import { antiAlg, antiMoves } from "./anti-cll";
import SURVEY from "./candidates/survey.json";
import { scoreExecution } from "./execution";
import { fixedFrame } from "./family";
import { joined } from "./joins";
import { metricsOf } from "./metrics";
import { inverse, simplify } from "./pair-state";
import { isListed, publicMoves, rankedList } from "./rank";
import { startOf } from "./start";
import { applyTwo, facesOf, SOLVED, sameTwo, type Two } from "./two";
import {
  acrossOf,
  classesOf,
  composeTwo,
  inverseTwo,
  membersOf,
  seenKey,
  stateFromKey,
  stateKey,
  type TwoSet,
  upright,
} from "./two-cases";
import { byName, cllName, diagName, shapeOfKey } from "./two-names";
import { cllNote, layerKind, twoNoteRaw } from "./two-notes";
import { distances, SOLVED_UP_TO_U, scrambleTo, solveTwo } from "./two-search";
import type { TrainerCaseData } from "./types";
import { layerFault } from "./written";

/**
 * The 2×2 sets' shipped data, every algorithm and scramble from our own search
 * (two-search.ts) on our own model (two.ts). Build and test time only.
 *
 * For each case (two-cases.ts) every state of it that a turn of the top before the
 * algorithm can show is searched, for the shortest algorithms in R, U and F and those a
 * turn longer; they are ranked by the same score as the 3×3 sets (metrics.ts) and the
 * best three kept. The picture shows the case as its best algorithm expects it. Eight
 * drill scrambles lead to states of the case from a solved cube, each the reverse of a
 * shortest way back, drawn at random (a fixed seed, so the build is the same every time).
 */

const U_TURNS = ["", "U", "U2", "U'"] as const;
const turnU = (k: number) => applyTwo(SOLVED, U_TURNS[k] as string);
const turnD = (k: number) =>
  applyTwo(SOLVED, ["", "D", "D2", "D'"][k] as string);

const isSwap = (set: TwoSet) => set === "two-adj" || set === "two-diag";

/**
 * The goal an algorithm of the set reaches: both faces one colour, or solved (up to a turn
 * of the top, and for a bottom swap of the bottom too, seen with DBL home).
 */
export function goalOf(set: TwoSet): readonly Two[] {
  if (set === "two-oll") return membersOf("two-pbl");
  if (!isSwap(set)) return SOLVED_UP_TO_U;
  return SOLVED_UP_TO_U.flatMap((s) =>
    [0, 1, 2, 3].map((k) => upright(composeTwo(s, turnD(k)))),
  );
}

/** Each case's name, in the order the cases were built in. */
function labelsOf(set: TwoSet, keys: readonly string[]): string[] {
  if (set === "two-cll") return keys.map(cllName);
  if (set === "two-diag") return keys.map(diagName);
  const word = set === "two-oll" ? "OLL" : "PBL";
  const count = new Map<string, number>();
  return keys.map((key, i) => {
    if (set !== "two-adj") return `${word} ${i + 1}`;
    const shape = shapeOfKey(key);
    const n = (count.get(shape) ?? 0) + 1;
    count.set(shape, n);
    return `${shape} ${n}`;
  });
}

// What the surveyed lists print for the set, beside the public lists' first places.
const surveyed = (set: TwoSet): string[] =>
  (SURVEY as Record<string, { moves: string }[]>)[set]?.map((x) => x.moves) ??
  [];
/** A turn of the top at an algorithm's end solves nothing: the 2×2 is solved up to it. */
const closed = (moves: string) => moves.replace(/( U['2]?)+$/, "");

function seeded(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 2 ** 32;
  };
}

/** A class's states as full states (OLL classes are the top's twists alone). */
export const statesOf = (set: TwoSet, keys: readonly string[]) =>
  keys.map((k) =>
    set === "two-oll"
      ? {
          cp: [0, 1, 2, 3, 4, 5, 6, 7],
          co: [...k].map(Number).concat([0, 0, 0, 0]),
        }
      : stateFromKey(k),
  );

type Ranked = {
  moves: string;
  auf: number;
  metrics: ReturnType<typeof metricsOf>;
  aliases?: string[];
};
const byScore = (a: Ranked, b: Ranked) =>
  a.metrics.score - b.metrics.score ||
  a.metrics.moves - b.metrics.moves ||
  (a.moves < b.moves ? -1 : a.moves > b.moves ? 1 : 0);

/** A state of the case drawn at random, as a drill shows it. */
function drawMember(set: TwoSet, shown: Two, rng: () => number): Two {
  const pick = (n: number) => Math.floor(rng() * n);
  let s = composeTwo(shown, turnU(pick(4)));
  if (set === "two-oll") {
    // Any places for the pieces: the twists alone make the case.
    const shuffle = (items: number[]) => {
      for (let i = items.length - 1; i > 0; i--) {
        const j = pick(i + 1);
        [items[i], items[j]] = [items[j] as number, items[i] as number];
      }
      return items;
    };
    const top = shuffle([0, 1, 2, 3]);
    const low = shuffle([4, 5, 7]);
    s = {
      cp: [...top, low[0], low[1], 6, low[2]] as number[],
      co: [...s.co],
    };
    return s;
  }
  s = composeTwo(turnU(pick(4)), s);
  if (isSwap(set)) {
    // A turn of the bottom after, and the cube held turned about the vertical.
    s = upright(composeTwo(s, turnD(pick(4))));
    const y = applyTwo(SOLVED, "U D'");
    for (let k = pick(4); k > 0; k--)
      s = upright(composeTwo(composeTwo(inverseTwo(y), s), y));
    return s;
  }
  if (set === "two-pbl")
    s = upright(composeTwo(composeTwo(turnD(pick(4)), s), turnD(pick(4))));
  return s;
}

export type BuiltTwo = {
  set: TwoSet | "two-anti";
  candidates: number;
  cases: (TrainerCaseData & { scrambles: string[] })[];
};

export function buildTwo(
  set: TwoSet,
  tables?: { goal: Uint8Array; exact: Uint8Array },
): BuiltTwo {
  const goal = tables?.goal ?? distances(goalOf(set));
  const exact = tables?.exact ?? distances([SOLVED]);
  // Every class but the solved one (the bottom swaps have none).
  const solved = seenKey(set, SOLVED);
  const classes = classesOf(set).filter((c) => !c.includes(solved));
  let candidates = 0;
  const built = classes.map((keys) => {
    // Every state of the case, each with its best algorithms from it as it stands.
    let best: { shown: Two; algs: Ranked[] } | null = null;
    for (const s of statesOf(set, keys)) {
      const algs = solveTwo(goal, s, { extra: 1, limit: 60 }).map((moves) => ({
        moves,
        auf: 0,
        metrics: metricsOf(moves),
      }));
      algs.sort(byScore);
      const top = algs[0];
      if (!top) continue;
      if (
        !best ||
        byScore(top, best.algs[0] as Ranked) < 0 ||
        (byScore(top, best.algs[0] as Ranked) === 0 &&
          stateKey(s) < stateKey(best.shown))
      )
        best = { shown: s, algs };
    }
    if (!best) throw new RangeError(`${set}: a case with no algorithm`);
    // The case as its best algorithm expects it, and the others from each turn of the top.
    const ranked: Ranked[] = [];
    for (let k = 0; k < 4; k++) {
      const from = composeTwo(best.shown, turnU(k));
      for (const moves of solveTwo(goal, from, { extra: 1, limit: 60 })) {
        candidates++;
        ranked.push({ moves, auf: k, metrics: metricsOf(moves) });
      }
    }
    ranked.sort(byScore);
    const kept: Ranked[] = [];
    for (const a of ranked)
      if (!kept.some((k) => k.moves === a.moves) && kept.length < 3)
        kept.push(a);
    const shown = best.shown;
    const id = `${set}-${stateKey(best.shown)}`;
    const targets = goalOf(set);
    const known = new Set(publicMoves(id));
    const printed: Ranked[] = [];
    for (const word of surveyed(set)) {
      // Some lists print an execution and the turns that undo its end in one line.
      const moves = closed(joined(word));
      if (known.has(moves) || layerFault(moves)) continue;
      // Written with a turn of the whole cube or a wide turn: the same turns held still.
      const flat = fixedFrame(moves).join(" ");
      if (!/^[URFDLB2' ]+$/.test(flat)) continue;
      const k = U_TURNS.findIndex((pre) => {
        const end = upright(
          applyTwo(shown, [pre, flat].filter(Boolean).join(" ")),
        );
        return targets.some((g) => sameTwo(g, end));
      });
      if (k < 0) continue;
      known.add(moves);
      printed.push({ moves, auf: k, metrics: metricsOf(moves) });
      candidates++;
    }
    for (const moves of publicMoves(id)) {
      const faces = facesOf(applyTwo(SOLVED, moves)),
        stickers = cubeState(2, moves);
      if (
        Object.entries(stickers).some(
          ([face, cells]) => cells.join("") !== faces[face]?.join(""),
        )
      )
        throw Error(`Model disagreement: ${moves}`);
      const k = U_TURNS.findIndex((pre) => {
        const end = applyTwo(shown, [pre, moves].filter(Boolean).join(" "));
        return targets.some((g) => sameTwo(g, end));
      });
      if (k < 0) throw Error(`${id}: ${moves}`);
      ranked.push({ moves, auf: k, metrics: metricsOf(moves) });
      candidates++;
    }
    return {
      shown: best.shown,
      keys,
      legacy: kept[0] as Ranked,
      selection: tidy(
        rankedList(set, id, ranked, kept, 3, {
          established: publicMoves(id)[0],
          isPublic: isListed,
          listLeads: true,
        }),
        printed,
      ),
    };
  });
  // Our own order: fewer turns first, then the state.
  built.sort(
    (a, b) =>
      byScore(a.legacy, b.legacy) ||
      (stateKey(a.shown) < stateKey(b.shown) ? -1 : 1),
  );
  // A note is kept only where no other case shows the same words from any side.
  const cllLike = set === "two-cll" || isSwap(set);
  const seenNotes = cllLike
    ? []
    : built.map(
        (c) =>
          new Set(
            statesOf(set, c.keys).map(
              (s) => twoNoteRaw(set as "two-oll" | "two-pbl", s).en,
            ),
          ),
      );
  const noteOf = (i: number, shown: Two) => {
    // CLL: the plainest facts that single the case out (two-notes.ts).
    if (cllLike) {
      const others = built.flatMap((c, j) =>
        j === i ? [] : statesOf(set, c.keys),
      );
      const note = cllNote(shown, others);
      return note ? { en: note.en, ru: note.ru } : null;
    }
    const note = twoNoteRaw(set as "two-oll" | "two-pbl", shown);
    return seenNotes.some((notes, j) => j !== i && notes.has(note.en))
      ? null
      : note;
  };
  const rng = seeded(set.length * 7919);
  const labels = labelsOf(
    set,
    built.map((c) => stateKey(c.shown)),
  );
  const cases = built.map((c, i) => {
    const label = labels[i] as string;
    const scrambles: string[] = [];
    for (let n = 0; n < 8; n++)
      scrambles.push(scrambleTo(exact, drawMember(set, c.shown, rng), rng()));
    const setupFor = (a: Ranked) => {
      const start = startOf(a, "whole");
      const wanted = applyTwo(
        c.shown,
        [U_TURNS[start.turns], ...Array(start.rotation).fill("U D'")].join(" "),
      );
      const back = inverse(start.moves);
      if (
        /^[URFDLB2' ]+$/.test(back) &&
        sameTwo(applyTwo(SOLVED, back), wanted)
      )
        return a;
      // An OLL solution may leave both layers permuted. Build the actual
      // picture from solved instead of assuming it only needs a final U.
      return {
        ...a,
        setup: simplify(
          [
            scrambleTo(exact, c.shown, 0),
            U_TURNS[start.turns],
            ...Array(start.rotation).fill("U D'"),
          ]
            .filter(Boolean)
            .join(" "),
        ),
      };
    };
    return {
      id: `${set}-${stateKey(c.shown)}`,
      label,
      group: groupOf(set, c.shown),
      state: stateKey(c.shown),
      algs: c.selection.algs.map(setupFor),
      ...(c.selection.retiredAlgs
        ? { retiredAlgs: c.selection.retiredAlgs.map(setupFor) }
        : {}),
      recognise: noteOf(i, c.shown),
      subsets: [],
      scrambles,
    };
  });
  if (cllLike) cases.sort((a, b) => byName(a.label, b.label));
  return { set, candidates, cases };
}

/**
 * Adds what the surveyed lists print and puts it above what only our search found, and
 * drops a closing turn of the top, which stays as the row's other spelling. The default
 * stays first.
 */
function tidy(
  { algs, retiredAlgs = [] }: { algs: Ranked[]; retiredAlgs?: Ranked[] },
  printed: readonly Ranked[],
) {
  const [first, ...rest] = algs;
  const cost = (a: Ranked) =>
    scoreExecution(a.moves, { set: "two-cll" }).seconds;
  const rows: Ranked[] = [];
  for (const alg of [
    first as Ranked,
    ...[...rest.filter((a) => isListed(a.moves)), ...printed].sort(
      (a, b) => cost(a) - cost(b),
    ),
    ...rest.filter((a) => !isListed(a.moves)),
  ]) {
    const moves = closed(alg.moves);
    const same = rows.find((r) => r.moves === moves);
    const spelt = moves === alg.moves ? [] : [alg.moves];
    if (same) same.aliases = [...(same.aliases ?? []), ...spelt];
    else
      rows.push({
        ...alg,
        moves,
        metrics: metricsOf(moves),
        ...(spelt.length ? { aliases: spelt } : {}),
      });
  }
  const listed = (moves: string) =>
    rows.some((r) => r.moves === moves || r.aliases?.includes(moves));
  const kept = retiredAlgs.filter((a) => !listed(a.moves));
  return kept.length ? { algs: rows, retiredAlgs: kept } : { algs: rows };
}

/**
 * Anti-CLL (anti-cll.ts): every EG-2 case again, solved with the algorithms of the CLL case
 * one swap away, each in the order CLL lists it. The case is drawn as CLL's own is held, and
 * both sets learn how much longer this way is.
 */
export function buildAnti(
  cll: BuiltTwo,
  diag: BuiltTwo,
  exact: Uint8Array,
): BuiltTwo {
  const goal = goalOf("two-diag");
  const classes = classesOf("two-diag");
  const all = classes.map((keys) => statesOf("two-diag", keys));
  const rng = seeded("two-anti".length * 7919);
  const seconds = (moves: string) =>
    scoreExecution(moves, { set: "two-diag" }).seconds;
  const cases = diag.cases.map((twin) => {
    const from = cll.cases.find((c) => c.label === twin.label);
    const at = classes.findIndex((keys) => keys.includes(twin.state));
    const shown = from
      ? acrossOf(stateFromKey(from.state))
      : stateFromKey(twin.state);
    if (!classes[at]?.includes(stateKey(shown))) throw Error(twin.id);
    const played = (alg: TrainerCaseData["algs"][number]) => {
      const one = { ...antiAlg(alg), setup: "" };
      const aliases = (alg.aliases ?? [])
        .map(antiMoves)
        .filter((moves) => moves !== one.moves);
      const flat = fixedFrame(one.moves).join(" ");
      const end = upright(
        applyTwo(shown, [U_TURNS[one.auf], flat].filter(Boolean).join(" ")),
      );
      if (!goal.some((g) => sameTwo(g, end)))
        throw Error(`${twin.id} ${one.moves}`);
      const start = startOf(one, "whole");
      const wanted = [
        U_TURNS[start.turns],
        ...Array(start.rotation).fill("U D'"),
      ].join(" ");
      const back = inverse(start.moves);
      const { setup: _, ...rest } = one;
      return {
        ...rest,
        ...(aliases.length ? { aliases } : {}),
        ...(/^[URFDLB2' ]+$/.test(back) &&
        sameTwo(applyTwo(SOLVED, back), applyTwo(shown, wanted))
          ? {}
          : {
              setup: simplify(
                [scrambleTo(exact, shown, 0), wanted].filter(Boolean).join(" "),
              ),
            }),
      };
    };
    const unique = (list: ReturnType<typeof played>[]) =>
      list.filter((a, i) => list.findIndex((b) => b.moves === a.moves) === i);
    const algs = unique(
      from
        ? from.algs.map(played)
        : twin.algs.map(({ moves, auf, metrics }) => ({ moves, auf, metrics })),
    );
    const retired = unique((from?.retiredAlgs ?? []).map(played)).filter(
      (a) => !algs.some((b) => b.moves === a.moves),
    );
    const mine = algs[0]?.moves as string;
    const theirs = twin.algs[0]?.moves as string;
    const swap = {
      cll: from?.id ?? null,
      label: from?.label ?? null,
      turns: metricsOf(mine).moves - metricsOf(theirs).moves,
      seconds: Number((seconds(mine) - seconds(theirs)).toFixed(2)),
    };
    twin.swap = swap;
    const note = cllNote(shown, all.filter((_, i) => i !== at).flat());
    const scrambles: string[] = [];
    for (let n = 0; n < 8; n++)
      scrambles.push(
        scrambleTo(exact, drawMember("two-diag", shown, rng), rng()),
      );
    return {
      id: `two-anti-${twin.id.slice("two-diag-".length)}`,
      label: twin.label,
      group: twin.group,
      state: stateKey(shown),
      algs,
      ...(retired.length ? { retiredAlgs: retired } : {}),
      recognise: note ? { en: note.en, ru: note.ru } : null,
      subsets: [],
      swap,
      scrambles,
    };
  });
  return {
    set: "two-anti",
    candidates: cases.reduce((n, c) => n + c.algs.length, 0),
    cases,
  };
}

/** The case's group: how many top stickers face up (OLL), each layer's kind (PBL). */
export function groupOf(set: TwoSet, s: Two): string {
  const up = s.co.slice(0, 4).filter((o) => o === 0).length;
  if (set === "two-oll") return `${up} up`;
  if (set === "two-cll" || isSwap(set))
    return up === 4 ? "oriented" : `${up} up`;
  const kind = (layer: "top" | "bottom") =>
    ({ 4: "whole", 1: "bar", 0: "none" })[layerKind(s, layer)];
  return `${kind("top")}-${kind("bottom")}`;
}

/** The data file's text. */
export function renderTwo(built: BuiltTwo): string {
  const name = built.set.replaceAll("-", "_").toUpperCase();
  return [
    "// Generated by pnpm -C packages/algs score. Do not edit.",
    `// ${built.candidates} verified and searched candidates.`,
    'import type { TrainerCaseData } from "../types";',
    "",
    `export const ${name}: readonly (TrainerCaseData & { scrambles: readonly string[] })[] = ${JSON.stringify(
      built.cases,
      null,
      2,
    )};`,
    "",
  ].join("\n");
}
