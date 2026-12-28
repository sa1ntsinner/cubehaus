/** Compete's sections, in their order (DESIGN.md section 17h), and the address of each. */
export const COMPETE_SECTIONS = ["round", "room", "results", "people"] as const;
export type CompeteSection = (typeof COMPETE_SECTIONS)[number];

export const sectionRoute: Record<CompeteSection, string> = {
  round: "#/competition",
  room: "#/rooms",
  results: "#/competition/results",
  people: "#/people",
};

/** Whether an address is one of Compete's sections: one screen, whichever is open. */
export const isCompete = (route: string): boolean =>
  Object.values(sectionRoute).includes(route);
