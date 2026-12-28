/** Text a person reads, in both languages of the app. */
export interface Text {
  en: string;
  ru: string;
}

/**
 * Where a scale value comes from.
 * - `maker`: the maker's own number, or its own stated viscosity put on our scale.
 * - `several`: independent sources, or a group of buyers, agree.
 * - `inferred`: our reading of a description in words. Show it as an estimate.
 */
export type Confidence = "maker" | "several" | "inferred";

/** A value from 0 to 5 in half steps. */
export interface Scale {
  value: number;
  confidence: Confidence;
}

export interface Source {
  url: string;
  title: string;
  /** The day it was looked at, YYYY-MM-DD. */
  seen: string;
  /** `page`: the page itself was read. `search`: read as a search engine's digest of the page. */
  read: "page" | "search";
}

export interface Brand {
  id: string;
  name: string;
  /** ISO 3166 code, only where a source states it. */
  country?: string;
  makes: readonly ("cubes" | "lubes")[];
  note: Text;
  sources: readonly Source[];
}

export type LubeBase =
  | "silicone"
  | "silicone-additive"
  | "water"
  | "water-silicone"
  | "hydroxyl"
  | "plant"
  | "two-part"
  | "grease"
  | "organic"
  | "unknown";

export type Place = "pieces" | "tracks" | "core" | "hardware";

export interface Lube {
  id: string;
  brand: string;
  name: string;
  line?: string;
  base: LubeBase;
  /** Where the maker or a guide puts it. Empty when nobody says. */
  places: readonly Place[];
  /** Kinematic viscosity as the seller states it, in centistokes. */
  viscosityCst?: number;
  scales: {
    viscosity?: Scale;
    speed?: Scale;
    control?: Scale;
    gumminess?: Scale;
    smoothness?: Scale;
    longevity?: Scale;
  };
  about: Text;
  amount?: Text;
  breakIn?: Text;
  /** Ids of lubes it is commonly used with. */
  mixedWith?: readonly string[];
  year?: number;
  sold: "yes" | "no" | "unknown";
  sources: readonly Source[];
}

export type Puzzle =
  | "222"
  | "333"
  | "444"
  | "555"
  | "666"
  | "777"
  | "pyram"
  | "minx"
  | "skewb"
  | "sq1"
  | "clock";

export type Variant =
  | "plain"
  | "magnetic"
  | "maglev"
  | "core-magnets"
  | "uv"
  | "smart";

export interface Adjustment {
  /** Steps of the screw: how far the centres can travel. */
  travel?: number;
  /** Steps of the spring or of the repelling magnets. */
  force?: number;
  /** Steps of the magnets between pieces. */
  magnets?: number;
  /** Steps of the magnets that pull on the core. */
  core?: number;
}

export interface Cube {
  id: string;
  brand: string;
  model: string;
  puzzle: Puzzle;
  variants: readonly Variant[];
  year?: number;
  /** `release`: a stated release. `listed`: the first shop listing found. */
  yearBasis?: "release" | "listed";
  /** Edge length. For non-cubic puzzles see `SOURCES.md`. */
  sizeMm?: number;
  /** Weight without the box. The lightest version when versions differ. */
  weightG?: number;
  /** The heaviest version, or the highest figure when shops disagree. */
  weightMaxG?: number;
  magnets?: number;
  adjust?: Adjustment;
  feel?: {
    speed?: Scale;
    stability?: Scale;
    cornerCutting?: Scale;
    flexibility?: Scale;
    noise?: Scale;
    smoothness?: Scale;
  };
  price: "budget" | "middle" | "flagship";
  made: "yes" | "no" | "unknown";
  /** Id of the cube it replaced. */
  replaced?: string;
  about: Text;
  sources: readonly Source[];
}

/** A setting under the name it was published with; makers name the same thing differently. */
export interface Setting {
  name:
    | "tension"
    | "compression"
    | "centre-travel"
    | "maglev"
    | "elasticity"
    | "magnets"
    | "corner-rods"
    | "edge-rods"
    | "light-blue-nut"
    | "clear-nut";
  value:
    | number
    | "loose"
    | "slightly-loose"
    | "moderate"
    | "tightest"
    | "light"
    | "medium"
    | "strong"
    | "default"
    | "white"
    | "green"
    | "blue"
    | "fitted"
    | "none";
}

export interface SetupLube {
  lube: string;
  place: Place;
  /** Only when published. */
  amount?: Text;
}

export interface Setup {
  id: string;
  cube: string;
  /** Absent for the maker's own factory setting. */
  person?: string;
  /**
   * `own-words`: said by the person on record. `sponsor`: published by a shop or
   * maker that works with the person. `maker`: the factory setting.
   */
  basis: "own-words" | "sponsor" | "maker";
  variant?: Text;
  /** Day, month or year of publication or first listing; null when the page shows none. */
  published: string | null;
  settings: readonly Setting[];
  lubes: readonly SetupLube[];
  /**
   * The day every value was compared with the opened source page, YYYY-MM-DD.
   * A set-up of a named person may not ship without it.
   */
  verified?: string;
  /** True when the source says there is more to the set-up than it discloses. */
  partial: boolean;
  about: Text;
  /** Our advice, worked out from the settings. Not the person's opinion. */
  suits: Text;
  sources: readonly Source[];
}

export interface LubeStep {
  /** Any one of these. */
  lubes: readonly string[];
  place: Place;
  amount?: Text;
  note?: Text;
}

export interface LubeSystem {
  id: string;
  name: Text;
  /** Who published the recipe: a brand id. */
  by: string;
  steps: readonly LubeStep[];
  gives: Text;
  suits: Text;
  /** Puzzles it fits; empty means any. */
  puzzles: readonly Puzzle[];
  /** Particular cubes it was published for. */
  cubes?: readonly string[];
  sources: readonly Source[];
}
