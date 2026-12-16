import type { KPuzzle } from "cubing/kpuzzle";
import { fullOf } from "./last-slot";
import { turns } from "./pair-state";
import {
  cornerIndex,
  EDGE_SIZE,
  edgeIndex,
  type Full,
  fill,
  fillCorners,
  flipIndex,
  MOVES,
  movesOf,
} from "./search";

function edgePermutation(s: Full) {
  let rank = 0,
    mask = 0;
  for (const i of [0, 1, 2, 3, 4, 5, 8, 9, 10]) {
    const piece = s.edges.pieces[i] as number;
    const n = piece >= 8 ? piece - 2 : piece;
    let smaller = 0;
    for (let k = 0; k < n; k++) smaller += (mask >> k) & 1;
    rank = rank * (i >= 8 ? 11 - i : 9 - i) + n - smaller;
    mask |= 1 << n;
  }
  return rank;
}

// Keep the transition graph already visited during breadth-first filling.
// Prune on the small coordinates before touching the large corner graph.
export function exactSearch(puzzle: KPuzzle) {
  const goals = turns.map((u) => fullOf(puzzle.defaultPattern().applyAlg(u)));
  const moves = movesOf(puzzle);
  const nextC = new Int32Array(5040 * 729 * 9),
    nextE = new Int32Array(EDGE_SIZE * 9),
    nextF = new Int32Array(512 * 9),
    nextP = new Int32Array(362880 * 9);
  const c = fillCorners(goals, moves, nextC);
  const e = fill(EDGE_SIZE, goals, edgeIndex, moves, nextE);
  const f = fill(512, goals, flipIndex, moves, nextF);
  const p = fill(362880, goals, edgePermutation, moves, nextP);
  const final = new Map(goals.map((s) => [cornerIndex(s), edgePermutation(s)]));
  function bound(s: Full) {
    const h = Math.max(
      c[cornerIndex(s)] as number,
      e[edgeIndex(s)] as number,
      f[flipIndex(s)] as number,
      p[edgePermutation(s)] as number,
    );
    return h || Number(s.edges.pieces[0] !== s.corners.pieces[0]);
  }
  function search(s: Full, cap: number) {
    const words: string[] = [];
    const path: number[] = [];
    function visit(
      ci: number,
      ei: number,
      fi: number,
      pi: number,
      left: number,
      last: number,
    ) {
      if (left === 0) {
        if (last !== 1 && final.get(ci) === pi)
          words.push(path.map((i) => MOVES[i]).join(" "));
        return;
      }
      const d = left - 1;
      for (let m = 0; m < 9 && words.length < 3; m++) {
        const face = Math.floor(m / 3);
        if (face === last) continue;
        const ep = nextP[pi * 9 + m] as number;
        if ((p[ep] as number) > d) continue;
        const edge = nextE[ei * 9 + m] as number;
        if ((e[edge] as number) > d) continue;
        const flip = nextF[fi * 9 + m] as number;
        if ((f[flip] as number) > d) continue;
        const corner = nextC[ci * 9 + m] as number;
        if ((c[corner] as number) > d) continue;
        path.push(m);
        visit(corner, edge, flip, ep, d, face);
        path.pop();
      }
    }
    for (let d = Math.max(1, bound(s)); d <= cap && !words.length; d++)
      visit(
        cornerIndex(s),
        edgeIndex(s),
        flipIndex(s),
        edgePermutation(s),
        d,
        -1,
      );
    return words;
  }
  return { bound, search };
}
