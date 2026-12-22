import { memo } from "react";
import type { TrainSet } from "../train-state";
import { Picture } from "./case-picture";
import "../design/set-cards.css";

/**
 * The picture a set is known by in the chooser: one real case of it, as the cube stands
 * when the case's default algorithm starts. Kept here as stickers, so that opening the
 * chooser reads none of the sets; set-pictures.test.ts holds each against its own set.
 */
export const SET_PICTURES: Partial<
  Record<TrainSet, readonly [caseId: string, stickers: string]>
> = {
  // T perm.
  pll: ["pll-03210132", "UUUUUUUUUBBLFRBLFFRLR"],
  // The T shape.
  oll: ["oll-01010120", "RRUUUULLUBULFFFRUBUBU"],
  // The cross is there, every corner is turned.
  coll: ["coll-01231212", "BUBUUUFUFLFRURURBLULU"],
  // The first pair anybody learns, over its open slot.
  f2l: ["f2l-0120", "xFxxxxxxRxxFFFxFFxDxxxRRxRR"],
  "f2l-left": ["f2l-left-0120", "xFxxxxxxLxxFFFxFFxDxxxLLxLL"],
  "f2l-back": ["f2l-back-0120", "xRxxxxxxBxxRRRxRRxDxxxBBxBB"],
  "f2l-back-left": ["f2l-back-left-0120", "xLxxxxxxBxxLLLxLLxDxxxBBxBB"],
  // The pair waits for R U' R', with every other corner up.
  "ls-right": ["ls-right-2010", "UxUxUxFFURRxxxxxxxxxD"],
  // The other pair, which goes in with F' U F.
  "ls-front": ["ls-front-1020", "UxURUxRxUDxxxxxxxxxFF"],
  // The pair with the top edges still to turn.
  vls: ["vls-1010-0021", "UUxUUFxxFUUDRRxUxxxxx"],
  // The dot: no cross at all, and the corners' colours.
  ollcp: ["ollcp-111101231122", "RxFxUxLxFBUULURUUBUUU"],
  // Headlights with a cross: here the edges' colours count too.
  zbll: ["zbll-0123000002310210", "BUUUUUBUUUBFRLLFFURRL"],
  // The corners alone; the edges say nothing.
  cmll: ["cmll-01230222", "FxLxUxUxBRxURxUBxULxF"],
  // Two blocks with the middle slice open between them.
  sb: ["sb-UBRLU", "xRxxUxxxDxxRFFxFxxFxxxRRxRR"],
  // U perm for the left hand, and its mirror for the right.
  "oh-pll": ["oh-pll-01323012", "UUUUUUUUUFRFRLRBBBLFL"],
  "oh-pll-right": ["oh-pll-right-01321230", "UUUUUUUUURFRBRBLLLFBF"],
  // Sune for the left hand, and its mirror for the right.
  "oh-oll": ["oh-oll-00000222", "FULUUUUUBRRURBUBLULFF"],
  "oh-oll-right": ["oh-oll-right-00000111", "BURUUULUUUFFRRBUBLULF"],
  // The bow tie.
  "two-oll": ["two-oll-0123456710200000", "FUULBUBLFRUR"],
  // Both layers: the top swapped side by side, the bottom across.
  "two-pbl": ["two-pbl-0132476500000000", "UUUUFFRBLRBLBFRLFBLR"],
  // Sune in colour; the bottom is solved, so it is not drawn.
  "two-cll": ["two-cll-0123456720220000", "LBURFUFURUBL"],
  // The same top over each swapped bottom, so the two differ by the bottom row.
  "two-adj": ["two-adj-0321756421120000", "RRFBLLUBUUFUFRBFRBLL"],
  "two-diag": ["two-diag-0321476521210000", "LLRRUUFFUUBBBFRLFBLR"],
  // One edge flipped: a 3×3 never shows it.
  "four-parity": ["four-parity-flip", "UUUUUUUUUUUUUxxUxUUxxxxxxxxxxxxx"],
  "four-l2c": ["four-l2c-FUUF-FUFU", "xxxxxUFxxFUxxxxxxxxxxFUxxFUxxxxx"],
  "four-l2e": ["four-l2e-acbddbca", "xBFxxxxxxxxxxUUxxFBxxxxxxUUxxxxx"],
  "five-l2c": [
    "five-l2c-FUFFUUUUU-FFUFFUFFU",
    "xxxxxxUUUxxUUFxxFUFxxxxxxxxxxxxFFUxxFFUxxFFUxxxxxx",
  ],
  "five-l2e": [
    "five-l2e-badabcbcdadc",
    "xFUBxxxxxxxxxxxxxxxxxFUBxxUFUxxxxxxxUBUxxxxxx",
  ],
};

/**
 * The hand a one-handed set is solved with, as the solver sees it from above: the first
 * finger along the back, the thumb along the front. The left one; the right is its mirror.
 */
const HAND =
  "M7 100C7 92 4 84 3 74 1.5 60 3 46 7 35 10 25 14 14 22 8.500 27 5 33 5.200 39 4.800 46 4.200 53 3 59 3 67 3 68.500 12.500 61 13.600 54 14.500 47 14 41 15M44 84.500C50 85.500 55 84.800 60 86 68 88 66.500 97.500 58.500 97.500 50 97.500 41 98 34 95 31 93.700 29 92 27 90 26 93 25.500 96 25.500 100M33 27C28 24.500 24 25 20.500 28M27 90C22 84 18 79 17.500 72";

/** One set's picture, on its own puzzle; a one-handed set's in the hand it is for. */
export const SetPicture = memo(function SetPicture({ set }: { set: TrainSet }) {
  const stickers = SET_PICTURES[set]?.[1];
  if (!stickers) return null;
  const hand = set.startsWith("oh-");
  return (
    <span
      data-part="set-picture"
      data-hand={hand ? (set.endsWith("-right") ? "right" : "left") : undefined}
      aria-hidden="true"
    >
      {hand && (
        <svg data-part="set-hand" viewBox="0 0 100 100" aria-hidden="true">
          <path d={HAND} />
        </svg>
      )}
      <Picture set={set} stickers={stickers} arrows />
    </span>
  );
});
