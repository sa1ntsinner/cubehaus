import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { SLOTS } from "@cubehaus/cube/pieces";
import { aufFrom, closed } from "../src/big";
import type { BigSetId } from "../src/big-picture";
import cc0 from "../src/candidates/cc0.json";
import survey from "../src/candidates/survey.json";
import tracker from "../src/candidates/tracker.json";
import type { Catalogue, Entry, Variant } from "../src/catalog";
import { pictureSetup, readKey, size, twoMatches } from "../src/classify";
import type { LibrarySet } from "../src/execution";
import { buildPairs } from "../src/f2l-build";
import { closeFrame, fixedFrame, storedFamilyId } from "../src/family";
import { verifyLastSlot } from "../src/last-slot";
import { counts, layerGoal, layerKey, layerSetup } from "../src/layer-key";
import {
  buildListed,
  buildListedCmll,
  hasTrainerLists,
} from "../src/listed-trainer";
import { appendLists } from "../src/listings";
import { loadTrainerSet, trainerSetIds } from "../src/load-set";
import { verifyOllcp } from "../src/ollcp";
import { loadOllcp } from "../src/ollcp-set";
import { inverse, normalize, pairSets, turns } from "../src/pair-state";
import { layerSetups } from "../src/setup-build";
import type { TwoSet } from "../src/two-cases";
import { measure } from "../src/variant";
import { kpuzzle, verify } from "../src/verify";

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

