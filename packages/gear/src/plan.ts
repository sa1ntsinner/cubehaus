import { LUBES } from "./data/lubes";
import { SETUPS } from "./data/setups";
import { SYSTEMS } from "./data/systems";
import {
  asksMagnets,
  cubeOf,
  FEELS,
  isSmart,
  MIDDLE,
  maybeSmart,
  type OwnCube,
  ownDrive,
  PULLS,
  stepsOf,
} from "./own";
import { t } from "./source";
import type { Place, Source, Text } from "./types";

/** What the person wants of the cube. */
export const GOALS = ["balance", "speed", "control", "quiet"] as const;
export type Goal = (typeof GOALS)[number];

/** One setting on a cube that counts its steps. */
export interface ScaleStep {
  which: "travel" | "force";
  /** Where the person's cube stands now. */
  from?: number;
  to: number;
  of: number;
}

/** One lube put on; two on the same place go on one after the other. */
export interface Coat {
  /** Any one of these. */
  lubes: readonly string[];
  amount?: Text;
  note?: Text;
}

export interface PlanStep {
  place: Place | "tension" | "magnets";
  coats?: readonly Coat[];
  scales?: readonly ScaleStep[];
  say?: Text;
}

/**
 * The published recipe behind each goal, and which of its places are used. The recipe that
 * tames a cube offers two ways for the pieces; the one for the tracks is taken, because its
 * lube is on sale.
 */
const RECIPES: Record<Goal, { id: string; places: readonly Place[] }> = {
  balance: { id: "fast-and-controlled", places: ["core", "pieces"] },
  speed: { id: "wake-a-dry-cube", places: ["pieces"] },
  control: { id: "tame-a-fast-cube", places: ["core", "tracks"] },
  quiet: { id: "quiet-and-soft", places: ["core", "pieces"] },
};
/** Which way each goal moves tension and magnets; a quieter cube is a matter of lube. */
const WAY: Record<Goal, -1 | 0 | 1 | null> = {
  speed: -1,
  balance: 0,
  control: 1,
  quiet: null,
};

/** Their magnets are changed by coloured rods: blue weak, white medium, green strong. */
export const RODS: readonly string[] = ["gan-16", "gan-16-max", "gan-17"];

