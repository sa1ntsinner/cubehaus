/**
 * Writes src/data/more/*.json: the sets the trainer shows from the algorithm base (VLS,
 * ZBLL, the second block) and the longer Winter Variation lists. Every algorithm, picture
 * and setup is played on the sticker model here, so the app only reads them.
 *
 *   node --import ./scripts/resolve.mjs scripts/more.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { cubeState, type Face } from "@cubehaus/cube";
import { CORNER_PLACES, EDGE_PLACES } from "@cubehaus/cube/cross";
import { topOf } from "../src/angles";
import { loadLayer, loadSecondBlock, ranked } from "../src/base";
import type { Entry, Variant } from "../src/catalog";
import { closeFrame } from "../src/family";
import { layerGoal } from "../src/layer-key";
import { drags } from "../src/list-order";
import { loadTrainerSet } from "../src/load-set";
import type { MoreAlg, MoreCase } from "../src/more-sets";
import { inverse, simplify, turns } from "../src/pair-state";
import { lastSlotPictures, pictureOf } from "../src/pictures";
import { recolour } from "../src/show";
import { startOf, yFoldOf } from "../src/start";
import type { TrainerCaseData } from "../src/types";
import { layerFault } from "../src/written";

const out = new URL("../src/data/more/", import.meta.url);
mkdirSync(out, { recursive: true });
const join = (...words: (string | undefined)[]) =>
  simplify(words.filter(Boolean).join(" "));
const FACES: readonly Face[] = ["U", "F", "R", "B", "L", "D"];

/** Which piece each sticker belongs to, by its colours: `DFR`, `UB`. */
function pieces(state: ReturnType<typeof cubeState>) {
  const who = new Map<string, string>();
  for (const place of [...CORNER_PLACES, ...EDGE_PLACES]) {
    const at: string[] = [];
    for (let i = 0; i < place.length; i += 2)
      at.push(`${place[i]}${place[i + 1]}`);
    const name = at
      .map((s) => state[s[0] as Face][Number(s.slice(1))] as string)
      .sort((a, b) => "UDFBRL".indexOf(a) - "UDFBRL".indexOf(b))
      .join("");
    for (const s of at) who.set(s, name);
  }
  return who;
}

/** A cube's top (21 letters) and its three faces in view (27), each sticker through `say`. */
function pictures(
  moves: string,
  say: (letter: string, piece: string) => string,
) {
  const state = cubeState(3, moves);
  const who = pieces(state);
  const face = (f: Face, to = 9) =>
    state[f]
      .slice(0, to)
      .map((letter, i) =>
        i === 4
          ? (letter as string)
          : say(letter as string, who.get(f + i) as string),
      )
      .join("");
  return {
    top:
      face("U") +
      (["F", "R", "B", "L"] as const).map((f) => face(f, 3)).join(""),
    slot: face("U") + face("F") + face("R"),
    /** The bottom's sticker at the back, which no view from above shows. */
    back: say(state.D[7] as string, who.get("D7") as string),
  };
}
const oriented = (letter: string, piece: string) =>
  piece.includes("U") ? (letter === "U" ? "U" : "x") : letter;
const BLOCKS = ["DFR", "FR", "BR", "DBR", "DR", "FL", "DFL", "BL", "DBL", "DL"];
const blocks = (letter: string, piece: string) =>
  BLOCKS.includes(piece) ? letter : "x";

function blocksSolved(moves: string) {
  const state = cubeState(3, moves);
  const who = pieces(state);
  return FACES.every((f) =>
    state[f].every(
      (letter, i) =>
        i === 4 || !BLOCKS.includes(who.get(f + i) as string) || letter === f,
    ),
  );
}

type Set = "wv" | "vls" | "zbll" | "sb";
const goal = (set: Set, moves: string) =>
  set === "sb" ? blocksSolved(moves) : layerGoal(set, moves);

/** Best writing of each family in the published order, then the families' other grips. */
function writings(set: Set, c: Entry) {
  const profile = set === "zbll" ? "pll" : set === "sb" ? "f2l" : "ls-right";
  const leads = ranked(profile, c).map((r) => r.variant);
  const main = c.families
    .flatMap((f) => f.variants)
    .find((v) => v.moves === c.preferred);
  if (!main) throw Error(`${c.id}: no default`);
  const rest = c.families.flatMap((f) => f.variants).filter((v) => !v.retired);
  return [...new Set([main, ...leads, ...rest])];
}

