/**
 * What a screen keeps with its own entry of the history (navigation.ts), so that Back
 * finds the screen as it was left and the same screen opened anew starts clean.
 */
const entry = (): Record<string, unknown> => {
  const state = history.state as unknown;
  return state && typeof state === "object"
    ? (state as Record<string, unknown>)
    : {};
};

/** A word kept on the entry itself; a reload keeps it too. */
export const wordHere = (key: string): string | null => {
  const word = entry()[key];
  return typeof word === "string" ? word : null;
};
export function keepWordHere(key: string, word: string): void {
  if (wordHere(key) === word) return;
  try {
    history.replaceState({ ...entry(), [key]: word }, "");
  } catch {
    // Too many changes at once (Safari counts them): then Back finds it empty.
  }
}

/** Things too large for the entry stand here by its mark, for as long as the page lives. */
const MARK = "cubehausLeft";
const KEPT = 6;
const things = new Map<string, unknown>();
let last = 0;
export const leftHere = <T>(): T | null =>
  (things.get(wordHere(MARK) ?? "") as T | undefined) ?? null;
/** Marks the entry in view; what is put under the mark is found on coming back to it. */
export function markHere(): (thing: unknown) => void {
  const mark = wordHere(MARK) ?? `${Date.now()}/${++last}`;
  keepWordHere(MARK, mark);
  return (thing) => {
    things.delete(mark);
    things.set(mark, thing);
    const [oldest] = things.keys();
    if (things.size > KEPT && oldest !== undefined) things.delete(oldest);
  };
}
