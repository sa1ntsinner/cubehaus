/** The three questions, each a page of the one screen. */
export const PAGES = ["buy", "setup", "pros"] as const;
export type Page = (typeof PAGES)[number];

/** What the app itself says of the guide; the rest of its words come with the screen. */
export const gearTitles = {
  en: { title: "Cubes and lube", mine: "My cube" },
  ru: { title: "Кубы и смазка", mine: "Мой куб" },
} as const;

/** The gear guide: one screen of three pages, and the person's own cube over it. */
export const GEAR = "#/gear";
export const MINE = `${GEAR}/mine`;
export const pageRoute = (page: Page, person?: string): string =>
  [GEAR, page, person].filter(Boolean).join("/");

export const isGear = (route: string): boolean =>
  route === GEAR || route.startsWith(`${GEAR}/`);

/** `page` is null for the bare address: what the person has decides. */
export function gearRoute(route: string): {
  mine: boolean;
  page: Page | null;
  person: string | null;
} {
  const [, , page, person] = route.split("/");
  return {
    mine: page === "mine",
    page: PAGES.find((each) => each === page) ?? null,
    person: person || null,
  };
}
