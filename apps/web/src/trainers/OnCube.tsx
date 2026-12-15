import {
  loadTrainerSet,
  slotOf,
  type TrainerCaseData,
} from "@cubehaus/algs/trainer";
import {
  type CrossColour,
  crossColourOfFace,
  faceOfCrossColour,
  isCrossColour,
} from "@cubehaus/core";
import { holdingFaces, holdingWithBottom } from "@cubehaus/cube/holding";
import type { TrainerAttempt, TrainerCase } from "@cubehaus/storage";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import type { AppView } from "../app-state";
import { readAlgChoices } from "../db/alg-choices";
import { replayDrillChanges } from "../db/drill-journal";
import { Held, Practice, TrainKeys } from "../screens/Train";
import type { Text } from "../text";
import {
  type AlgChoices,
  caseLabels,
  learntChoices,
  type TrainSet,
} from "../train-state";
import { groupAngles } from "./look-memory";
import { LearnedGroupMenu, usePllGroup } from "./pll-groups";
import type { App } from "./shared";
import type { TrainerWords } from "./words";

/**
 * Trainers › On the cube (DESIGN.md section 14c): a scramble that sets up one case of
 * the set on the person's own cube, with a random U turn before and after, the hold and
 * release of the drill, then the case, its algorithm and the time against the usual one.
 * It is Algorithms › Drill itself (`Practice` in screens/Train.tsx): the same attempts,
 * schedule and figures, so both places show the same numbers. What differs is only the
 * way in: a scramble rather than a picture unless the person asks for one, remembered
 * apart from Algorithms' (`trainers.cube.show`), and the whole set to drill while none
 * of its cases are the person's own.
 */
const SHOW_KEY = "trainers.cube.show";
// Shared with Algorithms › Drill: one choice of cases per set, one split.
const poolKey = (set: TrainSet) => `trainer.pool.${set}`;
const SPLIT_KEY = "trainer.split";
const F2L_CROSS_KEY = "trainer.f2lCross";

type Loaded = {
  rows: TrainerCase[];
  attempts: TrainerAttempt[];
  byPicture: boolean;
  whole: boolean;
  choices: AlgChoices;
  split: boolean;
  f2lCross: CrossColour | null;
};

