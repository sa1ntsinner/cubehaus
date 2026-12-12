import { SOLVE_MARKS, type SolveMark, toggleMark } from "@cubehaus/core";
import { type Keymap, keysFor } from "../keys/keymap";
import { isMacPlatform, keyLabel } from "../keys/label";
import type { Text } from "../text";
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
 * What cost a solve its time (DESIGN.md section 7, *The mark*): one labelled row in the
 * solve's window, its five plates a segmented row, the mark in use the bright one. A press
 * sets that mark, the same one again takes it off. For F2L, `Which case?` stands beside
 * it. The mark has this one place on every platform; the keys set it on the timer too.
 */
export function MarkRow({
  mark,
  words,
  keymap,
  language,
  part,
  onMark,
  onCase,
}: {
  mark: SolveMark | null | undefined;
  words: Text;
  keymap: Keymap;
  language: "en" | "ru";
  /** The row's own hook: `solve-marks` in the window. */
  part: string;
  onMark: (mark: SolveMark | null) => void;
  /** Opens the F2L cases; left out where they cannot open. */
  onCase?: (() => void) | undefined;
}) {
  return (
    <div data-part={`${part}-place`} data-no-timer>
      <span data-part={`${part}-label`} aria-hidden="true">
        {words.mark.label}
      </span>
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
            // A finger held on a plate as long as a hold to start still presses it: the
            // long press's menu would swallow the release and its click.
            onContextMenu={(menu) => menu.preventDefault()}
          >
            {words.mark.names[each]}
          </button>
        ))}
      </SegmentedRow>
      {mark === "f2l" && onCase && (
        <button
          type="button"
          data-action="mark-case"
          data-look="word"
          aria-haspopup="dialog"
          title={markTip(words, keymap, language, "case")}
          onClick={onCase}
        >
          {words.mark.which}
        </button>
      )}
    </div>
  );
}
