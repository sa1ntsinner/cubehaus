import { type CubeState, cubeState } from "@cubehaus/cube";
import {
  crossSolved,
  findPiece,
  SLOTS,
  type Slot,
  slotsSolved,
} from "@cubehaus/cube/pieces";
import { type Catalogue, type Entry, index, type Variant } from "./catalog";
import { type LibrarySet, scoreExecution } from "./execution";
import { closeFrame, familyId } from "./family";
import type { LayerSet } from "./layer-key";
import { compareSupport } from "./list-order";
import {
  after,
  canonical,
  inspectPair,
  inverse,
  normalize,
  pairFaces,
  pairSets,
  simplify,
  turns,
} from "./pair-state";
import type { TwoSet } from "./two-cases";
import { measure } from "./variant";

export type { Catalogue, Entry, Family, Variant } from "./catalog";
export type { LibrarySet } from "./execution";
export { familyId } from "./family";
export { metricsOf } from "./metrics";
export { canonical, pairFaces, pairSets } from "./pair-state";

const files = {
  cmll: () => import("./data/base/cmll.json"),
  coll: () => import("./data/base/coll.json"),
  "f2l-back-left": () => import("./data/base/f2l-back-left.json"),
  "f2l-back": () => import("./data/base/f2l-back.json"),
  "f2l-left": () => import("./data/base/f2l-left.json"),
  f2l: () => import("./data/base/f2l.json"),
  "five-l2c": () => import("./data/base/five-l2c.json"),
  "five-l2e": () => import("./data/base/five-l2e.json"),
  "four-l2c": () => import("./data/base/four-l2c.json"),
  "four-l2e": () => import("./data/base/four-l2e.json"),
  "four-parity": () => import("./data/base/four-parity.json"),
  "ls-front": () => import("./data/base/ls-front.json"),
  "ls-right": () => import("./data/base/ls-right.json"),
  "oh-oll-right": () => import("./data/base/oh-oll-right.json"),
  "oh-oll": () => import("./data/base/oh-oll.json"),
  "oh-pll-right": () => import("./data/base/oh-pll-right.json"),
  "oh-pll": () => import("./data/base/oh-pll.json"),
  oll: () => import("./data/base/oll.json"),
  ollcp: () => import("./data/base/ollcp.json"),
  pll: () => import("./data/base/pll.json"),
  "two-adj": () => import("./data/base/two-adj.json"),
  "two-cll": () => import("./data/base/two-cll.json"),
  "two-diag": () => import("./data/base/two-diag.json"),
  "two-oll": () => import("./data/base/two-oll.json"),
  "two-pbl": () => import("./data/base/two-pbl.json"),
} satisfies Record<LibrarySet, () => Promise<unknown>>;
export const baseSets = Object.keys(files) as LibrarySet[];
type Base = ReturnType<typeof index>;
const cache = new Map<LibrarySet, Promise<Base>>();
export function loadBase(set: LibrarySet) {
  let data = cache.get(set);
  if (!data) {
    data = files[set]().then((m) => index(m.default as unknown as Catalogue));
    cache.set(set, data);
    data.catch(() => cache.delete(set));
  }
  return data;
}

export async function classify(
  set: LibrarySet,
  input: string,
): Promise<string[]> {
  const slot = SLOTS.find((s) => pairSets[s] === set);
  if (slot) {
    const word = normalize(input);
    if (!word) return [];
    const held = closeFrame(word);
    if (!held.length) return [];
    const p = inspectPair(slot, held);
    const c = p && (await loadBase(set)).byKey(p.key);
    return c ? [c.id] : [];
  }
  const { size, twoMatches, readKey } = await import("./classify");
  const moves = normalize(input, size(set));
  if (!moves) return [];
  const data = await loadBase(set);
  if (size(set) === 2) {
    const keys = await twoMatches(
      set as TwoSet,
      data.cases.map((c) => c.state),
      moves,
    );
    return data.cases.filter((c) => keys.includes(c.state)).map((c) => c.id);
  }
  const key = await readKey(set, moves);
  const found = key && data.byKey(key);
  return found ? [found.id] : [];
}

