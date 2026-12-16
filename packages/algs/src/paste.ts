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
  scoringSet,
} from "./base";
import { patternKey, pictureSetup, readKey, size } from "./classify";
import { scoreExecution } from "./execution";
import { closeFrame, fixedFrame } from "./family";
import { counts, type LayerSet, layerSetup, projection } from "./layer-key";
import {
  canonical,
  inverse,
  normalize,
  pairFaces,
  pairSets,
  turns,
} from "./pair-state";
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

// Strip labels only at the ends. A bad token between turns invalidates the line.
export function parseLine(raw: string) {
  if (raw.length > 8192) return null;
  const line = (raw.split("//", 1)[0] ?? "")
    .replace(/[’‘′`]/g, "'")
    .replace(/'2/g, "2")
    // A count after a closing bracket repeats the group, as cubers write it:
    // `(R U R' U')x2`, `) x3`, `)×2`, `) *2`. A rotation after a bracket is a lone
    // letter (`(R U R' U') y`), so `x2` straight after `)` is a repeat.
    .replace(/\)\s*[xX×*]\s*(\d+)(?![\w'])/g, ")$1")
    .replace(/:\s*/g, ": ")
    .replace(/\)\s+(?=\d+\b)/g, ")")
    .trim()
    .replace(/^#?\d+(?:[.)\]:-]|\s+)\s*/, "");
  const token = /(?:[2-5]?[URFDLB]w?|[urfdlbMESxyz])2?'?|\(|\)(?:\*?\d+)?/gy;
  const parts = line.split(/\s+/);
  const label = (s: string) =>
    !/^(?:[2-5]?[URFDLB]w?|[urfdlbMESxyz])2?'?$/.test(s) &&
    !/[()']/.test(s) &&
    (!/^[URFDLBurfdlbMESxyz2w]+$/.test(s) || /^(FR|FL|BR|BL|F2L)$/.test(s));
  while (parts.length) {
    const first = parts[0] as string;
    const wrapped = /^\(([\p{L}]+)\):?$/u.exec(first)?.[1];
    if (!label(wrapped ?? first)) break;
    parts.shift();
  }
  while (
    parts.length &&
    label(parts.at(-1) as string) &&
    /^[\p{L}][\p{L}\d-]+$/u.test(parts.at(-1) as string)
  )
    parts.pop();
  const stack: string[][] = [[]];
  for (const part of parts) {
    token.lastIndex = 0;
    while (token.lastIndex < part.length) {
      const t = token.exec(part)?.[0];
      if (!t) return null;
      if (t === "(") stack.push([]);
      else if (t.startsWith(")")) {
        const group = stack.pop(),
          outer = stack.at(-1),
          n = Number(t.slice(1).replace("*", "") || 1);
        if (
          !outer ||
          !group?.length ||
          !n ||
          outer.length + group.length * n > 256
        )
          return null;
        for (let i = 0; i < n; i++) outer.push(...group);
      } else stack.at(-1)?.push(t.replace("2'", "2"));
      if ((stack.at(-1)?.length ?? 0) > 256) return null;
    }
  }
  return stack.length === 1 && stack[0]?.length ? stack[0].join(" ") : null;
}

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
  const costs: number[] = [];
  for (const f of c.families) {
    let best = Infinity;
    for (const v of f.variants) {
      if (v.retired || !v.requires.every((s) => free.includes(s))) continue;
      // A written U setup is scored as part of the word by ranked().
      const seconds = v.auf
        ? scoreExecution(`${turns[v.auf]} ${v.moves}`, {
            set: scoringSet(set),
            before: 0,
            after: 0,
          }).seconds
        : v.seconds;
      best = Math.min(best, seconds);
    }
    if (Number.isFinite(best)) costs.push(best);
  }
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
    const { seconds } = scoreExecution(
      [turns[auf], moves].filter(Boolean).join(" "),
      { set: profile, before: 0, after: 0 },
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
        const key = projection(db.set, pattern);
        const c = key && db.byKey(key);
        if (c)
          add(
            db.set,
            c,
            held,
            await layerSetup(db.set, c.preferred, held),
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
