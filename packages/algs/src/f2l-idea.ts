import { placePair } from "@cubehaus/scramble/f2l";
import { f2lState, mirrorAlg } from "@cubehaus/scramble/f2l-state";
import type { KPuzzle } from "cubing/kpuzzle";
import { joinedAt } from "./facelets";
import { fixedFrame, pairFrame } from "./family";
import { parseAlg } from "./metrics";

/**
 * What an F2L algorithm does, in plain words, read from the cube model as the algorithm is
 * played: where the corner and the edge are after each turn, and from which turn on they
 * stay joined (facelets.ts). A note is made only where the algorithm has a clear shape: the
 * pair is joined on top and the last three turns insert it (`X U X'`, X a quarter turn of R
 * or F), or it is joined on top and stays joined through a closing run of at most four
 * turns that seats it (`F R' F' R`, or a last `U R'`), before that at most one U turn; what comes first is said only by facts the trace
 * shows (a piece taken out of the slot, a piece hidden below the top while a U turn brings
 * the other over). Otherwise there is no note. Build and test time only (it needs cubing).
 */

export type PairAt = {
  corner: number;
  twist: number;
  edge: number;
  flip: number;
  joined: boolean;
};

const PAIR_CORNER = 4;
const PAIR_EDGE = 8;

/** The pair after each turn of `alg` (front right frame), the start first. */
export function traceF2l(puzzle: KPuzzle, key: string, alg: string): PairAt[] {
  let pattern = placePair(puzzle.defaultPattern(), f2lState(key));
  const read = (): PairAt => {
    const data = pattern.patternData as unknown as {
      CORNERS: { pieces: number[]; orientation: number[] };
      EDGES: { pieces: number[]; orientation: number[] };
    };
    const corner = data.CORNERS.pieces.indexOf(PAIR_CORNER);
    const edge = data.EDGES.pieces.indexOf(PAIR_EDGE);
    const twist = data.CORNERS.orientation[corner] as number;
    const flip = data.EDGES.orientation[edge] as number;
    return {
      corner,
      twist,
      edge,
      flip,
      joined: joinedAt(
        { place: corner, twist, piece: PAIR_CORNER },
        { place: edge, flip, piece: PAIR_EDGE },
      ),
    };
  };
  const out = [read()];
  for (const turn of alg.trim().split(/\s+/)) {
    pattern = pattern.applyAlg(turn);
    out.push(read());
  }
  return out;
}

export type IdeaFacts = {
  /** The first state from which the pair stays joined to the end. */
  formed: number;
  /**
   * How the last three turns insert: `joined`, a pair joined on top before them; `split`,
   * the two apart before them and joined by the insert's U turn.
   */
  insert: "joined" | "split";
  /**
   * How many turns the insert takes at the end: 3 for `X U X'`; otherwise the closing run
   * after the last moment the pair stands joined on top (at most `MAX_CLOSE`), or 1 for
   * the turn that closes the slot over a pair joined beside it.
   */
  insertTurns: number;
  /** Joined below the top, then brought up as one before the insert. */
  lift: boolean;
  /** Pieces in the slot at the start that the algorithm takes out. */
  takeOut: "corner" | "edge" | "both" | null;
  /** A piece hidden below the top while a U turn brings the other over it. */
  hide: { piece: "corner" | "edge"; turn: number } | null;
};

export type Idea = { en: string; ru: string; facts: IdeaFacts };

const top = (place: number) => place < 4;

/** `X U X'` with X a quarter turn of R or F: the three turns of an insert. */
export function isInsert(turns: readonly string[]): boolean {
  if (turns.length !== 3) return false;
  const t = parseAlg(turns.join(" "));
  const [x, y, z] = t as [
    (typeof t)[number],
    (typeof t)[number],
    (typeof t)[number],
  ];
  return (
    (x.letter === "R" || x.letter === "F") &&
    x.quarters !== 2 &&
    y.letter === "U" &&
    z.letter === x.letter &&
    (x.quarters + z.quarters) % 4 === 0
  );
}

/** The longest closing run read as an insert when it is not `X U X'`. */
export const MAX_CLOSE = 4;

/**
 * Where a joined pair stands on top for the last time before the end, when it stays
 * joined from there on: the start of a closing run that seats it. -1 where there is none.
 */
export function lastReady(trace: readonly PairAt[]): number {
  const n = trace.length - 1;
  for (let i = n - 1; i >= 0; i--) {
    const s = trace[i] as PairAt;
    if (!s.joined) return -1;
    if (top(s.corner) && top(s.edge)) return i;
  }
  return -1;
}

/** The facts of the algorithm's shape, or null where it has no clear one. */
export function ideaFacts(
  trace: readonly PairAt[],
  alg: string,
  /** Read a closing run other than `X U X'` as an insert too. */
  { close = true }: { close?: boolean } = {},
): IdeaFacts | null {
  const turns = alg.trim().split(/\s+/);
  const n = turns.length;
  if (n < 3) return null;
  let formed = n;
  while (formed > 0 && (trace[formed - 1] as PairAt).joined) formed--;
  // Not `X U X'`: a pair joined on top that stays joined while a short run seats it
  // (the sledgehammer's `F R' F' R`, or the `U R'` that closes an opened slot).
  if (!isInsert(turns.slice(n - 3))) {
    if (!close) return null;
    const ready = lastReady(trace);
    // Joined with the slot held open beside it: the turn that closes the slot seats it.
    if (ready < 0 && formed === n - 1)
      return setupFacts(trace, turns, formed, "joined", 1);
    if (ready < 0 || n - ready > MAX_CLOSE) return null;
    return setupFacts(trace, turns, formed, "joined", n - ready);
  }
  const before = trace[n - 3] as PairAt;
  if (!top(before.corner) || !top(before.edge)) return null;
  return setupFacts(
    trace,
    turns,
    formed,
    formed <= n - 3 ? "joined" : "split",
    3,
  );
}

