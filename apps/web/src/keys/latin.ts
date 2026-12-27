import type { KeyboardEvent as ReactKeyboardEvent } from "react";

/**
 * The Latin letter a key types. On a layout of another alphabet it is the one printed at
 * the key's place, in the case typed, so a case's name or a move needs no change of layout.
 */
export function latinLetter(
  key: Pick<KeyboardEvent, "key" | "code">,
): string | null {
  if (/^[a-z]$/i.test(key.key)) return key.key;
  if (!/^\p{L}$/u.test(key.key)) return null;
  const at = /^Key([A-Z])$/.exec(key.code)?.[1];
  if (!at) return null;
  return key.key === key.key.toLowerCase() ? at.toLowerCase() : at;
}

/**
 * A digit answered with the row over the letters, also where it types signs until Shift is
 * held (a French layout).
 */
export function digitOf(
  key: Pick<KeyboardEvent, "key" | "code" | "shiftKey">,
): string | null {
  if (/^\d$/.test(key.key)) return key.key;
  return key.shiftKey ? null : (/^Digit(\d)$/.exec(key.code)?.[1] ?? null);
}

/** What a key types in a field of moves: a Latin letter, or the mark of an inverse turn. */
export function moveKey(
  key: Pick<KeyboardEvent, "key" | "code">,
): string | null {
  // On a Russian layout a letter stands where the apostrophe is.
  if (key.code === "Quote" && /^\p{L}$/u.test(key.key)) return "'";
  return latinLetter(key);
}

/** In a field that takes moves alone, a letter of another alphabet types the Latin one. */
export function typeLatin(
  event: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
): void {
  if (event.defaultPrevented || event.nativeEvent.isComposing) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const letter = moveKey(event);
  if (letter === null || letter === event.key) return;
  event.preventDefault();
  // The browser's own typing: the caret, the selection and the field's undo stay right.
  document.execCommand("insertText", false, letter);
}