function built(
  set: Set,
  c: Entry,
  view: Pick<TrainerCaseData, "id" | "state" | "pictures">,
): Pick<MoreCase, "algs" | "scrambles"> {
  const from =
    set === "sb"
      ? closeFrame(c.setups?.[0] as string)
      : inverse(closeFrame(c.pictureMoves ?? c.preferred));
  const target = (n: number) =>
    set === "zbll"
      ? pictureOf(view as TrainerCaseData, n)
      : lastSlotPictures(view as TrainerCaseData, n).slot;
  const seen = (moves: string) =>
    set === "zbll"
      ? topOf(cubeState(3, moves))
      : pictures(moves, set === "sb" ? blocks : oriented).slot;
  const scrambles = new Set<string>();
  // `U F' U F` after a U' is `F' U F`: one row, whichever way it was published.
  const rows = new Set<string>();
  const shown = writings(set, c).filter((v) => {
    const { turns: n, rotation, moves } = startOf(v, yFoldOf(set));
    const row = `${n}/${rotation}/${moves}`;
    return !rows.has(row) && rows.add(row);
  });
  const main = shown[0] as Variant;
  const algs = shown.map((v): MoreAlg => {
    const start = startOf(v, yFoldOf(set));
    const played = [turns[v.auf], v.moves].filter(Boolean).join(" ");
    if (!goal(set, closeFrame(`${from} ${played}`)))
      throw Error(`${c.id}: ${v.moves} does not solve the picture`);
    // The way there as people write it, else this algorithm undone; without the turn of
    // the whole cube round it, which a last layer does not need.
    const ways = [...(c.setups ?? []), v.setupMoves, inverse(v.moves), from]
      .filter((w): w is string => !!w)
      .map((w) =>
        closeFrame(
          set === "zbll" ? w.replace(/^y\S* /, "").replace(/ y\S*$/, "") : w,
        ),
      );
    for (const way of [...ways].reverse())
      if (/^[URFDLB]['2]?( [URFDLB]['2]?)*$/.test(way)) scrambles.add(way);
    const spellings = (v.aliases ?? []).map((a) => a.moves);
    const place = drags(v, main)
      ? "retired"
      : layerFault(v.moves)
        ? "odd"
        : undefined;
    const wanted = target(start.turns);
    for (const way of ways)
      for (const colour of set === "zbll" ? turns : [""])
        for (const u of turns) {
          const setup = join(colour, way, u);
          if (
            seen(setup) === wanted &&
            goal(set, closeFrame(`${setup} ${start.moves}`))
          )
            return place
              ? [v.moves, v.auf, setup, spellings, place]
              : spellings.length
                ? [v.moves, v.auf, setup, spellings]
                : [v.moves, v.auf, setup];
        }
    throw Error(`${c.id}: no setup for ${v.moves}`);
  });
  if (set === "sb" && !scrambles.size)
    for (const a of algs) scrambles.add(a[2]);
  if (!scrambles.size) throw Error(`${c.id}: no scramble`);
  return { algs, scrambles: [...scrambles].reverse().slice(0, 6) };
}

const write = (name: string, data: unknown) =>
  writeFileSync(new URL(`${name}.json`, out), `${JSON.stringify(data)}\n`);
const once = (labels: readonly string[]) => {
  if (new Set(labels).size !== labels.length)
    throw Error("Two cases look alike");
};

/* ---- Winter Variation: the `ls-right` cases' longer lists ---- */
{
  const cases = await loadTrainerSet("ls-right");
  const wv = await loadLayer("wv");
  write(
    "wv",
    Object.fromEntries(
      cases.map((view) => {
        const c = wv.byKey(view.state) as Entry;
        return [view.id, built("wv", c, view).algs];
      }),
    ),
  );
}

/* ---- VLS: by the top edges that already show the top colour ---- */
{
  const vls = await loadLayer("vls");
  const order = ["none", "ub", "ul", "ur", "ub-ul", "ub-ur", "ul-ur"];
  /** What a group shares: the pair and the top's edges; its corners stay grey. */
  const shared = (top: string) =>
    [...top]
      .map((letter, i) => {
        const corner = i < 9 ? i % 2 === 0 && i !== 4 : (i - 9) % 3 !== 1;
        return corner && letter === "U" ? "x" : letter;
      })
      .join("");
  const groups = new Map<string, MoreCase[]>();
  for (const c of vls.cases) {
    // Every edge oriented is Winter Variation, a set of its own.
    if (c.state.startsWith("0000-")) continue;
    const p = pictures(
      inverse(closeFrame(c.pictureMoves ?? c.preferred)),
      oriented,
    );
    // The pair stands over the front edge's place, so three edges are there to be read.
    const up = [
      ["ub", 1],
      ["ul", 3],
      ["ur", 5],
    ].flatMap(([name, i]) =>
      p.top[i as number] === "U" ? [name as string] : [],
    );
    const id = up.join("-") || "none";
    const view = {
      id: c.id,
      state: c.state,
      pictures: { top: p.top, slot: p.slot },
    };
    const row = groups.get(id) ?? [];
    row.push({ ...view, ...built("vls", c, view) });
    groups.set(id, row);
  }
  console.log([...groups].map(([id, row]) => `${id} ${row.length}`));
  const names = [...groups.keys()].sort(
    (a, b) => order.indexOf(a) - order.indexOf(b),
  );
  once([...groups.values()].flat().map((c) => c.pictures?.top as string));
  write(
    "vls",
    names.map((id) => ({
      id,
      stickers: shared(groups.get(id)?.[0]?.pictures?.top as string),
      cases: (groups.get(id) as MoreCase[]).sort(
        (a, b) =>
          (a.algs[0]?.[0].split(" ").length ?? 0) -
            (b.algs[0]?.[0].split(" ").length ?? 0) || (a.id < b.id ? -1 : 1),
      ),
    })),
  );
}

