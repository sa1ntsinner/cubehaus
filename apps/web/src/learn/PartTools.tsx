import { type ReactNode, useLayoutEffect, useState } from "react";
import { asksForKeys } from "../keys/KeyLines";
import { goBack } from "../navigation";
import type { Text } from "../text";
import { Glyph } from "./Glyph";
import { KeysSheet } from "./KeysSheet";
import { EVERYTHING, findRoute } from "./routes";
import type { LearnWords } from "./words";

/** With a mouse, the picture that opens the list of keys: `?` is no secret. */
export function KeysButton({ t, onOpen }: { t: LearnWords; onOpen(): void }) {
  return (
    <button
      type="button"
      data-look="icon"
      data-action="keys-open"
      aria-label={t.keysOpen}
      title={t.keysOpen}
      onClick={onOpen}
    >
      <Glyph name="keys" />
    </button>
  );
}

/** At the far end of a head: a guide if there is one, the keys, and what finds everything. */
export function PartTools({
  t,
  set,
  onKeys,
  children,
}: {
  t: LearnWords;
  /** The set the page is of: what is looked for here is looked for in it first. */
  set?: string;
  onKeys(): void;
  children?: ReactNode;
}) {
  return (
    <span data-part="run-tools">
      {children}
      <KeysButton t={t} onOpen={onKeys} />
      <a
        href={set ? findRoute(set) : EVERYTHING}
        data-look="icon"
        data-action="practice-find"
        aria-label={t.find}
        title={t.find}
      >
        <Glyph name="find" />
      </a>
    </span>
  );
}

/**
 * The keys of a part's page: `Enter` its filled button, `/` find, `?` the list of keys,
 * `Esc` back. An open case has Enter for itself.
 */
export function usePartKeys(words: Text, t: LearnWords) {
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;
      if (asksForKeys(event)) {
        event.preventDefault();
        setOpen((was) => !was);
        return;
      }
      if (document.querySelector("dialog[open]")) return;
      const on = event.target instanceof Element ? event.target : null;
      if (on?.closest("input, textarea, select")) return;
      const press = (action: string) => {
        const door = document.querySelector<HTMLElement>(
          `main[data-part="train"] [data-action="${action}"]`,
        );
        if (!door) return;
        event.preventDefault();
        door.click();
      };
      if (event.key === "Escape") goBack();
      else if (event.key === "/" || event.code === "Slash")
        press("practice-find");
      else if (
        event.key === "Enter" &&
        !on?.closest("a, button, [role=radio], [data-part=mark-many]") &&
        !document.querySelector('[data-part="train-case"]')
      )
        press("part-go");
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return {
    open,
    show: () => setOpen(true),
    sheet: open ? (
      <KeysSheet
        words={words}
        t={t}
        place={
          document.querySelector('[data-part="train-case"]')
            ? "case"
            : document.querySelector('[data-part="steps"]')
              ? "cross"
              : "list"
        }
        onClose={() => setOpen(false)}
      />
    ) : null,
  };
}
