import { mirrorAlg } from "@cubehaus/scramble/f2l-state";
import { lastLayerCases, stickersOf } from "@cubehaus/scramble/last-layer";
import {
  fromKey,
  type LastLayer,
  llKey,
  turnAfter,
} from "@cubehaus/scramble/last-layer-state";
import CURATED from "./candidates/curated.json";
import REVIEW from "./candidates/review-search.json";
import SHIPPED_BEFORE from "./candidates/shipped-before.json";
import { collCases } from "./coll";
import { collWords } from "./collwords";
import { metricsOf, tidy } from "./metrics";
import { noteFor } from "./notes";
import { rank } from "./rank";
import { layerSetups } from "./setup-build";
import { mirrorUses, usesOf } from "./solves";
import type { TrainerCaseData } from "./types";
import { counter } from "./used";
import {
  caseOf,
  memberState,
  type SetId,
  type Verdict,
  verify,
} from "./verify";

/**
 * Builds a set's shipped data from its candidates: each is verified (verify.ts) and the
 * failures are dropped with their reason. The original source order fixes the
 * picture and its recognition notes. Execution ranking happens after that, using
 * the AUF from the picture. Test and build time only.
 */
export type BuiltAlg = TrainerCaseData["algs"][number];
export type BuiltCase = {
  id: string;
  label: string;
  group: string;
  /** The case's member as its main algorithm expects it (llKey digits). */
  state: string;
  algs: BuiltAlg[];
  retiredAlgs?: BuiltAlg[];
  recognise: { en: string; ru: string } | null;
  idea?: { en: string; ru: string } | null;
  subsets: string[];
};
export type BuiltSet = {
  set: SetId | OneHandedSet | "f2l" | "f2l-left" | "f2l-back" | "f2l-back-left";
  candidates: number;
  rejected: { label: string; alg: string; reason: string }[];
  cases: BuiltCase[];
  /** Leads that gave way to a writing solvers use (solves.ts), by case. */
  outused?: Record<string, string>;
};

/** The one-handed sets: PLL and OLL for the left hand, and each in the mirror. */
export type OneHandedSet =
  | "oh-pll"
  | "oh-oll"
  | "oh-pll-right"
  | "oh-oll-right";

/** At most this many algorithms a case: the most used, then the alternatives. */
export const ALGS_A_CASE = 8;

type Entry = {
  id: string;
  key: string;
  label: string;
  group: string;
  subsets: string[];
};

const PLL_GROUPS: Record<string, string> = {
  Ua: "edges",
  Ub: "edges",
  H: "edges",
  Z: "edges",
  Aa: "corners",
  Ab: "corners",
  E: "corners",
  T: "adjacent",
  F: "adjacent",
  Ja: "adjacent",
  Jb: "adjacent",
  Ra: "adjacent",
  Rb: "adjacent",
  Ga: "g",
  Gb: "g",
  Gc: "g",
  Gd: "g",
  Na: "diagonal",
  Nb: "diagonal",
  V: "diagonal",
  Y: "diagonal",
};

/**
 * 2-look OLL: the three edge cases learnt first (a dot, a line, an L: OLL 2, 45 and 44, the
 * usual first-look algorithms), then the seven corner cases with a cross (21 to 27).
 */
const TWO_LOOK = [2, 44, 45, 21, 22, 23, 24, 25, 26, 27].map((n) => `OLL ${n}`);
/**
 * 2-look PLL: the corners first with T (two corners side by side) or Y (two across), then
 * the edges with Ua, Ub, H or Z.
 */
const TWO_LOOK_PLL = ["T", "Y", "Ua", "Ub", "H", "Z"];

function entriesOf(set: SetId): Entry[] {
  const { oll, pll } = lastLayerCases();
  if (set === "oll")
    return oll
      .filter((c) => c.label !== "OLL skip")
      .map((c) => ({
        id: c.id,
        key: c.id.slice(4),
        label: c.label,
        group: c.group,
        subsets: TWO_LOOK.includes(c.label) ? ["2-look"] : [],
      }));
  if (set === "coll")
    return collCases().map((c) => ({
      id: `coll-${c.key}`,
      key: c.key,
      label: c.label,
      group: c.group,
      subsets: [],
    }));
  if (set === "pll")
    return pll
      .filter((c) => c.label !== "PLL skip")
      .map((c) => ({
        id: c.id,
        key: c.id.slice(4),
        label: c.label,
        group: PLL_GROUPS[c.label] as string,
        subsets: TWO_LOOK_PLL.includes(c.label) ? ["2-look"] : [],
      }));
  throw new Error(`No entries for ${set} yet`);
}

type ReviewRow = { friendly: string[] };

