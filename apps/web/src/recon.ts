/**
 * The reconstruction editor's own edits and sums, apart from the screen
 * (screens/Reconstruction.tsx): what a key of the move pad does to the text, how a step's
 * name is written on its line, the block that Copy gives, and which recorded split
 * belongs to which line.
 */
import type { EventId, Solve, SplitPart } from "@cubehaus/core";
import {
  countMoves,
  detectSteps,
  type LabelLanguage,
  type Method,
  type Metric,
  parseReconstruction,
  type Reconstruction,
  reconResult,
  shareText,
  stepName,
  stepOf,
  turnsPerSecond,
} from "@cubehaus/cube";

/** The cubes a reconstruction can be written for, by event: their size. */
const SIZES: Partial<Record<EventId, number>> = {
  "222": 2,
  "333": 3,
  "333oh": 3,
  "333bf": 3,
  "444": 4,
  "444bf": 4,
  "555": 5,
  "555bf": 5,
  "666": 6,
  "777": 7,
};

/**
 * The size of the cube a solve's reconstruction is written for; nothing for a puzzle
 * whose notation the editor does not read, for Fewest Moves (its solution is its
 * result) and Multi-Blind, and for a further attempt on an old scramble.
 */
export function reconSize(
  solve: Pick<Solve, "event" | "scramble" | "repeatOf">,
): number | undefined {
  if (solve.repeatOf !== undefined || solve.scramble.trim() === "") return;
  return SIZES[solve.event];
}

export interface Edit {
  text: string;
  caret: number;
}

const lineStart = (text: string, at: number) =>
  text.lastIndexOf("\n", at - 1) + 1;
