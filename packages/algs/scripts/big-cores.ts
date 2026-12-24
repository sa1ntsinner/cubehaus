import { writeFileSync } from "node:fs";
import { type CubeState, cubeState } from "@cubehaus/cube";
import { tidy } from "@cubehaus/cube/turns";
import { edges, seen } from "../src/big";
import { BIG_SETS, type BigSetId, bigSize } from "../src/big-picture";
import {
  type Cores,
  centreAngles,
  centresClass,
  edgesClass,
  layoutOf,
  looseEdges,
  parityOf,
} from "../src/big-setup";
import { loadTrainerSet } from "../src/load-set";
import { setupOf } from "../src/setup";

/**
 * Finds the cores of the big cubes' set-ups (src/big-setup.ts) and writes
 * src/data/big-cores.json. Our own search, from nothing but the cube model: two random
 * runs of turns that leave the same centres make, one after the other taken back, a run
 * that leaves every centre home. Of millions of runs the ones that agree are kept, and
 * read for what they do to the edges; with the top's and the front's centres taken as one
 * colour the same gives the last two centres.
 *
 *   pnpm --filter @cubehaus/algs cores
 *
 * Some ten minutes; `cores 4` and `cores 5` write each cube's own file to be joined.
 */
const KEEP = 24;
const FACES = ["U", "L", "F", "R", "B", "D"] as const;
/** The same numbers every time, for each cube from the start. */
let seed = 0;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const back = (turn: string) =>
  turn.endsWith("2")
    ? turn
    : turn.endsWith("'")
      ? turn.slice(0, -1)
      : `${turn}'`;

/** Every edge's stickers after a run, and how many edges are apart. */
function apartAfter(n: 4 | 5, names: readonly string[]) {
  const all = Object.fromEntries(
    FACES.map((face, i) => [
      face,
      Array.from({ length: n * n }, (_, k) => i * n * n + k),
    ]),
  );
  const list = (state: unknown) =>
    Object.values(edges(state as never, n)).flat(2) as unknown as number[];
  const home = list(all);
  const at = new Map(home.map((cell, i) => [cell, i]));
  const moves = names.map((name) =>
    Uint8Array.from(
      list(cubeState(n, name, all as never)),
      (cell) => at.get(cell) as number,
    ),
  );
  const m = n - 2;
  let now = new Uint8Array(home.length);
  let next = new Uint8Array(home.length);
  return (run: readonly number[]): number => {
    for (let i = 0; i < now.length; i++) now[i] = i;
    for (const move of run) {
      const by = moves[move] as Uint8Array;
      for (let i = 0; i < now.length; i++)
        next[i] = now[by[i] as number] as number;
      [now, next] = [next, now];
    }
    let apart = 0;
    for (let e = 0; e < 12; e++) {
      const from = e * 2 * m;
      const first = Math.floor((now[from] as number) / m);
      for (let i = 1; i < m; i++)
        if (Math.floor((now[from + i] as number) / m) !== first) {
          apart++;
          break;
        }
    }
    return apart;
  };
}

/**
 * Whether the pieces of the edges are an odd number of swaps from home: only a quarter
 * turn of an inner layer changes that. On a cube scrambled at random it is even odds.
 */
const wideParity = (turns: readonly string[]) =>
  turns.filter((turn) => turn[1] === "w" && !turn.endsWith("2")).length % 2;

