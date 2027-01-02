import type { TrainerCaseData } from "@cubehaus/algs/trainer";
import {
  type CrossColour,
  crossColourOfFace,
  isCrossColour,
} from "@cubehaus/core";
import { holdingFaces } from "@cubehaus/cube/holding";
import type { TrainerAttempt, TrainerCase } from "@cubehaus/storage";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AppView } from "../app-state";
import { byShape, groupName, shapeOf } from "../catalogue";
import { firstCollPick } from "../coll-shapes";
import { replayDrillChanges } from "../db/drill-journal";
import { asksForKeys } from "../keys/KeyLines";
import { holdWords } from "../learn/Acts";
import { holdingFor } from "../learn/held-for";
import { type Knowledge, knowledge } from "../learn/know";
import { isFluent, readSets } from "../learn/read";
import { learnWords } from "../learn/words";
import { learntChoices } from "../learnt-choices";
import { goBack } from "../navigation";
import { CaseThumb, Held } from "../screens/case-picture";
import { Practice, TrainKeys } from "../screens/Drill";
import type { Text } from "../text";
import { type AlgChoices, caseLabels, type TrainSet } from "../train-state";
import { practisedFrom } from "../weak/practice-return";
import { choicesFor, practiceSet } from "./algorithms";
import { CasePicker, groupsOf, readPick, writePick } from "./CasePicker";
import { exerciseCase, exerciseChoice } from "./exercise";
import { groupAngles } from "./look-memory";
import { Preparing } from "./Preparing";
import { LearnedGroupMenu, usePllGroup } from "./pll-groups";
import { SetupRow } from "./Setup";
import type { App } from "./shared";
import { visitCubeCase } from "./trainers-return";
import type { TrainerWords } from "./words";

/**
 * Trainers › On the cube (DESIGN.md section 14c): a scramble that sets up one case of
 * the set on the person's own cube, with a random U turn before and after, the hold and
 * release of the drill, then the case, its algorithm and the time against the usual one.
 * The drill is `Practice` in screens/Drill.tsx; its attempts are the ones the case's own
 * page and the short set keep and read. A scramble rather than a picture unless the person
 * asks for one (`trainers.cube.show`), and the whole set while none of its cases are kept
 * in turn.
 */
const SHOW_KEY = "trainers.cube.show";
// One choice of cases per set, one split, under the names an older build gave them.
const poolKey = (set: TrainSet) => `trainer.pool.${set}`;
const SPLIT_KEY = "trainer.split";
const F2L_CROSS_KEY = "trainer.f2lCross";
// The cases picked for the exercise (CasePicker.tsx).
const pickKey = (set: TrainSet) => `trainers.pick.${set}`;

type Loaded = {
  rows: TrainerCase[];
  attempts: TrainerAttempt[];
  byPicture: boolean;
  whole: boolean;
  choices: AlgChoices;
  split: boolean;
  f2lCross: CrossColour | null;
  pick: string | null;
  know: Knowledge;
  /** Not a fluent solver yet: told once what the moves over the time are for. */
  learns: boolean;
};