/** The caret stands in the words after `//`, where keys write letters. */
function inComment(text: string, caret: number): boolean {
  const slashes = text.slice(lineStart(text, caret), caret).indexOf("//");
  return slashes >= 0;
}
/** The move that ends at the caret: where it begins, or -1. */
function moveBefore(text: string, caret: number): number {
  if (inComment(text, caret)) return -1;
  let from = caret;
  while (from > 0 && !/[\s()[\],:]/.test(text[from - 1] as string)) from--;
  return from < caret ? from : -1;
}
const MOVE = /^(\d*)([A-Za-z])(w?)(2?)('?)$/;

/**
 * A move key: the move goes in at the caret with a space on either side where one is
 * needed. The same key again within a moment turns the move it just wrote on, as the
 * face itself turns: R, R2, R', and a fourth press takes it away.
 */
export function typeMove(
  text: string,
  caret: number,
  key: string,
  again: boolean,
): Edit {
  const from = moveBefore(text, caret);
  if (again && from >= 0) {
    const match = MOVE.exec(text.slice(from, caret));
    if (match && `${match[1]}${match[2]}${match[3]}` === key) {
      const next =
        match[5] === "'" ? "" : match[4] === "2" ? `${key}'` : `${key}2`;
      const cut = next === "" && text[from - 1] === " " ? from - 1 : from;
      return {
        text: text.slice(0, cut) + next + text.slice(caret),
        caret: cut + next.length,
      };
    }
  }
  if (inComment(text, caret))
    return {
      text: text.slice(0, caret) + key + text.slice(caret),
      caret: caret + key.length,
    };
  const before =
    caret > 0 && !/[\s([]/.test(text[caret - 1] as string) ? " " : "";
  const after =
    caret < text.length && !/[\s)\]]/.test(text[caret] as string) ? " " : "";
  return {
    text: text.slice(0, caret) + before + key + after + text.slice(caret),
    caret: caret + before.length + key.length,
  };
}

/**
 * `'`, `2` and `w` change the move the caret stands after, on and off. On a 6×6 and a
 * 7×7 `w` goes on to three layers before it goes off: R, Rw, 3Rw, R.
 */
export function modifyMove(
  text: string,
  caret: number,
  key: "'" | "2" | "w",
  size = 3,
): Edit {
  const from = moveBefore(text, caret);
  const match = from < 0 ? null : MOVE.exec(text.slice(from, caret));
  if (!match) return { text, caret };
  const [, prefix = "", letter = "", wide, double, prime] = match;
  const face = /[URFLDB]/.test(letter);
  if (key === "w" && !face) return { text, caret };
  const deep = key === "w" && size >= 6 && wide === "w" && prefix === "";
  const next =
    (key === "w" ? (deep ? "3" : "") : prefix) +
    letter +
    (key === "w" ? (wide && !deep ? "" : "w") : wide) +
    (key === "2" ? (double ? "" : "2") : double) +
    (key === "'" ? (prime ? "" : "'") : prime);
  return {
    text: text.slice(0, from) + next + text.slice(caret),
    caret: from + next.length,
  };
}

/** ⌫ takes the whole move before the caret with its space; in words, one letter. */
export function eraseBack(text: string, start: number, end = start): Edit {
  if (end > start)
    return { text: text.slice(0, start) + text.slice(end), caret: start };
  if (start === 0) return { text, caret: 0 };
  let from = moveBefore(text, start);
  if (from < 0) from = start - 1;
  else if (text[from - 1] === " " && from - 1 > lineStart(text, start)) from--;
  return { text: text.slice(0, from) + text.slice(start), caret: from };
}

/** A new step: a new line after the caret's own, or the line split where it stands. */
export function newStep(text: string, caret: number): Edit {
  const left = text.slice(0, caret).replace(/[ \t]+$/, "");
  const right = text.slice(caret).replace(/^[ \t]+/, "");
  return { text: `${left}\n${right}`, caret: left.length + 1 };
}

/** Writes a step's name on a line as `// name`, in place of the one it has; null takes it off. */
export function labelLine(
  text: string,
  line: number,
  name: string | null,
): Edit {
  const rows = text.split("\n");
  const row = rows[line] ?? "";
  const slashes = row.indexOf("//");
  const code = (slashes < 0 ? row : row.slice(0, slashes)).replace(/\s+$/, "");
  rows[line] =
    name === null ? code : code === "" ? `// ${name}` : `${code} // ${name}`;
  const upto = rows.slice(0, line + 1).join("\n").length;
  return { text: rows.join("\n"), caret: upto };
}

const CROSS_FAMILY = ["cross", "xcross", "xxcross", "xxxcross", "xxxxcross"];

/**
 * Names the finished steps from the cube: every line with moves and no words after it
 * takes the name of what it achieved, and a cross written as `cross` becomes `xcross`
 * (and on) where a pair was solved with it. The line the caret is on is left alone
 * while it is being written (`busy`). A person's own words are never replaced.
 */
export function nameSteps(
  text: string,
  caret: number,
  given: {
    size: number;
    scramble: string;
    method: Method;
    language: LabelLanguage;
    /** The line still being written, left as it is; -1 for none. */
    busy: number;
  },
): Edit {
  const recon = parseReconstruction(text, given.size);
  const found = detectSteps(recon, given.scramble, given.method);
  let out = recon.text;
  let at = caret;
  // From the last line up, so the places of the lines before stay true.
  for (let line = recon.lines.length - 1; line >= 0; line--) {
    const step = found[line];
    const row = recon.lines[line];
    if (!step || !row || line === given.busy) continue;
    const typed = stepOf(row.comment);
    const upgrade =
      typed !== null &&
      typed !== step &&
      CROSS_FAMILY.includes(typed) &&
      CROSS_FAMILY.includes(step);
    if (row.comment !== null && !upgrade) continue;
    const next = labelLine(out, line, stepName(step, given.language)).text;
    if (row.end < at) at += next.length - out.length;
    else if (row.start <= at)
      at = Math.min(at, row.start + (next.split("\n")[line] ?? "").length);
    out = next;
  }
  return { text: out, caret: at };
}

/** A line's name to offer while it has none: where the caret's line would get it. */
export function namesOf(recon: Reconstruction): string[] {
  return recon.lines.flatMap((line) => stepOf(line.comment) ?? []);
}

const FAMILY: Record<string, string[]> = {
  cross: ["cross"],
  xcross: ["cross"],
  xxcross: ["cross"],
  xxxcross: ["cross"],
  xxxxcross: ["cross"],
  "1st pair": ["F2L"],
  "2nd pair": ["F2L"],
  "3rd pair": ["F2L"],
  "4th pair": ["F2L"],
  "left block": ["F2L"],
  "right block": ["F2L"],
  OLL: ["LL"],
  COLL: ["LL"],
  PLL: ["LL"],
  ZBLL: ["LL"],
  AUF: ["PLL", "LL"],
};
const squash = (name: string) => name.toLowerCase().replace(/\s+/g, "");

/**
 * The recorded splits beside the lines they timed: each split's time stands on the last
 * line of its part (`F2L` on the fourth pair). Only when every line with moves belongs
 * to exactly one split; otherwise no line gets a time, since a wrong one would be read
 * as true.
 */
export function splitTimes(
  recon: Reconstruction,
  splits: readonly SplitPart[] | undefined,
): (number | null)[] {
  const none = recon.lines.map(() => null);
  if (!splits || splits.length < 2) return none;
  const parts = splits.map((part) => stepOf(part.name) ?? squash(part.name));
  const last: number[] = parts.map(() => -1);
  for (const [index, line] of recon.lines.entries()) {
    if (line.to === line.from) continue;
    const step = stepOf(line.comment);
    if (step === "inspection") continue;
    const names = step
      ? step.split(" + ")
      : line.comment
        ? [squash(line.comment)]
        : [];
    const owners = new Set<number>();
    for (const name of names) {
      const fits = [name, ...(FAMILY[name] ?? [])];
      const owner = parts.findIndex((part) => fits.includes(part));
      if (owner < 0) return none;
      owners.add(owner);
    }
    if (owners.size !== 1) return none;
    const [owner] = owners as unknown as [number];
    // A part's lines come together and in the parts' order.
    if (last.some((at, part) => part > owner && at >= 0)) return none;
    last[owner] = index;
  }
  if (last.some((at) => at < 0)) return none;
  const times: (number | null)[] = none.slice();
  last.forEach((line, part) => {
    times[line] = (splits[part] as SplitPart).durationMs;
  });
  return times;
}

export const METRIC_NAME: Record<Metric, string> = {
  stm: "STM",
  htm: "HTM",
  qtm: "QTM",
  etm: "ETM",
};

/** `6.21`: turns per second as cubers quote them. */
export function formatTps(tps: number): string {
  return tps.toFixed(2);
}

/** The total line of a reconstruction: `57 STM, 6.16 TPS`, the second part when timed. */
export function totalsText(
  recon: Reconstruction,
  metric: Metric,
  timeMs: number,
): string | null {
  const moves = countMoves(recon, metric);
  if (moves === 0) return null;
  const tps = turnsPerSecond(moves, timeMs);
  return `${moves} ${METRIC_NAME[metric]}${tps === null ? "" : `, ${formatTps(tps)} TPS`}`;
}

/**
 * What Copy gives: the result and the puzzle, the scramble, the steps with their names
 * (the ones read from the cube written out too), and the totals.
 */
export function shareBlock(given: {
  head: string;
  scramble: string;
  text: string;
  size: number;
  method: Method;
  metric: Metric;
  timeMs: number;
  language: LabelLanguage;
}): string {
  const named = nameSteps(given.text, 0, {
    size: given.size,
    scramble: given.scramble,
    method: given.method,
    language: given.language,
    busy: -1,
  }).text;
  const recon = parseReconstruction(named, given.size);
  return shareText({
    head: given.head,
    scramble: given.scramble,
    reconstruction: named,
    totals: totalsText(recon, given.metric, given.timeMs),
  });
}

export { reconResult };
