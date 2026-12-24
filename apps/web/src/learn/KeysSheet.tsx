import { useLayoutEffect, useState } from "react";
import type { Action } from "../keys/engine";
import { Help } from "../keys/Help";
import type { Text } from "../text";
import { WORST_ROUTE } from "./routes";
import type { LearnWords } from "./words";

/** The screen whose keys are listed: `case` is a part's page with a case open. */
export type KeyPlace = "home" | "list" | "case" | "cross" | "run";
/** Where each line of `words.ts` is true, in its order. */
export const KEY_PLACES: readonly (readonly KeyPlace[])[] = [
  ["home"],
  ["home"],
  ["home"],
  ["home"],
  ["home"],
  ["home", "list", "case", "cross", "run"],
  ["home", "list", "case", "cross"],
  ["case", "run"],
  ["case", "run"],
  ["case", "run"],
  ["case", "run"],
  ["case", "run"],
  ["case", "run"],
  ["case", "run"],
  ["run"],
  ["case", "run"],
  ["case"],
  ["case"],
  ["case"],
  ["list"],
  ["home", "list", "case", "cross", "run"],
];
/** A key that does nothing yet is not promised: its lines by what they press. */
const NEEDS: Partial<Record<KeyPlace, Record<number, string>>> = {
  home: {
    1: '[data-key="KeyQ"]',
    2: `[data-part="part-foot"] > [href="${WORST_ROUTE}"]`,
    3: '[data-key="KeyA"]',
    4: '[data-key="KeyZ"]',
  },
  case: { 15: '[data-action="answer-undo"]' },
};
const CODES: Record<string, string> = {
  "/": "Slash",
  ",": "Comma",
  ".": "Period",
  "←": "ArrowLeft",
  "→": "ArrowRight",
  "↑": "ArrowUp",
  "↓": "ArrowDown",
  Esc: "Escape",
};
/** The physical key a letter of the list is, which the drawn keyboard lights. */
const codeOf = (key: string): string =>
  CODES[key] ??
  (/^[A-Z]$/.test(key) ? `Key${key}` : /^\d$/.test(key) ? `Digit${key}` : key);

/** The keys of the screen it is opened on, as the timer's own sheet lists its keys. */
export function KeysSheet({
  words,
  t,
  place,
  onClose,
}: {
  words: Text;
  t: LearnWords;
  place: KeyPlace;
  onClose(): void;
}) {
  const [here] = useState(() =>
    t.keys.flatMap(([keys, title], i) => {
      const needs = NEEDS[place]?.[i];
      return KEY_PLACES[i]?.includes(place) &&
        (!needs || document.querySelector(`main ${needs}`))
        ? [{ i, title, keys: keys.split(" ").map(codeOf) }]
        : [];
    }),
  );
  useLayoutEffect(() => {
    // Esc and ? close the list first, before the screen hears them.
    function key(event: KeyboardEvent) {
      if (event.key !== "Escape" && event.key !== "?") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    }
    window.addEventListener("keydown", key, { capture: true });
    return () => window.removeEventListener("keydown", key, { capture: true });
  }, [onClose]);
  return (
    <Help
      bindings={here.map(({ i, title, keys }) => ({
        action: {
          id: `learn.${i}`,
          title: { en: title, ru: title },
          keys,
          when: [],
          run() {},
        } satisfies Action,
        keys,
      }))}
      language={words.language === "ru" ? "ru" : "en"}
      title={words.keysTitle}
      closeLabel={t.title}
      onClose={onClose}
    />
  );
}
