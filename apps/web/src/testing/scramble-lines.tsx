import type { EventId } from "@cubehaus/core";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { setPart } from "../part-class";
import { fitScramble, loneMove } from "../scramble/fit-scramble";
import { Moves } from "../screens/Timer";
import { longScramble, seededRandom } from "./seeded-scramble";

const BATCH = 50;

/**
 * Test builds only: many scrambles drawn one after another in the timer's own scramble box,
 * on the page as it stands (its width, sizes, font and stylesheet), with the lines each
 * took. A walk through the app draws one scramble at a time, and the rare long one that
 * outgrows the lines its puzzle reserves is met once in hundreds (e2e/scramble-lines.spec.ts).
 */
export interface DrawnLines {
  drawn: number;
  /** The lines the box reserves here. */
  reserved: number;
  /** The most lines a scramble took, and how many took more than are reserved. */
  most: number;
  over: number;
  /** The furthest the box stood from its reserved height, in pixels. */
  off: number;
  /** A letter's size: as set for the puzzle, and the smallest a scramble was drawn in. */
  size: number;
  smallest: number;
  /** How many were drawn smaller than the puzzle's size. */
  smaller: number;
  /** How many ended on a line of one move. */
  lone: number;
  worst: string;
}

/**
 * Whether the last line of several holds one move alone, by where the moves are drawn. The
 * app's own answer (fit-scramble.ts) is what is being checked, so it is not asked.
 */
function endsAlone(moves: HTMLElement): boolean {
  const lines = new Map<number, number>();
  for (const move of moves.querySelectorAll("[data-move]")) {
    if (move.textContent === "/") continue;
    const { top, height } = move.getBoundingClientRect();
    const middle = Math.round(top + height / 2);
    const line = [...lines.keys()].find((at) => Math.abs(at - middle) < 4);
    lines.set(line ?? middle, (lines.get(line ?? middle) ?? 0) + 1);
  }
  return lines.size > 1 && lines.get(Math.max(...lines.keys())) === 1;
}

export function drawScrambles(
  event: EventId,
  scrambles: readonly string[],
  /** False: the letters stay as set for the puzzle, so a check can see what they hold. */
  fitted = true,
): DrawnLines {
  const line = document.querySelector<HTMLElement>(
    'main > [data-part="scramble"][data-ready="true"]',
  );
  if (!line || line.dataset.event !== event)
    throw new Error(`The timer does not show a scramble of ${event}`);
  // Boxes like the real one, in its place of the page: drawn a batch at a time, so the
  // page is laid out once for all of them.
  const boxes = Array.from(
    { length: Math.min(BATCH, scrambles.length) },
    () => {
      const box = line.cloneNode(false) as HTMLElement;
      box.removeAttribute("style");
      const moves = document.createElement("span");
      setPart(moves, "scramble-moves");
      box.append(moves);
      return { box, moves, root: createRoot(moves) };
    },
  );
  line.after(...boxes.map(({ box }) => box));
  const result: DrawnLines = {
    drawn: 0,
    reserved: 0,
    most: 0,
    over: 0,
    off: 0,
    size: 0,
    smallest: Number.POSITIVE_INFINITY,
    smaller: 0,
    lone: 0,
    worst: "",
  };
  try {
    for (let from = 0; from < scrambles.length; from += boxes.length) {
      const batch = scrambles.slice(from, from + boxes.length);
      flushSync(() => {
        for (const [index, scramble] of batch.entries())
          boxes[index]?.root.render(
            <Moves line={scramble} event={event} upto={null} />,
          );
      });
      for (const [index, scramble] of batch.entries()) {
        const { box, moves } = boxes[index] as (typeof boxes)[number];
        const look = getComputedStyle(box);
        box.style.removeProperty("--fit");
        result.size = Math.max(result.size, Number.parseFloat(look.fontSize));
        if (fitted) fitScramble(box);
        const row = Number.parseFloat(look.lineHeight);
        const kept = Number.parseFloat(look.minHeight);
        const lines = Math.round(moves.getBoundingClientRect().height / row);
        const size = Number.parseFloat(look.fontSize);
        result.reserved = Math.round(kept / row);
        result.drawn++;
        if (lines > result.reserved) result.over++;
        if (endsAlone(moves)) result.lone++;
        if (size < result.size - 0.01) result.smaller++;
        if (size < result.smallest || lines > result.most)
          result.worst = scramble;
        result.smallest = Math.min(result.smallest, size);
        result.most = Math.max(result.most, lines);
        result.off = Math.max(
          result.off,
          Math.abs(box.getBoundingClientRect().height - kept),
        );
      }
    }
  } finally {
    for (const { box, root } of boxes) {
      root.unmount();
      box.remove();
    }
  }
  return result;
}

export function installScrambleLines(host: Window): void {
  Object.assign(host, {
    cubehausDrawScrambles: drawScrambles,
    // The same scrambles for the same event on every page.
    cubehausLongScrambles: (event: EventId, count: number) => {
      const random = seededRandom(count);
      return Array.from({ length: count }, () => longScramble(event, random));
    },
  });
}
