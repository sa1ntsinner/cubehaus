import type { EventId } from "@cubehaus/core";
import {
  type KeyboardEvent,
  type PointerEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { reducedMotion } from "../feel/spring";
import { readingParts, stepPart } from "../scramble/reading";
import type { Text } from "../text";
import { moveKind } from "./Timer";
import { useWindowShell } from "./window-shell";
import "../design/solve-window.css";
import "../design/scramble-reading.css";

/** A finger's sideways run that steps a part, as the scramble's own page swipe. */
const SWIPE_PX = 48;
/** A click this soon after a swipe is the swipe's own release, not a tap. */
const RELEASE_MS = 400;

/**
 * A long scramble read part by part (DESIGN.md section 18a): the moves large, in parts of
 * two rows, the part being read marked. A tap or a sideways swipe steps on, the arrows
 * and Space too; the way out is the window's own (×, Esc, a press outside, pulled down,
 * Back). It starts nothing: the keys and the touches are the window's while it is open.
 */
export function ScrambleReading({
  scramble,
  event,
  words,
  opener,
  start,
  onPlace,
  onClose,
}: {
  scramble: string;
  event: EventId;
  words: Text;
  opener: HTMLElement | null;
  /** The part read last in this scramble, when the view was open before. */
  start: number;
  onPlace(at: number): void;
  onClose(): void;
}) {
  const { leave, shell } = useWindowShell({
    opener,
    home: () => (opener?.isConnected ? opener : null),
    onClose: () => onClose(),
  });
  const parts = readingParts(scramble, event);
  const [at, setAt] = useState(() => stepPart(start, 0, parts.length));
  const list = useRef<HTMLOListElement>(null);
  const fromKeys = useRef(false);
  const go = (next: number, keys = false) => {
    const clamped = stepPart(next, 0, parts.length);
    fromKeys.current = keys;
    setAt(clamped);
    onPlace(clamped);
  };
  // The part being read stays in view; from the keys the focus goes with it, so a screen
  // reader says the part it is on.
  useLayoutEffect(() => {
    const part = list.current?.children[at]?.querySelector("button");
    if (!part) return;
    part.scrollIntoView({
      block: "nearest",
      behavior: reducedMotion() ? "auto" : "smooth",
    });
    if (fromKeys.current) part.focus({ preventScroll: true });
  }, [at]);

  const keys = (key: KeyboardEvent<HTMLDivElement>) => {
    const onButton = key.target instanceof HTMLButtonElement;
    const by =
      key.key === "ArrowRight" || key.key === "ArrowDown"
        ? 1
        : key.key === "ArrowLeft" || key.key === "ArrowUp"
          ? -1
          : (key.key === " " || key.key === "Enter") && !onButton
            ? 1
            : 0;
    if (key.key === "Home" || key.key === "End") {
      key.preventDefault();
      go(key.key === "Home" ? 0 : parts.length - 1, true);
      return;
    }
    if (by === 0) return;
    key.preventDefault();
    go(at + by, true);
  };

  const swipe = useRef<{ id: number; x: number; y: number } | null>(null);
  const swipedAt = useRef(Number.NEGATIVE_INFINITY);
  // A click from the keys (no pointer: `detail` 0) is never a swipe's release.
  const swiped = (click: { detail: number }) =>
    click.detail > 0 && performance.now() - swipedAt.current < RELEASE_MS;
  const down = (input: PointerEvent<HTMLDivElement>) => {
    swipe.current =
      input.pointerType === "mouse"
        ? null
        : { id: input.pointerId, x: input.clientX, y: input.clientY };
  };
  const up = (input: PointerEvent<HTMLDivElement>) => {
    const from = swipe.current;
    swipe.current = null;
    if (!from || from.id !== input.pointerId) return;
    const dx = input.clientX - from.x;
    const dy = input.clientY - from.y;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < 2 * Math.abs(dy)) return;
    swipedAt.current = performance.now();
    go(at + (dx < 0 ? 1 : -1));
  };

  return (
    <dialog
      {...shell}
      data-part="scramble-reading"
      aria-label={words.reading.title}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the window's own keys and its tap on, over its parts. */}
      <div
        data-part="solve-window-box"
        data-window-box
        data-mode="reading"
        tabIndex={-1}
        onKeyDown={keys}
        onPointerDown={down}
        onPointerUp={up}
        onPointerCancel={() => {
          swipe.current = null;
        }}
        onClick={(click) => {
          // A swipe's release is no tap; a tap between the parts reads on.
          if (swiped(click)) return;
          if (
            click.target instanceof Element &&
            click.target.closest("button, header") === null
          )
            go(at + 1);
        }}
      >
        <header data-part="solve-window-head">
          <p data-part="solve-window-meta" aria-live="polite">
            {words.reading.part(at + 1, parts.length)}
          </p>
          <button
            type="button"
            data-action="dialog-close"
            data-look="icon"
            aria-label={words.close}
            title={words.close}
            onClick={() => leave()}
          />
        </header>
        <ol ref={list} data-part="reading-parts" data-event={event}>
          {parts.map((part, index) => (
            <li key={part.first}>
              <button
                type="button"
                data-action="reading-part"
                data-at={
                  index < at ? "read" : index === at ? "current" : undefined
                }
                aria-current={index === at ? "step" : undefined}
                aria-label={`${words.reading.part(index + 1, parts.length)}: ${part.rows
                  .flat()
                  .join(" ")}`}
                onClick={(click) => {
                  if (swiped(click)) return;
                  // The part being read steps on; another part is taken up where it is.
                  go(index === at ? at + 1 : index);
                }}
              >
                {part.rows.map((row, rowIndex) => (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: a part's rows are fixed.
                    key={rowIndex}
                    data-part="reading-row"
                    aria-hidden="true"
                  >
                    {row.map((move, n) => (
                      <span
                        // biome-ignore lint/suspicious/noArrayIndexKey: the moves of a fixed row.
                        key={n}
                        data-move={moveKind(move, event)}
                      >
                        {move}
                      </span>
                    ))}
                  </span>
                ))}
              </button>
            </li>
          ))}
        </ol>
      </div>
    </dialog>
  );
}