/**
 * The algorithm review's finger-friendly finds (review-algs.test.ts, in U R F D L): the best
 * by score that the set's verifier accepts goes first when it scores at least 2 below the
 * main algorithm; the three kept before stay after it, so an algorithm someone chose as
 * theirs is still there.
 */
async function _withReview(
  best: BuiltAlg[],
  id: string,
  check: (alg: string) => Promise<Verdict>,
): Promise<BuiltAlg[]> {
  const main = best[0];
  const rows = Object.values(
    REVIEW as Record<string, Record<string, ReviewRow>>,
  );
  const found = rows.find((r) => r[id])?.[id]?.friendly ?? [];
  if (!main) return best;
  const ranked = found
    .map(tidy)
    .filter((alg) => !best.some((b) => b.moves === alg))
    .map((alg) => ({ moves: alg, metrics: metricsOf(alg) }))
    .sort(
      (a, b) =>
        a.metrics.score - b.metrics.score ||
        a.metrics.moves - b.metrics.moves ||
        (a.moves < b.moves ? -1 : 1),
    );
  for (const r of ranked) {
    if (r.metrics.score > main.metrics.score - 2) break;
    const verdict = await check(r.moves);
    if (verdict.ok) return [{ ...r, auf: verdict.auf }, ...best];
  }
  return best;
}

/** `state` after `k` U turns before an algorithm: the state the algorithm then solves. */
export function turned(state: LastLayer, k: number): LastLayer {
  let s = state;
  for (let i = 0; i < k; i++) s = turnAfter(s);
  return s;
}

/** The written candidates of a set, by case label, the most used first. */
export const curated = (
  name: "pll" | "oll" | "coll" | "oh-pll" | "oh-oll",
): Readonly<Record<string, readonly string[]>> =>
  (CURATED as Record<string, Record<string, string[]>>)[name] ?? {};

/**
 * The left-hand lists seen in the mirror, for the right hand: a case's algorithms are the
 * mirror images of the algorithms of the case it mirrors (Ja's are Jb's, R become L').
 * Which case a mirrored algorithm solves is read from its inverse (caseOf), not assumed.
 */
export async function mirrored(
  set: "pll" | "oll",
  lists: Readonly<Record<string, readonly string[]>>,
): Promise<Record<string, string[]>> {
  const entries = entriesOf(set);
  const out: Record<string, string[]> = {};
  for (const algs of Object.values(lists))
    for (const alg of algs) {
      const moves = mirrorAlg(tidy(alg));
      const key = await caseOf(set, moves);
      const label = entries.find((e) => e.key === key)?.label;
      if (!label) continue;
      const list = out[label] ?? [];
      list.push(moves);
      out[label] = list;
    }
  return out;
}

/** One-handed counts of a case: the other hand's solvers turn the mirror of it. */
async function oneHanded(set: SetId, name: BuiltSet["set"], c: BuiltCase) {
  const main = c.algs[0];
  if (!main) return undefined;
  const right = name.endsWith("-right");
  const other = right ? name.replace("-right", "") : `${name}-right`;
  const uses = async (of: string, words: string[]) => {
    const key = await caseOf(set, words[0] as string);
    return usesOf(
      `${of}-${key}`,
      "one",
      words,
      async (word) => (await caseOf(set, word)) === key,
    );
  };
  const words = c.algs.map((a) => a.moves);
  return counter(
    await uses(name, words),
    mirrorUses(await uses(other, words.map(mirrorAlg))),
  );
}

