import {
  kindsOf,
  LUBES,
  type Lube,
  mixedKinds,
  type OwnCube,
  onAlready,
  type PlanStep,
  RODS,
  type Setup,
} from "@cubehaus/gear";
import type { ReactNode } from "react";
import { Inside } from "./Inside";
import type { GearWords } from "./words";

type Language = "en" | "ru";

const lubeOf = (id: string): Lube | undefined =>
  LUBES.find((lube) => lube.id === id);

/** `A`, `A or B`, `A, B or C`. */
const either = (names: readonly (string | undefined)[], or: string) =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")}${or}${names.at(-1)}`;

export const lubeName = (id: string): string => lubeOf(id)?.name ?? id;

/** The steps of one screw or spring as marks, the one to set filled. */
function Marks({ of, to, from }: { of: number; to: number; from?: number }) {
  return (
    <span data-part="gear-marks" aria-hidden="true">
      {Array.from({ length: of }, (_, i) => (
        <i
          // biome-ignore lint/suspicious/noArrayIndexKey: a mark is its place in the row.
          key={i}
          data-on={i + 1 === to ? "" : undefined}
          data-from={i + 1 === from && from !== to ? "" : undefined}
        />
      ))}
    </span>
  );
}

const Step = ({
  place,
  t,
  children,
}: {
  place: PlanStep["place"];
  t: GearWords;
  children: ReactNode;
}) => (
  <li data-part="gear-step" data-place={place}>
    <Inside lit={place} />
    <div>
      <h2>{t.place[place]}</h2>
      {children}
    </div>
  </li>
);

const Scale = ({
  name,
  of,
  to,
  from,
  t,
}: {
  /** Null where the step's own title says it. */
  name: string | null;
  of: number | null;
  to: number;
  from?: number | undefined;
  t: GearWords;
}) => (
  <div data-part="gear-scale">
    <p>
      {name && <span>{name} </span>}
      <b>{t.steps(to, of, from)}</b>
    </p>
    {of !== null && <Marks of={of} to={to} {...(from && { from })} />}
  </div>
);

/** The setting as the cube's maker calls it: on the PB WR `tension` is the screw. */
export const whichOf = (
  which: "travel" | "force",
  own: OwnCube,
  t: GearWords,
): string =>
  which === "force" && own.cube === "pb-wr"
    ? t.setting.elasticity
    : t.which[which];

/** A set-up to do, step by step, from where the person's cube is now. */
export function PlanSteps({
  steps,
  own,
  t,
  language,
}: {
  steps: readonly PlanStep[];
  own: OwnCube;
  t: GearWords;
  language: Language;
}) {
  return (
    <ol data-part="gear-steps">
      {steps.map((step) => {
        const { place, coats = [], scales = [], say } = step;
        const inside = place === "core" ? own.core : own.pieces;
        return (
          <Step key={place} place={place} t={t}>
            {coats.map(({ lubes, amount, note }, at) => {
              const has = onAlready(coats, at, inside);
              const wet = lubes.some((id) => lubeOf(id)?.base === "water");
              return (
                <div key={lubes[0]} data-part="gear-coat">
                  <p data-part="gear-what">
                    {either(
                      (has && inside ? [inside] : lubes).map(
                        (id) => lubeOf(id)?.name,
                      ),
                      t.or,
                    )}
                  </p>
                  {has ? (
                    <p data-part="gear-has">{t.inUse}</p>
                  ) : (
                    <>
                      {amount && <p>{amount[language]}</p>}
                      <p>{t.another(kindsOf(lubes), mixedKinds(lubes))}</p>
                      {note && <p>{note[language]}</p>}
                      {wet && <p>{t.keepOff(own)}</p>}
                    </>
                  )}
                </div>
              );
            })}
            {scales.map(({ which, ...scale }) => (
              <Scale
                key={which}
                name={
                  scales.length > 1 || own.cube === "pb-wr"
                    ? whichOf(which, own, t)
                    : null
                }
                {...scale}
                t={t}
              />
            ))}
            {say && <p>{say[language]}</p>}
          </Step>
        );
      })}
    </ol>
  );
}

const MAGNETS = ["magnets", "corner-rods", "edge-rods"];
export const isMagnet = (name: string): boolean => MAGNETS.includes(name);
const TRAVEL = ["centre-travel"];
const PUSH = ["tension"];

/** The set-up of a named solver as it was published, in the same steps. */
export function SetupSteps({
  setup,
  adjust,
  t,
  language,
}: {
  setup: Setup;
  /** How many steps the cube counts, where it is known. */
  adjust: { travel?: number; force?: number } | undefined;
  t: GearWords;
  language: Language;
}) {
  const places = [...new Set(setup.lubes.map(({ place }) => place))];
  const magnets = setup.settings.filter(({ name }) => isMagnet(name));
  const tension = setup.settings.filter(({ name }) => !isMagnet(name));
  // Only the two settings GAN names and counts this way have a known number of steps.
  const counted = tension.some(({ name }) => TRAVEL.includes(name));
  const of = (name: string) =>
    !counted || setup.variant?.en.startsWith("Spring")
      ? null
      : TRAVEL.includes(name)
        ? (adjust?.travel ?? null)
        : PUSH.includes(name)
          ? (adjust?.force ?? null)
          : null;
  return (
    <ol data-part="gear-steps">
      {places.map((place) => (
        <Step key={place} place={place} t={t}>
          <ul data-part="gear-lubes">
            {setup.lubes
              .filter((each) => each.place === place)
              .map(({ lube, amount }) => (
                <li key={lube}>
                  <span data-part="gear-what">{lubeOf(lube)?.name}</span>
                  {amount && ` ${amount[language]}`}
                </li>
              ))}
          </ul>
        </Step>
      ))}
      {tension.length > 0 && (
        <Step place="tension" t={t}>
          {tension.map(({ name, value }) =>
            typeof value === "number" ? (
              <Scale
                key={name}
                name={t.setting[name]}
                of={of(name)}
                to={value}
                t={t}
              />
            ) : (
              <p key={name}>
                {t.setting[name]}: {t.value[value]}
              </p>
            ),
          )}
        </Step>
      )}
      {magnets.length > 0 && (
        <Step place="magnets" t={t}>
          {magnets.map(({ name, value }) => {
            const rod =
              RODS.includes(setup.cube) &&
              (value === "white" || value === "green" || value === "blue")
                ? t.rods[value]
                : null;
            const word =
              rod ?? (typeof value === "number" ? value : t.value[value]);
            return (
              <p key={name} data-part="gear-magnet">
                {name === "magnets" ? (
                  <b>{word}</b>
                ) : (
                  <>
                    <span>{t.setting[name]}</span> <b>{word}</b>
                  </>
                )}
              </p>
            );
          })}
        </Step>
      )}
    </ol>
  );
}
