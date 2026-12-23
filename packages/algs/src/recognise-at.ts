import { angleKind } from "./angles";
import { collWords } from "./collwords";
import type { Side } from "./diagram";
import { factsHold, noteFor, sayFacts } from "./notes";
import { pictureOf } from "./pictures";
import { applyTwo, SOLVED, type Two } from "./two";
import {
  classesOf,
  seenKey,
  stateFromKey,
  stateKey,
  statesSet,
  type TwoSet,
} from "./two-cases";
import { cllNote, twoNoteRaw } from "./two-notes";
import type { TrainerCaseData } from "./types";

type Words = { en: string; ru: string };

/**
 * A case's recognition note as its picture stands after `turns` U turns (and, for the 2×2,
 * `rotation` turns y of the whole cube): the picture follows the person's algorithm
 * (start.ts), so the words that name sides must follow it too. Made by the same readers
 * that wrote the shipped note (notes.ts, collwords.ts, two-notes.ts) on the turned picture:
 * a PLL or OLL note keeps its facts, each turned with the cube; a COLL, CMLL or 2×2 note
 * is read again from the turned picture. Where the reader does not give back the shipped
 * note at the picture's own angle, or finds no words at the new one, there is no note:
 * a sentence the picture does not bear out is worse than none.
 */
export function recogniseAt(
  set: string,
  c: TrainerCaseData,
  cases: readonly TrainerCaseData[],
  turns: number,
  rotation = 0,
): Words | null {
  const shipped = c.recognise;
  const k = ((turns % 4) + 4) % 4;
  const r = ((rotation % 4) + 4) % 4;
  if (!shipped) return null;
  if (k === 0 && r === 0) return shipped;
  const same = (w: Words | null) =>
    w !== null && w.en === shipped.en && w.ru === shipped.ru;
  const kind = angleKind(set);
  if (kind === "pll" || kind === "oll") {
    const pictures = (o: TrainerCaseData) =>
      [0, 1, 2, 3].map((a) => pictureOf(o, a));
    const others = cases.filter((o) => o.id !== c.id).flatMap(pictures);
    const note = noteFor(kind, pictureOf(c), others);
    if (!same(note)) return null;
    const turned = pictureOf(c, k);
    const ids = (note?.facts ?? []).map((id) => turnFact(id, k));
    return factsHold(kind, turned, ids, turned)
      ? sayFacts(kind, turned, ids)
      : null;
  }
  if (kind === "coll" || set === "cmll") {
    const group = c.group as Parameters<typeof collWords>[0];
    const base = (o: TrainerCaseData) => collWords(group, pictureOf(o))?.en;
    const mine = base(c);
    const twins = cases.filter(
      (o) => o.id !== c.id && o.group === c.group && base(o) === mine,
    );
    const words = (at: number) =>
      collWords(
        group,
        pictureOf(c, at),
        twins.map((o) => pictureOf(o, at)),
      );
    return same(words(0)) ? words(k) : null;
  }
  if (set.startsWith("two-")) {
    const two = statesSet(set as TwoSet | "two-anti");
    const at = (key: string, a: number, y: number): Two =>
      applyTwo(
        stateFromKey(key),
        [["", "U", "U2", "U'"][a] as string, ...Array(y).fill("U D'")]
          .join(" ")
          .trim(),
      );
    if (two === "two-oll" || two === "two-pbl") {
      if (!same(twoNoteRaw(two, at(c.state, 0, 0)))) return null;
      return twoNoteRaw(two, at(c.state, k, r));
    }
    // As the build reads them: every other case's states, the solved one not a case.
    const solved = seenKey(two, SOLVED);
    const classes = classesOf(two).filter((keys) => !keys.includes(solved));
    const own = stateKey(stateFromKey(c.state));
    const others = classes
      .filter((keys) => !keys.includes(own))
      .flatMap((keys) => keys.map(stateFromKey));
    const words = (a: number, y: number) => {
      const note = cllNote(at(c.state, a, y), others);
      return note ? { en: note.en, ru: note.ru } : null;
    };
    return same(words(0, 0)) ? words(k, r) : null;
  }
  return null;
}

/** The side a side becomes after `k` U turns: after U the right side is in front. */
const RING: readonly Side[] = ["F", "L", "B", "R"];
const turnSide = (side: string, k: number) => {
  const at = RING.indexOf(side as Side);
  return at < 0 ? side : (RING[(at + k) % 4] as string);
};

/**
 * A PLL or OLL fact named for the picture turned `k` times: each side in its id moves with
 * the cube (`lights-R` is `lights-F` after U); the end of a side (`left`, `right`) is the
 * side's own and stays. The shape and corner facts are read from the picture itself.
 */
function turnFact(id: string, k: number): string {
  if (id.startsWith("shape-") || id.startsWith("corners-")) return id;
  return id
    .split("-")
    .map((part) => {
      if (!/^[FRBL]{1,2}$/.test(part)) return part;
      const sides = [...part].map((side) => turnSide(side, k));
      if (sides.length === 1) return sides[0] as string;
      // Two sides across (`LR`, `FB`) or a corner (`FL`): written as the facts name them.
      const across = /^(LR|RL|FB|BF)$/.test(sides.join(""));
      if (across) return sides.includes("L") ? "LR" : "FB";
      return [...sides]
        .sort((a, b) => "FBLR".indexOf(a) - "FBLR".indexOf(b))
        .join("");
    })
    .join("-");
}
