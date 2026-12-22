import { type CubeState, cubeState } from "@cubehaus/cube";
import { crossSolved, findPiece, slotsSolved } from "@cubehaus/cube/pieces";
import own from "../sources/own.json";
import cc0 from "./candidates/cc0.json";
import pairs from "./candidates/f2l-lists.json";
import extra from "./candidates/layer-lists.json";
import lists from "./candidates/list29.json";
import setups from "./candidates/list29-setups.json";
import standard from "./candidates/list29-standard.json";
import survey from "./candidates/survey.json";
import tracker from "./candidates/tracker.json";
import type { Entry, Family, Variant } from "./catalog";
import { pictureSetup, readKey } from "./classify";
import { closeFrame, storedFamilyId } from "./family";
import { joined, joins } from "./joins";
import { layerGoal, layerKey, layerSetup } from "./layer-key";
import {
  compareVariants,
  drags,
  orderFamilies,
  preferUsed,
  trainerDefault,
} from "./list-order";
import { executionKey, mergeVariants } from "./merge-variants";
import { canonical, inverse, pairFaces, simplify, turns } from "./pair-state";
import { parseLine } from "./parse-line";
import { publisher } from "./publisher";
import { usesOf } from "./solves";
import { counter } from "./used";
import { measure } from "./variant";
import { plainWriting } from "./written";

type SetName = keyof typeof lists;
const layer = (set: SetName) => set === "wv" || set === "vls" || set === "zbll";
const profile = (set: SetName) =>
  set === "sb"
    ? "f2l"
    : set === "zbll"
      ? "pll"
      : set === "wv" || set === "vls"
        ? "ls-right"
        : set;

function rails(state: CubeState) {
  return ["DR", "DL"].every((piece) => findPiece(state, piece).home);
}

// A Roux execution can leave the middle slice turned. Align it without
// moving either block before reading the inverse against the centres.
async function identify(set: SetName, word: string) {
  for (const adjustment of set === "sb" || set === "cmll"
    ? ["", "M", "M2", "M'"]
    : [""]) {
    const moves = closeFrame([word, adjustment].filter(Boolean).join(" "));
    if (set === "sb") {
      const state = cubeState(3, inverse(moves));
      if (rails(state) && slotsSolved(state).join(" ") === "FL BL BR")
        return { key: canonical(pairFaces(state, "FR")).key, moves };
    } else {
      const key = layer(set)
        ? await layerKey(set, moves)
        : await readKey(set, moves);
      if (key) return { key, moves };
    }
  }
  return null;
}

function solves(set: SetName, sequence: string) {
  if (layer(set)) return layerGoal(set, sequence);
  const state = cubeState(3, sequence);
  if (!rails(state) || slotsSolved(state).length !== 4) return false;
  if (set === "sb") return true;
  if (
    set === "cmll"
      ? [0, 2, 6, 8].some((i) => state.U[i] !== "U")
      : !crossSolved(state) || !state.U.every((f) => f === "U")
  )
    return false;
  if (set === "oll") return true;
  return (["F", "R", "B", "L"] as const).every((face) => {
    const side = state[face];
    return side[0] === side[2] && (set !== "pll" || side[0] === side[1]);
  });
}

export function familyOf(c: Entry, moves: string) {
  const id = storedFamilyId(moves);
  let f = c.families.find((f) => f.id === id);
  if (!f) {
    f = { id, variants: [] };
    c.families.push(f);
  }
  return f;
}

async function adjustment(set: SetName, c: Entry, moves: string) {
  if (layer(set)) return layerSetup(set, c.pictureMoves ?? c.preferred, moves);
  if (set === "sb")
    return turns.findIndex((u) =>
      solves(set, [c.setups?.[0], u, moves].filter(Boolean).join(" ")),
    );
  return pictureSetup(set, c, moves);
}

