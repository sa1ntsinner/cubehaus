import { writeFileSync } from "node:fs";
import { cubeState } from "@cubehaus/cube";
import {
  CROSS_MOVES,
  crossDistance,
  crossMove,
  SOLVED_CROSS,
} from "@cubehaus/cube/cross";
import { crossSolved, SLOTS, slotsSolved } from "@cubehaus/cube/pieces";
import { F2L_SLOTS, slotAlg } from "@cubehaus/scramble/f2l-state";
import { scoreExecution } from "../src/execution";
import {
  canonical,
  inspectPair,
  inverse,
  pairFaces,
  simplify,
  turns,
} from "../src/pair-state";

// Shortest paths over exact pair locations. Each arc fixes the cross
// and every protected slot, regardless of the other pieces' identities.
const inserts = F2L_SLOTS.flatMap((s) =>
  turns
    .slice(1)
    .flatMap((u) =>
      ["R", "F'"].map((f) => slotAlg(`${f} ${u} ${inverse(f)}`, s)),
    ),
);
const vocabulary = [
  ...turns.slice(1),
  ...inserts,
  ...inserts.flatMap((a) =>
    ["D", "D2", "D'"].map((d) => `${d} ${a} ${inverse(d)}`),
  ),
];
const arcs = vocabulary.map((word) => {
  const setup = inverse(word);
  const state = cubeState(3, setup);
  if (!crossSolved(state)) throw Error(word);
  const done = slotsSolved(state);
  return {
    word,
    setup,
    cost: word.split(" ").length,
    mask: SLOTS.reduce((v, s, i) => (done.includes(s) ? v : v | (1 << i)), 0),
    next: new Map<string, string>(),
  };
});
type Path = { faces: string; word: string; depth: number };
function search(words: Set<string>, plain: boolean) {
  for (let mask = 1; mask < 16; mask += 2) {
    const allowed = arcs.filter(
      (a) => !(a.mask & ~mask) && (!plain || !a.word.includes("D")),
    );
    const queue: Path[][] = [[{ faces: "DFRFR", word: "", depth: 0 }]];
    const best = new Map<string, number>();
    const winners = new Map<string, number>();
    for (let d = 0; d < queue.length; d++) {
      for (const p of queue[d] ?? []) {
        if ((best.get(p.faces) ?? Infinity) < d) continue;
        best.set(p.faces, d);
        if (d && !p.word.startsWith("U")) {
          const key = canonical(p.faces).key;
          const n = winners.get(key) ?? 0;
          if (n < (plain ? 1 : 3)) {
            words.add(p.word);
            winners.set(key, n + 1);
          }
        }
        const setup = p.word ? inverse(p.word) : "";
        for (const a of allowed) {
          let faces = a.next.get(p.faces);
          if (!faces) {
            faces = pairFaces(cubeState(3, `${setup} ${a.setup}`), "FR");
            a.next.set(p.faces, faces);
          }
          const depth = d + a.cost;
          if ((best.get(faces) ?? Infinity) <= depth) continue;
          best.set(faces, depth);
          queue[depth] ??= [];
          queue[depth].push({
            faces,
            word: `${a.word} ${p.word}`.trim(),
            depth,
          });
        }
      }
    }
    const slots = mask.toString(2).replaceAll("0", "").length;
    if (best.size !== (4 + slots) ** 2 * 6)
      throw Error(`${mask} reached ${best.size}`);
  }
}
const words = new Set<string>();
search(words, false);
// Retain all single offset insertions, including ties.
for (const a of arcs)
  if (a.word.startsWith("D") && inspectPair("FR", a.word)) words.add(a.word);
// Also examine outer-face words up to six turns, including cancellations
// across triggers. Keep the fastest short execution per exact requirement.
const short = new Map<string, { word: string; cost: number }>();
function visit(cross: number, last: string, path: string[], left: number) {
  if (crossDistance(cross) > left) return;
  if (cross === SOLVED_CROSS && path.length >= 3 && last !== "U") {
    const word = path.join(" ");
    const p = inspectPair("FR", word);
    if (p?.requires.length) {
      const id = p.key + p.requires.join("");
      const cost = scoreExecution(word, { set: "f2l", before: 0 }).seconds;
      if (cost < (short.get(id)?.cost ?? Infinity))
        short.set(id, { word, cost });
    }
  }
  if (!left) return;
  for (const [i, t] of CROSS_MOVES.entries()) {
    const f = t.charAt(0);
    if (
      f === last ||
      (!last && f === "U") ||
      ["DU", "RL", "BF"].includes(last + f)
    )
      continue;
    path.push(t);
    visit(crossMove(cross, i), f, path, left - 1);
    path.pop();
  }
}
visit(SOLVED_CROSS, "", [], 6);
for (const v of short.values()) words.add(v.word);
const out = [...new Set([...words].map(simplify))].sort();
console.log(
  out.length,
  "words, max depth",
  Math.max(...out.map((w) => w.split(" ").length)),
);
writeFileSync(
  new URL("../src/candidates/pair-paths.json", import.meta.url),
  `${JSON.stringify(out, null, 2)}\n`,
);

// Supply a non-offset comparison even when an offset won every shortest path.
const plain = new Set<string>();
search(plain, true);
const available = out
  .filter((w) => !w.includes("D"))
  .map((w) => inspectPair("FR", w))
  .filter((q) => q !== null);
const extra: string[] = [];
for (const path of plain) {
  const word = simplify(path);
  const p = inspectPair("FR", word);
  if (
    !p ||
    available.some(
      (q) => q.key === p.key && q.requires.every((s) => p.requires.includes(s)),
    )
  )
    continue;
  extra.push(word);
  available.push(p);
}
writeFileSync(
  new URL("../src/candidates/plain.json", import.meta.url),
  `${JSON.stringify(extra, null, 2)}\n`,
);
