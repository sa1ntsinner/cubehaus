import type { MenuId } from "../menu-visibility";
import { moreChoices } from "./cube-sets";
import { parseTrainersRoute, tabOf } from "./route";

const key = "cubehaus.practice.last";
export function resumeRoute(hash: string | null, hidden: readonly MenuId[]) {
  const match = hash?.match(
    /^#\/trainers\/([a-z0-9-]+)\/practice(?:\/([a-z-]+))?(?:\/([a-z-]+))?$/,
  );
  if (!hash || !match || hash.length > 120) return null;
  const [, item, part, group] = match;
  const { id, way, set, group: named } = parseTrainersRoute(hash);
  if (id === "cross" && item !== "cross") return null;
  if ((hidden as readonly string[]).includes(tabOf(id))) return null;
  if (id === "more" && (!set || !moreChoices(hidden).includes(set)))
    return null;
  if (id === "f2l" && set?.startsWith("ls-") && hidden.includes("ls"))
    return null;
  if (part && part !== way && part !== named) return null;
  if (group && group !== named) return null;
  if (id === "cross" && part && part !== "pair" && part !== "cross")
    return null;
  return hash;
}
export function lastPractice(hidden: readonly MenuId[]) {
  try {
    return resumeRoute(localStorage.getItem(key), hidden);
  } catch {
    return null;
  }
}
export function rememberPractice(hash: string, hidden: readonly MenuId[]) {
  if (!resumeRoute(hash, hidden)) return;
  try {
    localStorage.setItem(key, hash);
  } catch {
    /* The practice menu still works without a shortcut. */
  }
}
