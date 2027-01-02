import type { PersonalSet } from "@cubehaus/algs/base";
import {
  caseMedian,
  cllOf,
  cllPicture,
  lastSlotPictures,
  type Start,
  slotOf,
  type TrainerCaseData,
} from "@cubehaus/algs/trainer";
import {
  CROSS_COLOURS,
  type CrossColour,
  crossColourOfFace,
  faceOfCrossColour,
  formatTime,
  isCrossColour,
} from "@cubehaus/core";
import { type FaceLetter, holdingFaces } from "@cubehaus/cube/holding";
import type { TrainerAttempt } from "@cubehaus/storage";
import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { lineOf } from "../alg-line";
import { algTable } from "../alg-table";
import type { AppView } from "../app-state";
import { previewFace } from "../catalogue";
import { collNote } from "../coll-shapes";
import { writeAlgChoice } from "../db/alg-choices";
import {
  ownEntries,
  removePersonal,
  restorePersonal,
  savePersonalBatch,
} from "../db/personal-algs";
import { usePageTurn } from "../feel/page-turn";
import { learntChoices } from "../learnt-choices";
import {
  closeLevel,
  goBack,
  isInList,
  levelHere,
  nameHere,
  nameSteps,
  noteInList,
  openLevel,
  replaceRoute,
  trailHere,
  WINDOWS,
} from "../navigation";
import { lessonOf } from "../pair-lesson";
import { readOwn } from "../paste/paste-client";
import type {
  OwnAlg as OwnLine,
  OwnRecord,
  ReadMatch,
} from "../paste/paste-work";
import type { Place } from "../paste/rows";
import { useRefusal } from "../ready-lazy";
import { setups, setupUsed, useSetup } from "../scramble/setups";
import {
  AlgChoice,
  AlgLine,
  CaseTable,
  listOpen,
  SetupLine,
  startIn,
  UNDO_MS,
} from "../screens/AlgChoice";
import { Back } from "../screens/Back";
import { Choice } from "../screens/Choice";
import {
  Held,
  isF2l,
  isLastSlot,
  Picture,
  stickersAt,
} from "../screens/case-picture";
import {
  type GroupedSet,
  isGrouped,
  loadGroupedSet,
  loadPlainSet,
  type SetGroup,
} from "../screens/grouped-sets";
import { PairCards } from "../screens/PairCards";
import { PairLesson } from "../screens/PairLesson";
import { Segmented } from "../screens/Segmented";
import { TopRow } from "../screens/TopRow";
import { WayBack } from "../screens/WayBack";
import { readSession, writeSession } from "../session-keep";
import type { Text } from "../text";
import {
  type AlgChoices,
  caseLabels,
  caseNickname,
  changedNow,
  chooseAlg,
  FAMILIES,
  type Family,
  familyOf,
  groupIn,
  groupMember,
  memberOf,
  myAlg,
  plainSet,
  setWord,
  type TrainSet,
} from "../train-state";
import { choicesFor, ownOf, withOwn } from "../trainers/algorithms";
import { isMoreSet } from "../trainers/cube-sets";
import { exercisesOf } from "../trainers/exercises";
import { GuideDoor } from "../trainers/GuideDoor";
import {
  caseRoute,
  isReviewed,
  listRoute,
  reviewRoute,
  routeCase,
} from "../trainers/practice-stack";
import { answerOrigin } from "../trainers/trainers-return";
import { trainerWords } from "../trainers/words";
import {
  asideWords,
  type CubeNow,
  cubeAfter,
  cubeLost,
  cubeMet,
  cubeNow,
  cubeStill,
  cubeUnder,
  cubeWas,
  holdWords,
  kindOfSet,
  Letters,
  seenAside,
  setUpWords,
  TryPane,
  toSolved,
  useCubeAsked,
} from "./Acts";
import { AttemptFoot, useAttempt } from "./Attempt";
import {
  askFor,
  asScrambled,
  caseNote,
  caseView,
  pictureNow,
  plainMoves,
} from "./algs";
import { keepsTurn, pictureStart } from "./case-moves";
import { Glyph } from "./Glyph";
import { f2lCrossKey, holdingFor } from "./held-for";
import {
  changeTry,
  keepTry,
  type ManyMarked,
  manyMarked,
  mark,
  markMany,
  settled,
  takeBackTry,
  tryOf,
} from "./keep";
import {
  dayStart,
  failed,
  isTrouble,
  KNOWS,
  type Know,
  type Knowledge,
  type Only,
  RESTS_AT,
  rightToday,
  type Said,
  TROUBLES,
} from "./know";
import { leadingMoves } from "./leading";
import { MarkMany } from "./MarkMany";
import { OwnAlg } from "./OwnAlg";
import { PartTools, usePartKeys } from "./PartTools";
import { noteOpened, partOf } from "./part-place";
import { IDEAS, type IdeaId, ideaKnow, ideaMet } from "./parts";
import { CubePicture, KnowPicture } from "./pictures";
import { ideaCase } from "./plan";
import { type App, isSwift, knowSet, readSets } from "./read";
import { runRoute } from "./routes";
import { CaseStage, type Play, usePlay } from "./Stage";
import {
  firstCases,
  groupNameOf,
  groupTitleOf,
  ROUTE_SETS,
  startsHere,
  titleOf,
  wallGroups,
} from "./sets";
import { type MissedCase, type SlowCase, slowIn, usualOf } from "./slow";
import { alone, type LearnWords, learnWords } from "./words";
import "../design/sheet.css";
import "../design/safe-area.css";
import "../design/train.css";
import "../design/choice.css";
import "./learn.css";

/** F2L's pictures and moves on another cross colour (`trainer.f2lCross`). */

/** Whether the address in view is this set's list, one of its groups or one of its cases. */
const ofSet = (set: TrainSet): boolean => {
  const { hash } = location;
  const list = listRoute(set);
  return hash === list || hash.startsWith(`${list}/`);
};

/**
 * A part of what there is to learn (DESIGN.md section 14c): every case of a set, drawn as
 * far as it is known, in the order it is learnt; over them what has to be understood
 * first, under them the exercises for speed. A case opens on its own screen: see it, try
 * it on the cube, say how it went. One filled plate runs the short set of the part.
 */
export function parsePart(hash: string): {
  set: TrainSet;
  group: string | null;
} {
  const [, , set, , group] = hash.split("/");
  const known = ROUTE_SETS.includes(set as TrainSet)
    ? (set as TrainSet)
    : "pll";
  return { set: known, group: groupIn(known, group) };
}

