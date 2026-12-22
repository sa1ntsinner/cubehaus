import { useLayoutEffect } from "react";

/** What was typed while a sheet's code was still on its way. */
export type EarlyKeys = { text: string; entered: boolean };

/** A key typed before the sheet is there; false where it is not text for it. */
export function addEarlyKey(
  early: EarlyKeys,
  key: Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey">,
): boolean {
  if (key.ctrlKey || key.metaKey || early.entered) return false;
  if (key.key === "Enter") early.entered = early.text !== "";
  else if (key.key === "Backspace") early.text = early.text.slice(0, -1);
  else if (key.key.length === 1) early.text += key.key;
  else return false;
  return true;
}

/**
 * Stands in a sheet's place until its code is here (a Suspense fallback): a hand that types
 * on right after the key that opened it does not wait, and its letters are the sheet's.
 */
export function EarlyTyping({ into }: { into: EarlyKeys }) {
  useLayoutEffect(() => {
    into.text = "";
    into.entered = false;
    const typed = (key: KeyboardEvent) => {
      if (!addEarlyKey(into, key)) return;
      key.preventDefault();
      key.stopImmediatePropagation();
    };
    window.addEventListener("keydown", typed, true);
    return () => window.removeEventListener("keydown", typed, true);
  }, [into]);
  return null;
}