export type Style = "fast" | "beginner" | "oh-left" | "oh-right";
function costOf(moves: string, style: Style, set: LibrarySet, before = 0) {
  const profile =
    style === "oh-left"
      ? "oh-oll"
      : style === "oh-right"
        ? "oh-oll-right"
        : set;
  const { seconds, regrips, stm, risk, flow } = scoreExecution(moves, {
    set: profile,
    before,
    after: 0,
  });
  const generators = new Set(
    moves.split(" ").map((t) => t.replace(/2?'?$/, "")),
  ).size;
  const cost = style === "beginner" ? generators * 100 + stm : seconds;
  return {
    cost,
    reasons: { style, seconds, regrips, stm, generators, risk, flow },
  };
}
const compare = (a: { cost: number }, b: { cost: number }) => a.cost - b.cost;

/** Keep the builder's speed-checked order for the standard F2L picker. */
export function ranked(
  set: LibrarySet,
  c: Entry,
  style: Style = "fast",
  free: readonly Slot[] = [],
) {
  const builtOrder = style === "fast" && c.id.startsWith("f2l-");
  const picks = c.families.flatMap((f) => {
    const choices = f.variants
      .filter((v) => !v.retired && v.requires.every((s) => free.includes(s)))
      .map((v) => {
        const moves = simplify(
          [turns[v.auf], v.moves].filter(Boolean).join(" "),
        );
        return {
          family: f.id,
          sourceCount: f.sourceCount ?? 0,
          trusted: !!f.trusted,
          variant: v,
          moves,
          // The scorer distinguishes an adjustment from an internal U.
          ...(f.sourceCount !== undefined || set.startsWith("f2l")
            ? costOf(v.moves, style, set, v.auf)
            : costOf(moves, style, set)),
        };
      });
    if (!builtOrder)
      choices.sort(
        (a, b) =>
          Number(!!b.variant.listed) - Number(!!a.variant.listed) ||
          compare(a, b),
      );
    return choices.slice(0, 1);
  });
  return builtOrder
    ? picks
    : picks.sort((a, b) => compareSupport(a, b) || compare(a, b));
}

function upright(state: CubeState) {
  return (
    Object.entries(state).every(([f, stickers]) => stickers[4] === f) &&
    crossSolved(state)
  );
}
function matchesPartner(
  state: CubeState,
  p: NonNullable<Variant["pseudo"]>,
  auf: number,
) {
  const { facing } = findPiece(state, p.piece);
  let faces = [...p.piece].map((c) => facing[c]).join("");
  if (!faces.includes("U")) return false;
  for (let i = 0; i < auf; i++)
    faces = faces.replace(
      /[FRBL]/g,
      (c) => "LFRB"["FRBL".indexOf(c)] as string,
    );
  return faces === p.faces;
}

export async function loadPairs() {
  const db = new Map(
    await Promise.all(
      SLOTS.map(async (s) => [s, await loadBase(pairSets[s])] as const),
    ),
  );
  return pairReader(db);
}
function pairReader(db: Map<Slot, Base>) {
  const costs = new Map<string, ReturnType<typeof costOf>>();
  function lookup(
    slot: Slot,
    faces: string,
    allowed: readonly Slot[],
    style: Style,
    state?: CubeState,
  ) {
    const { key, auf } = canonical(faces);
    const c = db.get(slot)?.byKey(key);
    if (!c) return [];
    const picks = c.families.flatMap((f) => {
      const choices = f.variants
        .filter(
          (v) => !v.retired && v.requires.every((s) => allowed.includes(s)),
        )
        .map((v) => {
          const before = (auf + (v.setup ?? 0)) % 4;
          const moves = simplify(
            [turns[before], v.moves].filter(Boolean).join(" "),
          );
          const id = style + moves;
          let score = costs.get(id);
          if (!score) {
            score = costOf(moves, style, pairSets[slot]);
            costs.set(id, score);
          }
          const pseudo =
            !!state && !!v.pseudo && matchesPartner(state, v.pseudo, before);
          return {
            caseId: c.id,
            sourceCount: f.sourceCount ?? 0,
            trusted: !!f.trusted,
            slot,
            moves,
            auf: before,
            requires: v.requires,
            family: f.id,
            variant: v,
            pseudo,
            ...score,
          };
        })
        .sort(compare);
      return choices.slice(0, 1);
    });
    // A real cube needs the fastest continuation. A case lookup keeps
    // the catalogue family order and rescores grips at the given angle.
    if (state) return picks.sort(compare);
    return style === "fast"
      ? picks
      : picks.sort((a, b) => compareSupport(a, b) || compare(a, b));
  }
  function forPair(
    slot: Slot,
    faces: string,
    free: readonly Slot[] = [],
    style: Style = "fast",
  ) {
    return lookup(slot, faces, free, style);
  }
  // Solve analysis compares the fastest safe continuation from an actual
  // state. The case picker uses forPair or ranked, which put lists first.
  function options(
    slot: Slot,
    state: CubeState,
    free?: readonly Slot[],
    style: Style = "fast",
  ) {
    if (!upright(state)) return [];
    const done = slotsSolved(state);
    const allowed = SLOTS.filter(
      (s) => !done.includes(s) && (!free || free.includes(s)),
    );
    return lookup(slot, pairFaces(state, slot), allowed, style, state);
  }

  // A joined, mismatched pair may be worth inserting even when neither
  // complete slot can be claimed. Match the two individual pieces.
  const insertions = new Map<
    string,
    {
      corner: string;
      edge: string;
      faces: string;
      offset: string;
      restore: string;
    }
  >();
  for (const [slot, data] of db)
    for (const c of data.byTag("pseudo"))
      for (const f of c.families)
        for (const v of f.variants) {
          if (
            v.retired ||
            !v.pseudo ||
            !v.offset ||
            !v.restore ||
            insertions.has(v.moves)
          )
            continue;
          const corner =
            v.pseudo.piece.length === 3 ? v.pseudo.piece : `D${slot}`;
          const edge = v.pseudo.piece.length === 2 ? v.pseudo.piece : slot;
          const target = inspectPair(slot, v.moves);
          if (!target) throw Error(v.moves);
          const faces =
            v.pseudo.piece.length === 3
              ? v.pseudo.faces + target.faces.slice(3)
              : target.faces.slice(0, 3) + v.pseudo.faces;
          insertions.set(v.moves, {
            corner,
            edge,
            faces,
            offset: v.offset,
            restore: v.restore,
          });
        }
  function pseudoOptions(state: CubeState, style: Style = "fast") {
    if (!upright(state)) return [];
    const at = new Map(SLOTS.map((s) => [s, pairFaces(state, s)]));
    return [...insertions]
      .flatMap(([word, p]) => {
        const faces = at.get(p.corner.slice(1) as Slot)?.slice(0, 3) as string;
        const edge = at.get(p.edge as Slot)?.slice(3) as string;
        const current = canonical(faces + edge);
        const target = canonical(p.faces);
        if (current.key !== target.key) return [];
        const auf = (current.auf - target.auf + 4) % 4;
        const moves = [turns[auf], word].filter(Boolean).join(" ");
        return [{ ...p, auf, moves, ...costOf(moves, style, "f2l") }];
      })
      .sort(compare);
  }
  function rankPairs(state: CubeState, style: Style = "fast") {
    if (!upright(state)) return [];
    const done = slotsSolved(state);
    const free = SLOTS.filter((s) => !done.includes(s));
    return free
      .flatMap((s) =>
        lookup(s, pairFaces(state, s), free, style, state).slice(0, 1),
      )
      .sort(compare);
  }
  return { options, forPair, rankPairs, pseudoOptions, after };
}

export type { LayerSet } from "./layer-key";
export async function layerKey(set: LayerSet, moves: string) {
  return (await import("./layer-key")).layerKey(set, moves);
}
const layers = {
  wv: () => import("./data/base/wv.json"),
  vhls: () => import("./data/base/vhls.json"),
  vls: () => import("./data/base/vls.json"),
  zbls: () => import("./data/base/zbls.json"),
  zbll: () => import("./data/base/zbll.json"),
};
export async function loadSecondBlock(): Promise<readonly Entry[]> {
  return (await import("./data/base/sb.json")).default
    .cases as unknown as Entry[];
}
export async function loadLayer(set: LayerSet) {
  const data = (await layers[set]()).default;
  const profile = set === "zbll" ? "pll" : "ls-right";
  const db = index({ ...data, set: profile } as Catalogue);
  return {
    ...db,
    set,
    ranked: (c: Entry, style: Style = "fast") => ranked(profile, c, style),
  };
}

export type PersonalSet = LibrarySet | LayerSet;
function isLayer(set: PersonalSet): set is LayerSet {
  return Object.hasOwn(layers, set);
}
export function scoringSet(set: PersonalSet) {
  return isLayer(set) ? (set === "zbll" ? "pll" : "ls-right") : set;
}
export type PersonalAlgorithm = {
  set: PersonalSet;
  caseId: string;
  moves: string;
  addedAt: number;
};
async function validated(record: PersonalAlgorithm) {
  const { set, caseId, addedAt } = record;
  if (
    typeof record.moves !== "string" ||
    !Number.isSafeInteger(addedAt) ||
    addedAt < 0
  )
    throw Error("Invalid addition");
  if (isLayer(set)) {
    const { layerKey, layerSetup } = await import("./layer-key");
    const word = normalize(record.moves);
    const c = (await loadLayer(set)).byId(caseId);
    if (!word || !c || (await layerKey(set, word)) !== c.key)
      throw Error("Wrong layer");
    const moves = closeFrame(word);
    const auf = await layerSetup(set, c.pictureMoves ?? c.preferred, moves);
    if (auf < 0) throw Error("No valid adjustment");
    return measure(scoringSet(set), moves, auf, "personal");
  }
  if (!baseSets.includes(set)) throw Error("Unknown set");
  const c = (await loadBase(set)).byId(caseId);
  const slot = SLOTS.find((s) => pairSets[s] === set);
  const word = normalize(
    record.moves,
    slot ? 3 : (await import("./classify")).size(set),
  );
  if (!c || !word || !(await classify(set, word)).includes(caseId))
    throw Error("Wrong case");
  const moves =
    slot || set === "cmll" || set === "ollcp" ? closeFrame(word) : word;
  if (slot) {
    const pair = inspectPair(slot, moves);
    const first = c.families[0]?.variants[0];
    if (!pair || !first) throw Error("Invalid insertion");
    const setup = (4 - pair.auf) % 4;
    const auf = (4 + setup + first.auf - (first.setup ?? 0)) % 4;
    return {
      ...measure(set, moves, auf, "personal"),
      setup,
      requires: pair.requires,
    };
  }
  const auf = await (await import("./classify")).pictureSetup(set, c, moves);
  if (auf < 0) throw Error("No valid adjustment");
  return measure(set, moves, auf, "personal");
}
export async function personalAlgorithm(
  set: PersonalSet,
  caseId: string,
  moves: string,
  addedAt: number,
) {
  const record = { set, caseId, moves, addedAt };
  await validated(record);
  return record;
}

export async function personalReader(records: readonly PersonalAlgorithm[]) {
  const databases = new Map<PersonalSet, Base>();
  async function database(set: PersonalSet) {
    const cached = databases.get(set);
    if (cached) return cached;
    const data = isLayer(set) ? await loadLayer(set) : await loadBase(set);
    const copy = index({
      ...data,
      set: scoringSet(set),
      cases: structuredClone(data.cases),
    });
    databases.set(set, copy);
    return copy;
  }
  for (const record of records) {
    const v = await validated(record);
    const c = (await database(record.set)).byId(record.caseId);
    if (!c) throw Error("Unknown case");
    const id = familyId(v.moves, c);
    let family = c.families.find((f) => f.id === id);
    if (!family) {
      family = { id, variants: [] };
      c.families.push(family);
    }
    if (!family.variants.some((a) => a.moves === v.moves && !a.retired))
      family.variants.push(v);
  }
  return {
    async loadPairs() {
      return pairReader(
        new Map(
          await Promise.all(
            SLOTS.map(async (s) => [s, await database(pairSets[s])] as const),
          ),
        ),
      );
    },
    async database(set: PersonalSet) {
      return { ...(await database(set)), set };
    },
    async ranked(
      set: PersonalSet,
      id: string,
      style: Style = "fast",
      free: readonly Slot[] = [],
    ) {
      const c = (await database(set)).byId(id);
      return c ? ranked(scoringSet(set), c, style, free) : [];
    },
  };
}

type Pairs = Awaited<ReturnType<typeof loadPairs>>;
function plain(pairs: Pairs, state: CubeState, slot: Slot) {
  return pairs.options(slot, state).find((o) => !o.moves.includes("D"));
}
function compareRoute(moves: string, baseline: string) {
  const plainSeconds = costOf(baseline, "fast", "f2l").cost;
  const seconds = costOf(moves, "fast", "f2l").cost;
  return {
    route: moves,
    plain: baseline,
    plainSeconds,
    seconds,
    savedSeconds: plainSeconds - seconds,
  };
}

// Search the actual position. A static pair key alone cannot predict a second pair.
export function continuations(pairs: Pairs, state: CubeState, slot: Slot) {
  const basic = plain(pairs, state, slot);
  if (!basic) return [];
  const reference = after(state, basic);
  const done = slotsSolved(state);
  return pairs
    .options(slot, state)
    .flatMap((first) => {
      const end = after(state, first);
      return SLOTS.flatMap((next) => {
        if (next === slot || done.includes(next)) return [];
        const faces = pairFaces(end, next);
        const joined = faces.slice(1, 3) === faces.slice(3);
        const follow = pairs
          .options(next, end)
          .find((p) => joined || p.reasons.stm <= 4);
        if (!follow && !slotsSolved(end).includes(next)) return [];
        const other = pairs.options(next, reference)[0];
        const route = [first.moves, follow?.moves].filter(Boolean).join(" ");
        const baseline = [basic.moves, other?.moves].filter(Boolean).join(" ");
        return [
          {
            moves: first.moves,
            next,
            faces,
            setup: !follow ? "solved" : joined ? "joined" : "easy",
            follow: follow?.moves ?? "",
            turns: follow?.reasons.stm ?? 0,
            ...compareRoute(route, baseline),
          },
        ];
      });
    })
    .sort((a, b) => a.seconds - b.seconds);
}

// A D offset puts a different corner under the target edge. Translate
// sticker colours into that temporary frame, including left/right order.
const offsets = ["D", "D2", "D'"].flatMap((offset) =>
  SLOTS.map((corner) => {
    const home = findPiece(cubeState(3, offset), `D${corner}`).facing;
    const edge = SLOTS.find((s) =>
      [...s].every((f) => Object.values(home).some((v) => v === f)),
    );
    if (!edge) throw Error("Unknown edge");
    const colours = [...`D${edge}`].map(
      (f) => Object.keys(home).find((c) => home[c] === f) as string,
    );
    return { corner, edge, colours, offset, restore: inverse(offset) };
  }),
);

// Compare routes to the same finish. The offset alone may have solved
// only one piece in each slot. Try both orders for any remaining work.
function finishBoth(
  pairs: Pairs,
  state: CubeState,
  corner: Slot,
  edge: Slot,
  prefix: string,
) {
  const routes: string[] = [];
  for (const order of [
    [corner, edge],
    [edge, corner],
  ]) {
    let current = state;
    const route = prefix ? [prefix] : [];
    for (const slot of order) {
      if (slotsSolved(current).includes(slot)) continue;
      const step = plain(pairs, current, slot);
      if (!step) break;
      current = after(current, step);
      route.push(step.moves);
    }
    if (order.every((slot) => slotsSolved(current).includes(slot)))
      routes.push(route.join(" "));
  }
  return routes.sort(
    (a, b) => costOf(a, "fast", "f2l").cost - costOf(b, "fast", "f2l").cost,
  )[0];
}

export function offsetOptions(pairs: Pairs, state: CubeState) {
  if (!upright(state)) return [];
  const done = slotsSolved(state);
  return offsets
    .flatMap(({ corner, edge, colours, offset, restore }) => {
      if (done.includes(corner) || done.includes(edge)) return [];
      const spot = findPiece(state, `D${corner}`);
      const other = findPiece(state, edge);
      if (spot.home || other.home) return [];
      const shifted = after(state, { moves: offset });
      const facing = findPiece(shifted, `D${corner}`).facing;
      const faces =
        colours.map((c) => facing[c]).join("") +
        pairFaces(shifted, edge).slice(3);
      const free = SLOTS.filter((s) => !done.includes(s) || s === edge);
      const baseline = finishBoth(pairs, state, corner, edge, "");
      if (!baseline) return [];
      return pairs.forPair(edge, faces, free).flatMap((pick) => {
        if (pick.moves.includes("D")) return [];
        const moves = [offset, pick.moves, restore].join(" ");
        const end = after(state, { moves });
        if (
          !crossSolved(end) ||
          !done.every((s) => slotsSolved(end).includes(s)) ||
          !findPiece(end, `D${corner}`).home ||
          !findPiece(end, edge).home
        )
          return [];
        const route = finishBoth(pairs, end, corner, edge, moves);
        if (!route) return [];
        return [
          {
            corner,
            edge,
            offset,
            restore,
            moves,
            faces,
            completed: slotsSolved(end).filter((s) => !done.includes(s)),
            ...costOf(moves, "fast", "f2l"),
            ...compareRoute(route, baseline),
          },
        ];
      });
    })
    .sort((a, b) => a.seconds - b.seconds);
}

export type { PasteMatch, PasteRow } from "./paste";
export async function pasteAlgorithms(block: string) {
  return (await import("./paste")).pasteAlgorithms(block);
}
