import { cubeTurn } from "./cube";

/**
 * Turns as a scramble is written: what reads as one, and whether one scramble is another
 * algorithm taken back.
 */
const OPPOSITE: Record<string, string> = {
  U: "D",
  D: "U",
  L: "R",
  R: "L",
  F: "B",
  B: "F",
};
/** No side turned twice in a row, nor again with only its opposite turned between. */
export const tidy = (turns: readonly string[]): boolean =>
  turns.every((turn, i) => {
    const [side] = turn;
    const last = turns[i - 1]?.[0];
    return (
      last !== side &&
      !(turns[i - 2]?.[0] === side && OPPOSITE[last as string] === side)
    );
  });

export const takenBack = (turns: readonly string[]): string[] =>
  turns
    .toReversed()
    .map((turn) =>
      turn.endsWith("'")
        ? turn.slice(0, -1)
        : turn.endsWith("2")
          ? turn
          : `${turn}'`,
    );

/** A turn of some layers of the cube itself: axis (R, U, F), layers as bits, quarters. */
type Layered = { axis: number; layers: number; quarters: number };
/** A direction of the cube itself: its axis, and whether it points the other way. */
type Way = { axis: number; back: boolean };

/**
 * An algorithm as the layers it turns, whole-cube turns taken out: `r` is `L` with the
 * cube turned after it, `M` is `L'` and `R`. Turns of one axis in a row are added up.
 */
function layered(moves: string, n: number): { turns: Layered[]; up: Way } {
  const every = 2 ** n - 1;
  let held: Way[] = [0, 1, 2].map((axis) => ({ axis, back: false }));
  const turns: Layered[] = [];
  const add = (way: Way, bits: number, quarters: number) => {
    let layers = bits;
    if (way.back) {
      layers = 0;
      for (let i = 0; i < n; i++)
        if (bits & (1 << i)) layers |= 1 << (n - 1 - i);
    }
    const amount = (way.back ? 4 - quarters : quarters) % 4;
    for (let i = turns.length - 1; turns[i]?.axis === way.axis; i--)
      if (turns[i]?.layers === layers) {
        (turns[i] as Layered).quarters =
          ((turns[i] as Layered).quarters + amount) % 4;
        if (turns[i]?.quarters === 0) turns.splice(i, 1);
        return;
      }
    turns.push({ axis: way.axis, layers, quarters: amount });
  };
  const turnWhole = (axis: number, quarters: number) => {
    for (let k = 0; k < quarters; k++) {
      const [a, b] = [(axis + 1) % 3, (axis + 2) % 3] as [number, number];
      const next = [...held];
      next[a] = held[b] as Way;
      next[b] = { ...(held[a] as Way), back: !held[a]?.back };
      held = next;
    }
  };
  for (const token of moves.split(/\s+/).filter(Boolean)) {
    const turn = cubeTurn(token, n);
    if (!turn) throw new RangeError(`Unknown turn ${token}`);
    let bits = 0;
    for (let i = turn.low; i <= turn.high; i++) bits |= 1 << i;
    const way = held[turn.axis] as Way;
    const count = turn.high - turn.low + 1;
    // The fewer layers, and of two halves the one with the first layer: the other way of
    // writing the same turn is it and a turn of the whole cube.
    const other =
      count === n ||
      (n === 3 && bits === 2) ||
      count * 2 > n ||
      (count * 2 === n && !((way.back ? 1 << (n - 1) : 1) & bits));
    if (!other) {
      add(way, bits, turn.quarters);
      continue;
    }
    const rest = every & ~bits;
    for (let i = 0; i < n; i++)
      if (rest & (1 << i) && (n === 3 || i === 0 || !(rest & (1 << (i - 1))))) {
        let run = 0;
        for (let j = i; j < n && rest & (1 << j); j++) {
          run |= 1 << j;
          if (n === 3) break;
        }
        add(way, run, 4 - turn.quarters);
      }
    turnWhole(turn.axis, turn.quarters);
  }
  // Turns of one axis go together in any order.
  for (let i = 0; i < turns.length; ) {
    let j = i;
    while (turns[j]?.axis === turns[i]?.axis && j < turns.length) j++;
    turns.splice(
      i,
      j - i,
      ...turns.slice(i, j).sort((a, b) => a.layers - b.layers),
    );
    i = j;
  }
  return { turns, up: held[1] as Way };
}