// The picture is frozen independently of the winner. Count evidence before
// deduplicating moves, including matches to a searched or saved writing.
export async function appendLists(
  set: SetName,
  rows: Map<string, Entry>,
  ownEntries: readonly { set: string; case: string; moves: string }[] = own,
) {
  // Stars that gave way to a writing solvers turn.
  const outused: Record<string, string> = {};
  const votes = new Map<Family, Set<string>>();
  function observe(f: Family, source: string) {
    const tags = votes.get(f) ?? new Set<string>();
    tags.add(publisher(source));
    votes.set(f, tags);
    f.sourceCount = tags.size;
  }
  for (const c of rows.values()) {
    if (layer(set)) c.pictureMoves ??= c.preferred;
    // VLS edge flips in insertion position, ZBLL twists modulo a top turn.
    if (set === "vls") c.tags = [set, c.key.slice(0, 4)];
    if (set === "zbll") {
      const co = c.key.slice(-4);
      const shape = turns.map((_, i) => co.slice(i) + co.slice(0, i)).sort()[0];
      if (!shape) throw Error(c.id);
      c.tags = [set, shape];
    }
    for (const f of c.families)
      for (const v of f.variants) if (v.listed) observe(f, "list29");
  }
  // The oriented-edge slice of VLS is WV. ZBLL with oriented corners is PLL.
  const subset = set === "vls" ? "wv" : set === "zbll" ? "pll" : undefined;
  const inputs: SetName[] = subset ? [set, subset] : [set];
  for (const from of inputs) {
    for (const { moves: setup } of setups[from]) {
      const found = await identify(set, inverse(setup));
      if (!found) throw Error(`${set} setup ${setup}`);
      const { key, moves } = found;
      if (set === "sb" && !rows.has(key))
        rows.set(key, {
          id: `sb-${key}`,
          key,
          state: key,
          label: key,
          tags: ["sb"],
          recognise: null,
          preferred: "",
          families: [],
        });
      const c = rows.get(key);
      if (!c || c.setups) throw Error(`${set} setup ${key}`);
      c.setups = [inverse(moves)];
    }
  }
  const ranks = new Map<Entry, number>();
  async function add(
    word: string,
    source: Variant["source"],
    kind: "reference" | "additional" | "survey" | "unclassified" = "additional",
    expectedId?: string,
  ) {
    const found = await identify(set, word);
    const c = found && rows.get(found.key);
    if (source === "own" && (!c || c.id !== expectedId))
      throw Error(`own: ${word} does not solve ${expectedId}`);
    if (!found || !c) {
      if (kind === "unclassified") return;
      throw Error(`${set} ${source} ${word}`);
    }
    const moves = found.moves;
    const f = familyOf(c, moves);
    // The prediction drill undoes the word as written. Restore the grip
    // first. Preserve v1 open spellings with their exact id and angle.
    if (
      (kind === "unclassified" || kind === "survey") &&
      (set === "oll" || set === "pll" || set === "coll") &&
      word !== moves &&
      !f.variants.some((v) => v.moves === word)
    ) {
      const auf = await adjustment(set, c, word);
      if (auf < 0) throw Error(`${c.id} ${word}`);
      f.variants.push({
        ...measure(set, word, auf, source, true),
        listed: true,
      });
    }
    observe(f, source);
    let v = f.variants.find((v) => v.moves === moves);
    if (!v) {
      const auf = await adjustment(set, c, moves);
      if (auf < 0) throw Error(`${c.id} ${moves}`);
      v = measure(profile(set), moves, auf, source);
      f.variants.push(v);
    }
    v.listed = true;
    v.retired = false;
    if (kind === "reference") {
      const rank = (ranks.get(c) ?? 0) + 1;
      ranks.set(c, rank);
      v.sourceRank ??= rank;
    }
  }
  if (set !== "sb") {
    for (const moves of tracker) await add(moves, "tracker", "unclassified");
    for (const moves of cc0[3]) await add(moves, "cc0", "unclassified");
  }
  for (const from of inputs) {
    if (from !== "sb") {
      for (const { moves, source } of survey[from])
        await add(moves, source as Variant["source"], "survey");
    }
    for (const { moves } of lists[from])
      await add(moves, "list29", "reference");
    for (const { moves, source } of extra[from])
      await add(moves, source as Variant["source"]);
    if (from === "oll" || from === "pll")
      for (const { moves } of standard[from]) await add(moves, "list29");
  }
  // A protected FR insertion also works with the middle edges free. Only
  // corroborate actual second-block families, never substitute a CFOP list.
  if (set === "sb")
    for (const { moves, source } of pairs.f2l) {
      if (source === "list29") continue;
      const found = await identify(set, moves);
      const c = found && rows.get(found.key);
      const f = c?.families.find((f) => f.id === storedFamilyId(moves));
      if (f) observe(f, source);
    }
  for (const c of rows.values()) {
    for (const f of c.families) {
      f.sourceCount ??= 0;
      for (const v of f.variants)
        if (!v.listed && (v.stm > 12 || v.seconds > 1.05 || v.regrips > 1))
          v.retired = true;
      f.variants.sort(compareVariants);
    }
    c.families.sort(orderFamilies);
    const lead = c.families[0]?.variants[0];
    if (!lead?.listed || lead.retired) throw Error(`Missing listing ${c.id}`);
    c.preferred =
      layer(set) || set === "sb" ? lead.moves : trainerDefault(c, c.preferred);
  }

  // Choose the star from the independent lists first. Own votes affect
  // the order of alternatives, even when they match an existing writing.
  for (const entry of ownEntries) {
    if (!Object.hasOwn(lists, entry.set))
      throw Error(`Unknown own set ${entry.set}`);
    if (entry.set !== set) continue;
    const word = parseLine(entry.moves);
    if (!word) throw Error(`Invalid own moves for ${entry.case}`);
    await add(word, "own", "additional", entry.case);
  }
  for (const c of rows.values()) {
    const setup = c.setups?.[0];
    if (!setup) throw Error(`Missing setup ${c.id}`);
    // Turns that undo each other are written without them, credited to the same lists.
    const heard = new Set(
      c.families.flatMap((f) =>
        f.variants
          .filter((v) => !v.retired && !joins(v.moves))
          .map((v) => executionKey(set, v.moves)),
      ),
    );
    for (const f of [...c.families])
      for (const v of [...f.variants]) {
        if (v.retired || !joins(v.moves)) continue;
        const key = executionKey(set, v.moves);
        if (heard.has(key)) continue;
        heard.add(key);
        const clean = familyOf(c, joined(v.moves));
        clean.variants.push({
          ...measure(profile(set), joined(v.moves), v.auf, v.source),
          ...(v.listed ? { listed: true } : {}),
        });
        const tags = votes.get(clean) ?? new Set<string>();
        for (const tag of votes.get(f) ?? []) tags.add(tag);
        votes.set(clean, tags);
        clean.sourceCount = tags.size;
      }
    for (const f of c.families) {
      // The picture takes an opening turn of the cube. Write the turns without it and
      // without its undoing at the end; the merge keeps the old spelling as an alias.
      for (const v of [...f.variants]) {
        const plain = !v.retired && plainWriting(set, v.moves, v.auf);
        if (!plain) continue;
        if (storedFamilyId(plain.moves) !== f.id) throw Error(v.moves);
        const known = f.variants.find((o) => o.moves === plain.moves);
        if (known) {
          known.retired = false;
          if (v.listed) known.listed = true;
        } else
          f.variants.push({
            ...measure(profile(set), plain.moves, plain.auf, v.source),
            ...(v.listed ? { listed: true } : {}),
          });
      }
      for (const v of f.variants) {
        const held = closeFrame(v.moves);
        const u = turns.find((t) =>
          solves(set, [setup, t, held].filter(Boolean).join(" ")),
        );
        if (u === undefined) throw Error(`${c.id} ${setup} / ${held}`);
        v.setupMoves = simplify([setup, u].filter(Boolean).join(" "));
      }
    }
    mergeVariants(set, c);
    const uses = await usesOf(
      c.id,
      "two",
      c.families.flatMap((f) => f.variants.map((v) => v.moves)),
      async (word) => (await identify(set, word))?.key === c.key,
    );
    if (!uses.length) continue;
    const star = c.families
      .flatMap((f) => f.variants)
      .find((v) => v.moves === c.preferred) as Variant;
    const unused = preferUsed(
      profile(set),
      c,
      counter(uses),
      (v) => Number(joins(v.moves)) + 2 * Number(drags(v, star)),
    );
    if (unused) outused[c.id] = unused.moves;
  }
  return outused;
}