type Found = (core: string) => boolean;
/** Runs of turns whose centres agree, joined; `found` says whether to go on. */
function meet(
  n: 4 | 5,
  names: readonly string[],
  lengths: readonly [number, number],
  count: number,
  oneColour: boolean,
  apart: readonly [number, number],
  parity: 0 | 1 | null,
  found: Found,
) {
  const count_ = apartAfter(n, names);
  const undo = names.map((name) => names.indexOf(back(name)));
  const all = Object.fromEntries(
    FACES.map((face, i) => [
      face,
      Array.from({ length: n * n }, (_, k) => i * n * n + k),
    ]),
  );
  const flat = (turn: string) => {
    const s = cubeState(n, turn, all as never);
    return FACES.flatMap((face) => s[face] as unknown as number[]);
  };
  const centre = Array.from({ length: 6 * n * n }, (_, i) => i).filter((i) => {
    const r = Math.floor((i % (n * n)) / n);
    const c = i % n;
    return r > 0 && r < n - 1 && c > 0 && c < n - 1;
  });
  const at = new Map(centre.map((cell, i) => [cell, i]));
  const moves = names.map((name) => {
    const whole = flat(name);
    return Uint8Array.from(
      centre.map((cell) => at.get(whole[cell] as number) as number),
    );
  });
  const size = centre.length;
  const home = Uint8Array.from(centre, (cell) => {
    const face = Math.floor(cell / (n * n));
    return oneColour && face === 2 ? 0 : face;
  });
  const weights = [0, 1].map(() =>
    Array.from({ length: size }, () => Math.floor(random() * 2 ** 31) | 1),
  ) as [number[], number[]];
  const [low, high] = lengths;
  const runs = new Int8Array(count * high).fill(-1);
  const hash = new Float64Array(count);
  let now = new Uint8Array(size);
  let next = new Uint8Array(size);
  for (let k = 0; k < count; k++) {
    now.set(home);
    let last = "";
    const length = low + Math.floor(random() * (high - low + 1));
    for (let j = 0; j < length; j++) {
      let move: number;
      do move = Math.floor(random() * names.length);
      while (names[move]?.[0] === last);
      last = names[move]?.[0] as string;
      runs[k * high + j] = move;
      const by = moves[move] as Uint8Array;
      for (let i = 0; i < size; i++) next[i] = now[by[i] as number] as number;
      [now, next] = [next, now];
    }
    let a = 0;
    let b = 0;
    for (let i = 0; i < size; i++) {
      a = (a + Math.imul((now[i] as number) + 1, weights[0][i] as number)) | 0;
      b =
        (b + Math.imul((now[i] as number) + 3, weights[1][i] as number)) ^
        (b >>> 7);
    }
    hash[k] = (a >>> 0) * 2 ** 21 + ((b >>> 0) & (2 ** 21 - 1));
  }
  const order = Uint32Array.from({ length: count }, (_, i) => i).sort(
    (x, y) => (hash[x] as number) - (hash[y] as number),
  );
  const run = (k: number) => {
    const from = (order[k] as number) * high;
    return [...runs.subarray(from, from + high)].filter((move) => move >= 0);
  };
  for (let i = 0; i < count; ) {
    let j = i;
    while (j < count && hash[order[j] as number] === hash[order[i] as number])
      j++;
    const last = Math.min(j, i + 40);
    for (let x = i; x < last; x++)
      for (let y = x + 1; y < last; y++) {
        const core = [
          ...run(x),
          ...run(y)
            .reverse()
            .map((move) => undo[move] as number),
        ];
        const loose = count_(core);
        if (loose < apart[0] || loose > apart[1]) continue;
        const said = core.map((move) => names[move] as string);
        if (parity !== null && wideParity(said) !== parity) continue;
        if (tidy(said) && !found(said.join(" "))) return;
      }
    i = j;
  }
}

const letters = (sides: readonly string[], amounts = ["", "2", "'"]) =>
  sides.flatMap((side) => amounts.map((amount) => side + amount));
const WIDE = { 4: ["Uw", "Rw", "Fw"], 5: ["Uw", "Rw", "Fw", "Dw", "Lw", "Bw"] };
/** Every turn of an ordinary scramble. */
const every = (n: 4 | 5) => letters([...FACES, ...WIDE[n]]);
/** Where a parity is found: wide turns of one axis between half turns. */
const halves = (n: 4 | 5) => [
  ...letters(n === 4 ? ["Rw", "R", "L"] : ["Rw", "Lw"]),
  ...letters(["U", "D", "F", "B"], ["2"]),
];

/** Where an odd core that mixes the edges is found. */
const some = (n: 4 | 5) => [
  ...letters(n === 4 ? ["Rw", "R", "L"] : ["Rw", "Lw", "R", "L"]),
  ...letters(["U", "D", "F", "B", "Uw", "Fw"], ["2"]),
];
/** One axis and the top. */
const two = letters(["Rw", "U"]).concat(
  letters(["R", "L", "D", "F", "B"], ["2"]),
);

async function wanted(set: BigSetId): Promise<Set<string>> {
  const n = bigSize(set) as 4 | 5;
  const out = new Set<string>();
  for (const c of await loadTrainerSet(set)) {
    const scramble = (c as { scrambles?: readonly string[] }).scrambles?.[0];
    const state = cubeState(n, scramble ?? setupOf(set, c.algs[0] as never));
    if (!seen(set, state)) throw new Error(`${c.id}: no case`);
    const key = set.endsWith("l2c")
      ? centresClass(state, n)
      : edgesClass(state, n);
    if (key) out.add(key);
  }
  return out;
}

