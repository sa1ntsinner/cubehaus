import {
  isPllGroup,
  PLL_GROUP_IDS,
  type PllGroup,
} from "@cubehaus/algs/pll-tree";
import { holdingFaces } from "@cubehaus/cube/holding";
import { useLayoutEffect, useMemo, useRef } from "react";
import type { AppView } from "../app-state";
import { replaceRoute } from "../navigation";
import { Choice } from "../screens/Choice";
import { pllGroupMarks } from "./group-pictures";
import { groupFigures, LOG } from "./log";
import { giveKeysBack } from "./Round";
import { type App, useAttempts, useStored } from "./shared";
import type { TrainerWords } from "./words";

/**
 * PLL's training groups by what is seen (`@cubehaus/algs` pll-tree.ts), or All: one choice
 * for both ways PLL is trained, Recognise and On the cube (DESIGN.md section 14c), so a
 * group named at one look is the group met on the real cube next.
 */
export type PllChoice = "all" | PllGroup;
export const isPllChoice = (value: string): value is PllChoice =>
  value === "all" || isPllGroup(value);

/**
 * The group chosen, kept in `trainers.pll.group`. The address names it after the way
 * (`#/trainers/pll/practice/<way>/<group>`), so a link in one's notes opens it: a group
 * named there is chosen, once, and the address then follows the choice. One that names
 * none opens the group remembered; `all` is All. Off (`on` false), the address is left be.
 */
export function usePllGroup(
  app: App,
  view: AppView,
  way: "recognise" | "cube",
  named: string | null,
  on: boolean,
): [PllChoice | null, (next: PllChoice) => void] {
  const [choice, choose] = useStored(
    app,
    view,
    "trainers.pll.group",
    "all",
    isPllChoice,
  );
  const taken = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!on || choice === null) return;
    if (named !== taken.current) {
      taken.current = named;
      if (named && isPllChoice(named) && named !== choice) {
        choose(named);
        return;
      }
    }
    const base = `#/trainers/pll/practice/${way}`;
    // Only on this screen's own address: a way out of it is not turned back.
    if (!location.hash.startsWith(base)) return;
    replaceRoute(choice === "all" ? base : `${base}/${choice}`);
  }, [on, way, choice, named, choose]);
  return [choice, choose];
}

/** Which groups are learned: 18 of a group's last 20 named right at one look. */
export function useLearnedGroups(
  app: App,
  view: AppView,
): ReadonlyMap<PllGroup, boolean> {
  const { attempts } = useAttempts(app, view, LOG.pll);
  return useMemo(
    () =>
      new Map(
        attempts
          ? PLL_GROUP_IDS.map((id) => [id, groupFigures(attempts, id).learned])
          : [],
      ),
    [attempts],
  );
}

/** The menu of groups, the same in both ways: All, then each group by its name. */
export function PllGroupMenu({
  t,
  value,
  learned,
  faces,
  onChange,
}: {
  t: TrainerWords;
  /** The colours as the person holds the cube, for the groups' pictures. */
  faces: Record<string, string>;
  value: PllChoice;
  learned: ReadonlyMap<PllGroup, boolean>;
  onChange(next: PllChoice): void;
}) {
  return (
    <Choice
      value={value}
      data-look="menu"
      data-action="tr-pll-group"
      aria-label={t.tree.groupsLabel}
      marks={pllGroupMarks(faces)}
      title={t.tree.groupsLabel}
      onChange={(next) => {
        if (!isPllChoice(next)) return;
        onChange(next);
        giveKeysBack();
      }}
    >
      <option value="all">{t.tree.groupAll}</option>
      {PLL_GROUP_IDS.map((id) => (
        <option key={id} value={id} label={t.tree.groupName[id]}>
          {t.tree.groupLine(t.tree.groupName[id], learned.get(id) === true)}
        </option>
      ))}
    </Choice>
  );
}

/** The menu as On the cube shows it, with the groups learned at one look marked. */
export function LearnedGroupMenu({
  app,
  view,
  t,
  value,
  onChange,
}: {
  app: App;
  view: AppView;
  t: TrainerWords;
  value: PllChoice;
  onChange(next: PllChoice): void;
}) {
  const learned = useLearnedGroups(app, view);
  return (
    <PllGroupMenu
      t={t}
      value={value}
      learned={learned}
      faces={holdingFaces(view.settings.holding)}
      onChange={onChange}
    />
  );
}