export async function buildSet(
  set: SetId,
  /** The set the data is for, when not `set` itself: a one-handed set and its lists. */
  as: {
    name: BuiltSet["set"];
    lists: Readonly<Record<string, readonly string[]>>;
  } = { name: set, lists: curated(set) },
  /**
   * COLL: cases whose main algorithm is not the first listed but a later one, by label.
   * The picture stands as the main algorithm expects it, and at some angles a case reads
   * like its twin; such a case takes its first algorithm whose angle tells it apart.
   */
  later: Readonly<Record<string, number>> = {},
): Promise<BuiltSet> {
  const rejected: BuiltSet["rejected"] = [];
  let candidates = 0;
  const entries = entriesOf(set);
  const cases: BuiltCase[] = [];
  /** Each case's first listed algorithm that solves it: the list's most used. */
  const firstListed = new Map<string, string>();
  // What cubehaus shipped before the public lists, kept at the end of them, is not a
  // public-list algorithm (candidates/shipped-before.json). The one-handed lists are
  // the sheets' and the listed R, U algorithms: all public.
  const own = new Set(
    as.name === set
      ? Object.values(
          (SHIPPED_BEFORE as Record<string, Record<string, string[]>>)[set] ??
            {},
        ).flat()
      : [],
  );
  for (const entry of entries) {
    const all = [...new Set((as.lists[entry.label] ?? []).map(tidy))];
    const kept: BuiltAlg[] = [];
    for (const alg of all) {
      candidates++;
      const verdict = await verify(set, entry.key, alg);
      if (verdict.ok)
        kept.push({ moves: alg, auf: verdict.auf, metrics: metricsOf(alg) });
      else rejected.push({ label: entry.label, alg, reason: verdict.reason });
    }
    const listed = kept;
    if (listed[0])
      firstListed.set(
        as.name === set ? entry.id : `${as.name}-${entry.key}`,
        listed[0].moves,
      );
    const from = later[entry.label] ?? 0;
    const best = from
      ? [
          ...listed.slice(from, from + 1),
          ...listed.filter((_, i) => i !== from),
        ]
      : listed;
    const member = memberState(set, entry.key);
    const main = best[0];
    // Shown as the main algorithm expects it; every other algorithm's AUF is counted from
    // there.
    const base = main ? main.auf : 0;
    const shown = turned(member, base);
    const recognise =
      set === "coll" && main
        ? collWords(
            entry.group as Parameters<typeof collWords>[0],
            stickersOf(shown),
          )
        : null;
    cases.push({
      id: as.name === set ? entry.id : `${as.name}-${entry.key}`,
      label: entry.label,
      group: entry.group,
      state: llKey(shown),
      algs: best.map((a) => ({ ...a, auf: (a.auf - base + 4) % 4 })),
      recognise,
      subsets: entry.subsets,
    });
  }
  // Two cases of one shape whose words read the same are told apart by one pair of
  // corner stickers that match on one and on no twin; without such a pair, neither gets
  // words.
  if (set === "coll") {
    const pictures = new Map(
      cases.map((c) => [c, stickersOf(fromKey(c.state))] as const),
    );
    const first = new Map(cases.map((c) => [c, c.recognise?.en] as const));
    for (const c of cases) {
      const twins = cases.filter(
        (o) => o !== c && o.group === c.group && first.get(o) === first.get(c),
      );
      if (twins.length > 0)
        c.recognise = collWords(
          c.group as Parameters<typeof collWords>[0],
          pictures.get(c) as string,
          twins.map((o) => pictures.get(o) as string),
        );
    }
  }
  // PLL and OLL: one line of facts from the sticker model that tells the case from every
  // other case of the set met from any side (notes.ts).
  if (set === "pll" || set === "oll") {
    const pictures = new Map(
      cases.map((c) => {
        const state = fromKey(c.state);
        return [
          c,
          [0, 1, 2, 3].map((k) => stickersOf(turned(state, k))),
        ] as const;
      }),
    );
    for (const c of cases) {
      const others = cases
        .filter((o) => o !== c)
        .flatMap((o) => pictures.get(o) ?? []);
      const note = noteFor(set, pictures.get(c)?.[0] as string, others);
      c.recognise = note ? { en: note.en, ru: note.ru } : null;
    }
  }
  // A COLL case left without words at its main algorithm's angle tries its next one.
  const mute = cases.find(
    (c) =>
      set === "coll" &&
      !c.recognise &&
      (later[c.label] ?? 0) + 1 < c.algs.length,
  );
  if (mute)
    return buildSet(set, as, {
      ...later,
      [mute.label]: (later[mute.label] ?? 0) + 1,
    });
  const outused: Record<string, string> = {};
  for (const c of cases)
    c.algs = rank(as.name, c.id, c.algs, ALGS_A_CASE, {
      used: as.name === set ? undefined : await oneHanded(set, as.name, c),
      outused: (was) => {
        outused[c.id] = was;
      },
      old: c.algs[0]?.moves,
      established: firstListed.get(c.id) ?? c.algs[0]?.moves,
      isPublic: (m) => !own.has(m),
      // The one-handed lists are sheets, not a count of users: the model leads there.
      listLeads: as.name === set,
    });
  return { set: as.name, candidates, rejected, cases, outused };
}

/** The data file's text: a header with the counts, then the cases. */
export function render(built: BuiltSet): string {
  const pool = ["pll", "oll", "coll"].includes(built.set)
    ? "candidates before list expansion"
    : "candidates";
  const lines = [
    "// Generated by pnpm -C packages/algs score. Do not edit.",
    `// ${built.candidates} ${pool}, ${built.rejected.length} rejected:`,
    ...built.rejected.map((r) => `//   ${r.label}: ${r.alg} (${r.reason})`),
    'import type { TrainerCaseData } from "../types";',
    "",
    `export const ${built.set.replaceAll("-", "_").toUpperCase()}: readonly TrainerCaseData[] = ${JSON.stringify(
      layerSetups(built.set, built.cases),
      null,
      2,
    )};`,
    "",
  ];
  return lines.join("\n");
}