const written: Record<string, Cores> = {};
for (const n of [4, 5] as const) {
  if (process.argv[2] && process.argv[2] !== `${n}`) continue;
  seed = 20261224 + n;
  const sets = BIG_SETS.filter((set) => bigSize(set) === n);
  const pool = (keys: Iterable<string>) =>
    new Map([...keys].map((key) => [key, new Set<string>()]));
  const centres = pool(
    await wanted(sets.find((set) => set.endsWith("l2c")) as BigSetId),
  );
  const loose = pool(
    await wanted(sets.find((set) => set.endsWith("l2e")) as BigSetId),
  );
  const parity = pool(n === 4 ? ["10", "01", "11"] : []);
  // By their parity, as many of either.
  const mixers = [new Set<string>(), new Set<string>()] as const;
  // A 4×4's last two edges leave two parities open, that of the edges' own pieces and
  // that of the joined cube: as many cores of each of the four.
  const four = new Map<string, Set<string>>();
  const spread = (key: string, core: string, state: CubeState) => {
    if (n === 5) return put(loose.get(key), core);
    const swap = parityOf(layoutOf(state, n, looseEdges(state, n)))[1];
    const kind = `${key} ${wideParity(core.split(" "))}${swap}`;
    const list = four.get(kind) ?? new Set();
    four.set(kind, list);
    if (list.size >= KEEP / 2 || !loose.has(key)) return;
    list.add(core);
    loose.get(key)?.add(core);
  };
  const spreadFull = () =>
    n === 5
      ? full(loose)
      : [...loose.values()].every((cores) => cores.size >= 2 * KEEP);
  const full = (map: Map<string, Set<string>>) =>
    [...map.values()].every((cores) => cores.size >= KEEP);
  const put = (into: Set<string> | undefined, core: string) => {
    if (into && into.size < KEEP) into.add(core);
  };
  const mix = (core: string, state: CubeState) => {
    const list = mixers[wideParity(core.split(" ")) as 0 | 1];
    if (list.size < 30 && centreAngles(state, n)[0]?.[0]?.startsWith("U"))
      list.add(core);
  };
  const say = (what: string, map: Map<string, Set<string>>) =>
    console.log(n, what, [...map].map(([k, v]) => `${k}:${v.size}`).join(" "));

  for (let round = 0; round < 60 && !(spreadFull() && full(parity)); round++) {
    meet(
      n,
      [two, halves(n), every(n)][round % 3] as string[],
      (
        [
          [7, 9],
          [6, 8],
          [5, 7],
        ] as const
      )[round % 3] as [number, number],
      1e6,
      false,
      [0, 2],
      null,
      (core) => {
        const state = cubeState(n, core);
        const apart = looseEdges(state, n).length;
        if (apart === 1 || apart === 2)
          spread(edgesClass(state, n) as string, core, state);
        else if (apart === 0 && n === 4)
          put(parity.get(parityOf(layoutOf(state, n))), core);
        return !(spreadFull() && full(parity));
      },
    );
    say("edges", loose);
    say("parity", parity);
  }
  for (
    let round = 0;
    round < 60 && !(full(centres) && mixers[0].size >= 30);
    round++
  ) {
    meet(
      n,
      every(n),
      n === 4 ? [6, 8] : [7, 9],
      1e6,
      true,
      [9, 12],
      0,
      (core) => {
        const state = cubeState(n, core);
        const key = centresClass(state, n);
        if (/^(U+-F+|F+-U+)$/.test(key)) mix(core, state);
        else put(centres.get(key), core);
        return !(full(centres) && mixers[0].size >= 30);
      },
    );
    say(`centres (${mixers[0].size})`, centres);
  }
  for (let round = 0; round < 60 && mixers[1].size < 30; round++) {
    // They mix fewer edges than the even ones; those stand beside them on a 5×5.
    const apart = n === 4 ? 9 : 7;
    const names = round % 2 ? two : some(n);
    meet(n, names, [5, 8], 1e6, true, [apart, 12], 1, (core) => {
      const state = cubeState(n, core);
      if (/^(U+-F+|F+-U+)$/.test(centresClass(state, n))) mix(core, state);
      return mixers[1].size < 30;
    });
    console.log(n, "odd mixers", mixers[1].size);
  }
  const plain = (map: Map<string, Set<string>>) =>
    Object.fromEntries([...map].map(([key, cores]) => [key, [...cores]]));
  written[n] = {
    parity: plain(parity),
    edges: plain(loose),
    centres: plain(centres),
    mixers: mixers.map((list) => [...list]) as [string[], string[]],
  };
}
writeFileSync(
  new URL(
    process.argv[2]
      ? `../src/data/big-cores.${process.argv[2]}.json`
      : "../src/data/big-cores.json",
    import.meta.url,
  ),
  `${JSON.stringify(written)}\n`,
);
