/**
 * A solve's reconstruction: the moves that solved it, written the way cubers post them,
 * one step a line with the step's name after `//`:
 *
 *     z2 // inspection
 *     F' L D R' D2 // cross
 *     U L' U L // 1st pair
 *
 * The text is the whole of it. Everything else here is read from the text: the moves in
 * the engine's notation, where each one stands, what a line achieved on the cube, how
 * many moves it took. Cubes from 2×2 to 7×7.
 */
import { cubeState, cubeTurn } from "./cube";

export type ReconTokenKind = "move" | "invalid" | "comment" | "punct";
export interface ReconToken {
  kind: ReconTokenKind;
  /** Where it stands in the text, `end` past its last character. */
  start: number;
  end: number;
  line: number;
  text: string;
  /** A move in the engine's notation (`R2'`, `3Rw`, `x`), for `kind: "move"`. */
  move?: string;
}
/** One move as the cube makes it; a commutator or a repeat writes several from one token. */
export interface ReconStep {
  move: string;
  token: number;
  line: number;
}
export interface ReconLine {
  start: number;
  end: number;
  /** Its moves are `steps[from]` up to `steps[to]`, the last left out. */
  from: number;
  to: number;
  /** The text after `//`, trimmed; null without one. */
  comment: string | null;
  /** Where `//` stands, or -1. */
  commentAt: number;
}
export interface Reconstruction {
  text: string;
  size: number;
  tokens: ReconToken[];
  steps: ReconStep[];
  lines: ReconLine[];
  /** With the caret at or past `at`, this many moves are made. In text order. */
  marks: { at: number; steps: number }[];
}

type Node =
  | { kind: "move"; token: number }
  | {
      kind: "group";
      items: Node[];
      second?: Node[];
      sep?: "," | ":";
      inverse: boolean;
      repeat: number;
      end: number;
    };

const APOSTROPHES = /[’‘`´′ʼ‛]/g;
/** Cyrillic letters that look the same as a move's: from a keyboard left in Russian. */
const ALIKE: Record<string, string> = {
  М: "M",
  Е: "E",
  В: "B",
  х: "x",
  у: "y",
};
/** A word as it would be typed in Latin letters, place for place. */
const latin = (text: string) =>
  text
    .replace(APOSTROPHES, "'")
    .replace(/[МЕВху]/g, (letter) => ALIKE[letter] ?? letter);
const BREAK = /[\s()[\],:]/;
/** The whole-cube turns some timers write in brackets. */
const BRACKET_TURN: Record<string, string> = {
  r: "x",
  u: "y",
  f: "z",
  l: "x'",
  d: "y'",
  b: "z'",
};
const MOST_STEPS = 4000;

/** A move as written, in the engine's notation; nothing when it is not a move of this cube. */
export function canonicalMove(raw: string, size: number): string | undefined {
  const text = latin(raw);
  const match = /^(\d*)([A-Za-z])(w?)('?)(\d*)('?)$/.exec(text);
  if (!match) return;
  const [, prefix = "", letter = "", wide = "", early = "", amount = "", late] =
    match;
  if (early && late) return;
  const move = `${prefix}${letter}${wide}${amount}${early || late ? "'" : ""}`;
  return cubeTurn(move, size) ? move : undefined;
}

/** The move that undoes a move. */
export function inverseMove(move: string): string {
  return move.endsWith("'") ? move.slice(0, -1) : `${move}'`;
}

function inverseSteps(steps: readonly ReconStep[]): ReconStep[] {
  return steps
    .map((step) => ({ ...step, move: inverseMove(step.move) }))
    .reverse();
}

/**
 * Reads a reconstruction. It takes what people paste: curly apostrophes, Cyrillic letters
 * that look like a move's, `R'2`, wide
 * moves as `Rw` or `r`, slices, rotations (also `[r]`, `[u2]`), `(R U R' U')3`
 * or `(…)x3`,
 * `[R, U]` and `[R: U]`, a move count in brackets, and anything after `//`. What is not
 * a move of this cube is marked `invalid` and skipped.
 */