export function OnCube({
  app,
  view,
  words,
  set,
  foot,
  t,
  group: named = null,
}: {
  app: App;
  view: AppView;
  words: Text;
  set: TrainSet;
  /** The trainers' words: PLL's group menu. */
  t: TrainerWords;
  /** PLL: the group the address names, as written; null where it names none. */
  group?: string | null;
  /** The way to train (Recognise / On the cube), first at the drill's foot. */
  foot?: ReactNode;
}) {
  const store = app.trainer();
  const stored = app.storedSettings();
  const opening = view.dbState === null;
  const ru = view.settings.language === "ru";
  const [cases, setCases] = useState<{
    set: TrainSet;
    list: readonly TrainerCaseData[];
  } | null>(null);
  const [state, setState] = useState<Loaded | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  // PLL: a group of views, as in Recognise and shared with it (pll-groups.tsx).
  const pll = set === "pll";
  const [choice, choose] = usePllGroup(app, view, "cube", named, pll);

  useEffect(() => {
    let stale = false;
    void loadTrainerSet(set as Parameters<typeof loadTrainerSet>[0]).then(
      (list) => {
        if (!stale) setCases({ set, list });
      },
    );
    return () => {
      stale = true;
    };
  }, [set]);

  useEffect(() => {
    let stale = false;
    setState(null);
    if (!store && opening) return;
    if (!store) {
      setState({
        rows: [],
        attempts: [],
        byPicture: false,
        whole: true,
        choices: {},
        split: false,
        f2lCross: null,
      });
      return;
    }
    void Promise.all([
      replayDrillChanges(store).then(() => store.cases(set)),
      store.attempts(set),
      stored?.get(SHOW_KEY) ?? null,
      stored?.get(poolKey(set)) ?? null,
      stored ? readAlgChoices(stored) : {},
      stored?.get(SPLIT_KEY) ?? null,
      stored?.get(F2L_CROSS_KEY) ?? null,
    ]).then(([rows, attempts, show, pool, choices, split, cross]) => {
      if (stale) return;
      setState({
        rows,
        attempts,
        // Off unless asked for: the case is first seen on the cube, not on the screen.
        byPicture: show === "picture",
        // With none of the set's cases the person's own, the whole set.
        whole: pool === "all" || (pool === null && rows.length === 0),
        choices,
        split: split === "on",
        f2lCross: isCrossColour(cross) ? cross : null,
      });
    });
    return () => {
      stale = true;
    };
  }, [store, stored, set, opening]);

  // `?` lists the drill's keys, as in Algorithms.
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (event.key === "?" && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        setKeysOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  // The colours as held; F2L on the cross colour chosen in Algorithms.
  const ownCross = crossColourOfFace(holdingFaces(view.settings.holding).D);
  const cross = state?.f2lCross ?? ownCross;
  const holding =
    slotOf(set as Parameters<typeof slotOf>[0]) !== null && cross !== ownCross
      ? holdingWithBottom(view.settings.holding, faceOfCrossColour(cross))
      : view.settings.holding;
  const faces = useMemo(() => holdingFaces(holding), [holding]);

  const list = cases?.set === set ? cases.list : null;
  const bottoms = words.train.memberWords["two-cll"];
  const labels = useMemo(
    () => caseLabels(set, list ?? [], bottoms, words.train.skip),
    [set, list, bottoms, words.train.skip],
  );
  const shownChoices = useMemo(
    () =>
      state
        ? learntChoices(state.choices, set, state.attempts)
        : ({} as AlgChoices),
    [state, set],
  );

  // The group's cases, each at the angles that show it; null for All and other sets.
  const within = useMemo(
    () =>
      pll && list && choice && choice !== "all"
        ? groupAngles(list, choice)
        : null,
    [pll, list, choice],
  );

  if (!list || !state || (pll && choice === null))
    return (
      <section data-part="tr-task" data-trainer="cube" data-phase="loading">
        <p data-part="tr-note" role="status">
          {words.train.preparing}
        </p>
      </section>
    );
  return (
    <Held.Provider value={faces}>
      <Practice
        key={`${set}/${state.whole}/${pll ? choice : ""}`}
        app={app}
        set={set}
        review={false}
        cases={list}
        rows={state.rows}
        attempts={state.attempts}
        words={words}
        ru={ru}
        onOpenCase={(caseId) => {
          try {
            sessionStorage.setItem("cubehaus.train.open", caseId);
          } catch {}
          location.hash = `#/train/${set}/learn`;
        }}
        precision={view.settings.precision}
        labels={labels}
        running={view.settings.running}
        byPicture={state.byPicture}
        choices={shownChoices}
        whole={state.whole}
        split={state.split}
        paused={keysOpen}
        within={within}
        foot={foot}
        head={
          pll && choice ? (
            <LearnedGroupMenu
              app={app}
              view={view}
              t={t}
              value={choice}
              onChange={choose}
            />
          ) : undefined
        }
        onSplit={(next) => {
          setState((was) => was && { ...was, split: next });
          void stored?.set(SPLIT_KEY, next ? "on" : "off");
        }}
        onWhole={(next) => {
          setState((was) => was && { ...was, whole: next });
          void stored?.set(poolKey(set), next ? "all" : "mine");
        }}
        onShow={(picture) => {
          setState((was) => was && { ...was, byPicture: picture });
          void stored?.set(SHOW_KEY, picture ? "picture" : "scramble");
        }}
        onSaved={(rows, attempts) =>
          setState((was) => was && { ...was, rows, attempts })
        }
      />
      {keysOpen && (
        <TrainKeys
          words={words}
          ru={ru}
          back={words.train.trainers}
          onClose={() => setKeysOpen(false)}
        />
      )}
    </Held.Provider>
  );
}
