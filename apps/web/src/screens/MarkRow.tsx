import type { SolveMark } from "@cubehaus/core";
import { type Keymap, keysFor } from "../keys/keymap";
import { isMacPlatform, keyLabel } from "../keys/label";
import type { Text } from "../text";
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
