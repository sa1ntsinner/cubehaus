import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cubeState } from "@cubehaus/cube";
import { crossSolved, SLOTS, type Slot } from "@cubehaus/cube/pieces";
import {
  F2L_SLOTS,
  type F2lSlot,
  f2lKey,
  f2lOf,
  f2lState,
  placePair,
  slotAlg,
  slotPattern,
  unslotPattern,
} from "@cubehaus/scramble/f2l";
import { aufFrom, closed } from "../src/big";
import type { BigSetId } from "../src/big-picture";
import cc0 from "../src/candidates/cc0.json";
import paths from "../src/candidates/pair-paths.json";
import plainPaths from "../src/candidates/plain.json";
import survey from "../src/candidates/survey.json";
import tracker from "../src/candidates/tracker.json";
import type { Catalogue, Entry, Variant } from "../src/catalog";
import { pictureSetup, readKey, size, twoMatches } from "../src/classify";
import { verifyCmll } from "../src/cmll";
import type { LibrarySet } from "../src/execution";
import { closeFrame, familyId } from "../src/family";
import { verifyLastSlot } from "../src/last-slot";
import { counts, layerGoal, layerKey, layerSetup } from "../src/layer-key";
import { loadTrainerSet, trainerSetIds } from "../src/load-set";
import { verifyOllcp } from "../src/ollcp";
import { loadOllcp } from "../src/ollcp-set";
import {
  canonical,
  inspectPair,
  inverse,
  normalize,
  pairFaces,
  pairSets,
  turns,
} from "../src/pair-state";
import type { TwoSet } from "../src/two-cases";
import { measure } from "../src/variant";
import { kpuzzle, verify, verifyF2l } from "../src/verify";