const out = new URL("../src/data/base/", import.meta.url);
mkdirSync(out, { recursive: true });
// Keep the verification date of unchanged data so a rerun does not
// invalidate every cached set.
function saveCatalogue(
  path: URL,
  data: Catalogue | (Omit<Catalogue, "set"> & { set: "sb" }),
) {
  if (existsSync(path)) {
    const previous = JSON.parse(readFileSync(path, "utf8")) as Catalogue;
    if (
      JSON.stringify({ ...data, verified: previous.verified }) ===
      JSON.stringify(previous)
    )
      return;
  }
  data.verified = new Date().toISOString().slice(0, 10);
  writeFileSync(path, `${JSON.stringify(data)}\n`);
}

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
const pairsOnly = process.argv.includes("--f2l");
for (const set of sets) {
  if (pairsOnly && !set.startsWith("f2l")) continue;
  const original =
    set === "ollcp" ? await loadOllcp() : await loadTrainerSet(set);
  const slot = SLOTS.find((s) => pairSets[s] === set);

  const rows = new Map<string, Entry>();
  function add(
    c: Entry,
    moves: string,
    auf: number,
    retired: boolean,
    source: Variant["source"],
    id = storedFamilyId(moves),
  ) {
    if (normalize(moves, size(set)) !== moves) throw Error(`notation ${moves}`);
    let f = c.families.find((f) => f.id === id);
    if (!f) {
      f = { id, variants: [] };
      c.families.push(f);
    }
    const known = f.variants.find((v) => v.moves === moves);
    if (known) {
      if (source === "regrip" && !retired) known.retired = false;
      return;
    }
    const v = measure(set, moves, auf, source, retired);
    const held =
      size(set) > 3
        ? closed(set as BigSetId, moves)
        : size(set) === 3
          ? closeFrame(moves)
          : fixedFrame(moves).join(" ");
    if (!held) throw Error(moves);
    if (held !== moves) v.setupMoves = inverse(held);
    f.variants.push(v);
  }
  if (hasTrainerLists(set)) {
    const result =
      set === "cmll" ? await buildListedCmll() : await buildListed(set);
    for (const [key, c] of result.rows) rows.set(key, c);
    if (
      JSON.stringify(layerSetups(set, result.built.cases)) !==
      JSON.stringify(original)
    )
      throw Error(`Run score before base for ${set}`);
  } else if (slot) {
    const { entries, trainer } = await buildPairs(slot);
    for (const row of entries) rows.set(row.key, row);
    if (JSON.stringify(trainer.cases) !== JSON.stringify(original))
      throw Error(`Run score before base for ${set}`);
  } else {
    for (const c of original) {
      const key = c.id.slice(set.length + 1);
      const preferred = c.algs[0]?.moves as string;
      const row: Entry = {
        id: c.id,
        key,
        label: c.label,
        state: c.state,
        tags: [...new Set([c.group, ...c.subsets])],
        recognise: c.recognise,
        preferred,
        families: [],
      };
      rows.set(row.key, row);
      for (const a of [...c.algs, ...(c.retiredAlgs ?? [])]) {
        const m = a.moves;
        let ok = false;
        if (size(set) === 2)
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
        } else if (set === "ollcp") ok = verifyOllcp(puzzle, key, m).ok;
        else if (set === "ls-right" || set === "ls-front")
          ok = (await verifyLastSlot(puzzle, set, key, m)).ok;
        else
          ok = (
            await verify(
              set.includes("pll")
                ? "pll"
                : set.includes("oll")
                  ? "oll"
                  : "coll",
              key,
              m,
            )
          ).ok;
        if (!ok) throw Error(`${c.id} ${m}`);
        add(row, m, a.auf, !c.algs.includes(a), "catalogue");
        const v = row.families
          .flatMap((f) => f.variants)
          .find((v) => v.moves === m);
        // An old spelling with a closing turn of the top finds the row without it.
        if (v && a.aliases?.length)
          v.aliases = a.aliases.map((moves) => ({
            moves,
            auf: a.auf,
            source: "catalogue" as const,
          }));
      }
    }
    for (const { word, source } of [...outside(size(set)), ...selected(set)]) {
      const moves = set === "ollcp" ? closeFrame(word) : word;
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
  saveCatalogue(new URL(`${set}.json`, out), data);
}
// Keep the searched picture fixed across imports and repeated builds.
for (const set of Object.keys(counts) as (keyof typeof counts)[]) {
  if (pairsOnly) break;
  const path = new URL(`${set}.json`, out);
  const data = JSON.parse(readFileSync(path, "utf8")) as Catalogue;
  const rows = new Map(data.cases.map((c) => [c.key, c]));
  for (const c of data.cases) {
    delete c.setups;
    c.families = c.families.flatMap((f) => {
      const variants = f.variants
        .flatMap((v) => [v, ...(v.aliases ?? [])])
        .filter((v) => v.source === "search")
        .map((v) =>
          measure(
            set === "zbll" ? "pll" : "ls-right",
            v.moves,
            v.auf,
            "search",
          ),
        );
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
  if (set === "wv" || set === "zbll" || set === "vls")
    await appendLists(set, rows);
  else
    for (const { word, source } of [...outside(3), ...selected(set)]) {
      const moves = closeFrame(word);
      const key = await layerKey(set, moves);
      const c = key ? rows.get(key) : undefined;
      if (!c?.preferred) continue;
      const auf = await layerSetup(set, c.preferred, moves);
      if (auf < 0) throw Error(`${set} ${moves}`);
      const id = storedFamilyId(moves);
      let family = c.families.find((f) => f.id === id);
      if (!family) {
        family = { id, variants: [] };
        c.families.push(family);
      }
      if (!family.variants.some((v) => v.moves === moves))
        family.variants.push(measure("ls-right", moves, auf, source));
    }
  for (const c of data.cases)
    for (const family of c.families)
      for (const v of family.variants) {
        const route = [
          inverse(c.pictureMoves ?? c.preferred),
          turns[v.auf],
          v.moves,
        ]
          .filter(Boolean)
          .join(" ");
        if (!layerGoal(set, route) || (await layerKey(set, v.moves)) !== c.key)
          throw Error(`${c.id} ${route}`);
      }
  saveCatalogue(path, data);
}
if (!pairsOnly) {
  const rows = new Map<string, Entry>();
  await appendLists("sb", rows);
  saveCatalogue(new URL("sb.json", out), {
    set: "sb",
    puzzle: 3,
    expected: 65,
    stage: "second-block",
    name: "SB",
    goal: "both side blocks solved, middle edges free",
    enumeration: "FR pair modulo U with both middle edges free",
    verified: "",
    cases: [...rows.values()],
  });
}
await import("./release");
