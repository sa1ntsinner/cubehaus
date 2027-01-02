import {
  asksDrive,
  asksMagnets,
  BRANDS,
  CUBES,
  cubeNamed,
  DRIVES,
  type Drive,
  FEELS,
  type Feel,
  LUBES,
  type OwnCube,
  ownDrive,
  PULLS,
  type Pull,
  stepsOf,
} from "@cubehaus/gear";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Choice } from "../screens/Choice";
import { Chooser, type ChooserGroup } from "./Chooser";
import { whichOf } from "./Steps";
import type { GearWords } from "./words";

const brandName = (id: string) =>
  BRANDS.find((brand) => brand.id === id)?.name ?? id;

/** By maker, in the order the makers come; the newest first within one. */
function byBrand(
  list: readonly { id: string; brand: string; name: string }[],
): ChooserGroup[] {
  const groups = new Map<string, { id: string; name: string }[]>();
  for (const { id, brand, name } of list) {
    const items = groups.get(brand) ?? [];
    items.push({ id, name });
    groups.set(brand, items);
  }
  return [...groups].map(([brand, items]) => ({
    name: brandName(brand),
    items,
  }));
}
const cubes = () =>
  byBrand(
    CUBES.toReversed()
      .sort((a, b) => (b.year ?? 0) - (a.year ?? 0))
      .map(({ id, brand, model }) => ({ id, brand, name: model })),
  );
const lubes = () => byBrand(LUBES);
const lubeName = (id: string | undefined) =>
  LUBES.find((lube) => lube.id === id)?.name ?? id;

type Field = "cube" | "core" | "pieces";

/** Without the value where there is none: a field not said is not kept. */
function put(own: OwnCube, field: keyof OwnCube, value: unknown): OwnCube {
  const next: Record<string, unknown> = { ...own };
  delete next[field];
  if (value !== null && value !== "") next[field] = value;
  return next;
}

/** Another cube: what was said of the lubes and the settings was said of the old one. */
const another = (id: string | null, name?: string): OwnCube =>
  id
    ? { cube: id, name: CUBES.find((cube) => cube.id === id)?.model ?? id }
    : name
      ? { name: name.slice(0, 60) }
      : {};

export function Mine({
  own,
  t,
  change,
  busy,
}: {
  own: OwnCube;
  t: GearWords;
  busy: boolean;
  change(next: (own: OwnCube) => OwnCube): void;
}) {
  const [picking, setPicking] = useState<Field | null>(null);
  const last = useRef<Field | null>(null);
  const list = useRef<HTMLUListElement>(null);
  // The focus goes back to the plate the list was opened from.
  useEffect(() => {
    if (!picking && last.current)
      list.current
        ?.querySelector<HTMLElement>(`[data-action="gear-${last.current}"]`)
        ?.focus({ preventScroll: true });
    last.current = picking;
  }, [picking]);
  const named = cubeNamed(own);
  const steps = stepsOf(own);

  const row = (field: keyof GearWords["field"], control: ReactNode) => (
    <li key={field} data-field={field}>
      <label id={`gear-${field}-name`} htmlFor={`gear-${field}`}>
        {field === "force" ? whichOf(field, own, t) : t.field[field]}
      </label>
      {control}
    </li>
  );
  const plate = (field: Field, value: string | null | undefined) =>
    row(
      field,
      <button
        type="button"
        id={`gear-${field}`}
        data-look="plate"
        data-size="compact"
        data-action={`gear-${field}`}
        data-set={value ? "" : undefined}
        // The label alone would hide the value from a screen reader.
        aria-labelledby={`gear-${field}-name gear-${field}`}
        aria-haspopup="dialog"
        onClick={() => setPicking(field)}
      >
        <span>{value ?? t.choose}</span>
      </button>,
    );
  const menu = (
    field: keyof GearWords["field"] & keyof OwnCube,
    value: string | number | null | undefined,
    options: readonly (readonly [string, string])[],
    parse: (value: string) => unknown = (each) => each,
  ) =>
    row(
      field,
      <Choice
        id={`gear-${field}`}
        data-look="menu"
        value={value ?? ""}
        onChange={(next) =>
          change((was) => put(was, field, next === "" ? null : parse(next)))
        }
      >
        <option value="">{t.unset}</option>
        {options.map(([each, name]) => (
          <option key={each} value={each}>
            {name}
          </option>
        ))}
      </Choice>,
    );
  const count = (of: number) =>
    Array.from({ length: of }, (_, i) => [`${i + 1}`, `${i + 1}`] as const);

  return (
    <>
      <ul ref={list} data-look="group" data-part="gear-mine" aria-busy={busy}>
        {plate("cube", named)}
        {named !== null && (
          <>
            {asksDrive(own) &&
              menu(
                "drive",
                ownDrive(own),
                DRIVES.map((each: Drive) => [each, t.drives[each]] as const),
              )}
            {steps.travel &&
              menu("travel", own.travel, count(steps.travel), Number)}
            {steps.force &&
              menu("force", own.force, count(steps.force), Number)}
            {!steps.travel &&
              !steps.force &&
              menu(
                "feel",
                own.feel,
                FEELS.map((each: Feel) => [each, t.feels[each]] as const),
              )}
            {asksMagnets(own) &&
              menu(
                "magnets",
                own.magnets,
                PULLS.map((each: Pull) => [each, t.pulls[each]] as const),
              )}
            {plate("core", lubeName(own.core))}
            {plate("pieces", lubeName(own.pieces))}
          </>
        )}
      </ul>
      {picking === "cube" && (
        <Chooser
          title={t.field.cube}
          back={t.mine}
          groups={cubes()}
          chosen={own.cube}
          canClear={named !== null}
          t={t}
          onChoose={(id) => {
            if (id !== own.cube) change(() => another(id));
          }}
          onName={(name) => change(() => another(null, name))}
          onClose={() => setPicking(null)}
        />
      )}
      {(picking === "core" || picking === "pieces") && (
        <Chooser
          title={t.field[picking]}
          back={t.mine}
          groups={lubes()}
          chosen={own[picking]}
          t={t}
          onChoose={(id) => change((was) => put(was, picking, id))}
          onClose={() => setPicking(null)}
        />
      )}
    </>
  );
}
