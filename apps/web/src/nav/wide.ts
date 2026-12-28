import { useSyncExternalStore } from "react";

/** A tablet or a computer: the places stand in a rail at the left (nav.css asks the same). */
const RAIL = "(min-width: 700px) and (min-height: 501px)";
const watch = (change: () => void) => {
  const media = matchMedia(RAIL);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
};
export const useRail = (): boolean =>
  useSyncExternalStore(
    watch,
    () => matchMedia(RAIL).matches,
    () => false,
  );