const IF_MAGLEV = t(
  "Skip this step on MagLev: it has no springs.",
  "На MagLev этот шаг пропустите: пружин там нет.",
);
const IF_SMART = t(
  "Skip this step on the smart version: its core holds the electronics.",
  "На смарт-версии этот шаг пропустите: в крестовине электроника.",
);
const IF_EITHER = t(
  "Only for springs. Not on the smart version: its core holds the electronics.",
  "Только для пружин. Не на смарт-версии: в крестовине электроника.",
);
const NO_AMOUNT = t(
  "How much is not published.",
  "Сколько капель, не указано.",
);
/** Notes of the recipes said so that the hands know what to do; by lube and place. */
const NOTES: Record<string, Text> = {
  "core/adheron-heavy": t("On the springs.", "На пружины."),
  "core/lubicle-black": t(
    "On the springs and screws. It is messy.",
    "На пружины и винты. Сильно пачкает.",
  ),
  "pieces/dnm-37": t(
    "Once the first lube has spread, over it.",
    "Когда первая смазка разойдётся, поверх неё.",
  ),
};
const BALANCED = t(
  "Set it so that corners cut and layers do not slide by themselves.",
  "Подберите натяжение, при котором куб срезает углы, а слои не съезжают сами.",
);
type Turn = Record<-1 | 1, Text | null>;
/** Every side by hand, on a cube whose steps nobody counts. */
const SIDES: Turn = {
  [-1]: t(
    "Loosen all six sides a little, equally.",
    "Немного ослабьте все шесть сторон, одинаково.",
  ),
  1: t(
    "Tighten all six sides a little, equally.",
    "Немного затяните все шесть сторон, одинаково.",
  ),
};
/** On a cube that counts them, while the person has not said where it stands. */
const STEP: Turn = {
  [-1]: t(
    "Tension one step looser. Leave centre travel alone.",
    "Натяжение на ступень слабее. Ход центров не трогайте.",
  ),
  1: t(
    "Tension one step tighter. Leave centre travel alone.",
    "Натяжение на ступень туже. Ход центров не трогайте.",
  ),
};
/** On a cube with one setting. */
const ONLY_STEP: Turn = {
  [-1]: t("Tension one step looser.", "Натяжение на ступень слабее."),
  1: t("Tension one step tighter.", "Натяжение на ступень туже."),
};
/** The M Pro counts its screws and its springs. */
const SPRING_STEP: Turn = {
  [-1]: t(
    "Springs one step weaker. Leave the screws alone.",
    "Пружины на ступень слабее. Винты не трогайте.",
  ),
  1: t(
    "Springs one step stronger. Leave the screws alone.",
    "Пружины на ступень сильнее. Винты не трогайте.",
  ),
};
/** The PB WR calls the push elasticity, and its screw tension; it is sold at the weakest. */
const PB_STEP: Turn = {
  [-1]: null,
  1: t("Elasticity one step stronger.", "Упругость на ступень сильнее."),
};
const MAGNETS: Record<-1 | 0 | 1, Text> = {
  [-1]: t("One step weaker than now.", "На ступень слабее, чем сейчас."),
  0: t("Medium", "Средние"),
  1: t("One step stronger than now.", "На ступень сильнее, чем сейчас."),
};
/** Of a cube the list does not have, nobody knows whether they can be changed. */
const IF_MAGNETS: Record<-1 | 0 | 1, Text> = {
  [-1]: t(
    "If the magnets can be changed, one step weaker.",
    "Если магниты меняются, на ступень слабее.",
  ),
  0: t(
    "If the magnets can be changed, medium.",
    "Если магниты меняются, средние.",
  ),
  1: t(
    "If the magnets can be changed, one step stronger.",
    "Если магниты меняются, на ступень сильнее.",
  ),
};
const ROD_WORDS = [
  t("Blue rods, weak", "Синие стержни, слабые"),
  t("White rods, medium", "Белые стержни, средние"),
  t("Green rods, strong", "Зелёные стержни, сильные"),
];

/** The maker's own numbers for the cube as the person has it. */
const factoryOf = (own: OwnCube) =>
  stepsOf(own).travel
    ? SETUPS.find(({ id, cube }) => cube === own.cube && MIDDLE.includes(id))
    : undefined;

/** Which of its settings moves, by the settings the cube has. */
function turnOf(own: OwnCube): Turn {
  const cube = cubeOf(own);
  if (cube?.id === "pb-wr") return PB_STEP;
  if (!cube?.adjust?.force) return SIDES;
  if (!cube.adjust.travel) return ONLY_STEP;
  return cube.brand === "qiyi" ? SPRING_STEP : STEP;
}

function tension(way: -1 | 0 | 1, own: OwnCube): PlanStep | null {
  const place = "tension" as const;
  const steps = stepsOf(own);
  const factory = factoryOf(own);
  if (way === 0 && factory) {
    const at = (name: string) =>
      factory.settings.find((each) => each.name === name)?.value;
    const scale = (
      which: "travel" | "force",
      to: unknown,
      of: number | undefined,
    ): ScaleStep[] =>
      typeof to !== "number" || !of
        ? []
        : [{ which, to, of, ...(own[which] && { from: own[which] }) }];
    const scales = [
      ...scale("travel", at("centre-travel"), steps.travel),
      ...scale("force", at("tension"), steps.force),
    ];
    return scales.every(({ from, to }) => from === to)
      ? null
      : { place, scales };
  }
  if (own.force && steps.force) {
    const to = own.force + way;
    if (way !== 0)
      return to < 1 || to > steps.force
        ? null
        : {
            place,
            scales: [{ which: "force", from: own.force, to, of: steps.force }],
          };
  }
  if (own.feel && FEELS.indexOf(own.feel) === way + 1) return null;
  if (way === 0) return { place, say: BALANCED };
  const say = turnOf(own)[way];
  return say && { place, say };
}

