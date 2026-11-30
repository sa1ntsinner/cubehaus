// Apple's Sign in with Apple logo artwork is licensed to the owner, not to the project, so
// the public tree goes without it (marks/SOURCES.md). The app finds the files if they are
// there; without them Apple's button and row carry their words alone.

export type AppleArtwork = {
  /** The left-aligned logo for a button with words: black on its own white ground. */
  button: string;
  /** The logo-only file for the list, black on white and white on black. */
  light: string;
  dark: string;
};

const files = import.meta.glob<string>("./marks/apple-*.svg", {
  eager: true,
  import: "default",
});

/** All three files, or nothing: a half set would show a mark in one place and not another. */
export function appleArtwork(
  found: Record<string, string>,
): AppleArtwork | undefined {
  const button = found["./marks/apple-left-black-medium.svg"];
  const light = found["./marks/apple-logo-black.svg"];
  const dark = found["./marks/apple-logo-white.svg"];
  return button && light && dark ? { button, light, dark } : undefined;
}

export const apple = appleArtwork(files);
