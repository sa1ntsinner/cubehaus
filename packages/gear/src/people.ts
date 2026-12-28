import { CUBES_3X3 as CUBES } from "./data/cubes-3x3";
import { SETUPS } from "./data/setups";
import type { OwnCube } from "./own";
import type { Setup, Text } from "./types";

export interface Person {
  slug: string;
  name: string;
}

const slugOf = (name: string): string =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z]+/g, "-");

const named = SETUPS.filter(
  (setup): setup is Setup & { person: string } => setup.person !== undefined,
);

/** Everyone whose set-up is published; those with the person's own cube stand first. */
export function people(own: OwnCube): readonly Person[] {
  const mine = named.filter(({ cube }) => cube === own.cube);
  const names = new Set([...mine, ...named].map(({ person }) => person));
  return [...names].map((name) => ({ slug: slugOf(name), name }));
}

/** The short name of a cube: `GAN 16`, not `GAN 16 MagLev MAX`. */
const SHORT: Record<string, string> = {
  "gan-11-m-pro": "GAN 11",
  "gan-12": "GAN 12",
  "gan-16-max": "GAN 16 MAX",
};
const shortOf = (id: string): string =>
  SHORT[id] ??
  CUBES.find((cube) => cube.id === id)?.model.replace(/ Mag\w+/g, "") ??
  id;

function labelOf(setup: Setup): Text {
  const short = shortOf(setup.cube);
  if (setup.cube === "gan-16-max" && setup.variant?.en.includes("(ui)"))
    return { en: "GAN 16 ui", ru: "GAN 16 ui" };
  if (setup.variant?.en.startsWith("Spring"))
    return { en: `${short}, springs`, ru: `${short}, пружины` };
  return { en: short, ru: short };
}

const yearOf = ({ cube }: Setup): number =>
  CUBES.find(({ id }) => id === cube)?.year ?? 0;

/** Their set-ups: for the person's own cube first, then the newest cube first. */
export function setupsOf(
  slug: string,
  own: OwnCube,
): readonly { setup: Setup; label: Text }[] {
  const mine = (setup: Setup) => (setup.cube === own.cube ? 1 : 0);
  return named
    .filter(({ person }) => slugOf(person) === slug)
    .sort((a, b) => mine(b) - mine(a) || yearOf(b) - yearOf(a))
    .map((setup) => ({ setup, label: labelOf(setup) }));
}

/** Set-ups whose page gives no day but names the solve they are of. */
const OF: Record<string, Text> = {
  "tymon-gan-12": {
    en: "The cube of the 4.86 average of July 2022.",
    ru: "Куб среднего 4.86 от июля 2022.",
  },
};

/** When a set-up was published, or what it was the cube of; neither where nobody says. */
export const datedOf = ({
  id,
  published,
}: Setup): { published?: string; of?: Text } => ({
  ...(published && { published }),
  ...(OF[id] && { of: OF[id] }),
});
