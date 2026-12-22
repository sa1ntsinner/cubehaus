import { type CubeState, cubeState } from "@cubehaus/cube";
import {
  byCentres,
  crossSolved,
  findPiece,
  SLOTS,
  type Slot,
  slotsSolved,
} from "@cubehaus/cube/pieces";
import { type Catalogue, type Entry, index, type Variant } from "./catalog";
import { executionFloor, type LibrarySet, scoreExecution } from "./execution";
import { closeFrame, familyId } from "./family";
import type { LayerSet } from "./layer-key";
import { compareSupport } from "./list-order";
import {
  after,
  canonical,
  inspectPair,
  inverse,
  normalize,
  pairAt,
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

export { handSet, readLastLayer } from "./state-cases";

/** Read the actual starting position. Other unfinished slots are available to
 * a variant, but a variant need not disturb all of them. */
export async function readPair(state: CubeState, slot: Slot) {
  const pair = pairAt(byCentres(state), slot);
  if (!pair) return null;
  const set = pairSets[slot];
  const entry = (await loadBase(set)).byKey(pair.key);
  if (!entry) return null;
  const star = entry.families
    .flatMap((f) => f.variants)
    .find((v) => v.moves === entry.preferred);
  const preferred = star?.requires.every((s) => pair.requires.includes(s))
    ? simplify(
        [turns[(pair.auf + (star.setup ?? 0)) % 4], star.moves]
          .filter(Boolean)
          .join(" "),
      )
    : null;
  return { set, id: entry.id, free: pair.requires, auf: pair.auf, preferred };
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

/** Keep the builder's order where the lists made one: it knows which writings people use. */
export function ranked(
  set: LibrarySet,
  c: Entry,
  style: Style = "fast",
  free: readonly Slot[] = [],
) {
  const builtOrder =
    style === "fast" &&
    (c.id.startsWith("f2l-") ||
      c.families.every((f) => f.sourceCount !== undefined));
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

let standard: Promise<ReturnType<typeof pairReader>> | undefined;
/** The shipped pairs, read once: every solve asks, and the times it weighs are kept. */
export function loadPairs() {
  standard ??= Promise.all(
    SLOTS.map(async (s) => [s, await loadBase(pairSets[s])] as const),
  ).then((sets) => pairReader(new Map(sets)));
  standard.catch(() => {
    standard = undefined;
  });
  return standard;
}
/** The most answers a pair reader keeps: a solve asks for a few hundred. */
const MOST_KEPT = 2000;
function kept<T>(map: Map<string, T>, key: string, make: () => T): T {
  let value = map.get(key);
  if (value === undefined) {
    value = make();
    if (map.size >= MOST_KEPT) map.clear();
    map.set(key, value);
  }
  return value;
}
function pairReader(db: Map<Slot, Base>) {
  const costs = new Map<string, ReturnType<typeof costOf>>();
  const weigh = (moves: string, style: Style, set: LibrarySet) =>
    kept(costs, `${set} ${style} ${moves}`, () => costOf(moves, style, set));
  type Found = ReturnType<typeof find>;
  const cases = new Map<string, Found>();
  /** Each family's quickest writing for a pair at an angle, in the catalogue's order. */
  function find(
    slot: Slot,
    faces: string,
    allowed: readonly Slot[],
    style: Style,
  ) {
    const { key, auf } = canonical(faces);
    const c = db.get(slot)?.byKey(key);
    if (!c) return [];
    return c.families.flatMap((f) => {
      const choices = f.variants
        .filter(
          (v) => !v.retired && v.requires.every((s) => allowed.includes(s)),
        )
        .map((v) => {
          const before = (auf + (v.setup ?? 0)) % 4;
          const moves = simplify(
            [turns[before], v.moves].filter(Boolean).join(" "),
          );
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
            pseudo: false,
            ...weigh(moves, style, pairSets[slot]),
          };
        })
        .sort(compare);
      return choices.slice(0, 1);
    });
  }
  type Writing = { moves: string; least: number };
  const written = new Map<string, readonly Writing[]>();
  /** Every writing for a pair that leaves the bottom layer alone, set up for its angle,
   * by the least time it can take: most never have to be weighed. */
  function writings(slot: Slot, faces: string, allowed: readonly Slot[]) {
    return kept(written, [slot, faces, ...allowed].join(" "), () => {
      const { key, auf } = canonical(faces);
      return (db.get(slot)?.byKey(key)?.families ?? [])
        .flatMap((f) => f.variants)
        .filter(
          (v) => !v.retired && v.requires.every((s) => allowed.includes(s)),
        )
        .map((v) => {
          const before = turns[(auf + (v.setup ?? 0)) % 4];
          const moves = simplify([before, v.moves].filter(Boolean).join(" "));
          return { moves, least: floorOf(moves) };
        })
        .filter(({ moves }) => !moves.includes("D"))
        .sort((a, b) => a.least - b.least);
    });
  }
  const quickest = new Map<string, string>();
  /** The quickest of them for two hands. */
  function insertion(slot: Slot, state: CubeState) {
    const done = slotsSolved(state);
    const allowed = SLOTS.filter((s) => !done.includes(s));
    const faces = pairFaces(state, slot);
    return kept(quickest, [slot, faces, ...allowed].join(" "), () => {
      let best = { moves: "", cost: Number.POSITIVE_INFINITY };
      for (const { moves, least } of writings(slot, faces, allowed)) {
        if (least >= best.cost) break;
        const { cost } = weigh(moves, "fast", pairSets[slot]);
        if (cost < best.cost) best = { moves, cost };
      }
      return best.moves;
    });
  }
  function lookup(
    slot: Slot,
    faces: string,
    allowed: readonly Slot[],
    style: Style,
    state?: CubeState,
  ) {
    const picks = kept(cases, [slot, faces, style, ...allowed].join(" "), () =>
      find(slot, faces, allowed, style),
    ).map((pick) => ({
      ...pick,
      pseudo:
        !!state &&
        !!pick.variant.pseudo &&
        matchesPartner(state, pick.variant.pseudo, pick.auf),
    }));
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
  return {
    ...{ options, forPair, rankPairs, pseudoOptions, after },
    ...{ weigh, writings, insertion },
  };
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
function compareRoute(pairs: Pairs, moves: string, baseline: string) {
  const plainSeconds = pairs.weigh(baseline, "fast", "f2l").cost;
  const seconds = pairs.weigh(moves, "fast", "f2l").cost;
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
            ...compareRoute(pairs, route, baseline),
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

const floorOf = (moves: string) => executionFloor(moves.split(" "), "f2l");

/** No pair goes in with less, whatever its turns overlap with: three turns, in seconds. */
const LEAST_PAIR = 0.1;
/** The most the first turn of a step can overlap with the last of the step before. */
const JOIN = 0.04;

// Compare routes to the same finish. The offset alone may have solved
// only one piece in each slot. Try both orders for any remaining work.
function finishBoth(
  pairs: Pairs,
  state: CubeState,
  corner: Slot,
  edge: Slot,
  prefix = { moves: "", least: 0 },
  limit = Number.POSITIVE_INFINITY,
) {
  let best: { route: string; cost: number } | undefined;
  for (const order of [
    [corner, edge],
    [edge, corner],
  ]) {
    let current = state;
    let done = slotsSolved(state);
    let { least } = prefix;
    const steps = prefix.moves ? [prefix.moves] : [];
    for (const slot of order) {
      if (done.includes(slot)) continue;
      const free = SLOTS.filter((s) => !done.includes(s));
      const ways = pairs.writings(slot, pairFaces(current, slot), free);
      if (!ways[0]) break;
      least += ways[0].least - JOIN;
      const left = order.filter((s) => s !== slot && !done.includes(s)).length;
      const most = Math.min(limit, best?.cost ?? limit);
      if (least + (slot === order[0] ? left * LEAST_PAIR : 0) >= most) break;
      const moves = pairs.insertion(slot, current);
      current = after(current, { moves });
      done = slotsSolved(current);
      steps.push(moves);
    }
    if (!order.every((slot) => done.includes(slot))) continue;
    const route = steps.join(" ");
    if (floorOf(route) >= Math.min(limit, best?.cost ?? limit)) continue;
    const { cost } = pairs.weigh(route, "fast", "f2l");
    if (cost < Math.min(limit, best?.cost ?? limit)) best = { route, cost };
  }
  return best?.route;
}

/** Every D offset that puts a mismatched corner and edge in together, the shortest first. */
function offsetInsertions(
  pairs: Pairs,
  state: CubeState,
  picks: (typeof pairs)["writings"] | (typeof pairs)["forPair"],
) {
  const done = slotsSolved(state);
  const baselines = new Map<string, string | undefined>();
  return offsets
    .flatMap(({ corner, edge, colours, offset, restore }) => {
      if (done.includes(corner) || done.includes(edge)) return [];
      const spot = findPiece(state, `D${corner}`);
      const other = findPiece(state, edge);
      if (spot.home || other.home) return [];
      const both = corner + edge;
      if (!baselines.has(both))
        baselines.set(both, finishBoth(pairs, state, corner, edge));
      const baseline = baselines.get(both);
      if (!baseline) return [];
      const shifted = after(state, { moves: offset });
      const facing = findPiece(shifted, `D${corner}`).facing;
      const faces =
        colours.map((c) => facing[c]).join("") +
        pairFaces(shifted, edge).slice(3);
      const free = SLOTS.filter((s) => !done.includes(s) || s === edge);
      return picks(edge, faces, free).flatMap((pick) => {
        if (pick.moves.includes("D")) return [];
        const moves = [offset, pick.moves, restore].join(" ");
        return [
          {
            ...{ corner, edge, offset, restore, moves, faces, baseline },
            least: floorOf(moves),
          },
        ];
      });
    })
    .sort((a, b) => a.least - b.least);
}

/**
 * An offset insertion carried through to both pairs, beside making them one by one; null
 * where it breaks something, or cannot come under `limit` seconds.
 */
function finishedOffset(
  pairs: Pairs,
  state: CubeState,
  {
    baseline,
    least,
    ...insertion
  }: ReturnType<typeof offsetInsertions>[number],
  limit = Number.POSITIVE_INFINITY,
) {
  const { corner, edge, moves } = insertion;
  const done = slotsSolved(state);
  const end = after(state, { moves });
  const now = slotsSolved(end);
  if (
    !crossSolved(end) ||
    !done.every((s) => now.includes(s)) ||
    !findPiece(end, `D${corner}`).home ||
    !findPiece(end, edge).home
  )
    return null;
  const left = [corner, edge].filter((slot) => !now.includes(slot)).length;
  if (least + left * LEAST_PAIR >= limit) return null;
  const route = finishBoth(
    ...([pairs, end, corner, edge, { moves, least }, limit] as const),
  );
  if (!route) return null;
  return {
    ...insertion,
    completed: now.filter((s) => !done.includes(s)),
    ...pairs.weigh(moves, "fast", "f2l"),
    ...compareRoute(pairs, route, baseline),
  };
}

export function offsetOptions(pairs: Pairs, state: CubeState) {
  if (!upright(state)) return [];
  return offsetInsertions(pairs, state, pairs.forPair)
    .flatMap((each) => finishedOffset(pairs, state, each) ?? [])
    .sort((a, b) => a.seconds - b.seconds);
}

/** The first of `offsetOptions` that saves this much, weighing only what could be it. */
export function offsetWorth(pairs: Pairs, state: CubeState, saves: number) {
  if (!upright(state)) return null;
  let best: ReturnType<typeof finishedOffset> = null;
  for (const each of offsetInsertions(pairs, state, pairs.writings)) {
    const plain = pairs.weigh(each.baseline, "fast", "f2l").cost;
    const limit = Math.min(plain - saves + 1e-9, best?.seconds ?? plain);
    if (each.least >= limit) continue;
    const found = finishedOffset(pairs, state, each, limit);
    if (found && found.savedSeconds >= saves)
      if (!best || found.seconds < best.seconds) best = found;
  }
  return best;
}

export type { PasteMatch, PasteRow } from "./paste";
export async function pasteAlgorithms(block: string) {
  return (await import("./paste")).pasteAlgorithms(block);
}
