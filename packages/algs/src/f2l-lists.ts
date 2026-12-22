import { SLOTS, type Slot } from "@cubehaus/cube/pieces";
import { mirrorAlg } from "@cubehaus/scramble/f2l-state";
import lists from "./candidates/f2l-lists.json";
import setups from "./candidates/f2l-setups.json";
import survey from "./candidates/survey.json";
import { familyId } from "./family";
import { inspectPair, inverse, pairSets, simplify } from "./pair-state";

type Source = `list${number}`;
export const trustedSource = "list44";
type Listing = {
  sources: Set<Source>;
  direct: Map<string, Source>;
  equivalents: Set<string>;
  ranks: Map<string, number>;
};
type CaseLists = { families: Map<string, Listing>; setups: string[] };

export const mirror = (slot: string) =>
  slot.replace(/[LR]/g, (c) => (c === "L" ? "R" : "L"));
const ring: Slot[] = ["FR", "BR", "BL", "FL"];

// Parts of the old survey came from different chapters of one collection.
function publisher(source: Source): Source {
  if (source === "list5") return "list3";
  if (source === "list22") return "list21";
  return source;
}

// A rotation moves the target as well as the algorithm. Keep the target in
// the key: a two-pair solution need not be listed for both of its pairs.
export function pairLists(slot: Slot, exclude?: Source) {
  const cases = new Map<string, CaseLists>();
  function row(key: string) {
    let c = cases.get(key);
    if (!c) {
      c = { families: new Map(), setups: [] };
      cases.set(key, c);
    }
    return c;
  }
  const ranks = new Map<string, number>();
  for (const from of SLOTS) {
    const set = pairSets[from];
    for (const { moves, source } of [...lists[set], ...survey[set]]) {
      if (source === exclude) continue;
      const tag = source as Source;
      for (const reflect of [false, true]) {
        const position = reflect ? (mirror(from) as Slot) : from;
        const angle = (ring.indexOf(slot) - ring.indexOf(position) + 4) % 4;
        const y = ["", "y", "y2", "y'"][angle];
        const text = reflect ? mirrorAlg(moves) : moves;
        const word = y ? simplify(`${y} ${text} ${inverse(y)}`) : text;
        const p = inspectPair(slot, word);
        if (!p) throw Error(`${set} ${moves} -> ${slot} ${word}`);
        const families = row(p.key).families;
        const id = familyId(word);
        let f = families.get(id);
        if (!f) {
          f = {
            sources: new Set(),
            direct: new Map(),
            equivalents: new Set(),
            ranks: new Map(),
          };
          families.set(id, f);
        }
        f.sources.add(publisher(tag));
        if (!reflect && !angle) {
          if (!f.direct.has(word)) f.direct.set(word, tag);
          if (tag === "list29") {
            const rank = (ranks.get(p.key) ?? 0) + 1;
            f.ranks.set(word, rank);
            ranks.set(p.key, rank);
          }
        } else f.equivalents.add(word);
      }
    }
  }
  for (const { moves } of setups[pairSets[slot]]) {
    const p = inspectPair(slot, inverse(moves));
    if (!p) throw Error(moves);
    row(p.key).setups.push(moves);
  }
  return cases;
}