/* ---- ZBLL: by the corners' shape, then by where the corners go (COLL's cases) ---- */
{
  const SIDE = [10, 13, 16, 19];
  const EDGES = [1, 3, 5, 7, ...SIDE];
  /** The corners alone, whatever way round and in whatever colours. */
  const corners = (c: TrainerCaseData) =>
    [0, 1, 2, 3]
      .flatMap((t) => {
        const p = [...pictureOf(c, t)]
          .map((l, i) => (EDGES.includes(i) ? "x" : l))
          .join("");
        return [0, 1, 2, 3].map((k) => recolour(p, k));
      })
      .sort()[0] as string;
  const coll = await loadTrainerSet("coll");
  const oll = await loadTrainerSet("oll");
  const zbll = await loadLayer("zbll");
  const found = new Map<string, MoreCase[]>();
  for (const c of zbll.cases) {
    // Every corner oriented is PLL.
    if (c.tags.includes("0000")) continue;
    const view = { id: c.id, state: c.state };
    const key = corners(view as TrainerCaseData);
    const row = found.get(key) ?? [];
    row.push({ ...view, ...built("zbll", c, view) });
    found.set(key, row);
  }
  const shapes = ["T", "U", "L", "Pi", "H", "S", "AS"];
  const tile: Record<string, string> = {
    H: "OLL 21",
    Pi: "OLL 22",
    U: "OLL 23",
    T: "OLL 24",
    L: "OLL 25",
    AS: "OLL 26",
    S: "OLL 27",
  };
  const index = shapes.map((shape) => {
    const rows = coll.filter((c) => c.group === shape);
    const sections = rows.map((c) => {
      const cases = found.get(corners(c));
      if (!cases) throw Error(c.label);
      found.delete(corners(c));
      return {
        coll: c.label,
        cases: cases.sort((a, b) => (a.id < b.id ? -1 : 1)),
      };
    });
    write(
      `zbll-${shape.toLowerCase()}`,
      sections.flatMap((s) =>
        s.cases.map(({ id, algs, scrambles }) => ({ id, algs, scrambles })),
      ),
    );
    const drawn = oll.find((c) => c.label === tile[shape]);
    if (!drawn) throw Error(shape);
    return {
      id: shape.toLowerCase(),
      shape,
      stickers: pictureOf(drawn),
      sections: sections.map((s) => ({
        coll: s.coll,
        states: s.cases.map((c) => c.state),
      })),
    };
  });
  if (found.size) throw Error("A ZBLL without its COLL");
  console.log(
    index.map((s) => `${s.shape} ${s.sections.map((x) => x.states.length)}`),
  );
  write("zbll", index);
}

/* ---- The second block's last pair ---- */
{
  const order = ["top", "edge", "corner", "slot", "front", "back"];
  const groups = new Map<string, MoreCase[]>();
  for (const c of await loadSecondBlock()) {
    const [corner, edge] = [
      c.state.slice(0, 3),
      [...c.state.slice(3)].sort().join(""),
    ];
    const up = corner.includes("U");
    const id =
      edge === "BD"
        ? "back"
        : edge === "DF"
          ? "front"
          : edge === "FR"
            ? up
              ? "edge"
              : "slot"
            : up
              ? "top"
              : "corner";
    const p = pictures(closeFrame(c.setups?.[0] as string), blocks);
    const slot = id === "back" ? p.slot + p.back : p.slot;
    const view = { id: c.id, state: c.state, pictures: { top: p.top, slot } };
    const row = groups.get(id) ?? [];
    row.push({
      ...view,
      ...built("sb", c, { ...view, pictures: { top: p.top, slot: p.slot } }),
    });
    groups.set(id, row);
  }
  console.log([...groups].map(([id, row]) => `${id} ${row.length}`));
  once([...groups.values()].flat().map((c) => c.pictures?.slot as string));
  write(
    "sb",
    [...groups.keys()]
      .sort((a, b) => order.indexOf(a) - order.indexOf(b))
      .map((id) => ({ id, cases: groups.get(id) })),
  );
}
