import { CUBES_3X3 as CUBES } from "./data/cubes-3x3";
import { cubeOf, type OwnCube } from "./own";
import { t } from "./source";
import type { Cube, Source, Text } from "./types";

export interface Pick {
  cube: string;
  /** Why this one and not its neighbours. Our advice, from the facts of `CUBES`. */
  why: Text;
}
export const SHELVES = ["budget", "middle", "flagship", "smart"] as const;
export type Shelf = (typeof SHELVES)[number];

/**
 * The best first; three are shown, so a fourth stands in for a cube already owned. Only
 * cubes with a page that was opened, and only what such a page says: a shelf is rather
 * short than filled from a search engine's digest.
 */
export const PICKS: Record<Shelf, readonly Pick[]> = {
  budget: [
    {
      cube: "rs3m-v5",
      why: t(
        "From a plain version to MagLev with a magnetic ball core.",
        "От простой версии до MagLev с магнитным шаром.",
      ),
    },
    {
      cube: "swift-super",
      why: t("MagLev for a budget price.", "MagLev за бюджетную цену."),
    },
  ],
  middle: [
    {
      cube: "weilong-v11",
      why: t("Light and quick.", "Лёгкий и быстрый."),
    },
    {
      cube: "gan-356-maglev",
      why: t(
        "MagLev; centre travel and tension are set separately.",
        "MagLev, ход центров и натяжение настраиваются отдельно.",
      ),
    },
    {
      cube: "weilong-v10",
      why: t("Quick, and cuts corners well.", "Быстрый, хорошо срезает углы."),
    },
    {
      cube: "dayan-guhong-pro-plus",
      why: t(
        "Sold in 54, 55 and 56 mm, to suit the hand.",
        "Есть размеры 54, 55 и 56 мм: можно выбрать под руку.",
      ),
    },
  ],
  // Three makers before the second cube of one.
  flagship: [
    {
      cube: "tornado-v5",
      why: t(
        "Sold with springs or with MagLev.",
        "Есть версия на пружинах и версия на MagLev.",
      ),
    },
    {
      cube: "gan-16",
      why: t(
        "Its magnets are made weaker or stronger with coloured rods.",
        "Сила магнитов меняется цветными стержнями.",
      ),
    },
    {
      cube: "pb-wr",
      why: t(
        "Very loose and very quick as sold. Hard to control.",
        "Из коробки очень свободный и быстрый. Трудно контролировать.",
      ),
    },
    {
      cube: "gan-17",
      why: t(
        "GAN says its magnets guide the layer through the whole turn.",
        "По словам GAN, магниты ведут слой на протяжении всего поворота.",
      ),
    },
  ],
  // Only cubes the timer has a driver for; the QiYi one was never tried here. Facts of this app (a check holds them to its drivers): its own
  // driver takes a cube named `GANi4_`, and in a browser asks for the address where the
  // browser does not tell it; `QY-QYSC` is cubing.js's, in a browser alone.
  smart: [
    {
      cube: "gan-i4",
      why: t(
        "Connects to the timer in Chrome or in the iPhone app. Chrome may ask once for its MAC address: a Bluetooth scanner on Android shows it.",
        "Подключается к таймеру в Chrome или в приложении для iPhone. Chrome может один раз спросить его MAC-адрес: его покажет сканер Bluetooth на Android.",
      ),
    },
    {
      cube: "qiyi-smart",
      why: t(
        "Should connect in Chrome: not tried with a real cube yet. Not on the iPhone.",
        "Должен подключаться в Chrome: на живом кубе ещё не проверено. На iPhone не подключится.",
      ),
    },
  ],
};

/** A page about the cube that was itself opened, if there is one. */
export const openedSource = (cube: string): Source | undefined =>
  CUBES.find(({ id }) => id === cube)?.sources.find(
    ({ read }) => read === "page",
  );

export const picksFor = (shelf: Shelf, own: OwnCube): readonly Pick[] =>
  PICKS[shelf].filter(({ cube }) => cube !== own.cube).slice(0, 3);

/** The person's cube is one of today's top ones: a set-up comes before a purchase. */
export function isTop(own: OwnCube): boolean {
  const cube = cubeOf(own);
  return cube?.made === "yes" && cube.price === "flagship";
}

/** Where shops write less than the maker does. */
const SHOPS_SAY: Record<string, number> = { "gan-17": 66 };

/**
 * From the lightest version to the heaviest. The data does not say which of a cube's pages
 * gave the weight, so it counts only where every one of them was opened.
 */
function weightOf(cube: Cube | undefined): [number, number] | null {
  if (!cube?.weightG || !cube.sources.every(({ read }) => read === "page"))
    return null;
  return [SHOPS_SAY[cube.id] ?? cube.weightG, cube.weightMaxG ?? cube.weightG];
}

/** Lighter or heavier than the person's cube whichever versions are meant, else null. */
export function compared(
  own: OwnCube,
  pick: string,
): "lighter" | "heavier" | null {
  const mine = weightOf(cubeOf(own));
  const its = weightOf(CUBES.find(({ id }) => id === pick));
  if (!mine || !its) return null;
  if (its[1] < mine[0]) return "lighter";
  return its[0] > mine[1] ? "heavier" : null;
}
