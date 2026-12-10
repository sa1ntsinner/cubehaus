import { SOLVE_MARKS, type SolveMark, toggleMark } from "@cubehaus/core";
import { type Keymap, keysFor } from "../keys/keymap";
import { isMacPlatform, keyLabel } from "../keys/label";
import type { Text } from "../text";
import { Choice } from "./Choice";
import { SegmentedRow } from "./Segmented";
import "../design/marks.css";

/** A mark's name with its key, for a plate's tip: `F2L · 3`. */
export function markTip(
  words: Text,
  keymap: Keymap,
  language: "en" | "ru",
  mark: SolveMark | "case",
): string {
  const name = mark === "case" ? words.mark.which : words.mark.names[mark];
  const [binding] = keysFor(
    keymap,
    mark === "case" ? "solve.f2lCase" : `solve.mark.${mark}`,
  );
  return binding
    ? `${name} · ${keyLabel(binding, isMacPlatform(), language)}`
    : name;
}

/**
 * What cost a solve its time (DESIGN.md section 7, *The mark*): one segmented row of five
 * plates, the mark in use the bright one. A press sets that mark, the same one again takes
 * it off. It stands in the solve's window; on a touch phone the timer has `MarkChoice`.
 */
export function MarkRow({
  mark,
  words,
  keymap,
  language,
  part,
  onMark,
}: {
  mark: SolveMark | null | undefined;
  words: Text;
  keymap: Keymap;
  language: "en" | "ru";
  /** The row's own hook: `time-marks` under the time, `solve-marks` in the window. */
  part: string;
  onMark: (mark: SolveMark | null) => void;
}) {
  return (
    <div data-part={`${part}-place`} data-no-timer>
      <SegmentedRow part={part} label={words.mark.label} size="compact">
        {SOLVE_MARKS.map((each) => (
          <button
            key={each}
            type="button"
            data-part="plate-option"
            data-action={`mark-${each}`}
            data-label={words.mark.names[each]}
            data-on={mark === each ? "" : undefined}
            aria-pressed={mark === each}
            title={markTip(words, keymap, language, each)}
            onClick={() => onMark(toggleMark(mark, each))}
          >
            {words.mark.names[each]}
          </button>
        ))}
      </SegmentedRow>
    </div>
  );
}

/**
 * The mark on a touch phone (DESIGN.md section 7, *The mark*): one compact plate in the
 * status row, at the screen's foot with the session and the pictures, never in the middle,
 * which is the timer's. It reads `Mark` until one is set, then that mark's word; it opens
 * the five as the app's own list, with `No mark` to take it off and, for F2L, `Which
 * case?`. A press on the plate or in its list is never the timer's.
 */
export function MarkChoice({
  mark,
  words,
  onMark,
  onCase,
  onDone,
}: {
  mark: SolveMark | null | undefined;
  words: Text;
  onMark: (mark: SolveMark | null) => void;
  onCase?: (() => void) | undefined;
  /** After a choice: the keyboard back to the timer. */
  onDone: () => void;
}) {
  return (
    <div data-part="mark-place" data-no-timer>
      <Choice
        data-action="mark"
        data-look="plate"
        data-size="compact"
        data-mark={mark ?? undefined}
        aria-label={words.mark.label}
        value={mark ?? ""}
        onChange={(value) => {
          if (value === "case") {
            onCase?.();
            return;
          }
          onMark(value === "" ? null : (value as SolveMark));
          onDone();
        }}
      >
        <option value="" label={words.mark.plate}>
          {words.mark.none}
        </option>
        {SOLVE_MARKS.map((each) => (
          <option key={each} value={each}>
            {words.mark.names[each]}
          </option>
        ))}
        {mark === "f2l" && onCase && (
          <option value="case">{words.mark.which}</option>
        )}
      </Choice>
    </div>
  );
}