const wideLearn = () => matchMedia("(min-width: 900px)");
const isWideLearn = () => wideLearn().matches;
/** Each set's case left open (sessionStorage). */
/** How wide a case's name is at the most, em of its own size; its words can part. */
const nameWidth = (name: string) =>
  Math.max(
    ...name
      .split(" ")
      .map((word) =>
        [...word].reduce(
          (sum, letter) =>
            sum +
            (/[MWmw]/.test(letter)
              ? letter === "w"
                ? 0.75
                : 0.88
              : /[IJijlrtf']/.test(letter)
                ? 0.36
                : /[A-Z]/.test(letter)
                  ? 0.7
                  : /\d/.test(letter)
                    ? 0.63
                    : 0.57),
          0,
        ),
      ),
  );

const caseKey = (set: TrainSet) => `cubehaus.train.case.${set}`;
function watchWideLearn(change: () => void) {
  const media = wideLearn();
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

/** The list under a case that has gone to another slot of F2L, and that slot's set. */
let followed: { at: number; set: TrainSet } | null = null;
const isF2lList = (route: string) =>
  ROUTE_SETS.some((set) => isF2l(set) && listRoute(set) === route);

type PairSwitch = {
  set: TrainSet;
  id: string;
  listY: number;
  panelY: number;
  focus: boolean;
};

/** A case opened to be tried at once (an address of the old drill of one case). */
const TRY_KEY = "cubehaus.case.try";
export const askTry = (id: string) => writeSession(TRY_KEY, id);
const takeTry = (): string | null => {
  const id = readSession(TRY_KEY);
  if (id) writeSession(TRY_KEY, null);
  return id;
};

type Removed = {
  set: TrainSet;
  caseId: string;
  moves: string;
  was: Record<string, string>;
  main: boolean;
};
type Read = {
  set: TrainSet;
  tries: readonly TrainerAttempt[];
  inTurn: ReadonlySet<string>;
  said: ReadonlyMap<string, Said>;
  fluent: boolean;
  swift: boolean;
  /** F2L: a case of another of the four slots was tried or told. */
  begun: boolean;
};

export function Part({
  app,
  view,
  words,
  route,
}: {
  app: App;
  view: AppView;
  words: Text;
  route: string;
}) {
  const ru = view.settings.language === "ru";
  const t = learnWords[ru ? "ru" : "en"];
  const lesson = lessonOf(route);
  const parsed = parsePart(route);
  const { group } = parsed;
  const set = lesson?.set ?? parsed.set;
  const [loaded, setLoaded] = useState<{
    set: TrainSet;
    cases: readonly TrainerCaseData[];
  }>();
  // Slot ids are storage keys, not separate lists to navigate. Keep the open number,
  // scroll position and keyboard across a change of slot.
  const [pairSwitch, setPairSwitch] = useState<PairSwitch | null>(null);
  // A set of groups: its index (the first list), then a group's algorithms as asked for.
  const [index, setIndex] = useState<GroupedSet | null>(null);
  const [groupData, setGroupData] = useState<
    ReadonlyMap<string, readonly TrainerCaseData[]>
  >(new Map());
  const refused = useRefusal();
  useEffect(() => {
    let stale = false;
    const lost = (error: unknown) => {
      if (!stale) refused(error);
    };
    if (isGrouped(set))
      void loadGroupedSet(set).then((found) => {
        if (stale) return;
        setGroupData(new Map());
        setIndex(found);
      }, lost);
    else
      void loadPlainSet(set).then((cases) => {
        if (!stale) setLoaded({ set, cases });
      }, lost);
    return () => {
      stale = true;
    };
  }, [set, refused]);
  const store = app.trainer();
  const stored = app.storedSettings();
  const [read, setRead] = useState<Read | null>(null);
  // The algorithm each case is learnt with, when not the best one (`trainer.algs`).
  const [choices, setChoices] = useState<AlgChoices>({});
  // The person's own algorithms for the set, stored apart and read for their cases in the
  // paste worker; `ownRead` reads them again after one is taken away.
  const [own, setOwn] = useState<{
    set: TrainSet;
    algs: readonly OwnLine[];
  } | null>(null);
  const [ownRead, setOwnRead] = useState(0);
  // An own algorithm just taken away: Undo stands under its case's list for a while.
  const [removed, setRemoved] = useState<Removed | null>(null);
  useEffect(() => {
    if (!removed) return;
    const gone = setTimeout(() => setRemoved(null), UNDO_MS);
    return () => clearTimeout(gone);
  }, [removed]);
  useEffect(() => {
    if (!stored || ownRead < 0) return;
    let stale = false;
    void ownEntries(stored)
      .then((all) => readOwn(all.filter(ownOf(set))))
      .catch(() => [])
      .then((algs) => {
        if (!stale) setOwn({ set, algs });
      });
    return () => {
      stale = true;
    };
  }, [stored, set, ownRead]);
  // F2L on a chosen cross colour: the whole cube turned so that colour is at the bottom,
  // so every picture recolours by one rotation and each case keeps its slot.
  const [f2lCross, setF2lCross] = useState<CrossColour | null>(null);
  const ownCross = crossColourOfFace(holdingFaces(view.settings.holding).D);
  const cross = f2lCross ?? ownCross;
  const holding = holdingFor(view.settings.holding, set, cross);
  const faces = useMemo(() => holdingFaces(holding), [holding]);

  // Until the view says so, though the store can be here a moment before: how fast the
  // person solves is read through the view, and is asked once.
  const opening = view.dbState === null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the view is asked once a set.
  useEffect(() => {
    let stale = false;
    if (opening) return;
    if (!store) {
      setRead({
        set,
        tries: [],
        inTurn: new Set(),
        said: new Map(),
        fluent: false,
        swift: false,
        begun: false,
      });
      return;
    }
    void settled()
      .then(() =>
        Promise.all([
          // As every screen reads a set, so no two of them disagree.
          readSets(app, view, isF2l(set) ? FAMILIES.f2l.members : [set]),
          choicesFor(set, stored, store),
          stored?.get(f2lCrossKey) ?? null,
          isSwift(app.store()),
        ]),
      )
      .then(([sets, algs, crossWas, swift]) => {
        const mine = sets.get(set);
        if (stale || !mine) return;
        setRead({
          set,
          tries: mine.tries,
          inTurn: mine.inTurn,
          said: mine.said,
          fluent: mine.fluent,
          swift,
          begun: [...sets.values()].some(
            (each) =>
              each.set !== set &&
              (each.inTurn.size > 0 ||
                [...each.said.values()].some(({ as }) => as !== "new")),
          ),
        });
        setChoices(algs);
        setF2lCross(isCrossColour(crossWas) ? crossWas : null);
      });
    return () => {
      stale = true;
    };
  }, [store, stored, set, opening]);
  const here = read?.set === set ? read : null;
  const know = useMemo(
    () =>
      here
        ? knowSet(set, here.tries, here.inTurn, here.said, here.fluent).know
        : null,
    [set, here],
  );

  const keys = usePartKeys(words, t);
  useEffect(() => {
    const part = partOf(set);
    if (part) noteOpened(part, false);
  }, [set]);

  // A group is a level over its first list: an entry of its own. Another set is another
  // face of the one screen: the address is replaced.
  const toSet = (next: TrainSet) => replaceRoute(listRoute(next));
  // The case went to another slot: the list it was opened from is met in that slot, with
  // what was said there on its tile.
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked again at every step.
  useLayoutEffect(() => {
    if (!followed || trailHere().here.at !== followed.at) return;
    const { set: to } = followed;
    followed = null;
    if (to !== set && familyOf(set) === "f2l") replaceRoute(listRoute(to));
  }, [set, route]);
  const grouped = index?.set === set ? index : null;
  useEffect(() => {
    if (!grouped || group === null || groupData.has(group)) return;
    let stale = false;
    void grouped.loadGroup(group).then((found) => {
      if (!stale) setGroupData((was) => new Map(was).set(group, found));
    });
    return () => {
      stale = true;
    };
  }, [group, grouped, groupData]);
  // A link that names a case and not its group: the case stands in its group all the same.
  useLayoutEffect(() => {
    const id = routeCase(route);
    const from = id && group === null ? grouped?.groupOf.get(id) : undefined;
    if (id && from && ofSet(set)) replaceRoute(caseRoute(set, from, id));
  }, [route, group, grouped, set]);
  const openGroup = grouped?.groups.find((g) => g.id === group) ?? null;
  const groupLoaded = group === null || groupData.has(group);
  const shipped = useMemo(() => {
    if (!isGrouped(set)) return loaded?.set === set ? loaded.cases : null;
    if (!grouped) return null;
    return openGroup
      ? (groupData.get(openGroup.id) ?? openGroup.cases)
      : grouped.listed;
  }, [set, loaded, grouped, openGroup, groupData]);
  // The person's own algorithms join their cases' lists after the shipped ones.
  const ownAlgs = own?.set === set ? own.algs : null;
  // AlgChoice keeps the opening order for the whole visit. Include saved lines
  // before mounting it, even when the worker finishes after the catalogue.
  const cases = useMemo(() => {
    if (!shipped || !stored) return shipped;
    return ownAlgs ? withOwn(shipped, ownAlgs) : null;
  }, [shipped, stored, ownAlgs]);
  const ownKeys = useMemo(
    () => new Set(ownAlgs?.map((a) => `${a.caseId}/${a.moves}`)),
    [ownAlgs],
  );
  const labels = useMemo(
    () => caseLabels(set, cases ?? [], words.train.skip, words.train.noEdges),
    [set, cases, words.train.skip, words.train.noEdges],
  );
  // What each case shows: the person's own choice, else the algorithm they learnt it with.
  const tries = here?.tries ?? [];
  const learnt = useMemo(() => learntChoices({}, set, tries), [set, tries]);
  const shownChoices = useMemo(
    () => learntChoices(choices, set, tries),
    [choices, set, tries],
  );

  const setName = (id: TrainSet) => titleOf(id, words);
  // What this screen is called on the way back of the next one: the case, the group or the
  // set; and, for a link opened cold, what the levels under it are called.
  const stepName = (of: string): string | undefined => {
    const to = lessonOf(of)?.set ?? parsePart(of).set;
    if (!of.startsWith("#/train/") || to !== set) return undefined;
    const id = lessonOf(of)?.id ?? routeCase(of);
    if (id !== null) return labels.get(id);
    const at = parsePart(of).group;
    return at !== null && isGrouped(set)
      ? groupTitleOf(set, at, words)
      : setName(set);
  };
  const ownName = stepName(route);
  const nameOfStep = useRef(stepName);
  nameOfStep.current = stepName;
  useLayoutEffect(() => {
    if (location.hash !== route) return;
    if (ownName) nameHere(ownName);
    nameSteps((of) => nameOfStep.current(of));
  }, [route, ownName]);

  /** Many words tapped at once can be taken back; one is told again by its own row. */
  const where = `${set}/${group}`;
  const say = (ids: readonly string[], as: Know, many = false) => {
    if (!here) return;
    const said = many
      ? markMany(app, where, set, ids, as, here)
      : mark(app, set, ids, as, here.said, here.inTurn).said;
    setRead({
      ...here,
      said: new Map([...here.said, ...ids.map((id) => [id, said] as const)]),
      inTurn:
        as === "new"
          ? new Set([...here.inTurn].filter((id) => !ids.includes(id)))
          : new Set([...here.inTurn, ...ids]),
    });
  };
  const marked = manyMarked(app, where);
  const unsay = () => {
    if (!here || !marked) return;
    const { ids, was } = marked;
    // A case tried since the mark stays in turn, including a try still being saved.
    const tried = new Set(
      here.tries
        .filter((each) => each.at > marked.at)
        .map((each) => each.caseId),
    );
    const said = new Map(here.said);
    const inTurn = new Set(here.inTurn);
    for (const id of ids) {
      const word = was.said.get(id);
      if (word) said.set(id, word);
      else said.delete(id);
      if (was.inTurn.has(id) || tried.has(id)) inTurn.add(id);
      else inTurn.delete(id);
    }
    void marked.undo(tried);
    setRead({ ...here, said, inTurn });
  };
  return (
    <Held.Provider value={faces}>
      <main
        data-no-timer=""
        data-look="page"
        data-part="train"
        data-mode="learn"
      >
        {cases === null || here === null || know === null ? (
          // Its name and the way back stand at once; the cases come into their place.
          <div data-part="train-learn">
            <section data-part="train-cases">
              <div data-part="part-head">
                <TopRow data-part="part-way">
                  <WayBack data-action="train-close" />
                </TopRow>
                <div data-part="part-title">
                  <h1>{setName(set)}</h1>
                </div>
              </div>
            </section>
          </div>
        ) : (
          <Wall
            pairSwitch={pairSwitch?.set === set ? pairSwitch : null}
            onPairSwitch={setPairSwitch}
            key={lesson ? route : set}
            set={set}
            name={
              openGroup ? groupTitleOf(set, openGroup.id, words) : setName(set)
            }
            whole={
              openGroup ? groupNameOf(set, openGroup.id, words) : setName(set)
            }
            cases={cases}
            index={
              grouped && {
                groups: grouped.groups,
                open: openGroup,
                loading: !groupLoaded,
                nameOf: (id) => groupTitleOf(set, id, words),
                onGroup: (id) => {
                  location.hash = listRoute(set, id);
                },
              }
            }
            know={know}
            said={here.said}
            fluent={here.fluent}
            swift={here.swift}
            begun={here.begun}
            holding={holding}
            onKeys={keys.show}
            onKnow={say}
            marked={marked}
            onUndo={unsay}
            onTry={(c, worked, ms, setup, retold) => {
              const attempt = tryOf({
                set,
                caseId: c.id,
                ms,
                worked,
                setup,
                before: here.tries,
              });
              // After a word tapped since, it is a new try: the last thing done counts.
              if (retold && (here.said.get(c.id)?.at ?? 0) <= retold.at) {
                const { missed, grade } = attempt;
                const changed = { ...retold, missed, grade };
                setRead({
                  ...here,
                  tries: [...here.tries, changed],
                  inTurn: new Set([...here.inTurn, c.id]),
                });
                void changeTry(app, changed).catch(() => undefined);
                return changed;
              }
              setRead({
                ...here,
                tries: [...here.tries, attempt],
                inTurn: new Set([...here.inTurn, c.id]),
              });
              void keepTry(app, attempt).catch(() => undefined);
              return attempt;
            }}
            onTakeBack={(attempt, inTurn) => {
              setRead({
                ...here,
                tries: here.tries.filter((each) => each.id !== attempt.id),
                inTurn: inTurn
                  ? here.inTurn
                  : new Set(
                      [...here.inTurn].filter((id) => id !== attempt.caseId),
                    ),
              });
              void takeBackTry(app, attempt).catch(() => undefined);
            }}
            inTurn={here.inTurn}
            onView={() => app.activity.note("algorithmsViewed")}
            attempts={tries}
            view={view}
            words={words}
            t={t}
            paused={keys.open}
            labels={labels}
            choices={shownChoices}
            learnt={learnt}
            onChoose={(c, moves) => {
              const key = `${set}/${c.id}`;
              const at = Date.now();
              setChoices((was) =>
                changedNow(was, chooseAlg(was, set, c, moves, learnt), key, at),
              );
              if (!stored) return;
              const mine = chooseAlg({}, set, c, moves, learnt)[key];
              writeAlgChoice(stored, key, mine ?? null);
              app.activity.note("algorithmsMarked");
            }}
            own={ownKeys}
            ownRecords={async () => (stored ? await ownEntries(stored) : [])}
            onUseOwn={async (c, match) => {
              if (!stored) return;
              const at = Date.now();
              // The very line, or one that reads like it, may stand in the list already.
              const theirs = c.algs.find(
                (alg) =>
                  match.set === set &&
                  (alg.moves === match.moves ||
                    alg.aliases?.includes(match.moves)),
              );
              const moves = theirs?.moves ?? match.moves;
              const key = `${match.set}/${match.caseId}`;
              const here = `${set}/${c.id}`;
              const shipped =
                match.set === set
                  ? chooseAlg({}, set, c, moves, learnt)[key]
                  : moves;
              // Kept in this very turn, both: the page may be closed before they are saved.
              writeAlgChoice(stored, key, shipped ?? null);
              if (here !== key) writeAlgChoice(stored, here, null);
              if (!match.known && !match.mine) {
                await savePersonalBatch(
                  stored,
                  [{ set: match.set, caseId: match.caseId, moves }],
                  at,
                );
                const all = await ownEntries(stored);
                setOwn({ set, algs: await readOwn(all.filter(ownOf(set))) });
              }
              setChoices((was) => {
                const { [key]: _, ...none } = was;
                const next = changedNow(
                  was,
                  shipped ? { ...none, [key]: shipped } : none,
                  key,
                  at,
                );
                // Anti-CLL plays CLL's, so a choice of its own would stand over it.
                if (here === key) return next;
                const { [here]: __, ...follows } = next;
                return changedNow(next, follows, here, at);
              });
              app.activity.note("algorithmsMarked");
            }}
            undoOwn={
              removed?.set === set && stored
                ? {
                    caseId: removed.caseId,
                    run: () => {
                      const { caseId, moves, was, main } = removed;
                      setRemoved(null);
                      void restorePersonal(stored, was)
                        .then(() => {
                          setOwnRead((n) => n + 1);
                          if (!main) return;
                          const key = `${set}/${caseId}`;
                          const at = Date.now();
                          setChoices((all) =>
                            changedNow(all, { ...all, [key]: moves }, key, at),
                          );
                          writeAlgChoice(stored, key, moves);
                        })
                        .catch(() => undefined);
                    },
                  }
                : null
            }
            onRemoveOwn={(c, moves) => {
              if (!stored) return;
              const key = `${set}/${c.id}`;
              const main = shownChoices[key] === moves;
              if (main) {
                const at = Date.now();
                setChoices((was) => {
                  const next = { ...was };
                  delete next[key];
                  return changedNow(was, next, key, at);
                });
                writeAlgChoice(stored, key, null);
              }
              void removePersonal(stored, {
                set: set as PersonalSet,
                caseId: c.id,
                moves,
              })
                .then((was) => {
                  setOwnRead((n) => n + 1);
                  setRemoved({ set, caseId: c.id, moves, was, main });
                })
                .catch(() => undefined);
            }}
            cross={isF2l(set) ? cross : null}
            crossOrder={crossOrder(ownCross)}
            onCross={(next) => {
              setF2lCross(next);
              void stored?.set(f2lCrossKey, next);
            }}
            onMember={(f, next) => {
              void stored?.set(FAMILIES[f].key, next);
              toSet(memberOf(f, next as never));
            }}
          />
        )}
      </main>
      {keys.sheet}
    </Held.Provider>
  );
}

function Wall({
  pairSwitch,
  onPairSwitch,
  set,
  name,
  whole,
  cases,
  know,
  said,
  fluent,
  swift,
  begun,
  holding,
  onKeys,
  onKnow,
  marked,
  onUndo,
  onTry,
  onTakeBack,
  inTurn,
  attempts,
  view,
  words,
  t,
  paused,
  labels,
  onView,
  choices,
  learnt,
  onChoose,
  onMember,
  cross,
  crossOrder: order,
  onCross,
  index,
  own,
  ownRecords,
  onUseOwn,
  onRemoveOwn,
  undoOwn,
}: {
  /** The person's own algorithms as they are stored, for what is typed to be read with. */
  ownRecords(): Promise<readonly OwnRecord[]>;
  /** One typed on a case's page, kept and made theirs. */
  onUseOwn(c: TrainerCaseData, match: ReadMatch): Promise<void>;
  pairSwitch: PairSwitch | null;
  onPairSwitch: (value: PairSwitch | null) => void;
  /** An own algorithm just removed, and the way to put it back. */
  undoOwn: { caseId: string; run(): void } | null;
  /** The person's own algorithms, `caseId/moves`. */
  own: ReadonlySet<string>;
  onRemoveOwn(c: TrainerCaseData, moves: string): void;
  /** F2L: the cross colour the pictures are drawn for, and the order a press steps in. */
  cross: CrossColour | null;
  crossOrder: readonly CrossColour[];
  onCross(next: CrossColour): void;
  /**
   * A set of groups has two levels: its groups as tiles, then the open group's cases
   * (`cases`) in the list's place. Null for every other set.
   */
  index: {
    groups: readonly SetGroup[];
    open: SetGroup | null;
    /** The open group's algorithms are on their way. */
    loading: boolean;
    nameOf(id: string): string;
    onGroup(id: string): void;
  } | null;
  onView(): void;
  set: TrainSet;
  /** The set's name, or the open group's. */
  name: string;
  /** The same for the step on, which stands alone: `ZBLL T`. */
  whole: string;
  cases: readonly TrainerCaseData[];
  know: Knowledge;
  said: ReadonlyMap<string, Said>;
  /** A solver whose pairs need no lesson: the hands' own spelling, and the clock. */
  fluent: boolean;
  /** Solves too quick for the short path of OLL and PLL. */
  swift: boolean;
  /** F2L: something in another slot is known or being learnt. */
  begun: boolean;
  /** The cube as its pictures are drawn here. */
  holding: string;
  /** The list of keys. */
  onKeys(): void;
  /** A word tapped for some cases; gives back the way to undo it. */
  onKnow(ids: readonly string[], as: Know, many?: boolean): void;
  marked: ManyMarked | null;
  onUndo(): void;
  onTry(
    c: TrainerCaseData,
    worked: boolean,
    ms: number,
    setup: string,
    /** The same try, told again after its answer was taken back. */
    retold: TrainerAttempt | undefined,
  ): TrainerAttempt;
  /** An answer is taken back: the case is as it was before it. */
  onTakeBack(attempt: TrainerAttempt, inTurn: boolean): void;
  inTurn: ReadonlySet<string>;
  attempts: readonly TrainerAttempt[];
  view: AppView;
  words: Text;
  t: LearnWords;
  paused: boolean;
  /** Each case's name (F2L numbered in the learner's order). */
  labels: ReadonlyMap<string, string>;
  choices: AlgChoices;
  /** The algorithm each case was learnt with, where that is not its default. */
  learnt: AlgChoices;
  onChoose(c: TrainerCaseData, moves: string): void;
  /** A family's member: F2L's slot. */
  onMember(family: Family, choice: string): void;
}) {
  const ru = words.language === "ru";
  const { precision, running } = view.settings;
  const labelOf = (c: TrainerCaseData) => labels.get(c.id) ?? c.label;
  /** The case whose algorithm was chosen here, while it is open. */
  const [switched, setSwitched] = useState<string | null>(null);
  const family = familyOf(set);
  // Under its group's heading, or where every name is the set's own word and a number
  // (`SB 12`), a case's tile is named by its number alone.
  const numbered =
    index !== null ||
    new Set(cases.map((c) => labelOf(c).replace(/ ?\d+$/, ""))).size === 1;
  const tileLabel = (c: TrainerCaseData) =>
    numbered ? groupMember(labelOf(c)) : labelOf(c);
  // The set's longest name sets the size of them all where the cells are narrow.
  const nameEms = Math.max(1, ...cases.map((c) => nameWidth(tileLabel(c))));
  // The first list of a set of groups: no cases yet.
  const levelOne = index !== null && index.open === null;
  const openGroup = index?.open ?? null;
  const groupAt = openGroup?.id ?? null;
  const lesson = lessonOf(location.hash);
  // Asked once a visit: a case marked known here moves no case under the finger.
  const [starter] = useState(() => startsHere(set, cases, know.of, swift));
  const every = useMemo(
    () => wallGroups(set, cases, ru, t, starter),
    [set, cases, ru, t, starter],
  );
  // The words over the cases show only those of one word; they change nothing.
  const [chosen, setOnly] = useState<Only | null>(() =>
    shownOnly?.set === set ? shownOnly.only : null,
  );
  // What goes slowly here, and what goes wrong (slow.ts): two more of those words, where
  // there is anything to show by them.
  const slow = useMemo(
    () => slowIn({ set, cases, choices }, attempts, said),
    [set, cases, choices, attempts, said],
  );
  const troubles = TROUBLES.filter((as) => slow[as].size > 0);
  const only = isTrouble(chosen) && !troubles.includes(chosen) ? null : chosen;
  const groups = useMemo(
    () =>
      only
        ? every
            .map((group) => ({
              ...group,
              cases: group.cases.filter((c) =>
                isTrouble(only) ? slow[only].has(c.id) : know.of(c.id) === only,
              ),
            }))
            .filter((group) => group.cases.length > 0)
        : every,
    [every, only, know, slow],
  );
  // A trainer's link to a case (`cubehaus.train.open`) opens it here, once; otherwise
  // the case left open in this set.
  const [open, setOpen] = useState<string | null>(() => {
    const asked = readSession("cubehaus.train.open");
    if (asked) writeSession("cubehaus.train.open", null);
    const wanted =
      routeCase(location.hash) ??
      lesson?.id ??
      answerOrigin(location.hash)?.caseId ??
      asked ??
      pairSwitch?.id ??
      // Beside the list the case last open is open again; on a phone the list's address
      // is the list.
      (isWideLearn() ? readSession(caseKey(set)) : null);
    return wanted && cases.some((c) => c.id === wanted) ? wanted : null;
  });
  const current = cases.find((c) => c.id === open) ?? null;
  const pairFaces = useContext(Held);
  const top =
    trainerWords[ru ? "ru" : "en"].colour[(pairFaces?.U ?? "U") as FaceLetter];
  // Where the person's own algorithm for a case starts: its picture stands so.
  const mineAt = (c: TrainerCaseData): Start | undefined =>
    c.algs[0] ? startIn(set, myAlg(c, choices, set)) : undefined;

  // Narrow, the case takes the list's place: show it from its top, and on the way back
  // the list where it was left.
  const listScroll = useRef(pairSwitch?.listY ?? 0);
  const caseTitle = useRef<HTMLHeadingElement>(null);
  const wide = useSyncExternalStore(watchWideLearn, isWideLearn);
  const casePanel = useRef<HTMLElement>(null);
  /** On a phone what scrolls of the case, between the way back and the next step. */
  const caseRoom = useRef<HTMLDivElement>(null);
  const pages = useRef<HTMLDivElement>(null);
  const openTile = useRef<HTMLButtonElement>(null);
  const caseTabIndex = wide ? -1 : undefined;

  // Insert the side panel after the open tile.
  const tabThroughCase = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (!wide || event.key !== "Tab" || event.defaultPrevented) return;
    const controls = Array.from(
      // Of the algorithms the marked one alone is a stop; the arrows go through the rest.
      casePanel.current?.querySelectorAll<HTMLElement>(
        "button:enabled:not([aria-checked='false']), a[href], textarea",
      ) ?? [],
    ).filter((stop) => stop.getClientRects().length > 0);
    const stops: (EventTarget | null)[] = [openTile.current, ...controls];
    const at = stops.indexOf(event.target);
    const next = stops[at + (event.shiftKey ? -1 : 1)];
    if (at < 0 || !(next instanceof HTMLElement)) return;
    event.preventDefault();
    next.focus();
  };
  // On a phone an open case is a level of its own over the list: an entry in the history,
  // so Back, the browser's swipe, the way back and Escape all come to the list
  // (navigation.ts `openLevel`). A case opened by its own address stands on whatever it was
  // opened from (a drill's answer, a link).
  const named = lesson?.id ?? routeCase(location.hash);
  const cameTo = useRef(
    open !== null &&
      !isInList() &&
      (named === open || answerOrigin(location.hash)?.caseId === open)
      ? trailHere().here.at
      : null,
  );
  /** The entry in view is the open case's own: closing it is going back. */
  const caseIsStep = () =>
    // Opened from another screen (Find, or the end of a set), beside the list too:
    // closing it leads where the person came from.
    levelHere() === "case" ||
    levelHere() === "try" ||
    cameTo.current === trailHere().here.at;
  useLayoutEffect(() => {
    // A link to another case of the list while one is open.
    if (named && cases.some((c) => c.id === named)) setOpen(named);
  }, [named, cases]);
  useLayoutEffect(() => {
    if (!open || !cases.some((c) => c.id === open)) return;
    // Back has landed on another screen, and this one is drawn until that is here: the
    // address is no longer this list's to write. The case came back over it.
    if (!ofSet(set)) return;
    if (answerOrigin(location.hash)?.caseId === open) return;
    if (lessonOf(location.hash)?.id !== open)
      replaceRoute(caseRoute(set, groupAt, open));
  }, [open, set, groupAt, cases]);
  useLayoutEffect(() => {
    if (!pairSwitch) return;
    (isWideLearn() ? window : caseRoom.current)?.scrollTo({
      top: pairSwitch.panelY,
    });
    if (pairSwitch.focus)
      casePanel.current
        ?.querySelector<HTMLButtonElement>(
          '[data-action="train-slot"][aria-pressed="true"]',
        )
        ?.focus({ preventScroll: true });
    onPairSwitch(null);
  }, [pairSwitch, onPairSwitch]);
  const arrived = useRef<(() => void) | null>(null);
  const afterSheet = useRef<{
    hash: string;
    id: string | null;
    byKey: boolean;
  } | null>(null);
  const choose = (id: string | null, byKey = false) => {
    // A sheet can be gone before its entry is. Write the case on the list's
    // own entry once it is back, keeping the last press on this page.
    if (history.state?.[WINDOWS] > 0) {
      afterSheet.current = { hash: location.hash, id, byKey };
      return;
    }
    afterSheet.current = null;
    if (!id && open && caseIsStep()) goBack();
    // Beside the list another case pressed in the middle of a try.
    else if (id && id !== open) leaveTry(() => showRef.current(id, byKey));
    else show(id, byKey);
  };
  const show = (id: string | null, byKey = false) => {
    if (id && id !== open) onView();
    const narrow = matchMedia("(max-width: 899px)").matches;
    if (id && !open) listScroll.current = window.scrollY;
    if (id && !open && narrow) openLevel("case", caseRoute(set, groupAt, id));
    else if (id) {
      if (!open) noteInList(true);
      replaceRoute(caseRoute(set, groupAt, id));
    } else if (routeCase(location.hash)) replaceRoute(listRoute(set, groupAt));
    if (!id) noteInList(false);
    setOpen(id);
    writeSession(caseKey(set), id);
    const was = open;
    // As soon as the other is on the page, and once more after the browser has put back
    // the entry's own scroll.
    arrived.current = () => {
      if (narrow) window.scrollTo({ top: id ? 0 : listScroll.current });
      // Narrow, the list and the tile that had the keyboard have gone: the keyboard goes
      // into the case with it. Escape comes back to the tile.
      if (id && byKey && narrow)
        caseTitle.current?.focus({ preventScroll: true });
      // Back on the list, the keyboard is on the case it came from (beside the list too:
      // the case's column it was in has gone).
      if (!id && was) {
        const tile = document.querySelector<HTMLElement>(
          `[data-part="train-case-list"] [data-case-id="${was}"] button`,
        );
        tile?.focus({ preventScroll: true });
        // Pages may have been turned since: the list shows the case last seen.
        // (While a screen slides off to the side the window reports itself taller.)
        const tall = Math.min(window.innerHeight, window.screen.height);
        const box = tile?.getBoundingClientRect();
        if (box && (box.top < 0 || box.bottom > tall))
          window.scrollBy({ top: box.top - (tall - box.height) / 2 });
      }
    };
    if (id !== open) requestAnimationFrame(() => arrived.current?.());
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: the page has just changed.
  useLayoutEffect(() => {
    arrived.current?.();
  }, [open]);

  // Opened from Find by one of its headings, the page stands at it.
  useLayoutEffect(() => {
    const at = openedAt?.set === set ? openedAt.group : null;
    openedAt = null;
    if (at === null) return;
    const seen = requestAnimationFrame(() =>
      document
        .querySelector(`[data-part="train-group"][data-group-id="${at}"]`)
        ?.scrollIntoView({ block: "start" }),
    );
    return () => cancelAnimationFrame(seen);
  }, [set]);

  // Beside its case the list is laid out narrower: the tile pressed stays in sight, and so
  // does the one of a case come back to.
  useLayoutEffect(() => {
    if (!open || !wide) return;
    const seen = requestAnimationFrame(() =>
      openTile.current?.scrollIntoView({ block: "nearest" }),
    );
    return () => cancelAnimationFrame(seen);
  }, [open, wide]);

  /** The group in view, and a case being turned to in another of its groups. */
  const groupNow = useRef<string | null>(null);
  const turnedTo = useRef<string | null>(null);
  const chooseRef = useRef(choose);
  chooseRef.current = choose;
  const showRef = useRef(show);
  showRef.current = show;
  useEffect(() => {
    const popped = () => {
      const { hash } = location;
      const pending = afterSheet.current;
      afterSheet.current = null;
      // Gone to another screen: this one keeps what it shows until that is here.
      if (!ofSet(set)) return;
      if (pending?.hash === hash) {
        chooseRef.current(pending.id, pending.byKey);
        return;
      }
      const named = lessonOf(hash)?.id ?? routeCase(hash);
      if (named) {
        // Forward again onto the case.
        if (named !== open && cases.some((c) => c.id === named)) setOpen(named);
        return;
      }
      if (!open || answerOrigin(hash)?.caseId === open) return;
      // Turned past the group it was opened from: the list is the group last seen.
      const group = groupNow.current;
      showRef.current(null);
      if (group !== null && hash !== listRoute(set))
        replaceRoute(listRoute(set, group));
    };
    window.addEventListener("popstate", popped);
    return () => window.removeEventListener("popstate", popped);
  }, [open, cases, set]);
  useLayoutEffect(() => {
    if (!open) return;
    function back(event: KeyboardEvent) {
      if (event.key !== "Escape" || listOpen(event)) return;
      // The sheet that marks many is nearer: it closes first (MarkMany.tsx).
      if (document.querySelector('[data-part="mark-sheet"]')) return;
      // While the clock runs every key stops it (Attempt.tsx).
      if (trying.current.running) return;
      event.preventDefault();
      // The keyboard is in the field for one's own: it comes out of it first.
      if (
        event.target instanceof HTMLElement &&
        event.target.matches('[data-action="own-alg"]')
      ) {
        event.target.blur();
        return;
      }
      chooseRef.current(null);
    }
    // Captured, so it comes before the screen's own Escape, which leaves the page.
    window.addEventListener("keydown", back, true);
    return () => window.removeEventListener("keydown", back, true);
  }, [open]);

  // A group takes the list's place, shown from its top; on the way back the first
  // list stands where it was left and the keyboard is on the group it came from.
  const groupId = useId();
  const groupWas = useRef(groupAt);
  groupNow.current = groupAt;
  const groupsScroll = useRef(0);
  const groupByKey = useRef(false);
  const groupTitle = useRef<HTMLHeadingElement>(null);
  const toGroup = (id: string, byKey: boolean) => {
    groupsScroll.current = window.scrollY;
    groupByKey.current = byKey;
    index?.onGroup(id);
  };
  useLayoutEffect(() => {
    const was = groupWas.current;
    groupWas.current = groupAt;
    if (was === groupAt || turnedTo.current) {
      turnedTo.current = null;
      return;
    }
    setOpen(null);
    if (groupAt !== null) {
      window.scrollTo({ top: 0 });
      // The tile that had the keyboard has gone: the keyboard goes into the group.
      if (groupByKey.current)
        groupTitle.current?.focus({ preventScroll: true });
      groupByKey.current = false;
      return;
    }
    window.scrollTo({ top: groupsScroll.current });
    document
      .querySelector<HTMLElement>(
        `[data-part="train-case-list"] [data-group="${was}"] button`,
      )
      ?.focus({ preventScroll: true });
  }, [groupAt]);
  useLayoutEffect(() => {
    // With a case open, Escape closes the case first (above).
    if (groupAt === null || open) return;
    function back(event: KeyboardEvent) {
      if (event.key !== "Escape" || listOpen(event)) return;
      event.preventDefault();
      goBack();
    }
    window.addEventListener("keydown", back, true);
    return () => window.removeEventListener("keydown", back, true);
  }, [groupAt, open]);

  // The try of the open case (Attempt.tsx). A right one asks for the case again until it
  // rests for the day, then the next one comes; a miss shows the moves.
  const [asked] = useState(takeTry);
  const [round, setRound] = useState<{
    id: string | null;
    n: number;
    retold?: TrainerAttempt | undefined;
  }>({ id: asked, n: 0 });
  /** The answer just given on this case, and the cube before it: it can be taken back. */
  const [slip, setSlip] = useState<{
    attempt: TrainerAttempt;
    cube: CubeNow;
    /** The case was in turn before the try. */
    inTurn: boolean;
  } | null>(null);
  // Left, a case is over with: opened again it is shown, and nothing told of it is asked anew.
  const openWas = useRef(open);
  useLayoutEffect(() => {
    const left = openWas.current;
    openWas.current = open;
    if (left !== null && left !== open) setSwitched(null);
    if (left !== null && left !== open)
      setRound((was) => (was.id === left ? { id: null, n: 0 } : was));
  }, [open]);
  /** A word tapped after an answer stands, so that answer is no longer taken back. */
  const tell = (ids: readonly string[], as: Know, many?: boolean) => {
    if (slip && ids.includes(slip.attempt.caseId)) setSlip(null);
    onKnow(ids, as, many);
  };
  const shown = current
    ? caseView(
        set,
        current,
        choices,
        (moves) => own.has(`${current.id}/${moves}`),
        !fluent,
      )
    : null;
  const ask = current && shown ? askFor(set, current, shown) : null;
  // A page left open overnight begins the new day's count with the first thing pressed.
  const day = dayStart(Date.now());
  const right = useMemo(() => rightToday(attempts, day), [attempts, day]);
  /** How the last try left the person's cube, whichever case it was. */
  const [cube, setCube] = useState<CubeNow>(cubeMet);
  // Another case: the scramble of one left unanswered may be on the cube.
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked as the case changes.
  useLayoutEffect(() => setCube(cubeNow()), [open]);
  /** What to do once the try over the page has closed: its entry goes first. */
  const afterTry = useRef<(() => void) | null>(null);
  const leaveTry = (then: () => void) => {
    // Pressed twice before the entry has gone: one step back, and the last press counts.
    if (afterTry.current) {
      afterTry.current = then;
      return;
    }
    afterTry.current = closeLevel("try") ? then : null;
    if (!afterTry.current) then();
  };
  /** The try's entry; while the last one is still on its way out, after it has gone. */
  const enterTry = () => {
    if (afterTry.current) afterTry.current = () => openLevel("try");
    else openLevel("try");
  };
  const stay = () => {};
  const retold = round.id === open ? round.retold : undefined;
  // An answer uses a scramble up, right or not: the next try has another.
  const [uses, setUses] = useState(0);
  const drawn = useSetup(ask && !retold ? ask : null, `${open}/${uses}`);
  const scramble = retold?.scramble ?? drawn.scramble;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a scramble shown is what asks for the next.
  useEffect(() => {
    if (ask && drawn.scramble) setups().prepare(ask);
  }, [drawn.scramble]);
  const playing = useRef<Play | null>(null);
  const attempt = useAttempt({
    key: `${set}/${open}/${round.id === open ? round.n : 0}`,
    first: round.id !== null && round.id === open ? "try" : "see",
    timed:
      current !== null &&
      (know.of(current.id) === "known" ||
        attempts.some((each) => each.caseId === current.id && !failed(each))),
    answered: retold?.execMs,
    paused: paused || current === null || !shown?.alg,
    ready: scramble !== null || ask === null,
    onPlay: () => playing.current?.play(),
    onStep: (by) => playing.current?.step(by),
    // A try is a level over the case: Back from it comes to the case.
    onTry: () => {
      setCube(cubeStill());
      setRound((was) => (was.retold ? { id: was.id, n: was.n } : was));
      enterTry();
      playing.current?.stop();
      // A new step begins at its top, however far down the list its button was pressed.
      caseRoom.current?.scrollTo({ top: 0 });
    },
    onSee: () => {
      leaveTry(stay);
      playing.current?.play();
    },
    onSaid: (worked, ms) => {
      if (!current || !shown) return;
      setupUsed();
      setUses((n) => n + 1);
      const kept = onTry(current, worked, ms, scramble ?? "", round.retold);
      setSlip({ attempt: kept, cube, inTurn: inTurn.has(current.id) });
      play.stop();
      setCube(
        worked
          ? cubeAfter(set, current.id, scramble ?? "", played)
          : cubeLost(set),
      );
      // Counted now: the day may have turned since the last answer.
      const done =
        (rightToday(attempts, Date.now()).get(current.id) ?? 0) +
        (worked ? 1 : 0);
      // Missed: the same case, its moves played, and then once more.
      if (!worked) {
        setRound((was) => ({ id: was.id, n: was.n }));
        attempt.see();
      } else if (done >= RESTS_AT) {
        // Enough for today: the case the person chose stays, the next one is theirs to turn to.
        setRound({ id: null, n: 0 });
        attempt.leave();
        leaveTry(stay);
      } else setRound((was) => ({ id: current.id, n: was.n + 1 }));
    },
  });
  // Shown, the case is as its list has it; tried, it is the scramble's.
  // To a fluent person its page shows how to set the case up too, and it can be made there.
  const pageSetup =
    fluent && current && shown
      ? leadingMoves(set, current, shown.setup, shown.alg, (moves) =>
          own.has(`${current.id}/${moves}`),
        )
      : (shown?.setup ?? "");
  useCubeAsked(
    set,
    attempt.act === "try" ? scramble : fluent ? pageSetup : null,
  );
  const setup = (attempt.act === "try" && scramble) || pageSetup;
  const played = shown ? toSolved(set, setup, shown.moves) : [];
  const play = usePlay(`${set}/${open}`, played.length);
  playing.current = play;
  const takeBack =
    slip &&
    slip.attempt.caseId === open &&
    !attempt.running &&
    !attempt.stopped &&
    attempt.drill.phase !== "holding"
      ? () => {
          setCube(cubeWas(slip.cube, set));
          onTakeBack(slip.attempt, slip.inTurn);
          setSlip(null);
          setRound((was) => ({
            id: open,
            n: was.n + 1,
            retold: slip.attempt,
          }));
          play.stop();
          enterTry();
        }
      : null;
  // Opened on the entry of a try that is over (a reload in it, a link followed out of it):
  // the case is shown, so that entry goes and one Back is one step.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as the page opens.
  useEffect(() => {
    if (attempt.act === "see") leaveTry(stay);
  }, []);
  const takeBackRef = useRef(takeBack);
  takeBackRef.current = takeBack;
  const trying = useRef(attempt);
  trying.current = attempt;
  useEffect(() => {
    const popped = () => {
      // Forward into a try left by Back: it is asked again.
      if (levelHere() === "try") {
        if (trying.current.act === "see") trying.current.try();
        return;
      }
      const then = afterTry.current;
      afterTry.current = null;
      if (then) then();
      else if (trying.current.act === "try") trying.current.leave();
    };
    window.addEventListener("popstate", popped);
    return () => window.removeEventListener("popstate", popped);
  }, []);

  // The pages: the cases in the order of the list the person came from, group after
  // group (a set of groups: each group a list of its own).
  const listed = groups.flatMap((g) => g.cases);
  const neighbour = (
    step: -1 | 1,
  ): { c: TrainerCaseData; group: string | null } | null => {
    if (!current) return null;
    // A search that leaves the open case out has no order for it: the whole list has.
    const list = listed.some((c) => c.id === current.id)
      ? listed
      : every.flatMap((g) => g.cases);
    const at = list.findIndex((c) => c.id === current.id);
    const next = list[at + step];
    if (next) return { c: next, group: groupAt };
    if (!index || groupAt === null) return null;
    const from = index.groups.findIndex((g) => g.id === groupAt);
    const group = index.groups[from + step];
    const entry = group?.cases.at(step === 1 ? 0 : -1);
    return group && entry ? { c: entry, group: group.id } : null;
  };
  const [beside, setBeside] = useState(false);
  const turnPage = (step: -1 | 1) => {
    const page = neighbour(step);
    if (!page) return;
    onView();
    setOpen(page.c.id);
    writeSession(caseKey(set), page.c.id);
    arrived.current = null;
    if (page.group !== groupAt) turnedTo.current = page.c.id;
    replaceRoute(caseRoute(set, page.group, page.c.id));
    caseRoom.current?.scrollTo({ top: 0 });
  };
  usePageTurn(
    pages,
    {
      enabled: () => !wide && attempt.act === "see",
      has: (step) => neighbour(step) !== null,
      onLive: setBeside,
      onTurn: turnPage,
    },
    current !== null,
  );
  // From a try the page turns when the try's own entry is gone, or Back came to the case before.
  const turnFrom = (step: -1 | 1) => leaveTry(() => turnRef.current(step));
  const turnFromRef = useRef(turnFrom);
  turnFromRef.current = turnFrom;
  const turnRef = useRef(turnPage);
  turnRef.current = turnPage;
  useLayoutEffect(() => {
    if (!open) return;
    function key(event: KeyboardEvent) {
      const up = { ArrowUp: -1, ArrowDown: 1 }[event.key];
      if (!up && event.key !== "ArrowLeft" && event.key !== "ArrowRight")
        return;
      // The algorithms go up and down, so these two still turn the case from a row of them.
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        listOpen(event) ||
        (event.target instanceof Element &&
          event.target.closest(
            "input:not([type='checkbox']), textarea, dialog, [role='radiogroup']:not([data-part='train-alg-list']), [role='tablist'], [role='combobox']",
          ))
      )
        return;
      if (up) {
        // From wherever the keyboard is; on a row of them the row has its own (AlgChoice).
        const rows = [
          ...(casePanel.current?.querySelectorAll<HTMLElement>(
            '[data-part="train-case-pages"] [data-action="train-alg"]',
          ) ?? []),
        ].filter((row) => !row.closest('[data-part="page-beside"]'));
        const at = rows.findIndex(
          (row) => row.getAttribute("aria-checked") === "true",
        );
        const next = rows[at + up];
        if (at < 0) return;
        event.preventDefault();
        next?.click();
        next?.scrollIntoView({ block: "nearest" });
        return;
      }
      event.preventDefault();
      const onTile = event.target === openTile.current;
      turnFromRef.current(event.key === "ArrowLeft" ? -1 : 1);
      requestAnimationFrame(() => {
        // The tile keeps the keyboard, and the list keeps the open case in sight.
        if (onTile) openTile.current?.focus({ preventScroll: true });
        openTile.current?.scrollIntoView({ block: "nearest" });
      });
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);

  const ideas =
    set === "f2l"
      ? IDEAS.map((idea) => ({
          idea,
          know: ideaKnow(idea, know),
        }))
      : [];
  // The other three slots are for a person who can make a pair in the first, and for one
  // who has marked a case there: what was marked is found from the list.
  const slots =
    family === "f2l" &&
    (set !== "f2l" ||
      fluent ||
      begun ||
      IDEAS.every((idea) => ideaMet(idea, know)));
  const knows = cases.map((c) => know.of(c.id));
  const words_ = KNOWS.filter((as) => knows.includes(as));
  const [first] = knows;
  const all = first && knows.every((each) => each === first) ? first : null;
  const wordKey = useRef<(as: Know) => void>(() => undefined);
  wordKey.current = (as) => {
    if (current) tell([current.id], as);
  };
  useLayoutEffect(() => {
    if (paused) return;
    function key(event: KeyboardEvent) {
      const field =
        event.target instanceof Element &&
        event.target.closest("input, textarea");
      if (
        event.code === "KeyG" &&
        !event.defaultPrevented &&
        !event.repeat &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        !listOpen(event) &&
        !field &&
        !open
      ) {
        event.preventDefault();
        document
          .querySelector<HTMLElement>('[data-action="mark-open"]')
          ?.click();
        return;
      }
      if (
        event.code === "KeyZ" &&
        takeBackRef.current &&
        !event.defaultPrevented &&
        !event.altKey &&
        !event.shiftKey &&
        !field
      ) {
        event.preventDefault();
        takeBackRef.current();
        return;
      }
      const as = { Digit1: "new", Digit2: "learning", Digit3: "known" }[
        event.code
      ] as Know | undefined;
      if (
        !as ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        listOpen(event) ||
        field
      )
        return;
      event.preventDefault();
      wordKey.current(as);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [paused, open]);

  /** All of one case; `live` is the one in view, the others stand beside it. */
  const pageOf = (c: TrainerCaseData, live: boolean) => {
    const seen =
      live && shown
        ? shown
        : caseView(
            set,
            c,
            choices,
            (moves) => own.has(`${c.id}/${moves}`),
            !fluent,
          );
    const at = mineAt(c);
    const from = pictureStart(set, c, seen.alg);
    const trying = live && attempt.act === "try";
    const label = [labelOf(c), caseNickname(set, c, ru)]
      .filter(Boolean)
      .join(" ");
    // One line: how to recognise it, or for F2L what the algorithm does. Words that name a
    // side follow the picture's turn (recognise-at.ts).
    const note = caseNote(set, c, cases, choices, ru, top, !fluent);
    const advice = collNote(set, c);
    const line = [
      note,
      advice && words.train.collNotes[advice],
      // EG-2 and Anti-CLL name each other on every case both ways can solve.
      c.swap?.label &&
        (set === "two-anti" ? words.train.playedAsCll : words.train.withoutEg2)(
          c.swap.label,
          c.swap.turns,
          c.swap.seconds,
        ),
    ]
      .filter(Boolean)
      .join(" ");
    // With another algorithm chosen the sentence about the first is not true: its place
    // stays, so the list under it does not move under the finger that chose. A case
    // opened with that algorithm has no place to keep.
    const room =
      line || switched !== c.id
        ? ""
        : caseNote(set, c, cases, {}, ru, top, !fluent);
    // Another slot's case is drawn from its own corner: said here, before the moves are
    // read off the picture, and not only once the try has begun.
    const aside = fluent ? null : asideWords(holding, t, set);
    const recognise = (aside || line || room) && (
      <p
        data-part="train-recognise"
        data-away={aside || line ? undefined : ""}
        aria-hidden={aside || line ? undefined : "true"}
      >
        {aside && `${aside}. `}
        {line ||
          (aside && room ? (
            <span data-away="" aria-hidden="true">
              {room}
            </span>
          ) : (
            room
          ))}
      </p>
    );
    const beside = (
      <>
        {/* Anti-CLL: beside it the CLL case it is played as. */}
        {cllOf(c) && (
          <Picture
            set="two-cll"
            stickers={cllPicture(c, at?.turns, at?.rotation)}
          />
        )}
        {/* Last slot: beside its top, the cube from above the slot, the pair ready. */}
        {isLastSlot(set) && c.pictures && (
          <Picture
            set={set}
            stickers={lastSlotPictures(c, at?.turns ?? 0).slot}
          />
        )}
      </>
    );
    // F2L's own three: the slot, the cross colour the pictures are drawn for, the link.
    const pairFoot = family === "f2l" && (
      <div data-part="train-pair-foot">
        <PairCards
          current={c}
          words={words}
          faces={pairFaces}
          tabIndex={caseTabIndex}
          onSelect={(card, slot, focus) => {
            const under = trailHere().steps.at(-1);
            if (under && isF2lList(under.route))
              followed = { at: under.at, set: card.set };
            writeSession(caseKey(set), null);
            writeSession(caseKey(card.set), card.id);
            onPairSwitch({
              set: card.set,
              id: card.id,
              listY: listScroll.current,
              panelY: wide
                ? window.scrollY
                : (caseRoom.current?.scrollTop ?? 0),
              focus,
            });
            onMember("f2l", slot);
          }}
        />
        {cross && (
          <Choice
            value={cross}
            data-look="menu"
            data-size="compact"
            data-action="train-cross"
            data-colour={cross}
            tabIndex={caseTabIndex}
            aria-label={words.train.crossOn(words.cross.name[cross])}
            marks={Object.fromEntries(
              order.map((colour) => [
                colour,
                <CrossMark key={colour} of={colour} />,
              ]),
            )}
            face={
              <span data-part="choice-value">
                <CrossMark of={cross} />
                {alone(words.cross.mark(words.cross.name[cross]))}
              </span>
            }
            onChange={(next) => {
              const found = order.find((colour) => colour === next);
              if (found) onCross(found);
            }}
          >
            {order.map((colour) => (
              <option key={colour} value={colour}>
                {words.cross.name[colour]}
              </option>
            ))}
          </Choice>
        )}
        <PairLesson key={c.id} id={c.id} angle={0} ru={ru} />
      </div>
    );
    const mineOnly = (moves: string) => own.has(`${c.id}/${moves}`);
    const on = trying ? cubeUnder(set, c.id, cube) : undefined;
    // Learning to put pairs in, every line is written without turning the cube.
    const spelt = !fluent && family === "f2l";
    // The lesson writes the turn of the top a PLL ends with, so its page does too.
    const ends = fluent
      ? undefined
      : (moves: readonly string[]) => toSolved(set, seen.setup, moves);
    // Every row as it stands with no choice made: a press on one moves none of them.
    const first = pictureStart(set, c, c.algs[0]);
    const table = algTable(c, (alg) => {
      const { moves } = lineOf(
        set,
        alg,
        first,
        spelt && !mineOnly(alg.moves) ? plainMoves : undefined,
      );
      return ends ? ends(moves) : moves;
    });
    // How long it takes the person: while they learn, only once the case is known.
    const usual =
      fluent || know.of(c.id) === "known" ? usualOf(attempts, c.id) : null;
    const why = [
      ...whyOf(slow.slow.get(c.id), t, precision),
      ...missedWhy(slow.missed.get(c.id), t),
    ].join(". ");
    return (
      <>
        <div data-part="train-case-head">
          {live ? (
            <CaseStage
              set={set}
              c={c}
              stickers={
                trying && scramble
                  ? asScrambled(set, seen.stickers, scramble, on)
                  : seen.stickers
              }
              setup={setup}
              moves={played}
              play={play}
              solved={attempt.stopped}
              asked={attempt.act === "try"}
              on={on}
              label={label}
            />
          ) : (
            <div data-part="case-stage" data-flat="">
              <KnowPicture
                set={set}
                c={c}
                stickers={seen.stickers}
                know="known"
              />
            </div>
          )}
          {!trying && beside}
        </div>
        {trying ? (
          <TryPane
            attempt={attempt}
            right={right.get(c.id) ?? 0}
            t={t}
            name={label}
            say={setUpWords(t, set, c.id, cube)}
            hold={fluent && !seenAside(set) ? null : holdWords(holding, t, set)}
            kind={kindOfSet(set, c.id)}
            setup={
              <SetupLine
                alone
                setup={ask ? scramble : ""}
                again={drawn.again}
                words={words}
                tabIndex={undefined}
              />
            }
            moves={played.join(" ")}
            running={running}
            format={(ms) => formatTime(ms, { precision })}
          />
        ) : (
          <>
            <div data-part="train-case-title">
              <h2 ref={live ? caseTitle : undefined} tabIndex={-1}>
                {labelOf(c)}
                {caseNickname(set, c, ru) && (
                  <span data-part="train-case-nickname">
                    {" "}
                    {caseNickname(set, c, ru)}
                  </span>
                )}
                {usual !== null && !slow.slow.has(c.id) && (
                  <span data-part="train-case-time" title={words.train.usual}>
                    {" "}
                    {formatTime(usual, { precision })}
                  </span>
                )}
              </h2>
              {seen.alg && (
                <button
                  type="button"
                  data-look="plate"
                  data-size="compact"
                  data-action="case-play"
                  aria-label={t.play}
                  title={t.play}
                  aria-keyshortcuts="P"
                  tabIndex={caseTabIndex}
                  onClick={live ? play.play : undefined}
                >
                  <Glyph name="play" />
                </button>
              )}
              <KnowChoice
                value={know.of(c.id)}
                label={t.knowCase}
                t={t}
                onChange={(as) => tell([c.id], as)}
              />
            </div>
            {recognise}
            {why && <p data-part="case-why">{why}</p>}
            {live && family === "f2l" && lesson?.legacy && (
              <p role="status">
                {ru
                  ? "Ссылка старая: случай открыт в вашем ракурсе."
                  : "This is an old link. The case is shown from your angle."}
              </p>
            )}
            {c.algs.length === 0 && index ? (
              // The group's algorithms are on their way: their room is kept, so nothing
              // under them moves when they come.
              <div data-part="train-algs-wait" aria-hidden="true">
                <ol data-part="train-algs">
                  <AlgLine set={set} alg={WAITING_ALG} words={words} />
                </ol>
              </div>
            ) : c.algs.length === 0 ? (
              <>
                <p data-part="train-recognise">{words.train.noAlg}</p>
                {pairFoot}
              </>
            ) : (
              <CaseTable table={table}>
                {/* The try says what these moves are for; alone over the algorithms they
                    read as one more to a person who learns. */}
                {fluent && (
                  <SetupLine
                    setup={
                      live
                        ? pageSetup
                        : leadingMoves(set, c, seen.setup, seen.alg, mineOnly)
                    }
                    words={words}
                    tabIndex={caseTabIndex}
                  />
                )}
                <AlgChoice
                  spell={spelt ? plainMoves : undefined}
                  ends={ends}
                  made={live ? play.made : 0}
                  key={`${set}/${c.id}`}
                  set={set}
                  c={c}
                  choices={choices}
                  learnt={learnt}
                  words={words}
                  from={from}
                  written={keepsTurn(set)}
                  tabIndex={caseTabIndex}
                  onChoose={(moves) => {
                    setSwitched(c.id);
                    onChoose(c, moves);
                  }}
                  own={
                    new Set(
                      c.algs
                        .filter((a) => own.has(`${c.id}/${a.moves}`))
                        .map((a) => a.moves),
                    )
                  }
                  onRemove={(moves) => onRemoveOwn(c, moves)}
                  undo={undoOwn?.caseId === c.id ? undoOwn.run : null}
                >
                  {ownPlaces(set, c).length > 0 && (
                    <OwnAlg
                      places={ownPlaces(set, c)}
                      own={ownRecords}
                      name={labelOf(c)}
                      nameOf={(id) => labels.get(id)}
                      words={words}
                      tabIndex={caseTabIndex}
                      onUse={async (match) => {
                        setSwitched(c.id);
                        await onUseOwn(c, match);
                        requestAnimationFrame(() => {
                          const row =
                            casePanel.current?.querySelector<HTMLElement>(
                              '[data-action="train-alg"][aria-checked="true"]',
                            );
                          row?.focus({ preventScroll: true });
                          row?.scrollIntoView({ block: "nearest" });
                        });
                      }}
                    />
                  )}
                </AlgChoice>
                {!fluent && <Letters moves={seen.moves} t={t} />}
                {pairFoot}
              </CaseTable>
            )}
          </>
        )}
      </>
    );
  };

  const started = begun || knows.some((each) => each !== "new");
  // The heading already identifies the hand. Keep the two actions to two lines.
  const actionName = set.startsWith("oh-")
    ? plainSet(set).toUpperCase()
    : whole;
  const word = only
    ? t.only[only]
    : // Whoever solves already is not told to learn OLL or PLL, as on the first screen.
      all === "known" || (swift && !started && isReviewed(set))
      ? t.practiseSet(whole)
      : started
        ? t.goOnSet(actionName)
        : t.learnSet(whole);
  // The way to the set's drill, for whoever has begun it or solves fast already.
  const drilled =
    (started || swift) &&
    (isReviewed(set) ||
      family === "f2l" ||
      plainSet(set) !== set ||
      isMoreSet(set));
  const tr = trainerWords[t === learnWords.ru ? "ru" : "en"];
  // All of it known, there is nothing to learn: the drills are the next step.
  const through = all === "known" && drilled && !only;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Tab is delegated from the tile and case controls.
    <div
      data-part="train-learn"
      data-case-set={plainSet(set)}
      data-open={current ? "" : undefined}
      data-ollcp={set === "ollcp" ? "" : undefined}
      onKeyDown={tabThroughCase}
    >
      <section data-part="train-cases">
        <div data-part="part-head">
          <TopRow data-part="part-way">
            <WayBack data-action="train-close" />
            <PartTools t={t} set={set} onKeys={onKeys}>
              {isReviewed(set) && (
                <GuideDoor route={`#/trainers/${set}/guide`} t={tr} />
              )}
            </PartTools>
          </TopRow>
          <div data-part="part-title">
            <h1 ref={groupTitle} tabIndex={-1}>
              {name}
            </h1>
            {!levelOne && (words_.length > 1 || troubles.length > 0) && (
              <Segmented
                options={["all", ...words_, ...troubles] as const}
                value={only ?? "all"}
                size="compact"
                part="know-filter"
                label={t.filter}
                name={(as) =>
                  as === "all"
                    ? t.all
                    : isTrouble(as)
                      ? t.trouble[as]
                      : t.know[as]
                }
                item={(as) => ({
                  "data-action": "know-filter",
                  "data-know": as,
                })}
                onChange={(as) => {
                  const next = as === "all" ? null : as;
                  shownOnly = next && { set, only: next };
                  setOnly(next);
                }}
              />
            )}
            {only === "slow" && <p data-part="slow-against">{t.against}</p>}
          </div>
        </div>
        {family === "f2l" &&
          location.hash.startsWith("#/train/f2l/learn/") &&
          !lesson &&
          !routeCase(location.hash) && (
            <p role="status">
              {ru
                ? "Случай не найден. Выберите его в списке."
                : "Case not found. Choose one below."}
            </p>
          )}
        {slots && (
          <section data-part="slot-row">
            <h2 data-part="train-group-name">{t.slot}</h2>
            <Segmented
              options={SLOTS}
              value={slotOf(set)}
              size="compact"
              part="slot-choice"
              label={t.slot}
              name={(slot) => slot.toUpperCase()}
              item={(slot) => ({
                "data-action": "train-slot",
                "data-slot": slot,
                title: words.train.slotNames[slot],
              })}
              onChange={(slot) => leaveTry(() => onMember("f2l", slot))}
            />
          </section>
        )}
        {ideas.length > 0 && !only && (
          <section data-part="train-group" data-ideas="" data-named="">
            <h2 data-part="train-group-name">{t.ideasTitle}</h2>
            <IdeaTiles ideas={ideas} cases={cases} t={t} />
          </section>
        )}
        {levelOne && (
          // The groups, each a tile; a group opens in the list's place.
          <ul data-part="train-case-list" data-level="groups">
            {index.groups.map((g) => {
              const of = g.cases.map((c) => know.of(c.id));
              const state: Know = of.every((each) => each === "known")
                ? "known"
                : of.some((each) => each !== "new")
                  ? "learning"
                  : "new";
              return (
                <li key={g.id} data-group={g.id}>
                  <button
                    type="button"
                    id={`${groupId}-${g.id}`}
                    data-know={state}
                    aria-label={`${index.nameOf(g.id)}, ${t.know[state]}`}
                    onClick={(click) => toGroup(g.id, click.detail === 0)}
                  >
                    <KnowPicture
                      set={set === "vls" ? set : "oll"}
                      c={g.cases[0] as TrainerCaseData}
                      stickers={g.stickers}
                      know={state}
                      filled
                      small
                    />
                  </button>
                  {/* The name belongs to the picture: a press on it opens the group too. */}
                  <label data-part="tile-name" htmlFor={`${groupId}-${g.id}`}>
                    {index.nameOf(g.id)}
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {(levelOne ? [] : groups).map((group) => (
          <section
            key={group.id}
            data-part="train-group"
            data-group-id={group.id}
            data-named={group.name ? "" : undefined}
          >
            {group.name && (
              <h2 data-part="train-group-name">
                {group.id === "2-look" ? (
                  // What OLL or PLL is, and that these are enough to begin with.
                  <a
                    href={`#/train/${set}/learn/i/${set}`}
                    data-action="lesson"
                  >
                    {group.name}
                    <Glyph name="on" />
                  </a>
                ) : (
                  group.name
                )}
              </h2>
            )}
            <ul
              data-part="train-case-list"
              style={{ "--ems": nameEms } as CSSProperties}
            >
              {group.cases.map((c) => {
                const state = know.of(c.id);
                const reason = reasonOf(
                  only === "slow" ? slow.slow.get(c.id) : undefined,
                  only === "missed" ? slow.missed.get(c.id) : undefined,
                  t,
                  precision,
                );
                return (
                  <li
                    key={c.id}
                    data-case-id={c.id}
                    data-first={c.subsets.includes("2-look") || undefined}
                  >
                    <button
                      type="button"
                      ref={c.id === open ? openTile : undefined}
                      aria-label={[
                        labelOf(c),
                        ...(reason.length > 0 ? [reason.join(" ")] : []),
                        t.know[state],
                      ].join(", ")}
                      aria-current={c.id === open ? "true" : undefined}
                      data-know={state}
                      onClick={(click) => choose(c.id, click.detail === 0)}
                    >
                      <KnowPicture
                        set={set}
                        c={c}
                        stickers={
                          keepsTurn(set) ||
                          set === "oll" ||
                          set === "pll" ||
                          /-l2e$/.test(set)
                            ? pictureNow(set, c, choices)
                            : (previewFace(set, c) ??
                              stickersAt(set, c, mineAt(c)))
                        }
                        know={state}
                        filled
                        small
                      />
                      <span data-part="tile-name" aria-hidden="true">
                        {tileLabel(c)}
                      </span>{" "}
                      {reason.length > 0 && (
                        <span data-part="tile-reason">
                          {reason.map((each, i) => (
                            <Fragment key={each}>
                              {i > 0 && " "}
                              <span>{each}</span>
                            </Fragment>
                          ))}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {/* The paste screen does not read the second block's last pair. */}
        {!only && (
          <div data-part="wall-foot">
            {!levelOne && (
              <MarkMany
                key={`${set}/${groupAt}`}
                all={cases.map((c) => c.id)}
                first={
                  set === "oll" || set === "pll"
                    ? firstCases(set, cases).map((c) => c.id)
                    : []
                }
                firstName={
                  set === "oll" || set === "pll" ? t.firstOnly[set] : null
                }
                t={t}
                marked={marked}
                onMark={(ids, as) => tell(ids, as, true)}
                onUndo={onUndo}
              />
            )}
            {set !== "sb" && (
              <p data-part="train-paste">
                <a
                  href="#/train/paste"
                  data-look="plate"
                  data-size="compact"
                  data-action="train-paste"
                >
                  {words.paste.open}
                </a>
              </p>
            )}
          </div>
        )}
        <footer data-part="part-foot">
          {drilled && !only && !through && (
            <a
              href={reviewRoute(set)}
              data-look="plate"
              data-action="part-review"
            >
              {/* OLL and PLL have a page of drills; of another set one opens at once. */}
              {isReviewed(set) ? t.drills : t.practiseSet(actionName)}
            </a>
          )}
          <a
            href={through ? reviewRoute(set) : runRoute(set, groupAt, only)}
            data-look="plate"
            // Beside an open case its own next step is the filled one.
            data-weight={current && wide ? undefined : "primary"}
            data-action="part-go"
          >
            {through && isReviewed(set) ? t.drills : word}
          </a>
        </footer>
      </section>
      {current && (
        <article
          ref={casePanel}
          data-part="train-case"
          data-case-id={current.id}
          data-act={attempt.act}
          data-phase={attempt.drill.phase}
        >
          {caseIsStep() ? (
            <WayBack data-action="train-case-close" />
          ) : (
            <Back data-action="train-case-close" onClick={() => choose(null)}>
              {setWord(set)}
            </Back>
          )}
          <div ref={caseRoom} data-part="train-case-room">
            <div ref={pages} data-part="train-case-pages">
              {beside &&
                ([-1, 1] as const).map((step) => {
                  const page = neighbour(step);
                  return (
                    page && (
                      <div
                        key={step}
                        data-part="page-beside"
                        data-step={step}
                        style={{ top: caseRoom.current?.scrollTop }}
                        aria-hidden="true"
                        inert
                      >
                        {pageOf(page.c, false)}
                      </div>
                    )
                  );
                })}
              {pageOf(current, true)}
            </div>
          </div>
          {/* The one next step, at the foot whichever page is in view. */}
          {shown?.alg && (
            <div data-part="train-case-actions">
              {slip && slip.attempt.caseId === open && (
                <button
                  type="button"
                  data-look="plate"
                  data-action="answer-undo"
                  // Its place stays while the clock runs, so no button moves then.
                  data-away={takeBack ? undefined : ""}
                  aria-label={t.takeBack(
                    slip.attempt.missed ? t.notYet : t.worked,
                  )}
                  title={t.takeBack(slip.attempt.missed ? t.notYet : t.worked)}
                  aria-keyshortcuts="Z"
                  onClick={takeBack ?? undefined}
                >
                  <Glyph name="undo" />
                </button>
              )}
              <AttemptFoot attempt={attempt} t={t} />
            </div>
          )}
        </article>
      )}
    </div>
  );
}

/**
 * Where an algorithm typed on a case's page is kept: with its case. Anti-CLL plays CLL's
 * (algorithms.ts), and the second block's last pair is no pair to the reader.
 */
function ownPlaces(set: TrainSet, c: TrainerCaseData): Place[] {
  if (set === "sb") return [];
  if (set !== "two-anti") return [{ set, caseId: c.id }];
  const cll = cllOf(c);
  return cll ? [{ set: "two-cll", caseId: cll }] : [];
}

const SLOTS = ["fl", "fr", "bl", "br"] as const;
/** The time and how much it is over the pace, so that the figures shown add up. */
function overOf(
  { ms, pace }: SlowCase,
  precision: AppView["settings"]["precision"],
) {
  const step = 10 ** (3 - precision);
  const cut = (value: number) => Math.floor(value / step) * step;
  return ((cut(ms) - cut(pace)) / 1000).toFixed(precision);
}
/** The same on the case's own page, with what it is held against. */
const whyOf = (
  slow: SlowCase | undefined,
  t: LearnWords,
  precision: AppView["settings"]["precision"],
) =>
  slow
    ? [
        t.slowBy(
          formatTime(slow.ms, { precision }),
          slow.of,
          formatTime(slow.pace, { precision }),
          overOf(slow, precision),
        ),
      ]
    : [];
const missedWhy = (missed: MissedCase | undefined, t: LearnWords) =>
  missed ? [alone(t.missedOf(missed.missed, missed.of))] : [];
/** Why a case is among the slow or the missed: its numbers, a line each. */
function reasonOf(
  slow: SlowCase | undefined,
  missed: MissedCase | undefined,
  t: LearnWords,
  precision: AppView["settings"]["precision"],
): string[] {
  if (slow)
    return [formatTime(slow.ms, { precision }), `+${overOf(slow, precision)}`];
  return missed ? [t.missedOf(missed.missed, missed.of)] : [];
}
/** The word chosen over a set's cases: it stands while the person is in that set. */
let shownOnly: { set: TrainSet; only: Only } | null = null;
/** The heading a page is about to be opened at. */
let openedAt: { set: TrainSet; group: string } | null = null;
export const openAt = (set: TrainSet, group: string) => {
  openedAt = { set, group };
};
export const showAll = () => {
  shownOnly = null;
};

/** One of the three words for a case, or for all of a part. */
export function KnowChoice({
  value,
  label,
  t,
  onChange,
}: {
  value: Know | null;
  label: string;
  t: LearnWords;
  onChange(as: Know): void;
}) {
  return (
    <Segmented
      options={KNOWS}
      value={value}
      size="compact"
      part="know-choice"
      label={label}
      name={(as) => t.know[as]}
      item={(as) => ({ "data-action": "know", "data-know": as })}
      onChange={onChange}
    />
  );
}

/** The three ideas of F2L, each on the case it is shown on. */
export function IdeaTiles({
  ideas,
  cases,
  now,
  t,
}: {
  ideas: readonly { idea: IdeaId; know: Know }[];
  cases: readonly TrainerCaseData[];
  now?: IdeaId;
  t: LearnWords;
}) {
  return (
    <ol data-part="ideas">
      {ideas.map(({ idea, know }) => {
        const c = cases.find((each) => each.id === ideaCase(idea));
        return (
          <li key={idea}>
            <a
              href={`#/train/f2l/learn/i/${idea}`}
              data-know={know}
              data-idea={idea}
              aria-current={idea === now ? "step" : undefined}
              aria-label={`${t.ideas[idea]}, ${t.know[know]}`}
            >
              {c && (
                <CubePicture
                  stickers={pictureNow("f2l", c, {})}
                  know={know}
                  filled
                  small
                />
              )}
              <span>{t.ideas[idea]}</span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}

/** Stands in an algorithm's place, unseen, while a group loads: two lines' worth. */
const WAITING_ALG = {
  moves: "R U R' U' R U R' U' R U R' U' R U",
  auf: 0,
  metrics: { moves: 14 },
} as TrainerCaseData["algs"][number];

const CrossMark = ({ of }: { of: CrossColour }) => (
  <span
    data-part="cross-swatch"
    aria-hidden="true"
    style={{ background: `var(--pz-${faceOfCrossColour(of)})` }}
  />
);

/** The cross colours from the person's own: it, its opposite, then the other two pairs. */
function crossOrder(own: CrossColour): CrossColour[] {
  const face = faceOfCrossColour(own);
  const opposite = crossColourOfFace(
    ({ U: "D", D: "U", F: "B", B: "F", R: "L", L: "R" } as const)[face],
  );
  return [
    own,
    opposite,
    ...CROSS_COLOURS.filter((colour) => colour !== own && colour !== opposite),
  ];
}
