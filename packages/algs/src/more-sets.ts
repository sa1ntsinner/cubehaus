import { type Metrics, metricsOf } from "./metrics";
import type { TrainerCaseData } from "./types";

/**
 * The trainer's further sets, each read when it is opened and never before: VLS (Winter
 * Variation with top edges still to orient), ZBLL and the last pair of Roux's second block.
 * VLS and ZBLL are lists of groups. ZBLL's first list needs an index alone; the algorithms
 * of a shape come in a file of their own when the shape is asked for. The files are written
 * by scripts/more.ts, which plays every algorithm and setup on the sticker model.
 */
export type MoreSetId = "vls" | "zbll" | "sb";

/**
 * An algorithm as the files keep it: its moves, the U turns before them, the setup, and
 * the other spellings somebody may have chosen it by. `retired` is one the list leaves
 * out (list-order.ts `drags`), kept for somebody who chose it, and `odd` one that stands
 * in the whole list alone.
 */
export type MoreAlg = [
  moves: string,
  auf: number,
  setup: string,
  aliases?: string[],
  place?: "retired" | "odd",
];
export type MoreCase = {
  id: string;
  state: string;
  pictures?: { top: string; slot: string };
  algs: MoreAlg[];
  scrambles: string[];
};

/** ZBLL's shapes in the order they are listed, and VLS's groups by the edges already up. */
export const ZBLL_SHAPES = ["t", "u", "l", "pi", "h", "s", "as"] as const;
export const VLS_EDGES = [
  "none",
  "ub",
  "ul",
  "ur",
  "ub-ul",
  "ub-ur",
  "ul-ur",
] as const;

export type MoreGroup = {
  id: string;
  /** What every case of the group shows: 21 letters, as a last-layer picture. */
  stickers: string;
  /** Its cases as they are listed: ZBLL's without their algorithms. */
  cases: readonly TrainerCaseData[];
};

const algOf = ([moves, auf, setup, aliases, place]: MoreAlg): {
  moves: string;
  auf: number;
  setup: string;
  aliases?: string[];
  metrics: Metrics;
  odd?: true;
} => ({
  moves,
  auf,
  setup,
  ...(aliases?.length ? { aliases } : {}),
  metrics: metricsOf(moves),
  ...(place === "odd" ? { odd: true } : {}),
});

const listed = (algs: readonly MoreAlg[]) => {
  const retired = algs.filter((alg) => alg[4] === "retired").map(algOf);
  return {
    algs: algs.filter((alg) => alg[4] !== "retired").map(algOf),
    ...(retired.length ? { retiredAlgs: retired } : {}),
  };
};

const caseOf = (
  c: MoreCase,
  label: string,
  group: string,
): TrainerCaseData => ({
  id: c.id,
  label,
  group,
  state: c.state,
  ...listed(c.algs),
  scrambles: c.scrambles,
  recognise: null,
  subsets: [],
  ...(c.pictures ? { pictures: c.pictures } : {}),
});

/** VLS: seven groups of 27. A case is named by its group's edges and its number there. */
export async function loadVls(): Promise<readonly MoreGroup[]> {
  const groups = (await import("./data/more/vls.json"))
    .default as unknown as readonly {
    id: string;
    stickers: string;
    cases: MoreCase[];
  }[];
  return groups.map(({ id, stickers, cases }) => ({
    id,
    stickers,
    cases: cases.map((c, i) =>
      caseOf(
        c,
        `${id === "none" ? id : id.toUpperCase().replace("-", " ")} ${i + 1}`,
        id,
      ),
    ),
  }));
}

