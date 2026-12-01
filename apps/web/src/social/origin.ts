/**
 * Where the profile was opened from, so its way back names that place and returns to it:
 * Progress, Settings › Account, or the timer when it was opened by its address.
 */
export type ProfileOrigin = "#/progress" | "#/settings/account" | "#/";

let origin: ProfileOrigin = "#/";
let current = typeof location === "undefined" ? "" : location.hash;

/** The origin after the address went from `from` to `to`. */
export function originAfter(
  was: ProfileOrigin,
  from: string,
  to: string,
): ProfileOrigin {
  if (to !== "#/profile") return was;
  if (from === "#/progress" || from === "#/settings/account") return from;
  // From its own screens (edit, People) the profile keeps where it first came from.
  if (
    from.startsWith("#/profile") ||
    from === "#/people" ||
    from.startsWith("#/u/")
  )
    return was;
  return "#/";
}

if (typeof window !== "undefined")
  window.addEventListener("hashchange", () => {
    origin = originAfter(origin, current, location.hash);
    current = location.hash;
  });

export const profileOrigin = () => origin;
