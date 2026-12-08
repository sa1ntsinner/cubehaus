/** A window wide and tall enough for the sections as a sidebar beside the rows, and for
    the account's groups in two columns (DESIGN 17d, 17e). */
export const wideQuery = "(min-width: 960px) and (min-height: 501px)";
export const isWide = () => matchMedia(wideQuery).matches;
export function watchWide(change: () => void) {
  const media = matchMedia(wideQuery);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}
