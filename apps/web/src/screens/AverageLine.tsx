import type { Solve } from "@cubehaus/core";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { reconSize } from "../recon";
import { Drawing, useDrawing } from "../scramble/Picture.tsx";
import { pictureSupport } from "../scramble/picture";
import type { Text } from "../text";
import { ReconTotals } from "./Reconstruction";
import { Moves } from "./Timer";

/**
 * Up to this many solves an average lists each one whole: its scramble, the picture it
 * makes and its reconstruction, so the window is the average and not a list of figures
 * (DESIGN.md section 8, *The average window*, 2026-12-15). Past it the compact list.
 */
export const FULL_UP_TO = 12;
export const isFull = (count: number) => count > 0 && count <= FULL_UP_TO;

/** Whether a solve's line draws the state its scramble makes. */
export const hasLinePicture = (solve: Solve) =>
  solve.scramble.trim() !== "" && pictureSupport(solve.event) === "flat";

/** Whether a solve's line says what its reconstruction comes to. */
export const hasLineRecon = (solve: Solve) =>
  reconSize(solve) !== undefined && (solve.solution ?? "").trim() !== "";

/**
 * Whether a press on a line was the end of a drag that selected text in it: then it
 * selects, and the solve does not open.
 */
export function selectedIn(
  selection: Pick<Selection, "isCollapsed" | "containsNode"> | null,
  line: Node,
): boolean {
  return (
    selection !== null &&
    !selection.isCollapsed &&
    selection.containsNode(line, true)
  );
}

/**
 * One solve of a short average, whole: the head (the line's button: its number and time),
 * the scramble in the scramble's face and colours, the comment under it, the picture at
 * the right and the reconstruction's totals. A press anywhere on it opens the solve, as the head
 * does; a drag over the scramble selects it instead.
 */
export function AverageLine({
  solve,
  head,
  words,
  precision,
  attributes,
}: {
  solve: Solve;
  /** The line's button, the way in for the keyboard and a screen reader. */
  head: ReactNode;
  words: Text;
  precision: 2 | 3;
  attributes: Record<string, string | number | undefined>;
}) {
  const size = reconSize(solve);
  const picture = hasLinePicture(solve);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the head is the line's button; Enter is its.
    <li
      {...attributes}
      data-full=""
      data-picture={picture || undefined}
      onClick={(press) => {
        const line = press.currentTarget;
        const button = line.querySelector<HTMLButtonElement>(
          ':scope > [data-action="average-solve"]',
        );
        if (!button || button.contains(press.target as Node)) return;
        if (selectedIn(window.getSelection(), line)) return;
        button.click();
      }}
    >
      {picture && <LinePicture solve={solve} />}
      {head}
      <div data-part="average-details">
        {solve.scramble.trim() !== "" && (
          <p data-part="average-line-scramble" data-event={solve.event}>
            <span data-heard>{solve.scramble}</span>
            <span aria-hidden="true">
              <Moves line={solve.scramble} event={solve.event} upto={null} />
            </span>
          </p>
        )}
        {solve.comment !== null && (
          <p data-part="average-line-comment" aria-hidden="true">
            {`${words.commentPrefix}${solve.comment}`}
          </p>
        )}
        {size !== undefined && hasLineRecon(solve) && (
          <p data-part="average-line-recon">
            <ReconTotals
              solve={solve}
              size={size}
              words={words}
              precision={precision}
            />
          </p>
        )}
      </div>
    </li>
  );
}

/** The state the scramble makes, small, drawn once the line comes into view. */
function LinePicture({ solve }: { solve: Solve }) {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = box.current;
    if (!element || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { rootMargin: "96px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen]);
  return (
    <div
      ref={box}
      data-part="average-line-picture"
      data-event={solve.event}
      data-drawn={seen || undefined}
      aria-hidden="true"
    >
      {seen && <LineDrawing solve={solve} />}
    </div>
  );
}

function LineDrawing({ solve }: { solve: Solve }) {
  const drawing = useDrawing(solve.event, solve.scramble);
  return drawing ? (
    <Drawing drawing={drawing} scramble={solve.scramble} />
  ) : null;
}
