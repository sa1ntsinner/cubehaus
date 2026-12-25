import { useLayoutEffect, useState } from "react";
import { focusControl } from "../input/focus-intent";
import { isTyping } from "../input/target";
import type { Text } from "../text";
import type { Action } from "./engine";
import { Help } from "./Help";

/** One line of a screen's own keys: the physical keys, and what they do there. */
export type KeyLine = { id: string; keys: readonly string[]; title: string };

/**
 * The key of the list: the timer's own, Shift and the key of the slash in any layout, or
 * whatever key types a question mark.
 */
export const isHelpKey = (
  event: Pick<KeyboardEvent, "key" | "code" | "shiftKey">,
) => event.key === "?" || (event.shiftKey && event.code === "Slash");

/**
 * A screen's own press of it: not while a word is typed (on a Russian PC layout the key is a
 * comma), and once, not again for as long as it is held.
 */
export const asksForKeys = (event: KeyboardEvent) =>
  isHelpKey(event) &&
  !event.repeat &&
  !event.metaKey &&
  !event.ctrlKey &&
  !isTyping(event.target);

/** Esc and `?` close the list first, before the screen under it hears them. */
export function useListKeys(onClose: () => void) {
  useLayoutEffect(() => {
    function key(event: KeyboardEvent) {
      const help = isHelpKey(event);
      if (event.key !== "Escape" && !help) return;
      // In its search `?` is a letter, and Escape empties the field before it closes.
      const field = event.target instanceof HTMLInputElement && event.target;
      if (field && help) {
        // Typed, and not heard by the screen under the list.
        event.stopImmediatePropagation();
        return;
      }
      if (field && field.value) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) onClose();
    }
    window.addEventListener("keydown", key, { capture: true });
    return () => window.removeEventListener("keydown", key, { capture: true });
  }, [onClose]);
}

/** A screen's own keys in the list the timer has. */
export function KeyLines({
  lines,
  words,
  closeLabel,
  onClose,
}: {
  lines: readonly KeyLine[];
  words: Text;
  closeLabel: string;
  onClose(): void;
}) {
  // The list closed, the focus is again where the hand had it.
  useLayoutEffect(() => {
    const from = document.activeElement;
    return () =>
      queueMicrotask(() => {
        const lost = document.activeElement === document.body;
        if (lost && from instanceof HTMLElement && from !== document.body)
          focusControl(from);
      });
  }, []);
  useListKeys(onClose);
  return (
    <Help
      bindings={lines.map(({ id, title, keys }) => ({
        action: {
          id,
          title: { en: title, ru: title },
          keys,
          when: [],
          run() {},
        } satisfies Action,
        keys,
      }))}
      language={words.language === "ru" ? "ru" : "en"}
      title={words.keysTitle}
      closeLabel={closeLabel}
      onClose={onClose}
    />
  );
}

/** While one of these stands, `?` is a key like any other: it stops, or it is the hold's. */
const BUSY =
  'main[data-inspecting], main[data-phase="ready"], :is(main, main *):is([data-phase="running"], [data-phase="holding"], [data-phase="inspecting"], [data-phase="inspect"], [data-phase="execute"]), [data-trainer="xcross"][data-phase="plan"], [data-looking]';

/** `?` lists a screen's keys, as on the timer (DESIGN.md section 18). */
export function ScreenKeys(props: {
  lines: readonly KeyLine[];
  words: Text;
  closeLabel: string;
}) {
  const [open, setOpen] = useState(false);
  // With the screen's own commit, so a key the moment it shows is not lost.
  useLayoutEffect(() => {
    function key(event: KeyboardEvent) {
      if (!asksForKeys(event) || event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || isTyping(event.target)) return;
      if (document.querySelector(`${BUSY}, dialog[open]`)) return;
      event.preventDefault();
      setOpen(true);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  // What is under the list hears none of its keys.
  return (
    open && (
      // biome-ignore lint/a11y/noStaticElementInteractions: it only keeps the list's keys in.
      <div
        style={{ display: "contents" }}
        onKeyDown={(event) => event.stopPropagation()}
        onKeyUp={(event) => event.stopPropagation()}
      >
        <KeyLines {...props} onClose={() => setOpen(false)} />
      </div>
    )
  );
}
