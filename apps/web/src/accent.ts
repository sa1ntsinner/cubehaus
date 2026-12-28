import { fitAccentWords } from "./theme";

/**
 * The accent (DESIGN.md section 17c): the colour of the main action and of the value in
 * use, picked in Settings › Appearance. `ink` is no colour. The page carries it as
 * `data-accent` on its root (design/tokens.css); a mirror in localStorage lets the first
 * paint have it before the settings load (index.html).
 */
export const ACCENTS = [
  "green",
  "cyan",
  "blue",
  "violet",
  "coral",
  "ink",
] as const;
export type AccentChoice = (typeof ACCENTS)[number];

export function isAccentChoice(value: unknown): value is AccentChoice {
  return (ACCENTS as readonly unknown[]).includes(value);
}

const mirrorKey = "cubehaus.accent";

export function applyAccent(choice: AccentChoice, mirror = true): void {
  document.documentElement.dataset.accent = choice;
  fitAccentWords();
  if (!mirror) return;
  try {
    window.localStorage.setItem(mirrorKey, choice);
  } catch {
    // The page still has the accent when localStorage is restricted.
  }
}
