import { cubeState } from "@cubehaus/cube";
import { crossSolved, SLOTS, type Slot } from "@cubehaus/cube/pieces";
import {
  F2L_CASES,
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
import type { BuiltAlg, BuiltSet } from "./build";
import before from "./candidates/f2l-before.json";
import priorLeads from "./candidates/f2l-leads.json";
import paths from "./candidates/pair-paths.json";
import plainPaths from "./candidates/plain.json";
import survey from "./candidates/survey.json";
import type { Entry, Variant } from "./catalog";
import { scoreExecution } from "./execution";
import { f2lIdea, frontRightAlg } from "./f2l-idea";
import { mirror, pairLists, trustedSource } from "./f2l-lists";
import { f2lWritings, pairOpening } from "./f2l-writings";
import { familyId, storedFamilyId } from "./family";
import {
  compareVariants,
  orderFamilies,
  orderPairFamilies,
} from "./list-order";
import { mergeVariants, trainerAliases } from "./merge-variants";
import { metricsOf } from "./metrics";
import {
  canonical,
  inspectPair,
  inverse,
  normalize,
  pairFaces,
  pairSets,
  simplify,
  turns,
} from "./pair-state";
import { startOf } from "./start";
import { measure } from "./variant";
import { kpuzzle, verifyF2l } from "./verify";

const joined = new Set(
  F2L_SLOTS.flatMap((s) => ["R U' R'", "F' U F"].map((w) => slotAlg(w, s))),
);
// Preserve the original representative of each offset for saved family ids.
// The cross profile keeps the pre-calibration costs for this enumeration.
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
      const cost = scoreExecution(word, { set: "cross", before: 0 }).seconds;
      if (cost < (offsetWords.get(id)?.cost ?? Infinity))
        offsetWords.set(id, { word, cost });
    }
}