export function OnCube({
  app,
  view,
  words,
  set,
  t,
  group: named = null,
  aside,
}: {
  app: App;
  view: AppView;
  words: Text;
  set: TrainSet;
  /** The trainers' words: PLL's group menu. */
  t: TrainerWords;
  /** PLL: the group the address names, as written; null where it names none. */
  group?: string | null;
  /** Set once, in the drill's panel: PLL's and OLL's hand. */
  aside?: ReactNode;
}) {
  const store = app.trainer();
  const stored = app.storedSettings();
  // Until the view says so, though the store can be here a moment before: how fast the
  // person solves is read through the view, and is asked once.
  const opening = view.dbState === null;
  const ru = view.settings.language === "ru";
  const [cases, setCases] = useState<{
    set: TrainSet;
    list: readonly TrainerCaseData[];
  } | null>(null);
  const [state, setState] = useState<Loaded | null>(null);
  const [unpin, setUnpin] = useState(false);
  // What is being chosen in the open picker. The exercise takes it as the picker closes: a
  // new choice draws it anew, and the picker stands in it.
  const [picking, setPicking] = useState<string | null>(null);
  const backFromPicker = useRef(false);
  const [keysOpen, setKeysOpen] = useState(false);
  // PLL: a group of views, as in Recognise and shared with it (pll-groups.tsx).
  const pll = set === "pll";
  // PLL's group of views stays for an address that names one (a goal, a weak spot);
  // otherwise the case picker chooses the cases.
  const byView = pll && named !== null;
  const [choice, choose] = usePllGroup(app, view, "cube", named, byView);

  useEffect(() => {
    let stale = false;
    void practiceSet(set, stored).then((list) => {
      if (!stale) setCases({ set, list });
    });
    return () => {
      stale = true;
    };
  }, [set, stored]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: read once a set, with the database.
  useEffect(() => {
    let stale = false;
    setState(null);
    if (opening) return;
    if (!store) {
      setState({
        rows: [],
        attempts: [],
        byPicture: false,
        whole: true,
        choices: {},
        split: false,
        f2lCross: null,
        pick: null,
        know: knowledge([]),
        learns: false,
      });
      return;
    }
    void Promise.all([
      replayDrillChanges(store).then(() => store.cases(set)),
      store.attempts(set),
      stored?.get(SHOW_KEY) ?? null,
      exerciseChoice(poolKey(set)) ?? stored?.get(poolKey(set)) ?? null,
      choicesFor(set, stored, store),
      stored?.get(SPLIT_KEY) ?? null,
      stored?.get(F2L_CROSS_KEY) ?? null,
      stored?.get(pickKey(set)) ?? null,
      readSets(app, view, [set]),
      isFluent(app.store()),
    ]).then(
      ([
        rows,
        attempts,
        show,
        pool,
        choices,
        split,
        cross,
        pick,
        read,
        fluent,
      ]) => {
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
          pick,
          know: read.get(set)?.know ?? knowledge(attempts),
          learns: !fluent,
        });
      },
    );
    return () => {
      stale = true;
    };
  }, [store, stored, set, opening]);

  // `?` lists the drill's keys.
  useLayoutEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (asksForKeys(event)) {
        event.preventDefault();
        setKeysOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  // The colours as held; F2L on the cross colour chosen on its page.
  const ownCross = crossColourOfFace(holdingFaces(view.settings.holding).D);
  const cross = state?.f2lCross ?? ownCross;
  const holding = holdingFor(view.settings.holding, set, cross);
  const faces = useMemo(() => holdingFaces(holding), [holding]);

  const list = cases?.set === set ? cases.list : null;
  const labels = useMemo(
    () => caseLabels(set, list ?? [], words.train.skip, words.train.noEdges),
    [set, list, words.train.skip, words.train.noEdges],
  );
  const shownChoices = useMemo(
    () =>
      state
        ? learntChoices(state.choices, set, state.attempts)
        : ({} as AlgChoices),
    [state, set],
  );

  // Persist the original group ids so old selections still round-trip.
  const nameOf = useCallback((id: string) => groupName(set, id, ru), [set, ru]);
  const groups = useMemo(
    () => groupsOf(list ?? [], nameOf, labels),
    [list, nameOf, labels],
  );
  const displayGroups = useMemo(
    () =>
      groupsOf(
        (list ?? []).map((c) => ({ ...c, group: shapeOf(set, c) })),
        nameOf,
        labels,
        (c) => <CaseThumb set={set} c={c} />,
      ).sort(byShape(set)),
    [list, nameOf, labels, set],
  );
  const pickText = state?.pick ?? null;
  const chosen = useMemo(
    () =>
      (pickText === null && state && list
        ? firstCollPick(set, list, state.rows.length, state.attempts)
        : null) ?? readPick(pickText, groups),
    [pickText, groups, set, list, state],
  );
  const total = list?.length ?? 0;
  // PLL's named group: its cases, each at the angles that show it. The picker: the
  // cases chosen, at any angle; all of them is no choice at all.
  const within = useMemo(() => {
    if (byView)
      return list && choice && choice !== "all"
        ? groupAngles(list, choice)
        : null;
    return chosen.size < total
      ? new Map([...chosen].map((id) => [id, null] as const))
      : null;
  }, [byView, list, choice, chosen, total]);

  if (!list || !state || (byView && choice === null))
    return (
      <section data-part="tr-task" data-trainer="cube" data-phase="loading">
        <Preparing>{words.train.preparing}</Preparing>
      </section>
    );
  const pinned = unpin ? null : exerciseCase(set, list);
  const from = practisedFrom();
  return (
    <Held.Provider value={faces}>
      <Practice
        only={
          pinned
            ? {
                id: pinned,
                name:
                  labels.get(pinned) ??
                  list.find((c) => c.id === pinned)?.label ??
                  pinned,
                limit: 5,
                finish: from
                  ? words.mark.backTo(from.no)
                  : words.train.drillPool,
              }
            : null
        }
        onPool={() => {
          if (from) goBack();
          else setUnpin(true);
        }}
        key={`${pinned}/${set}/${state.whole}/${byView ? choice : (pickText ?? "")}`}
        app={app}
        set={set}
        cases={list}
        rows={state.rows}
        attempts={state.attempts}
        hold={holdWords(holding, learnWords[ru ? "ru" : "en"])}
        heldAs={holding}
        learns={state.learns}
        words={words}
        ru={ru}
        onOpenCase={(caseId) => {
          visitCubeCase(location.hash, set, caseId);
          location.hash = `#/train/${set}/learn`;
        }}
        precision={view.settings.precision}
        labels={labels}
        running={view.settings.running}
        byPicture={state.byPicture}
        choices={shownChoices}
        whole={!!pinned || state.whole}
        split={state.split}
        paused={keysOpen}
        within={pinned ? null : within}
        setup={
          !pinned && aside && <SetupRow label={t.hand.label}>{aside}</SetupRow>
        }
        head={
          pinned ? null : byView && choice ? (
            <LearnedGroupMenu
              app={app}
              view={view}
              t={t}
              value={choice}
              onChange={choose}
            />
          ) : (
            <CasePicker
              groups={displayGroups}
              chosen={picking === null ? chosen : readPick(picking, groups)}
              know={state.know}
              words={t.picker}
              back={t.title}
              title={t.sets.short[set] ?? set.toUpperCase()}
              onChange={(next) => {
                const text = writePick(next, groups);
                setPicking(text);
                void stored?.set(pickKey(set), text);
              }}
              onClosed={() => {
                if (picking === null) return;
                backFromPicker.current = true;
                setState((was) => was && { ...was, pick: picking });
                setPicking(null);
              }}
              comesBack={backFromPicker}
            />
          )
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
