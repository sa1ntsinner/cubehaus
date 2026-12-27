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
/**
 * An exercise under one address, so it is listed once: the cross's short address is the
 * cross alone, and a set of ways without its way is on its way to one (Trainers.tsx).
 */
const whole = (hash: string): string | null =>
  hash === "#/trainers/cross/practice"
    ? `${hash}/cross`
    : /^#\/trainers\/(pll|oll|f2l)\/practice$/.test(hash)
      ? null
      : hash;
/** The exercises used last, the newest first, each once. */
const RECENT = "cubehaus.practice.recent";
const KEPT = 8;
function stored(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(RECENT) ?? "[]");
    const all = Array.isArray(list) ? list : [];
    // An older build kept one, on the plate `Continue`.
    const last = localStorage.getItem(key);
    return [
      ...new Set(
        [...all, last].flatMap((each) =>
          typeof each === "string" ? (whole(each) ?? []) : [],
        ),
      ),
    ];
  } catch {
    return [];
  }
}
export const recentPractice = (hidden: readonly MenuId[]) =>
  stored().filter((hash) => resumeRoute(hash, hidden) !== null);
export function rememberPractice(route: string, hidden: readonly MenuId[]) {
  const hash = whole(route);
  if (!hash || !resumeRoute(hash, hidden)) return;
  try {
    localStorage.setItem(
      RECENT,
      JSON.stringify(
        [hash, ...stored().filter((each) => each !== hash)].slice(0, KEPT),
      ),
    );
    localStorage.removeItem(key);
  } catch {
    /* The exercises are still listed without it. */
  }
}