const expected: Record<LibrarySet, number> = {
  oll: 57,
  pll: 21,
  coll: 40,
  cmll: 42,
  ollcp: 331,
  f2l: 167,
  "f2l-left": 167,
  "f2l-back": 167,
  "f2l-back-left": 167,
  "ls-right": 26,
  "ls-front": 26,
  "oh-oll": 57,
  "oh-oll-right": 57,
  "oh-pll": 21,
  "oh-pll-right": 21,
  "two-oll": 7,
  "two-pbl": 5,
  "two-cll": 42,
  "two-adj": 43,
  "two-diag": 43,
  "four-parity": 23,
  "four-l2c": 4,
  "four-l2e": 2,
  "five-l2c": 19,
  "five-l2e": 13,
};
const puzzle = await kpuzzle();
const start = puzzle.defaultPattern();
const out = new URL("../src/data/base/", import.meta.url);
mkdirSync(out, { recursive: true });
const joined = new Set(
  F2L_SLOTS.flatMap((s) => ["R U' R'", "F' U F"].map((w) => slotAlg(w, s))),
);
const offsetWords = new Map<string, { word: string; cost: number }>();
for (const path of paths) {
  if (
    path.includes("D") ||
    path.split(" ").length <= 3 ||
    inspectPair("FR", path)?.requires.length
  )
    continue;
  for (const s of F2L_SLOTS)
    for (const d of ["D", "D2", "D'"]) {
      const word = `${d} ${slotAlg(path, s)} ${inverse(d)}`;
      const p = inspectPair("FR", word);
      if (
        p?.requires.length !== 1 ||
        !(p.faces.startsWith("DFR") || p.faces.endsWith("FR"))
      )
        continue;
      const partner = pairFaces(
        cubeState(3, inverse(word)),
        p.requires[0] as Slot,
      );
      const faces = p.faces.startsWith("DFR")
        ? partner.slice(0, 3) + p.faces.slice(3)
        : p.faces.slice(0, 3) + partner.slice(3);
      if (!faces.slice(0, 3).includes("U") || !faces.slice(3).includes("U"))
        continue;
      const id = p.key + d + canonical(faces).key;
      const cost = measure("f2l", word, 0, "offset").seconds;
      if (cost < (offsetWords.get(id)?.cost ?? Infinity))
        offsetWords.set(id, { word, cost });
    }
}
console.log("long offsets", offsetWords.size);
function outside(n: number) {
  return [
    ...(n === 3 ? tracker : []).map((word) => ({
      word,
      source: "tracker" as const,
    })),
    ...(cc0[n as 2 | 3 | 4] ?? []).map((word) => ({
      word,
      source: "cc0" as const,
    })),
  ];
}
function selected(set: string) {
  return (survey[set as keyof typeof survey] ?? []).map(
    ({ moves, source }) => ({ word: moves, source: source as `list${number}` }),
  );
}
const sets = [...trainerSetIds, "ollcp"] as const;
for (const set of sets) {
  const original =
    set === "ollcp" ? await loadOllcp() : await loadTrainerSet(set);
  const slot = SLOTS.find((s) => pairSets[s] === set);
  const at = slot?.toLowerCase() as F2lSlot;
  const rows = new Map<string, Entry>();
  function add(
    c: Entry,
    moves: string,
    auf: number,
    retired: boolean,
    source: Variant["source"],
  ) {
    if (normalize(moves, size(set)) !== moves) throw Error(`notation ${moves}`);
    const id = familyId(moves);
    let f = c.families.find((f) => f.id === id);
    if (!f) {
      f = { id, variants: [] };
      c.families.push(f);
    }
    if (f.variants.some((v) => v.moves === moves)) return;
    const v = measure(set, moves, auf, source, retired);
    if (slot) {
      const p = inspectPair(slot, moves);
      if (!p || p.key !== c.key) throw Error(`${c.id} ${moves}`);
      v.setup = (4 - p.auf) % 4;
      v.requires = p.requires;
      v.crossLeaves = moves
        .split(" ")
        .some((t) => !crossSolved(cubeState(3, t)));
      const pattern = start.applyAlg(inverse(moves));
      const { CORNERS, EDGES } = pattern.patternData;
      if (!CORNERS || !EDGES) throw Error(moves);
      const home = (orbit: typeof CORNERS, i: number) =>
        orbit.pieces[i] === i && !orbit.orientation[i];
      for (const [i, s] of (["FR", "FL", "BL", "BR"] as const).entries()) {
        const whole =
          home(CORNERS, i + 4) && home(EDGES, [8, 9, 11, 10][i] as number);
        if (whole === (s === slot || p.requires.includes(s)))
          throw Error(moves);
      }
      if (![4, 5, 6, 7].every((i) => home(EDGES, i))) throw Error(moves);
      if (c.tags.includes("basic")) {
        const from = slotPattern(placePair(start, f2lState(c.state)), at);
        const end = unslotPattern(
          from.applyAlg([turns[auf], moves].filter(Boolean).join(" ")),
          at,
        );
        if (f2lKey(f2lOf(end)) !== null) throw Error(`${c.id} setup ${moves}`);
      }
      v.preservesEO =
        pattern.patternData.EDGES?.orientation.every((o) => !o) ?? false;
      const offset =
        source === "offset"
          ? moves.match(/^(D[2']?) .+ (D[2']?)$/)
          : moves.match(/^(D[2']?) [RFLB]'? U[2']? [RFLB]'? (D[2']?)$/);
      if (
        offset &&
        p.requires.length === 1 &&
        (p.faces.startsWith(`D${slot}`) || p.faces.endsWith(slot))
      ) {
        v.keyhole = p.requires[0] as Slot;
        v.offset = offset[1] as string;
        v.restore = offset[2] as string;
        if (
          source === "offset" ||
          joined.has(moves.split(" ").slice(1, -1).join(" "))
        ) {
          const other = pairFaces(cubeState(3, inverse(moves)), v.keyhole);
          const corner = p.faces.startsWith(`D${slot}`);
          v[source === "offset" ? "partner" : "pseudo"] = corner
            ? { piece: `D${v.keyhole}`, faces: other.slice(0, 3) }
            : { piece: v.keyhole, faces: other.slice(3) };
          const tag = source === "offset" ? "offset" : "pseudo";
          if (!c.tags.includes(tag)) c.tags.push(tag);
        }
        if (!c.tags.includes("keyhole")) c.tags.push("keyhole");
      }
      if (p.requires.length && !c.tags.includes("free-slot"))
        c.tags.push("free-slot");
    }
    f.variants.push(v);
  }
  for (const c of original) {
    const key = c.id.slice(set.length + 1);
    const preferred = c.algs[0]?.moves as string;
    const row: Entry = {
      id: c.id,
      key: slot ? (inspectPair(slot, preferred)?.key ?? "") : key,
      label: c.label,
      state: c.state,
      tags: [...new Set([c.group, ...c.subsets])],
      recognise: c.recognise,
      preferred,
      families: [],
    };
    if (slot) {
      const found = f2lKey(
        f2lOf(unslotPattern(start.applyAlg(inverse(preferred)), at)),
      );
      if (found !== key) throw Error(c.id);
      row.tags.push("basic");
    }
    rows.set(row.key, row);
    for (const a of [...c.algs, ...(c.retiredAlgs ?? [])]) {
      const m = a.moves;
      let ok = false;
      if (slot) ok = (await verifyF2l(key, m, at)).ok;
      else if (size(set) === 2)
        ok = (await twoMatches(set as TwoSet, [c.state], m)).length === 1;
      else if (size(set) > 3) {
        const big = set as BigSetId;
        const word = closed(big, m);
        const setup = closed(big, preferred);
        ok =
          !!word &&
          !!setup &&
          (await readKey(set, m)) === key &&
          aufFrom(big, key, inverse(setup), word) >= 0;
      } else if (set === "cmll") ok = verifyCmll(puzzle, key, m).ok;
      else if (set === "ollcp") ok = verifyOllcp(puzzle, key, m).ok;
      else if (set === "ls-right" || set === "ls-front")
        ok = (await verifyLastSlot(puzzle, set, key, m)).ok;
      else
        ok = (
          await verify(
            set.includes("pll")
              ? "pll"
              : set !== "coll" && set.includes("oll")
                ? "oll"
                : "coll",
            key,
            m,
          )
        ).ok;
      if (!ok) throw Error(`${c.id} ${m}`);
      add(row, m, a.auf, !c.algs.includes(a), "catalogue");
    }
  }
  if (slot) {
    for (const path of [
      ...paths,
      ...plainPaths,
      ...Array.from(offsetWords.values(), (v) => v.word),
    ]) {
      const moves = slotAlg(path, at);
      const p = inspectPair(slot, moves);
      if (!p) throw Error(moves);
      let row = rows.get(p.key);
      if (!row) {
        row = {
          id: `${set}-open-${p.key}`,
          key: p.key,
          label: p.key,
          state: p.key,
          tags: ["open"],
          preferred: "",
          recognise: null,
          families: [],
        };
        rows.set(p.key, row);
      }
      const first = row.families[0]?.variants[0];
      const picture =
        first && row.state !== row.key
          ? ((first.setup ?? 0) - first.auf + 4) % 4
          : 0;
      add(
        row,
        moves,
        (8 - p.auf - picture) % 4,
        false,
        paths.includes(path) || plainPaths.includes(path)
          ? "pair-paths"
          : "offset",
      );
    }
    for (const row of rows.values()) {
      const variants = row.families.flatMap((f) => f.variants);
      if (!row.preferred) {
        row.families.sort(
          (a, b) =>
            Math.min(...a.variants.map((v) => v.seconds)) -
            Math.min(...b.variants.map((v) => v.seconds)),
        );
        row.preferred = variants
          .filter(
            (v) => !plainPaths.some((path) => slotAlg(path, at) === v.moves),
          )
          .sort((a, b) => a.seconds - b.seconds)[0]?.moves as string;
      }
    }
    for (const { word, source } of selected(set)) {
      const p = inspectPair(slot, word);
      const row = p && rows.get(p.key);
      const first = row?.families[0]?.variants[0];
      if (!p || !row || !first) throw Error(word);
      add(
        row,
        word,
        (8 - p.auf + first.auf - (first.setup ?? 0)) % 4,
        false,
        source,
      );
    }
    for (const row of rows.values()) {
      const variants = row.families.flatMap((f) => f.variants);
      for (const v of variants) {
        if (!v.offset && !v.moves.includes("D")) continue;
        const plain = variants
          .filter(
            (other) =>
              !other.retired &&
              !other.moves.includes("D") &&
              other.requires.every((s) => v.requires.includes(s)),
          )
          .sort((a, b) => a.seconds - b.seconds)[0];
        if (plain)
          v.comparison = {
            plain: plain.moves,
            auf: plain.auf,
            savedSeconds: Number((plain.seconds - v.seconds).toFixed(4)),
          };
      }
      const colours = `D${slot}${slot}`;
      row.recognition = {
        crossColour: row.key.charAt(0),
        cornerUp: row.key.slice(0, 3).includes("U"),
        edgeUp: row.key.slice(3).includes("U"),
        visible: [...row.key].flatMap((f, i) =>
          "UFR".includes(f) ? [`${colours.charAt(i)}@${f}`] : [],
        ),
      };
      row.probability = (row.key.includes("U") ? 4 : 1) / 383;
      const mirror = (s: string) =>
        s.replace(/[LR]/g, (c) => (c === "L" ? "R" : "L"));
      const other = pairSets[mirror(slot) as Slot];
      row.mirror = row.tags.includes("basic")
        ? other + row.id.slice(set.length)
        : `${other}-open-${canonical(mirror(row.key)).key}`;
      row.inverse = [
        ...new Set(
          variants.flatMap((v) => {
            const key = canonical(pairFaces(cubeState(3, v.moves), slot)).key;
            const hit = rows.get(key);
            return hit ? [hit.id] : [];
          }),
        ),
      ];
    }
  }
  if (!slot) {
    for (const { word, source } of [...outside(size(set)), ...selected(set)]) {
      const moves = set === "cmll" || set === "ollcp" ? closeFrame(word) : word;
      if (size(set) === 2) {
        const setups = new Map<string, number>();
        await twoMatches(
          set as TwoSet,
          [...rows.values()].map((c) => c.state),
          moves,
          setups,
        );
        for (const c of rows.values()) {
          const auf = setups.get(c.state);
          if (auf !== undefined) add(c, moves, auf, false, source);
        }
        continue;
      }
      const key = await readKey(set, moves);
      const c = key && rows.get(key);
      if (!c) continue;
      const auf = await pictureSetup(set, c, moves);
      if (auf < 0) {
        console.log("rejected", set, moves);
        continue;
      }
      add(c, moves, auf, false, source);
    }
  }
  const cases = [...rows.values()];
  if (cases.length !== expected[set]) throw Error(`${set} ${cases.length}`);
  const stage = slot
    ? "f2l"
    : set
        .replace(/^oh-|^two-|^four-|^five-/, "")
        .replace(/-right$/, "")
        .replace(/^ls(-front)?$/, "last-slot");
  const data: Catalogue = {
    set,
    expected: expected[set],
    puzzle: size(set),
    stage,
    name: set.replaceAll("-", " ").toUpperCase(),
    goal: slot
      ? `D cross and ${slot} home, keep slots outside requires`
      : stage === "last-slot"
        ? "F2L complete and last layer oriented"
        : set === "cmll"
          ? "side blocks and corners solved, middle edges free"
          : set === "coll" || set === "ollcp"
            ? "F2L and corners solved, edges oriented"
            : size(set) > 3
              ? "solve the indicated reduction step"
              : size(set) === 2
                ? set === "two-oll"
                  ? "orient both faces"
                  : "solve up to allowed layer adjustments"
                : stage === "oll"
                  ? "F2L solved and last layer oriented"
                  : "solved up to U",
    verified: new Date().toISOString().slice(0, 10),
    enumeration: slot
      ? "pair faces modulo U"
      : size(set) === 2
        ? "two-cases"
        : size(set) > 3
          ? "big picture classes"
          : stage === "last-slot"
            ? "twists after insertion"
            : "last layer projection modulo AUF",
    cases,
  };
  if (slot && set !== "f2l") data.parent = "f2l";
  if (set.startsWith("oh-")) data.parent = stage as LibrarySet;
  const body = `${JSON.stringify(data)}\n`;
  const file = `${set}.json`;
  writeFileSync(new URL(file, out), body);
}
// Keep the searched picture fixed across imports and repeated builds.
for (const set of Object.keys(counts) as (keyof typeof counts)[]) {
  const path = new URL(`${set}.json`, out);
  const data = JSON.parse(readFileSync(path, "utf8")) as Catalogue;
  const rows = new Map(data.cases.map((c) => [c.key, c]));
  for (const c of data.cases) {
    c.families = c.families.flatMap((f) => {
      const variants = f.variants.filter((v) => v.source === "search");
      return variants.length ? [{ id: f.id, variants }] : [];
    });
    if (set === "wv")
      c.related = [
        `vls-0000-${c.key}`,
        ...(c.key === "0000" ? [] : [`ls-right-${c.key}`]),
      ];
    if (set === "vls" && c.key.startsWith("0000-"))
      c.related = [`wv-${c.key.slice(5)}`];
    if (set === "zbls") c.related = [`f2l-${c.key.slice(0, 4)}`];
    if (set === "zbll" && c.preferred) {
      const pll = await readKey("pll", c.preferred);
      if (pll) c.related = [`pll-${pll}`];
    }
  }
  for (const { word, source } of [...outside(3), ...selected(set)]) {
    const moves = closeFrame(word);
    const key = await layerKey(set, moves);
    const c = key ? rows.get(key) : undefined;
    if (!c?.preferred) continue;
    const auf = await layerSetup(set, c.preferred, moves);
    if (auf < 0) throw Error(`${set} ${moves}`);
    const id = familyId(moves);
    let family = c.families.find((f) => f.id === id);
    if (!family) {
      family = { id, variants: [] };
      c.families.push(family);
    }
    if (!family.variants.some((v) => v.moves === moves))
      family.variants.push(
        measure(set === "zbll" ? "pll" : "ls-right", moves, auf, source),
      );
  }
  for (const c of data.cases)
    for (const family of c.families)
      for (const v of family.variants) {
        const route = [inverse(c.preferred), turns[v.auf], v.moves]
          .filter(Boolean)
          .join(" ");
        if (!layerGoal(set, route) || (await layerKey(set, v.moves)) !== c.key)
          throw Error(`${c.id} ${route}`);
      }
  writeFileSync(path, `${JSON.stringify(data)}\n`);
}
await import("./release");
