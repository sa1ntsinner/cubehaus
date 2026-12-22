import { cubeState } from "@cubehaus/cube";
import {
  crossSolved,
  SLOTS,
  type Slot,
  slotsSolved,
} from "@cubehaus/cube/pieces";
import {
  baseSets,
  type Entry,
  loadBase,
  loadLayer,
  type PersonalSet,
  ranked,
  scoringSet,
} from "./base";
import { patternKey, pictureSetup, readKey, size } from "./classify";
import { scoreExecution } from "./execution";
import { closeFrame, fixedFrame } from "./family";
import {
  alignedProjection,
  counts,
  type LayerSet,
  layerSetup,
} from "./layer-key";
import {
  canonical,
  inverse,
  normalize,
  pairFaces,
  pairSets,
  turns,
} from "./pair-state";
import { parseLine } from "./parse-line";
import { applyTwo, SOLVED } from "./two";
import {
  composeTwo,
  inverseTwo,
  stateFromKey,
  stateKey,
  type TwoSet,
  upright,
} from "./two-cases";
import { kpuzzle } from "./verify";

export type PasteMatch = {
  set: PersonalSet;
  caseId: string;
  moves: string;
  auf: number;
  slot?: Slot | undefined;
  requires: Slot[];
  rank: number;
  seconds: number;
  bestSeconds: number | null;
};
export type PasteRow = { line: number; matches: PasteMatch[] } & (
  | { status: "unreadable" }
  | { status: "recognised" }
  | {
      status: "unknown";
      moves: string;
      crossSolved: boolean | null;
      affectedSlots: Slot[];
      reductions: { size: number; mixedCentres: number }[];
    }
);

export { parseLine };

// Index the allowable end states backwards instead of replaying every picture.
const twoSets = [
  "two-cll",
  "two-oll",
  "two-pbl",
  "two-adj",
  "two-diag",
] as const;
async function twoIndex(set: TwoSet) {
  const starts = new Map<string, { c: Entry; auf: number }[]>();
  for (const c of (await loadBase(set)).cases)
    for (const [auf, u] of turns.entries()) {
      const start = applyTwo(stateFromKey(c.state), u);
      const key = set === "two-oll" ? start.co.join("") : stateKey(start);
      const list = starts.get(key) ?? [];
      list.push({ c, auf });
      starts.set(key, list);
    }
  const targets =
    set === "two-oll"
      ? []
      : turns.flatMap((u) => {
          const top = applyTwo(SOLVED, u);
          return set === "two-adj" || set === "two-diag"
            ? turns.map((d) =>
                upright(composeTwo(top, applyTwo(SOLVED, d.replace("U", "D")))),
              )
            : [top];
        });
  return { set, starts, targets };
}
const two = Promise.all(twoSets.map(twoIndex));
const layerSets = Object.keys(counts) as LayerSet[];
const layers = Promise.all(layerSets.map(loadLayer));
const ordinary = baseSets.filter((s) => size(s) === 3 && !s.startsWith("f2l"));
const large = baseSets.filter((s) => size(s) > 3);

// Cache only public picture costs. User strings stay in the current call.
const prices = new WeakMap<Entry, Map<string, number[]>>();
function pictureCosts(set: PersonalSet, c: Entry, free: Slot[]) {
  const key = free.join("-");
  const cache = prices.get(c) ?? new Map<string, number[]>();
  const found = cache.get(key);
  if (found) return found;
  // The paste rank compares execution time even when the catalogue is
  // ordered by independent listings. Compare the same family winners.
  const costs = ranked(scoringSet(set), c, "fast", free).map((r) => r.cost);
  costs.sort((a, b) => a - b);
  cache.set(key, costs);
  prices.set(c, cache);
  return costs;
}
function reductions(word: string) {
  return [4, 5].flatMap((size) => {
    if (!normalize(word, size)) return [];
    const faces = Object.values(cubeState(size, inverse(word)));
    const mixedCentres = faces.filter((face) =>
      face.some((colour, i) => {
        const row = Math.floor(i / size),
          column = i % size;
        return (
          row > 0 &&
          column > 0 &&
          row < size - 1 &&
          column < size - 1 &&
          colour !== face[size + 1]
        );
      }),
    ).length;
    return [{ size, mixedCentres }];
  });
}

