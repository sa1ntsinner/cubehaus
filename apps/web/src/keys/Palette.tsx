import { useEffect, useMemo, useRef, useState } from "react";
import { keepFocusInside } from "../input/tab-loop";
import type { Action } from "./engine";
import { actionKey, type Keymap } from "./keymap";
import { isMacPlatform, keyLabel } from "./label";
import "../design/sheet.css";
import "../design/palette.css";

// Find an action by its title in the current language and run it with Enter.
export function matchActions(
  actions: readonly Action[],
  query: string,
  language: "en" | "ru",
): Action[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return actions.filter((action) => {
    const title = action.title[language].toLowerCase();
    const titleWords = title.split(/[^\p{L}\p{N}+]+/u).filter(Boolean);
    return words.every(
      (word) =>
        title.includes(word) ||
        titleWords.some((titleWord) => sameStem(word, titleWord)),
    );
  });
}

/**
 * Another ending or a slip at the end of a word still finds it: `отмена` finds
 * `Отменить`, `undp` finds `Undo`. The two share all but the query's last two letters,
 * and at least three.
 */
function sameStem(word: string, titleWord: string): boolean {
  const need = Math.max(3, word.length - 2);
  if (word.length < 4 || titleWord.length < need) return false;
  return word.slice(0, need) === titleWord.slice(0, need);
}

export function Palette({
  actions,
  language,
  keymap,
  title,
  placeholder,
  closeLabel,
  emptyLabel,
  onClose,
}: {
  actions: readonly Action[];
  language: "en" | "ru";
  keymap: Keymap;
  title: string;
  placeholder: string;
  closeLabel: string;
  emptyLabel: string;
  onClose(): void;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  // The query takes the focus as the palette opens, without scrolling it: on a touch
  // screen the sheet is still rising from the foot (design/motion.css).
  const queryField = useRef<HTMLInputElement>(null);
  useEffect(() => queryField.current?.focus({ preventScroll: true }), []);
  const found = useMemo(
    () => matchActions(actions, query, language),
    [actions, query, language],
  );
  const mac = isMacPlatform();
  const run = (action: Action | undefined) => {
    if (!action) return;
    onClose();
    void action.run();
  };
  return (
    <dialog
      data-part="palette"
      tabIndex={-1}
      data-no-timer
      open
      aria-label={title}
      onBlur={keepFocusInside}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.nativeEvent.isComposing) return;
        if (actionKey(keymap, "palette.run", event)) {
          if (
            event.code === "Enter" &&
            (event.target as Element).closest("button")
          )
            return;
          event.preventDefault();
          run(found[selected]);
        } else if (actionKey(keymap, "palette.next", event)) {
          event.preventDefault();
          setSelected((i) => Math.max(0, Math.min(i + 1, found.length - 1)));
        } else if (actionKey(keymap, "palette.previous", event)) {
          event.preventDefault();
          setSelected((i) => Math.max(i - 1, 0));
        } else if (actionKey(keymap, "palette.close", event)) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <button
        type="button"
        data-action="dialog-close"
        data-look="back"
        onClick={onClose}
      >
        {closeLabel}
      </button>
      <label data-part="palette-find" data-look="field">
        <span aria-hidden="true">›</span>
        <input
          type="search"
          data-part="palette-query"
          aria-label={placeholder}
          placeholder={placeholder}
          ref={queryField}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(0);
          }}
        />
      </label>
      {/* The arrows move a highlight the field's reader cannot see: the command Enter
          would run is said as it changes. */}
      <p data-heard role="status">
        {found[selected]?.title[language] ??
          (query.trim() ? emptyLabel : undefined)}
      </p>
      {found.length === 0 && query.trim() && (
        <p data-part="palette-empty">{emptyLabel}</p>
      )}
      <ul data-part="palette-results">
        {found.map((action, index) => (
          <li
            key={action.id}
            data-action-id={action.id}
            data-selected={index === selected || undefined}
          >
            <button type="button" onClick={() => run(action)}>
              {action.title[language]}
            </button>
            {action.keys[0] && (
              <kbd data-key={action.keys[0]}>
                {keyLabel(action.keys[0], mac, language)}
              </kbd>
            )}
          </li>
        ))}
      </ul>
    </dialog>
  );
}