export async function buildPairs(slot: Slot) {
  const at = slot.toLowerCase() as F2lSlot;
  const set = pairSets[slot];
  const puzzle = await kpuzzle();
  const start = puzzle.defaultPattern();
  const lists = pairLists(slot);
  const earlier = pairLists(slot, trustedSource);
  const pictures = new Map<string, number>();
  const rows = new Map<string, Entry>();
  function add(
    c: Entry,
    moves: string,
    auf: number,
    retired: boolean,
    source: Variant["source"],
    id = storedFamilyId(moves),
    original?: Variant,
  ) {
    if (normalize(moves) !== moves) throw Error(`notation ${moves}`);
    let f = c.families.find((f) => f.id === id);
    if (!f) {
      f = { id, variants: [] };
      c.families.push(f);
    }
    const known = f.variants.find((v) => v.moves === moves);
    if (known) {
      if (!retired) known.retired = false;
      return;
    }
    const v = measure(set, moves, auf, source, retired);
    {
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
      // Regripping does not change the D offset or the partner it borrows.
      const path = original?.moves ?? moves;
      const long =
        !!original?.partner || (original?.source ?? source) === "offset";
      const offset = original?.offset
        ? [path, original.offset, original.restore]
        : long
          ? path.match(/^(D[2']?) .+ (D[2']?)$/)
          : path.match(/^(D[2']?) [RFLB]'? U[2']? [RFLB]'? (D[2']?)$/);
      if (
        offset &&
        p.requires.length === 1 &&
        (p.faces.startsWith(`D${slot}`) || p.faces.endsWith(slot))
      ) {
        v.keyhole = p.requires[0] as Slot;
        v.offset = offset[1] as string;
        v.restore = offset[2] as string;
        if (
          long ||
          original?.pseudo ||
          joined.has(path.split(" ").slice(1, -1).join(" "))
        ) {
          const other = pairFaces(cubeState(3, inverse(moves)), v.keyhole);
          const corner = p.faces.startsWith(`D${slot}`);
          v[long ? "partner" : "pseudo"] = corner
            ? { piece: `D${v.keyhole}`, faces: other.slice(0, 3) }
            : { piece: v.keyhole, faces: other.slice(3) };
          const tag = long ? "offset" : "pseudo";
          if (!c.tags.includes(tag)) c.tags.push(tag);
        }
        if (!c.tags.includes("keyhole")) c.tags.push("keyhole");
      }
      if (p.requires.length && !c.tags.includes("free-slot"))
        c.tags.push("free-slot");
    }
    f.variants.push(v);
  }

  function insert(
    c: Entry,
    moves: string,
    source: Variant["source"],
    retired = false,
    id = storedFamilyId(moves),
  ) {
    const p = inspectPair(slot, moves);
    if (!p || p.key !== c.key) throw Error(moves);
    add(
      c,
      moves,
      ((pictures.get(c.id) ?? 0) - p.auf + 4) % 4,
      retired,
      source,
      id,
    );
  }
  for (const item of F2L_CASES) {
    const id = `${set}-${item.key}`;
    const old = before[id as keyof typeof before];
    const preferred = old.moves[0];
    if (!preferred) throw Error(id);
    const p = inspectPair(slot, preferred);
    if (
      !p ||
      f2lKey(f2lOf(unslotPattern(start.applyAlg(inverse(preferred)), at))) !==
        item.key
    )
      throw Error(id);
    const c: Entry = {
      id,
      key: p.key,
      label: item.label,
      state: old.state,
      tags: [item.group, "basic"],
      preferred,
      families: [],
      recognise: null,
    };
    pictures.set(id, old.angle);
    rows.set(p.key, c);
    for (const word of old.moves)
      if (!/[yd]/.test(word)) insert(c, word, "catalogue");
    if ("retired" in old)
      for (const word of old.retired) insert(c, word, "catalogue", true);
  }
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

    insert(
      row,
      moves,
      paths.includes(path) || plainPaths.includes(path)
        ? "pair-paths"
        : "offset",
    );
  }
  for (const { moves, source } of survey[set]) {
    const p = inspectPair(slot, moves);
    const c = p && rows.get(p.key);
    if (!c) throw Error(moves);
    insert(c, moves, source as Variant["source"]);
  }
  const trainer: BuiltSet = { set, candidates: 0, cases: [], rejected: [] };
  const previous: [string, string[]][] = [];
  for (const row of rows.values()) {
    // Some old d records had their own id. If both spellings shipped,
    // keep the old record for saved choices and rank the family once.
    for (const f of row.families) {
      const first = f.variants[0];
      if (!first) throw Error(row.id);
      const canonical = familyId(first.moves);
      if (canonical === f.id) continue;
      if (
        row.families.some(
          (other) =>
            other.id === canonical && other.variants.some((v) => !v.retired),
        )
      ) {
        for (const v of f.variants) {
          add(row, v.moves, v.auf, v.retired, v.source, canonical);
          v.retired = true;
        }
      } else f.canonicalId = canonical;
    }
    previous.push([row.id, row.families.map((f) => f.id).sort()]);
    const old = before[row.id as keyof typeof before];
    const listed = lists.get(row.key);
    if (listed?.setups.length) row.setups = listed.setups;
    for (const word of old?.moves ?? [])
      if (/[yd]/.test(word))
        insert(row, word, "regrip", false, familyId(word, row));
    // Keep transferred grips that could have been saved before the new
    // reference supplied a local writing or a faster transfer. Only the
    // complete evidence below contributes votes.
    for (const observations of [earlier.get(row.key), listed]) {
      if (!observations) continue;
      const { families } = observations;
      const hasLocal =
        row.families.some(
          (f) =>
            families.has(f.canonicalId ?? f.id) &&
            f.variants.some((v) => !v.retired),
        ) || [...families.values()].some((f) => f.direct.size);
      for (const [id, f] of families) {
        if (observations === listed)
          for (const [moves, tag] of f.direct)
            insert(row, moves, tag, false, familyId(moves, row));
        // Keep direct observations. Transfer a missing execution from another
        // angle for corroborated families and the complete reference sheet.
        if (
          f.direct.size ||
          (hasLocal && !f.sources.has("list29") && f.sources.size < 2)
        )
          continue;
        const best = [...f.equivalents]
          .map((moves) => ({
            moves,
            cost: scoreExecution(moves, { set, before: 0 }).seconds,
          }))
          .sort((a, b) => a.cost - b.cost)[0];
        if (!best) throw Error(id);
        if (familyId(best.moves) !== id) throw Error(best.moves);
        insert(row, best.moves, "regrip", false, familyId(best.moves, row));
      }
    }
    for (const f of row.families) {
      const id = f.canonicalId ?? f.id;
      const evidence = listed?.families.get(id);
      f.sourceCount = evidence?.sources.size ?? 0;
      if (evidence?.sources.has(trustedSource)) f.trusted = true;
      for (const v of [...f.variants]) {
        const rank = evidence?.ranks.get(v.moves);
        if (rank) v.sourceRank = rank;
        const original = [turns[v.auf], v.moves].filter(Boolean).join(" ");
        // Let the writing with the picture's U compete with the original
        // before merging the two holds.
        const adjusted = simplify(original);
        if (
          !v.retired &&
          f.sourceCount &&
          !/[FB]/.test(adjusted) &&
          adjusted !== v.moves &&
          familyId(adjusted) === id
        )
          add(row, adjusted, 0, false, "regrip", f.id, v);
        for (const { moves, auf } of f2lWritings(v.moves, v.auf)) {
          const word = [turns[auf], moves].filter(Boolean).join(" ");
          const check = cubeState(3, `${inverse(original)} ${word}`);
          if (
            Object.entries(check).some(([face, stickers]) =>
              stickers.some((s) => s !== face),
            )
          )
            throw Error(`${row.id} ${original} != ${word}`);
          if (!v.retired && familyId(moves) !== id)
            throw Error(`${moves} vs ${v.moves}`);
          add(row, moves, auf, v.retired, "regrip", f.id, v);
        }
      }
      f.variants.sort(compareVariants);
    }
    row.families.sort(orderFamilies);
    // Each legal configuration needs a solution that disturbs only slots
    // occupied by the target pieces. Protect that path before pruning.
    const mandatory = SLOTS.filter(
      (s) =>
        s !== slot &&
        [row.key.slice(0, 3), row.key.slice(3)].some((piece) =>
          [...s].every((face) => piece.includes(face)),
        ),
    );
    const safe = (v: Variant) =>
      !v.retired && v.requires.every((s) => mandatory.includes(s));
    const fallback = row.families.find((f) => f.variants.some(safe));
    if (!fallback) throw Error(row.id);
    // Reserve a place inside the cap for the only universally safe route.
    // The longest of those routes is ten turns in the open cases.
    const route = fallback.variants.find(safe);
    if (
      !route ||
      (!fallback.sourceCount &&
        (route.stm > 10 || route.seconds > 1.16 || route.regrips > 1))
    )
      throw Error(row.id);
    let extra = fallback.sourceCount ? 0 : 1;
    for (const f of row.families) {
      const best = f.variants[0];
      if (!best) throw Error(row.id);
      if (f.sourceCount || f === fallback || best.retired) continue;
      if (best.stm <= 9 && best.seconds <= 1 && best.regrips <= 1 && extra < 3)
        extra++;
      else for (const v of f.variants) v.retired = true;
    }
    // Keep every original angle as a saved choice. Score a single grip
    // with its own picture turn before merging the stacked spellings.
    const was = priorLeads[row.id as keyof typeof priorLeads];
    let previousStar: Variant | undefined;
    for (const f of row.families)
      for (const v of [...f.variants]) {
        if (v.retired) continue;
        if (v.moves === was) previousStar = v;
        const { moves, auf } = pairOpening(v.moves, v.auf);
        if (moves !== v.moves) add(row, moves, auf, false, "regrip", f.id, v);
      }
    if (!previousStar) throw Error(`${row.id} missing star ${was}`);
    row.preferred = previousStar.moves;
    mergeVariants(set, row);
    orderPairFamilies(row, previousStar);
    const first = row.families[0]?.variants[0];
    if (!first) throw Error(row.id);
    if (first.retired || (old && first.requires.length))
      throw Error(`${row.id} lead ${first.moves} needs ${first.requires}`);
    const variants = row.families.flatMap((f) => f.variants);
    for (const v of variants) {
      for (const setup of row.setups ?? []) {
        const made = inspectPair(slot, inverse(setup));
        if (!made) throw Error(setup);
        if (made.requires.join() !== v.requires.join()) continue;
        const u = (made.auf + (v.setup ?? 0)) % 4;
        const adjusted = simplify([setup, turns[u]].filter(Boolean).join(" "));
        v.setupMoves = adjusted;
        if (!u) break;
      }
    }
    if (old) {
      const protectedMoves = variants.filter(
        (v) => !v.requires.length && !v.retired,
      );
      const leads = row.families.flatMap((f) =>
        f.variants.filter((v) => !v.requires.length && !v.retired).slice(0, 1),
      );
      const make = (v: Variant): BuiltAlg => {
        const head = startOf({ moves: v.moves }, "none");
        const setup = v.setupMoves
          ? simplify(
              [v.setupMoves, turns[head.turns]].filter(Boolean).join(" "),
            )
          : undefined;
        return {
          moves: v.moves,
          auf: v.auf,
          metrics: metricsOf(v.moves),
          ...trainerAliases(v),
          ...(setup ? { setup } : {}),
        };
      };
      // The flat trainer shows one choice per family first, followed by
      // distinct grips. An absorbed U is not another choice in this view.
      const supported = new Set(
        row.families.filter((f) => f.sourceCount).flatMap((f) => f.variants),
      );
      const algs = [...new Set([...leads, ...protectedMoves])]
        .sort((a, b) => Number(supported.has(b)) - Number(supported.has(a)))
        .map(make);
      const retiredAlgs = [
        ...old.moves,
        ...("retired" in old ? old.retired : []),
      ]
        .filter(
          (m) => !algs.some((a) => a.moves === m || a.aliases?.includes(m)),
        )
        .map((m) => {
          const v = variants.find((v) => v.moves === m);
          if (!v) throw Error(m);
          return make(v);
        });
      for (const a of [...algs, ...retiredAlgs]) {
        const result = await verifyF2l(
          row.id.slice(set.length + 1),
          a.moves,
          at,
        );
        if (!result.ok) throw Error(`${row.id} ${a.moves}: ${result.reason}`);
      }
      trainer.candidates += algs.length + retiredAlgs.length;
      const idea = f2lIdea(
        puzzle,
        row.state,
        frontRightAlg(
          [turns[first.auf], first.moves].filter(Boolean).join(" "),
          at,
        ),
      );
      trainer.cases.push({
        id: row.id,
        label: row.label,
        group: row.tags[0] as string,
        state: row.state,
        algs,
        ...(retiredAlgs.length ? { retiredAlgs } : {}),
        recognise: null,
        idea: idea ? { en: idea.en, ru: idea.ru } : null,
        subsets: [],
      });
    }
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
  return { trainer, entries: [...rows.values()], previous };
}
