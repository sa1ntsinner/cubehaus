import { useEffect, useRef } from "react";
import { keepFocusInside } from "../input/tab-loop";
import { isTouchPhone } from "../input/touch-screen";
import { gestureList, type Text } from "../text";
import "../design/welcome.css";

/**
 * The controls as small moving pictures (DESIGN.md section 18d), from Settings › Timer as
 * `Controls`; with Practice on the timer, its two as well. Each picture is a
 * phone or the time with a finger dot that does the gesture; one or two words name what
 * it does, the gesture's full wording is read to a screen reader.
 */
export function Welcome({
  words,
  practice,
  closeLabel,
  onClose,
}: {
  words: Text;
  /** Practice is on the timer: its icon is held, and an open case is swiped. */
  practice: boolean;
  closeLabel: string;
  onClose(): void;
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    sheet.current?.focus({ preventScroll: true });
  }, []);
  const phone = isTouchPhone();
  const how = gestureList(words, true).map(([gesture]) => gesture);
  // The list's rows: hold, touch, ←, →, ↓, ↑ (the phone's), scramble, its moves, …, the
  // session name.
  const said = [
    how[0],
    how[1],
    how[2],
    how[3],
    how[4],
    how[5],
    how[6],
    how[11],
    ...words.gestures.algorithms.slice(0, 2).map(([gesture]) => gesture),
  ];
  const name = words.gestures.welcome.words;
  return (
    <dialog
      ref={sheet}
      data-part="welcome"
      data-no-timer
      open
      aria-label={words.gestures.welcome.title}
      tabIndex={-1}
      onBlur={keepFocusInside}
      // The pictures show; they are not controls. A tap anywhere is "got it", so the
      // screen never waits on its one small button.
      onClick={(event) => {
        if (
          event.target instanceof Element &&
          event.target.closest('[data-action="welcome-close"]')
        )
          return;
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onClose();
      }}
    >
      <ul>
        {/* Up on the time is a phone's alone (DESIGN.md section 18a). */}
        {MINIATURES.map((kind, i) =>
          (kind === "up" && !phone) ||
          ((kind === "weak" || kind === "case") && !practice) ? null : (
            <li key={kind} data-mini={kind} style={{ "--i": i } as object}>
              <Glyph kind={kind} />
              <span aria-hidden="true">{name[i]}</span>
              <span data-part="welcome-how">
                {said[i]}: {name[i]}
              </span>
            </li>
          ),
        )}
      </ul>
      {/* On a phone its one action is the capsule (DESIGN.md section 17a); elsewhere a word. */}
      <button
        type="button"
        data-action="welcome-close"
        data-look={phone ? "capsule" : undefined}
        onClick={onClose}
      >
        {closeLabel}
      </button>
    </dialog>
  );
}

const MINIATURES = [
  "start",
  "stop",
  "left",
  "right",
  "down",
  "up",
  "scramble",
  "sessions",
  "weak",
  "case",
] as const;
type Kind = (typeof MINIATURES)[number];

const SWIPE: Partial<Record<Kind, [number, number]>> = {
  left: [-16, 0],
  right: [16, 0],
  down: [0, 16],
  up: [0, -16],
};

/** One 64-unit picture; its strokes keep 1.5 px at any size (welcome.css). */
function Glyph({ kind }: { kind: Kind }) {
  const swipe = SWIPE[kind];
  return (
    <svg aria-hidden="true" viewBox="0 0 64 64" fill="none">
      {(kind === "start" || kind === "stop") && (
        <>
          <rect data-g="line" x="19" y="5" width="26" height="46" rx="5" />
          {kind === "start" ? (
            <circle data-g="ring" cx="32" cy="30" r="8" pathLength="1" />
          ) : (
            <circle data-g="ripple" cx="32" cy="30" r="4" />
          )}
          <circle data-g="dot" cx="32" cy="30" r="4.5" />
        </>
      )}
      {swipe && (
        <g
          data-g="move"
          style={{ "--dx": `${swipe[0]}px`, "--dy": `${swipe[1]}px` } as object}
        >
          <text data-g="time" x="32" y="36.5">
            9.41
          </text>
          <circle data-g="dot" cx="32" cy="42" r="4.5" />
        </g>
      )}
      {kind === "scramble" && (
        <>
          <text data-g="moves" data-row="old" x="32" y="34.5">
            R U′ F2
          </text>
          <text data-g="moves" data-row="new" x="32" y="34.5">
            L2 D B′
          </text>
          <circle data-g="dot" data-row="old" cx="46" cy="40" r="4.5" />
        </>
      )}
      {kind === "weak" && (
        <>
          <g transform="translate(16.4 14.4) scale(1.3)">
            <path
              data-g="line"
              d="M5.25 7.25h2.5v9.5h-2.5zM16.25 7.25h2.5v9.5h-2.5zM7.75 12h8.5M3.25 10v4M20.75 10v4"
            />
          </g>
          <circle data-g="ring" cx="32" cy="30" r="20" pathLength="1" />
          <circle data-g="dot" cx="32" cy="30" r="4.5" />
        </>
      )}
      {kind === "case" && (
        <g data-g="move" style={{ "--dx": "-16px", "--dy": "0px" } as object}>
          {[0, 1, 2].flatMap((col) =>
            [0, 1, 2].map((row) => (
              <rect
                key={`${col},${row}`}
                data-g="line"
                x={18.5 + col * 9.5}
                y={14.5 + row * 9.5}
                width="8"
                height="8"
                rx="1.5"
              />
            )),
          )}
          <circle data-g="dot" cx="32" cy="46" r="4.5" />
        </g>
      )}
      {kind === "sessions" && (
        <>
          <text data-g="name" x="32" y="19">
            3×3
          </text>
          <g data-g="grid">
            {[0, 1, 2].flatMap((col) =>
              [0, 1].map((row) => (
                <rect
                  key={`${col},${row}`}
                  data-g="line"
                  x={15 + col * 12.5}
                  y={30 + row * 12.5}
                  width="9"
                  height="9"
                  rx="2"
                />
              )),
            )}
          </g>
          <circle data-g="dot" cx="32" cy="15" r="4.5" />
        </>
      )}
    </svg>
  );
}