export function parseReconstruction(
  source: string,
  size: number,
): Reconstruction {
  const text = source.replace(/\r\n?/g, "\n");
  const tokens: ReconToken[] = [];
  const steps: ReconStep[] = [];
  const lines: ReconLine[] = [];
  const marks: { at: number; steps: number }[] = [];

  let lineStart = 0;
  for (const [line, row] of text.split("\n").entries()) {
    const lineEnd = lineStart + row.length;
    const slashes = row.indexOf("//");
    const codeEnd = slashes < 0 ? lineEnd : lineStart + slashes;
    const from = steps.length;
    let at = lineStart;

    const add = (kind: ReconTokenKind, start: number, end: number) =>
      tokens.push({
        kind,
        start,
        end,
        line,
        text: text.slice(start, end),
      }) - 1;

    const suffix = (group: Extract<Node, { kind: "group" }>) => {
      // `x3` after a bracket is a repeat. With a space before it `x2` is a turn of the
      // cube, but there is no turn `x3`.
      const match =
        /^(')?(?:(?:[*×xX^]|\s+[xX](?=[3-9]|\d\d))?(\d{1,3}))?(')?/.exec(
          text.slice(at, codeEnd).replace(APOSTROPHES, "'"),
        );
      const length = match?.[0].length ?? 0;
      if (length > 0) {
        add("punct", at, at + length);
        at += length;
      }
      group.inverse = Boolean(match?.[1]) !== Boolean(match?.[3]);
      group.repeat = Math.min(100, match?.[2] ? Number(match[2]) : 1);
      group.end = at;
      return group;
    };

    /** `R'U'` and `LF'` without spaces: every part must be a move, or none is read. */
    const glued = (start: number, end: number) => {
      const parts =
        latin(text.slice(start, end)).match(
          /[URFDLBMESurfdlbxyz]w?(?:2'|'2|2|')?/g,
        ) ?? [];
      if (parts.length < 2 || parts.join("").length !== end - start) return [];
      // `Full` is a word, not four moves.
      if (/[a-vx-z]/.test(parts.join("")) && !/[2']/.test(parts.join("")))
        return [];
      const moves = parts.flatMap((part) => {
        const move = canonicalMove(part, size);
        return move ? [{ move, length: part.length }] : [];
      });
      return moves.length === parts.length ? moves : [];
    };
    const sequence = (depth: number): Node[] => {
      const items: Node[] = [];
      while (at < codeEnd) {
        const ch = text[at] as string;
        if (/\s/.test(ch)) {
          at++;
          continue;
        }
        const rest = text.slice(at, codeEnd);
        if (ch === "(" || ch === "[") {
          // A move count beside a step, `(5)` or `[5/12]`: not moves.
          const count = /^[([]\s*\d+(?:\s*\/\s*\d+)?\s*[)\]]/.exec(rest);
          if (count) {
            add("punct", at, at + count[0].length);
            at += count[0].length;
            continue;
          }
        }
        if (ch === "[") {
          const turn = /^\[([rufldb])(2'|'|2)?\]/.exec(
            rest.replace(APOSTROPHES, "'"),
          );
          if (turn) {
            const base = BRACKET_TURN[turn[1] as string] as string;
            const amount = turn[2] ?? "";
            const move =
              amount === ""
                ? base
                : base.endsWith("'")
                  ? amount === "'"
                    ? base.slice(0, -1)
                    : `${base.slice(0, -1)}2`
                  : `${base}${amount}`;
            const token = add("move", at, at + turn[0].length);
            (tokens[token] as ReconToken).move = move;
            items.push({ kind: "move", token });
            at += turn[0].length;
            continue;
          }
        }
        if (ch === "(" || ch === "[") {
          add("punct", at, at + 1);
          at++;
          const group: Extract<Node, { kind: "group" }> = {
            kind: "group",
            items: sequence(depth + 1),
            inverse: false,
            repeat: 1,
            end: at,
          };
          if (ch === "[" && (text[at] === "," || text[at] === ":")) {
            group.sep = text[at] as "," | ":";
            add("punct", at, at + 1);
            at++;
            group.second = sequence(depth + 1);
          }
          if (at < codeEnd && text[at] === (ch === "(" ? ")" : "]")) {
            add("punct", at, at + 1);
            at++;
          }
          items.push(suffix(group));
          continue;
        }
        if (ch === ")" || ch === "]" || ch === "," || ch === ":") {
          if (depth > 0) return items;
          add(ch === "," ? "punct" : "invalid", at, at + 1);
          at++;
          continue;
        }
        let end = at;
        while (end < codeEnd && !BREAK.test(text[end] as string)) end++;
        const move = canonicalMove(text.slice(at, end), size);
        const several = move ? [] : glued(at, end);
        if (several.length) {
          for (const { move, length } of several) {
            const token = add("move", at, at + length);
            (tokens[token] as ReconToken).move = move;
            items.push({ kind: "move", token });
            at += length;
          }
          continue;
        }
        const token = add(move ? "move" : "invalid", at, end);
        if (move) {
          (tokens[token] as ReconToken).move = move;
          items.push({ kind: "move", token });
        }
        at = end;
      }
      return items;
    };

    const walk = (nodes: Node[], out: ReconStep[], base: number | null) => {
      for (const node of nodes) {
        if (out.length > MOST_STEPS) return;
        if (node.kind === "move") {
          const token = tokens[node.token] as ReconToken;
          out.push({ move: token.move as string, token: node.token, line });
          if (base !== null)
            marks.push({ at: token.end, steps: base + out.length });
          continue;
        }
        // Inside a group the caret follows the moves as they are written, which is how
        // the group begins; one turned round has no such order, and counts whole.
        const inner = base !== null && !node.inverse ? base + out.length : null;
        const first: ReconStep[] = [];
        walk(node.items, first, inner);
        let all = first;
        if (node.second) {
          const second: ReconStep[] = [];
          walk(
            node.second,
            second,
            inner === null ? null : inner + first.length,
          );
          all =
            node.sep === ","
              ? [
                  ...first,
                  ...second,
                  ...inverseSteps(first),
                  ...inverseSteps(second),
                ]
              : [...first, ...second, ...inverseSteps(first)];
        }
        if (node.inverse) all = inverseSteps(all);
        for (let turn = 0; turn < node.repeat; turn++) {
          if (out.length > MOST_STEPS) break;
          out.push(...all);
        }
        if (base !== null)
          marks.push({ at: node.end, steps: base + out.length });
      }
    };

    const nodes = sequence(0);
    const local: ReconStep[] = [];
    walk(nodes, local, from);
    steps.push(...local);

    let comment: string | null = null;
    if (slashes >= 0) {
      add("comment", codeEnd, lineEnd);
      comment = row.slice(slashes + 2).trim();
    }
    lines.push({
      start: lineStart,
      end: lineEnd,
      from,
      to: steps.length,
      comment,
      commentAt: slashes < 0 ? -1 : codeEnd,
    });
    lineStart = lineEnd + 1;
  }
  marks.sort((a, b) => a.at - b.at || a.steps - b.steps);
  return { text, size, tokens, steps, lines, marks };
}

/** How many moves are made with the caret at `caret`. */
export function stepsAt(recon: Reconstruction, caret: number): number {
  let made = 0;
  for (const mark of recon.marks) {
    if (mark.at > caret) break;
    made = Math.max(made, mark.steps);
  }
  return made;
}

/** Where the caret stands once `made` moves are made: after the last of them. */
export function caretAfter(recon: Reconstruction, made: number): number {
  if (made <= 0) return recon.lines[0]?.start ?? 0;
  for (const mark of recon.marks) if (mark.steps >= made) return mark.at;
  return recon.text.length;
}

/** The cube after the scramble and the first `made` moves of the reconstruction. */
export function reconState(
  recon: Reconstruction,
  scramble: string,
  made = recon.steps.length,
) {
  return cubeState(
    recon.size,
    `${scramble} ${recon.steps
      .slice(0, made)
      .map((step) => step.move)
      .join(" ")}`,
  );
}

// ---- counting ----

export type Metric = "stm" | "htm" | "qtm" | "etm";
export const METRICS: readonly Metric[] = ["stm", "htm", "qtm", "etm"];

/**
 * What one move counts in a metric. STM: a face, wide or slice turn is one. HTM (outer
 * block turns): a slice is two. QTM: a half turn is two quarters. ETM: everything the
 * hands do is one, rotations too.
 */
export function moveCount(move: string, metric: Metric, size: number): number {
  const rotation = /^[xyz]/.test(move);
  if (metric === "etm") return 1;
  if (rotation) return 0;
  // A slice between the outer layers: M, E, S, and an inner layer alone (`2R`).
  const inner = /^[MES]/.test(move) || /^[2-9][A-Z](?!w)/.test(move);
  const blocks = inner ? 2 : 1;
  if (metric === "stm") return 1;
  if (metric === "htm") return blocks;
  const half = cubeTurn(move, size)?.quarters === 2;
  return blocks * (half ? 2 : 1);
}

/**
 * The moves of steps `from`…`to` in a metric. The rotation made in inspection, before
 * the first turn of the solve, is not execution and is never counted.
 */
export function countMoves(
  recon: Reconstruction,
  metric: Metric,
  from = 0,
  to = recon.steps.length,
): number {
  const first = recon.steps.findIndex((step) => !/^[xyz]/.test(step.move));
  const begin = Math.max(from, first < 0 ? to : first);
  let sum = 0;
  for (let at = begin; at < to; at++)
    sum += moveCount((recon.steps[at] as ReconStep).move, metric, recon.size);
  return sum;
}

/** Turns per second, or nothing when there is no time or no move to count. */
export function turnsPerSecond(moves: number, timeMs: number): number | null {
  return moves > 0 && timeMs > 0 ? moves / (timeMs / 1000) : null;
}

// ---- step names ----

export type Method = "cfop" | "roux" | "zz";
export const METHODS: readonly Method[] = ["cfop", "roux", "zz"];
export type LabelLanguage = "en" | "ru";

/**
 * The step names as the community writes them, and how each is spelt when typed. The
 * first name is the one written to the text in English.
 */
const NAMES: readonly (readonly [
  name: string,
  ru: string,
  ...typed: string[],
])[] = [
  ["inspection", "инспекция", "insp", "осмотр"],
  ["cross", "крест", "кросс"],
  ["xcross", "X-кросс", "xкрест", "икскросс", "икскрест", "xкросс"],
  ["xxcross", "XX-кросс", "doublexcross", "dxcross", "xxкрест", "xxкросс"],
  ["xxxcross", "XXX-кросс", "triplexcross", "xxxкрест", "xxxкросс"],
  ["xxxxcross", "XXXX-кросс", "xxxxкрест"],
  [
    "1st pair",
    "1-я пара",
    "firstpair",
    "pair1",
    "f2l1",
    "1пара",
    "1япара",
    "перваяпара",
    "пара1",
  ],
  [
    "2nd pair",
    "2-я пара",
    "secondpair",
    "pair2",
    "f2l2",
    "2пара",
    "2япара",
    "втораяпара",
    "пара2",
  ],
  [
    "3rd pair",
    "3-я пара",
    "thirdpair",
    "pair3",
    "f2l3",
    "3пара",
    "3япара",
    "третьяпара",
    "пара3",
  ],
  [
    "4th pair",
    "4-я пара",
    "fourthpair",
    "lastpair",
    "pair4",
    "f2l4",
    "4пара",
    "4япара",
    "четвертаяпара",
    "четвёртаяпара",
    "пара4",
  ],
  ["F2L", "F2L"],
  // Subsets of a step are that step: OLL with the corners placed, PLL of edges alone.
  ["OLL", "OLL", "олл", "ollcp", "ocll"],
  ["PLL", "PLL", "плл", "epll", "cpll"],
  ["LL", "LL", "lastlayer", "последнийслой", "1lll", "ell"],
  ["ZBLL", "ZBLL", "2gll"],
  ["COLL", "COLL"],
  ["AUF", "AUF", "ауф"],
  ["FB", "FB", "firstblock", "первыйблок"],
  ["SB", "SB", "secondblock", "второйблок"],
  ["CMLL", "CMLL"],
  ["LSE", "LSE", "l6e"],
  ["EO", "EO", "edgeorientation"],
  ["EOLine", "EOLine"],
  ["EOCross", "EOCross"],
  ["left block", "левый блок", "leftblock", "lb"],
  ["right block", "правый блок", "rightblock", "rb"],
  ["centers", "центры", "centres"],
  ["edges", "рёбра", "ребра", "edgepairing"],
  ["parity", "паритет"],
  ["layer", "слой", "firstlayer", "первыйслой"],
  ["face", "сторона", "грань"],
  ["PBL", "PBL"],
  ["CLL", "CLL"],
  ["EG", "EG"],
];

const squash = (text: string) =>
  text
    .toLowerCase()
    .replace(/[\s\-_.#]+/g, "")
    // `х-кросс` typed with the Russian letter.
    .replace(/х(?=[хx]*кр)/g, "x")
    .replace(/ё/g, "е");
const BY_TYPED = new Map<string, string>();
const RU_NAME = new Map<string, string>();
for (const [name, ru, ...typed] of NAMES) {
  RU_NAME.set(name, ru);
  for (const spelling of [name, ru, ...typed])
    BY_TYPED.set(squash(spelling), name);
}

/** Last slots named for what they do to the last layer: some orient it as they go in. */
const LAST_SLOT = new Map<string, readonly string[]>([
  ...["zbls", "vhls", "eols", "cpls"].map(
    (name) => [name, ["4th pair"]] as const,
  ),
  ...["ols", "vls", "wv", "wvls", "hls", "sv", "svls", "cls"].map(
    (name) => [name, ["4th pair", "OLL"]] as const,
  ),
]);

/**
 * The step a comment names (`x-cross`, `F2L 1`, `1-я пара`, `OLL (5)`, `OLL + PLL`,
 * `3rd/4th pairs`, `4th pair/ZBLS`), in the community's spelling; null when it is the
 * person's own words. A pseudo cross or pair is the step it stands for.
 */
export function stepOf(comment: string | null): string | null {
  if (!comment) return null;
  // A move count or a case name after the step is not part of its name.
  const bare = comment.replace(/\s*[([][^)\]]*[)\]]\s*$/, "").trim();
  const said = bare.split(/\s*(?:\+|&|\/)\s*/).map((part) =>
    squash(part)
      .replace(/^pseudo/, "")
      .replace(/^(?:white|yellow|red|orange|blue|green)(?=x*cross$)/, "")
      .replace(/pairs$/, "pair")
      .replace(/^f2lpair(?=\d$)/, "f2l")
      .replace(/^(\d(?:st|nd|rd|th))slot$/, "$1pair"),
  );
  // A pseudo cross put right on the way: the step it is done in is the one that counts.
  const others = said.filter((part) => !/^(?:finish|fix)cross$/.test(part));
  const parts = others.length ? others : said;
  // `3rd/4th pairs` and `F2L 3+4` write the word once.
  const [first = ""] = parts;
  const before = /^(?:f2l|pair|пара)(?=\d$)/.exec(first)?.[0];
  const after =
    parts.length > 1 && /\d.*(pair|пара)$/.exec(parts.at(-1) ?? "")?.[1];
  const names = new Set<string>();
  for (const part of parts) {
    const found = LAST_SLOT.get(part) ?? [
      BY_TYPED.get(part) ??
        (before && /^\d$/.test(part)
          ? BY_TYPED.get(before + part)
          : after && /^\d(?:st|nd|rd|th|я)?$/.test(part)
            ? BY_TYPED.get(part + after)
            : undefined),
    ];
    for (const name of found) {
      if (name === undefined) return null;
      names.add(name);
    }
  }
  return names.size ? [...names].join(" + ") : null;
}

/** A step's name as it is written in a language; a person's own label stays as it is. */
export function stepName(step: string, language: LabelLanguage): string {
  if (language === "en") return step;
  return step
    .split(" + ")
    .map((part) => RU_NAME.get(part) ?? part)
    .join(" + ");
}

/** Which method a reconstruction's own labels say it is; null when they do not. */
export function methodOf(recon: Reconstruction): Method | null {
  const steps = recon.lines.flatMap(
    (line) => stepOf(line.comment)?.split(" + ") ?? [],
  );
  if (steps.some((step) => ["FB", "SB", "CMLL", "LSE"].includes(step)))
    return "roux";
  if (
    steps.some((step) =>
      ["EOLine", "EOCross", "left block", "right block"].includes(step),
    )
  )
    return "zz";
  if (steps.some((step) => /cross$|pair$/.test(step))) return "cfop";
  return null;
}

const PAIRS = ["1st pair", "2nd pair", "3rd pair", "4th pair"] as const;
const CROSSES = ["cross", "xcross", "xxcross", "xxxcross", "xxxxcross"];

/** The steps a method's menu offers, in the order they are solved. */
export function methodSteps(method: Method, size: number): string[] {
  const before = size > 3 ? ["centers", "edges"] : [];
  if (size === 2) return ["layer", "face", "OLL", "PBL", "CLL", "EG", "AUF"];
  if (method === "roux") return [...before, "FB", "SB", "CMLL", "LSE"];
  if (method === "zz")
    return [
      ...before,
      "EOCross",
      "EOLine",
      "left block",
      "right block",
      ...PAIRS,
      "ZBLL",
      "OLL",
      "PLL",
      "AUF",
    ];
  return [...before, "cross", ...PAIRS, "OLL", "PLL", "AUF"];
}

/** The step that comes after the steps already named, to offer on the next line. */
export function nextStep(
  method: Method,
  size: number,
  named: readonly string[],
): string | null {
  const last = named.at(-1)?.split(" + ").at(-1);
  if (size === 2) {
    if (!last || last === "inspection") return "layer";
    return (
      ({ layer: "CLL", face: "OLL", OLL: "PBL" } as Record<string, string>)[
        last
      ] ?? null
    );
  }
  const first =
    size > 3 ? "centers" : { cfop: "cross", roux: "FB", zz: "EOCross" }[method];
  if (!last || last === "inspection") return first;
  if (last === "centers") return "edges";
  if (last === "edges" || last === "parity")
    return { cfop: "cross", roux: "FB", zz: "EOCross" }[method];
  if (method === "roux")
    return (
      ({ FB: "SB", SB: "CMLL" } as Record<string, string>)[last] ??
      (last === "CMLL" ? "LSE" : null)
    );
  const cross = CROSSES.indexOf(last);
  if (cross >= 0) return cross < 4 ? (PAIRS[cross] as string) : "OLL";
  const pair = PAIRS.indexOf(last as (typeof PAIRS)[number]);
  if (pair >= 0)
    return pair < 3
      ? (PAIRS[pair + 1] as string)
      : method === "zz"
        ? "ZBLL"
        : "OLL";
  const then: Record<string, string> = {
    EOCross: "1st pair",
    EOLine: "left block",
    "left block": "right block",
    "right block": "ZBLL",
    F2L: method === "zz" ? "ZBLL" : "OLL",
    OLL: "PLL",
    COLL: "PLL",
    PLL: "AUF",
    LL: "AUF",
    ZBLL: "AUF",
  };
  return then[last] ?? null;
}

// ---- sharing ----

/**
 * The block cubers paste into a forum or a chat: the result, the scramble, the steps
 * with their names, and the count with its turns per second.
 */
export function shareText(share: {
  /** The result as the timer prints it, with the puzzle: `12.34  3×3`. */
  head: string;
  scramble: string;
  reconstruction: string;
  /** `57 STM, 6.16 TPS`; left out when there is nothing to count. */
  totals: string | null;
}): string {
  return [
    share.head,
    `Scramble: ${share.scramble.replace(/\s+/g, " ").trim()}`,
    "",
    share.reconstruction.trim(),
    ...(share.totals ? ["", share.totals] : []),
  ].join("\n");
}

/**
 * A pasted block, as `shareText` writes it or as other tools do: only its steps are
 * kept. The line of the scramble, a heading and the line of totals are dropped; a text
 * with none of those is returned as it is, so plain typing is never rewritten.
 */
export function importText(
  pasted: string,
  size: number,
  scramble: string,
): string {
  const text = pasted.replace(/\r\n?/g, "\n");
  const flat = (line: string) => line.replace(/\s+/g, " ").trim();
  const own = flat(scramble);
  const rows = text.split("\n");
  const isScramble = (row: string) =>
    /^\s*(scramble|скрамбл)\s*[:：]/i.test(row) ||
    (own !== "" && flat(row) === own);
  const isTotals = (row: string) =>
    !row.includes("//") && /\b(STM|HTM|QTM|ETM|OBTM|TPS)\b/i.test(row);
  if (!rows.some((row) => isScramble(row) || isTotals(row))) return text;
  const kept = rows.filter((row) => {
    if (isScramble(row) || isTotals(row)) return false;
    if (row.trim() === "") return true;
    if (row.trimStart().startsWith("//")) return true;
    return parseReconstruction(row, size).steps.length > 0;
  });
  return kept
    .join("\n")
    .replace(/^\n+|\n+$/g, "")
    .replace(/\n{3,}/g, "\n\n");
}

/** A comment that is itself moves of this cube: at least four, and nothing else. */
export function isNotation(text: string | null, size: number): boolean {
  if (!text || text.trim() === "") return false;
  const recon = parseReconstruction(text, size);
  return (
    recon.steps.length >= 4 &&
    recon.tokens.every((token) => token.kind !== "invalid")
  );
}