async function inspect(word: string) {
  const matches: PasteMatch[] = [];
  function add(
    set: PersonalSet,
    c: Entry,
    moves: string,
    auf: number,
    slot?: Slot,
    requires: Slot[] = [],
  ) {
    if (auf < 0) return;
    const profile = scoringSet(set);
    const listed = c.families[0]?.sourceCount !== undefined;
    const { seconds } = scoreExecution(
      listed ? moves : [turns[auf], moves].filter(Boolean).join(" "),
      { set: profile, before: listed ? auf : 0, after: 0 },
    );
    const base = pictureCosts(set, c, requires);
    matches.push({
      set,
      caseId: c.id,
      moves,
      auf,
      slot,
      requires,
      seconds,
      rank: 1 + base.filter((b) => b < seconds).length,
      bestSeconds: base[0] ?? null,
    });
  }
  let cross: boolean | null = null;
  let affectedSlots: Slot[] = [];
  const bigWord = word.replace(/[urfdlb]/g, (f) => `${f.toUpperCase()}w`);
  if (/w|(?:^| )\d/.test(bigWord) && !/[MES]/.test(word)) {
    for (const set of large) {
      if (!normalize(bigWord, size(set))) continue;
      const key = await readKey(set, bigWord);
      const c = key && (await loadBase(set)).byKey(key);
      if (c) add(set, c, bigWord, await pictureSetup(set, c, bigWord));
    }
  }
  if (!/(?:^| )\d/.test(word)) {
    const flat = fixedFrame(word).join(" ");
    if (flat && /^[URFDLB2' ]+$/.test(flat)) {
      const back = inverseTwo(applyTwo(SOLVED, flat));
      for (const { set, targets, starts } of await two) {
        const hits = new Map<Entry, number>();
        // PBL allows any permutation within each layer with DBL fixed.
        // Only the twists and layer membership need to match backwards.
        if (
          set === "two-oll" &&
          back.cp[6] === 6 &&
          back.cp.every((p, i) => Math.floor(p / 4) === Math.floor(i / 4))
        ) {
          const key = back.co.join("");
          for (const { c, auf } of starts.get(key) ?? [])
            hits.set(c, Math.min(auf, hits.get(c) ?? 4));
        }
        for (const t of targets)
          for (const { c, auf } of starts.get(stateKey(composeTwo(t, back))) ??
            [])
            hits.set(c, Math.min(auf, hits.get(c) ?? 4));
        for (const [c, auf] of hits) add(set, c, word, auf);
      }
    }
    const held = closeFrame(word);
    const state = cubeState(3, inverse(held));
    cross = crossSolved(state);
    const done = slotsSolved(state);
    affectedSlots = SLOTS.filter((s) => !done.includes(s));
    if (cross)
      for (const slot of affectedSlots) {
        const set = pairSets[slot];
        const p = canonical(pairFaces(state, slot));
        const c = (await loadBase(set)).byKey(p.key);
        const first = c?.families[0]?.variants[0];
        if (c && first)
          add(
            set,
            c,
            held,
            (8 - p.auf + first.auf - (first.setup ?? 0)) % 4,
            slot,
            affectedSlots.filter((s) => s !== slot),
          );
      }
    const pattern = (await kpuzzle()).defaultPattern().applyAlg(inverse(held));
    const setups = new Map<string, number>();
    for (const set of ordinary) {
      if (
        set !== "cmll" &&
        (!cross ||
          (set.startsWith("ls-") ? done.length !== 3 : done.length !== 4))
      )
        continue;
      const key = patternKey(set, pattern);
      const c = key && (await loadBase(set)).byKey(key);
      if (!c) continue;
      const moves = set === "cmll" || set === "ollcp" ? held : word;
      const goal = set.replace(/^oh-/, "").replace(/-right$/, "") + c.state;
      const auf = setups.get(goal) ?? (await pictureSetup(set, c, moves));
      setups.set(goal, auf);
      add(set, c, moves, auf, set.startsWith("ls-") ? "FR" : undefined);
    }
    if (cross && done.length >= 3)
      for (const db of await layers) {
        const key = alignedProjection(db.set, pattern);
        const c = key && db.byKey(key);
        if (c)
          add(
            db.set,
            c,
            held,
            await layerSetup(db.set, c.pictureMoves ?? c.preferred, held),
            db.set === "zbll" ? undefined : "FR",
          );
      }
  }
  return matches.length
    ? { status: "recognised" as const, matches }
    : {
        status: "unknown" as const,
        moves: word,
        crossSolved: cross,
        affectedSlots,
        reductions:
          cross === null || bigWord.includes("w") ? reductions(bigWord) : [],
        matches,
      };
}

export async function pasteAlgorithms(block: string): Promise<PasteRow[]> {
  const cache = new Map<string, Awaited<ReturnType<typeof inspect>>>();
  const rows: PasteRow[] = [];
  for (const [i, raw] of block.split(/\r\n?|\n/).entries()) {
    const line = i + 1,
      word = parseLine(raw);
    if (!word || !normalize(word, 5)) {
      rows.push({ line, status: "unreadable", matches: [] });
      continue;
    }
    const result = cache.get(word) ?? (await inspect(word));
    cache.set(word, result);
    rows.push({ line, ...result });
  }
  return rows;
}