function magnets(way: -1 | 0 | 1, own: OwnCube): PlanStep | null {
  const place = "magnets" as const;
  if (!asksMagnets(own)) return null;
  const now = own.magnets ? PULLS.indexOf(own.magnets) : null;
  if (now === way + 1) return null;
  const to = way === 0 ? 1 : now === null ? null : now + way;
  const rods = RODS.includes(own.cube ?? "") && to !== null && ROD_WORDS[to];
  return { place, say: rods || (cubeOf(own) ? MAGNETS : IF_MAGNETS)[way] };
}

/** What kind of lube stands in for a bottle that is not to be had. */
export const KINDS = [
  "thin",
  "medium",
  "thick",
  "sticky",
  "water",
  "silicone",
] as const;
export type Kind = (typeof KINDS)[number];

function kindOf(id: string): Kind | null {
  const lube = LUBES.find((each) => each.id === id);
  if (!lube) return null;
  const thick = lube.scales.viscosity?.value;
  if (lube.base === "water") return "water";
  if (lube.base !== "silicone" && lube.base !== "silicone-additive")
    return thick !== undefined && thick >= 3.5 ? "sticky" : null;
  if (thick === undefined) return "silicone";
  return thick <= 1.5 ? "thin" : thick < 3.5 ? "medium" : "thick";
}

/** The kinds these lubes are of, the thinnest first. */
export function kindsOf(lubes: readonly string[]): readonly Kind[] {
  const kinds = lubes.map(kindOf);
  return KINDS.filter((kind) => kinds.includes(kind));
}

/** Whether some of these lubes are of no kind we can name another of. */
export const mixedKinds = (lubes: readonly string[]): boolean =>
  lubes.some((id) => kindOf(id) === null);

/**
 * Whether this lube of a place is done already. Only the first can be: what goes over it
 * has to go on again once the first one is new.
 */
export const onAlready = (
  coats: readonly Coat[],
  at: number,
  inside: string | undefined,
): boolean =>
  at === 0 &&
  inside !== undefined &&
  (coats[0]?.lubes.includes(inside) ?? false);

/** A set-up as steps, in the order they are done, from where the person's cube stands. */
export function plan(
  goal: Goal,
  own: OwnCube,
): {
  recipe: string;
  steps: PlanStep[];
  /** The lubes among them that whoever published the recipe makes. */
  house: readonly string[];
  /** Where the lubes and their amounts come from. */
  sources: readonly Source[];
  /** Where the maker's numbers come from, if the steps have them. */
  factory: readonly Source[];
} {
  const { id, places } = RECIPES[goal];
  const system = SYSTEMS.find((each) => each.id === id);
  const lubed: { place: Place; coats: Coat[] }[] = [];
  for (const { place, lubes, amount, note } of system?.steps ?? []) {
    if (!places.includes(place)) continue;
    const drive = ownDrive(own);
    // MagLev has no springs to lube; a smart cube's core holds its electronics.
    if (place === "core" && (drive === "maglev" || isSmart(own))) continue;
    const notes = [
      NOTES[`${place}/${lubes[0]}`] ?? note,
      !amount && NO_AMOUNT,
      place === "core" &&
        (maybeSmart(own)
          ? drive === null
            ? IF_EITHER
            : IF_SMART
          : drive === null && IF_MAGLEV),
    ].filter((each) => !!each);
    const coat: Coat = {
      lubes,
      ...(amount && { amount }),
      ...(notes.length > 0 && {
        note: t(
          notes.map(({ en }) => en).join(" "),
          notes.map(({ ru }) => ru).join(" "),
        ),
      }),
    };
    const same = lubed.find((each) => each.place === place);
    if (same) same.coats.push(coat);
    else lubed.push({ place, coats: [coat] });
  }
  const used = lubed.flatMap(({ coats }) =>
    coats.flatMap(({ lubes }) => lubes),
  );
  const way = WAY[goal];
  const set =
    way === null
      ? []
      : [tension(way, own), magnets(way, own)].filter((step) => step !== null);
  const numbers = way === 0 && set.some(({ scales }) => scales);
  return {
    recipe: id,
    steps: [...lubed, ...set],
    house: used.filter(
      (id) => LUBES.find((lube) => lube.id === id)?.brand === system?.by,
    ),
    sources: system?.sources ?? [],
    factory: (numbers && factoryOf(own)?.sources) || [],
  };
}