/** ZBLL's index: its shapes with their cases, by COLL's case and a number under it. */
export async function loadZbll(): Promise<readonly MoreGroup[]> {
  const shapes = (await import("./data/more/zbll.json"))
    .default as unknown as readonly {
    id: string;
    stickers: string;
    sections: { coll: string; states: string[] }[];
  }[];
  return shapes.map(({ id, stickers, sections }) => ({
    id,
    stickers,
    cases: sections.flatMap(({ coll, states }) =>
      states.map((state, i) =>
        caseOf(
          { id: `zbll-${state}`, state, algs: [], scrambles: [] },
          `${coll}-${i + 1}`,
          coll,
        ),
      ),
    ),
  }));
}

const shapes: Record<string, () => Promise<{ default: unknown }>> = {
  t: () => import("./data/more/zbll-t.json"),
  u: () => import("./data/more/zbll-u.json"),
  l: () => import("./data/more/zbll-l.json"),
  pi: () => import("./data/more/zbll-pi.json"),
  h: () => import("./data/more/zbll-h.json"),
  s: () => import("./data/more/zbll-s.json"),
  as: () => import("./data/more/zbll-as.json"),
};

/** A ZBLL shape's cases with their algorithms. */
export async function loadZbllGroup(
  group: MoreGroup,
): Promise<readonly TrainerCaseData[]> {
  const load = shapes[group.id];
  if (!load) throw new RangeError(`No ZBLL shape ${group.id}`);
  const rows = (await load()).default as readonly Pick<
    MoreCase,
    "id" | "algs" | "scrambles"
  >[];
  const byId = new Map(rows.map((row) => [row.id, row]));
  return group.cases.map((c) => {
    const row = byId.get(c.id);
    if (!row) throw new Error(`${c.id} has no algorithms`);
    return { ...c, ...listed(row.algs), scrambles: row.scrambles };
  });
}

/**
 * The last pair of Roux's second block: 65 cases by where the pair's two pieces are, the
 * front and the back of the bottom left free. A case whose edge is at the bottom's back,
 * which a view from above hides, has that sticker as its picture's 28th letter.
 */
export async function loadSecondBlockPairs(): Promise<
  readonly TrainerCaseData[]
> {
  const groups = (await import("./data/more/sb.json"))
    .default as unknown as readonly { id: string; cases: MoreCase[] }[];
  let n = 0;
  return groups.flatMap(({ id, cases }) =>
    cases.map((c) => {
      n += 1;
      return caseOf(c, `SB ${n}`, id);
    }),
  );
}

/**
 * Winter Variation's cases (the trainer's `ls-right`) with every published algorithm after
 * the ones they ship with; the default stays theirs.
 */
export async function withWinterLists(
  cases: readonly TrainerCaseData[],
): Promise<readonly TrainerCaseData[]> {
  const lists = (await import("./data/more/wv.json"))
    .default as unknown as Record<string, MoreAlg[]>;
  const played = (alg: { moves: string; auf: number }) => {
    const [head = "", ...rest] = alg.moves.split(" ");
    const u = ["", "U", "U2", "U'"];
    const at = u.indexOf(head);
    return at > 0
      ? `${(at + alg.auf) % 4} ${rest.join(" ")}`
      : `${alg.auf} ${alg.moves}`;
  };
  return cases.map((c) => {
    const algs = [...c.algs];
    const known = new Map(algs.map((alg, i) => [played(alg), i]));
    const more = listed(lists[c.id] ?? []);
    const retired = [...(c.retiredAlgs ?? []), ...(more.retiredAlgs ?? [])];
    for (const alg of more.algs) {
      const at = known.get(played(alg));
      const own = at === undefined ? undefined : algs[at];
      if (at === undefined || !own) algs.push(alg);
      // The same turns: a choice saved by another spelling still finds them.
      else if (alg.aliases || alg.moves !== own.moves)
        algs[at] = {
          ...own,
          aliases: [
            ...new Set([
              ...(own.aliases ?? []),
              alg.moves,
              ...(alg.aliases ?? []),
            ]),
          ].filter((moves) => moves !== own.moves),
        };
    }
    return {
      ...c,
      algs,
      ...(retired.length ? { retiredAlgs: retired } : {}),
    };
  });
}
