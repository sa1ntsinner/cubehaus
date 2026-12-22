import type { Style } from "./base";
export function handSet(id: "oll" | "pll", style: Style | "two") {
  return style === "oh-right"
    ? (`oh-${id}-right` as const)
    : style === "oh-left"
      ? (`oh-${id}` as const)
      : id;
}
