export const SUPPORT_COFFEE_URL = "https://buymeacoffee.com/sa1ntsinner";

const REPOSITORY = "https://github.com/sa1ntsinner/cubehaus";

/**
 * The links under Settings › Data › Support, as [label, address]. The iPhone and iPad app
 * keeps only the way to report a problem: App Review refuses a link that leads to paying
 * outside the App Store, and a donation is one (2026-11-27, owner). The website and the
 * desktop app keep all three.
 */
export function supportLinks(
  words: { supportProblem: string; supportStar: string; supportCoffee: string },
  phoneApp: boolean,
): [label: string, url: string][] {
  const report: [string, string] = [
    words.supportProblem,
    `${REPOSITORY}/issues/new`,
  ];
  if (phoneApp) return [report];
  return [
    report,
    [words.supportStar, REPOSITORY],
    [words.supportCoffee, SUPPORT_COFFEE_URL],
  ];
}