const WAYS: readonly (readonly Way[])[] = (() => {
  const ways = [0, 1, 2].flatMap((axis) =>
    [false, true].map((back) => ({ axis, back })),
  );
  const sign = (list: readonly Way[]) =>
    (list.filter((way) => way.back).length % 2 === 0) ===
    (((list[1] as Way).axis - (list[0] as Way).axis + 3) % 3 === 1);
  return ways.flatMap((a) =>
    ways.flatMap((b) =>
      ways
        .map((c) => [a, b, c])
        .filter(
          (list) =>
            new Set(list.map((way) => way.axis)).size === 3 && sign(list),
        ),
    ),
  );
})();

/** One name for an algorithm however the cube is held, turns of its top at the ends apart. */
export function algorithmName(moves: string, n: number): string {
  const { turns, up } = layered(moves, n);
  const top = (way: Way) => (way.back ? 1 : 1 << (n - 1));
  // Turns of the top before it and after it are the angle, not the algorithm.
  const cut = (from: "shift" | "pop", way: Way) => {
    const list = from === "shift" ? turns : turns.toReversed();
    let i = 0;
    while (list[i]?.axis === way.axis) i++;
    const at = list.slice(0, i).findIndex((turn) => turn.layers === top(way));
    if (at >= 0) turns.splice(from === "shift" ? at : turns.length - 1 - at, 1);
  };
  cut("shift", { axis: 1, back: false });
  cut("pop", up);
  const flipped = (layers: number) => {
    let out = 0;
    for (let i = 0; i < n; i++) if (layers & (1 << i)) out |= 1 << (n - 1 - i);
    return out;
  };
  const half = (turn: Layered): Layered =>
    // On a cube of an even size the two halves are one turn, however it is held.
    n % 2 === 0 && turn.layers === (2 ** (n / 2) - 1) << (n / 2)
      ? { ...turn, layers: 2 ** (n / 2) - 1, quarters: 4 - turn.quarters }
      : turn;
  return WAYS.map((ways) =>
    turns
      .map((turn) => {
        const way = ways[turn.axis] as Way;
        return half({
          axis: way.axis,
          layers: way.back ? flipped(turn.layers) : turn.layers,
          quarters: way.back ? 4 - turn.quarters : turn.quarters,
        });
      })
      .reduce<Layered[][]>((groups, turn) => {
        const last = groups.at(-1);
        if (last?.[0]?.axis === turn.axis) last.push(turn);
        else groups.push([turn]);
        return groups;
      }, [])
      .map((group) =>
        group
          .sort((a, b) => a.layers - b.layers)
          .map((turn) => `${turn.axis}.${turn.layers}.${turn.quarters}`)
          .join("+"),
      )
      .join(" "),
  ).sort()[0] as string;
}

/** Whether a scramble is an algorithm taken back, the angle of the top apart. */
export const undoes = (scramble: string, algorithm: string, n: number) =>
  algorithmName(takenBack(scramble.split(" ")).join(" "), n) ===
  algorithmName(algorithm, n);

/** The turns by their axes: those of one axis in a row go together. */
const grouped = (turns: readonly Layered[]) => {
  const groups: Set<string>[] = [];
  let axis = -1;
  for (const turn of turns) {
    if (turn.axis !== axis) groups.push(new Set());
    axis = turn.axis;
    groups.at(-1)?.add(`${axis}.${turn.layers}.${turn.quarters}`);
  }
  return groups;
};
const TOP_TURN = (n: number) => new RegExp(`^1\\.${1 << (n - 1)}\\.`);

/**
 * Whether a scramble ends with an algorithm taken back, a turn of the top after it apart:
 * whoever sees it only has to read its end from right to left.
 */
export function endsWith(
  scramble: string,
  algorithm: string,
  n: number,
): boolean {
  const { turns } = layered(algorithm, n);
  const back = grouped(
    turns
      .toReversed()
      .map((turn) => ({ ...turn, quarters: 4 - turn.quarters })),
  );
  const end = grouped(layered(scramble, n).turns);
  const top = TOP_TURN(n);
  // The top's turn next to the case is its angle, on either side.
  const plain = (groups: Set<string>[]) => {
    const last = groups.at(-1);
    for (const turn of last ?? []) if (top.test(turn)) last?.delete(turn);
    if (last?.size === 0) groups.pop();
  };
  plain(back);
  plain(end);
  if (back.length === 0 || back.length > end.length) return false;
  const from = end.length - back.length;
  return back.every((group, i) => {
    const met = end[from + i] as Set<string>;
    // Its last turn may stand beside another of the same axis, or be one of the top.
    const own =
      i === 0 ? [...group].filter((turn) => !top.test(turn)) : [...group];
    return (
      (i === 0 || met.size === group.size) && own.every((turn) => met.has(turn))
    );
  });
}