/** What comes before the insert, said only by facts the trace shows. */
function setupFacts(
  trace: readonly PairAt[],
  turns: readonly string[],
  formed: number,
  insert: IdeaFacts["insert"],
  insertTurns: number,
): IdeaFacts | null {
  const n = turns.length;
  let lift = false;
  if (insert === "joined") {
    // Joined before the insert and kept joined; lifted to the top if it formed lower.
    const at = trace[formed] as PairAt;
    lift = insertTurns > 1 && (!top(at.corner) || !top(at.edge));
  }
  // Split: apart before the insert; its first two turns join them.
  const setupEnd = insert === "joined" ? formed : n - insertTurns;
  // A piece in the slot at the start counts as taken out when it leaves the slot before
  // the insert begins.
  const start = trace[0] as PairAt;
  const early = trace.slice(1, setupEnd + 1);
  const inCorner =
    start.corner === PAIR_CORNER && early.some((s) => s.corner !== PAIR_CORNER);
  const inEdge =
    start.edge === PAIR_EDGE && early.some((s) => s.edge !== PAIR_EDGE);
  const takeOut =
    inCorner && inEdge ? "both" : inCorner ? "corner" : inEdge ? "edge" : null;
  // A hidden piece: on top before, below the top during a U turn that moves the other
  // (on top), back on top by the time the setup ends.
  let hide: IdeaFacts["hide"] = null;
  for (let j = 0; j < setupEnd && !hide; j++) {
    if (!(turns[j] as string).startsWith("U")) continue;
    const [a, b] = [trace[j] as PairAt, trace[j + 1] as PairAt];
    for (const piece of ["corner", "edge"] as const) {
      const place = (s: PairAt) => (piece === "corner" ? s.corner : s.edge);
      const other = (s: PairAt) => (piece === "corner" ? s.edge : s.corner);
      const wasUp = trace.slice(0, j).some((s) => top(place(s)));
      if (
        wasUp &&
        !top(place(a)) &&
        !top(place(b)) &&
        top(other(a)) &&
        top(other(b))
      ) {
        hide = { piece, turn: j };
        break;
      }
    }
  }
  // Something done before the insert must be said by a fact, or there is no note.
  if (setupEnd > 0 && !takeOut && !hide && insert === "split") return null;
  return { formed, insert, insertTurns, lift, takeOut, hide };
}

const OUT: Record<"corner" | "edge" | "both", { en: string; ru: string }> = {
  corner: { en: "take the corner out", ru: "достаньте угол" },
  edge: { en: "take the edge out", ru: "достаньте ребро" },
  both: { en: "take both out", ru: "достаньте угол и ребро" },
};
const HIDE = {
  corner: {
    en: "hide the corner, bring the edge over",
    ru: "спрячьте угол, подведите ребро",
  },
  edge: {
    en: "hide the edge, bring the corner over",
    ru: "спрячьте ребро, подведите угол",
  },
};

/** The words for an algorithm's shape. */
export function ideaWords(facts: IdeaFacts): { en: string; ru: string } {
  if (facts.formed === 0)
    return facts.lift
      ? {
          en: "Already joined: bring the pair up, then insert.",
          ru: "Пара уже собрана: поднимите её, затем вставьте.",
        }
      : { en: "Already joined: insert.", ru: "Пара уже собрана: вставьте." };
  const parts: { en: string; ru: string }[] = [];
  if (facts.takeOut) parts.push(OUT[facts.takeOut]);
  if (facts.hide) parts.push(HIDE[facts.hide.piece]);
  // Russian joins the pair in the words cubers use, «соберите пару», and lifts it in the
  // same breath rather than naming the pair twice.
  if (facts.insert === "joined" && facts.lift)
    parts.push(
      { en: "join them", ru: "соберите пару" },
      { en: "bring the pair up", ru: "поднимите её" },
    );
  else if (facts.insert === "joined")
    parts.push({ en: "join them", ru: "соберите пару" });
  else if (facts.lift)
    parts.push({ en: "bring the pair up", ru: "поднимите пару" });
  const tail =
    facts.insert === "joined"
      ? { en: "then insert.", ru: "затем вставьте." }
      : {
          en: "then insert: the two join on the way.",
          ru: "затем вставьте: пара сложится по ходу.",
        };
  if (parts.length === 0)
    return {
      en: "Insert as it is: the two join on the way.",
      ru: "Вставляйте сразу: пара сложится по ходу.",
    };
  const line = (lang: "en" | "ru") => {
    const text = [...parts.map((p) => p[lang]), tail[lang]].join(", ");
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  return { en: line("en"), ru: line("ru") };
}

/** A slot's algorithm as the front right algorithm it stands for. */
export function frontRightAlg(
  alg: string,
  slot: "fr" | "fl" | "br" | "bl",
): string {
  const flat = pairFrame(alg).join(" ");
  const right = slot === "fl" || slot === "bl" ? mirrorAlg(flat) : flat;
  return slot === "fr" || slot === "fl"
    ? right
    : fixedFrame(`y' ${right}`).join(" ");
}

/** The note for a case's main algorithm (front right frame), or null. */
export function f2lIdea(
  puzzle: KPuzzle,
  key: string,
  alg: string,
  options: { close?: boolean } = {},
): Idea | null {
  const facts = ideaFacts(traceF2l(puzzle, key, alg), alg, options);
  return facts ? { ...ideaWords(facts), facts } : null;
}
