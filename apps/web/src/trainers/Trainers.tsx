import { holdingFaces } from "@cubehaus/cube/holding";
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { AppView, createAppState } from "../app-state";
import { backToTimer, depthHere, levelHere, replaceRoute } from "../navigation";
import { Choice } from "../screens/Choice";
import { setMarks } from "../screens/set-pictures";
import { Tabs } from "../screens/Tabs";
import type { Text } from "../text";
import type { TrainSet } from "../train-state";
import { Attack } from "./Attack";
import { Cross } from "./Cross";
import { isMoreSet, moreChoices, type Way, wayOf } from "./cube-sets";
import { isExercise } from "./exercise";
import { exerciseName, exercisesOf, stagesOf } from "./exercises";
import { F2l } from "./F2l";
import { Pair } from "./Pair";
import { PracticeHome } from "./PracticeHome";
import { Predict } from "./Predict";
import { rememberPractice } from "./practice-start";
import { Recognise } from "./Recognise";
import { Tools, ToolsPlace } from "./Round";
import {
  CROSS_STAGES,
  F2L_STAGES,
  type F2lPart,
  HANDS,
  type Hand,
  handOf,
  handSet,
  isHand,
  parseTrainersRoute,
  type Stage,
  stageOf,
  type TrainerMode,
  tabOf,
} from "./route";
import { Slow } from "./Slow";
import { useStored } from "./shared";
import { type TrainerId, trainerWords } from "./words";
import { XCross } from "./XCross";
import "../design/safe-area.css";
import "../design/train.css";
import "./trainers.css";
import "./behavior.css";
import { GoalBack } from "../goals/GoalBack";
import { todayWords } from "../goals/words";
import { Back } from "../screens/Back";
import { practisedFrom } from "../weak/practice-return";
import { weakWords } from "../weak/words";
import { trainersFrom, wayBack } from "./trainers-return";

const Guide = lazy(() =>
  import("./Guide").then(({ Guide }) => ({ default: Guide })),
);
// The drill on the real cube is Algorithms' own (screens/Train.tsx): loaded when first
// asked for, so the other trainers do not carry it.
const OnCube = lazy(() =>
  import("./OnCube").then(({ OnCube }) => ({ default: OnCube })),
);

/**
 * The trainers (DESIGN.md section 14c): planning the cross and making it without
 * looking, planning an xcross, following the first pair, PLL and OLL named at one look
 * or met on the real cube, every PLL in a row against one clock, COLL and the other algorithm sets on the real cube, and slow
 * turning to a metronome. Practice (PracticeHome.tsx) lists them all; an exercise's own
 * screen has one line over it: the way back, and one plate that names the exercise and
 * opens its stage's others and the guide. A wide window has room for the stages too.
 */
export function Trainers({
  app,
  view,
  words,
  route,
}: {
  app: ReturnType<typeof createAppState>;
  view: AppView;
  words: Text;
  route: string;
}) {
  const language = view.settings.language === "ru" ? "ru" : "en";
  const t = trainerWords[language];
  const home = route === "#/trainers" || route === "#/trainers/";
  const parsed = parseTrainersRoute(route);
  useEffect(() => {
    if (!isExercise() && !practisedFrom() && location.hash === route)
      rememberPractice(route, view.settings.hiddenMenus);
  }, [route, view.settings.hiddenMenus]);
  const { id, mode } = parsed;
  // Opened from a solve's window, the way back names that solve (weak/practice-return.ts).
  const practised = practisedFrom();
  const solveBack = practised && route.startsWith(practised.trainer);
  const [tools, setTools] = useState<HTMLElement | null>(null);
  // Opened from another screen (Today, Weak spots, Algorithms, Progress), the way back
  // names it and leads there; from the timer, the timer (trainers-return.ts).
  const origin = solveBack ? null : trainersFrom();
  const back = solveBack
    ? words.mark.backTo(practised.no)
    : origin?.origin === "menu"
      ? language === "ru"
        ? "Практика"
        : "Practice"
      : origin?.origin === "today"
        ? todayWords[language].title
        : origin?.origin === "weak"
          ? weakWords[language].title
          : origin?.origin === "algorithms"
            ? words.train.title
            : origin?.origin === "progress"
              ? words.progress.title
              : words.timer;
  const leave = () => {
    const from = trainersFrom();
    if (levelHere() === "exercise") {
      history.back();
      return;
    }
    if (practisedFrom() || !from) {
      backToTimer();
      return;
    }
    const way = wayBack(from, depthHere());
    if ("steps" in way) history.go(-way.steps);
    else replaceRoute(way.replace);
  };
  // PLL's and OLL's way to train, and the set More drills, each remembered.
  const [pllWay, setPllWay] = useStored<Way>(
    app,
    view,
    "trainers.way.pll",
    "recognise",
    wayOf("pll"),
  );
  const [ollWay, setOllWay] = useStored<Way>(
    app,
    view,
    "trainers.way.oll",
    "recognise",
    wayOf("oll"),
  );
  const [storedMore, setMoreSet] = useStored<TrainSet>(
    app,
    view,
    "trainers.cube.more",
    "coll",
    isMoreSet,
  );
  // The part of Cross and of F2L last open, and the set F2L's Cases drill.
  const [crossStage, setCrossStage] = useStored<Stage>(
    app,
    view,
    "trainers.cross.stage",
    "cross",
    (value): value is Stage =>
      (CROSS_STAGES as readonly string[]).includes(value),
  );
  const [f2lStage, setF2lStage] = useStored<Stage>(
    app,
    view,
    "trainers.f2l.stage",
    "first",
    (value): value is Stage =>
      (F2L_STAGES as readonly string[]).includes(value),
  );
  // PLL's and OLL's hand on the cube: one-handed is its own set, its results its own.
  const [pllHand, setPllHand] = useStored<Hand>(
    app,
    view,
    "trainers.hand.pll",
    "two",
    isHand,
  );
  const [ollHand, setOllHand] = useStored<Hand>(
    app,
    view,
    "trainers.hand.oll",
    "two",
    isHand,
  );
  const available = moreChoices(view.settings.hiddenMenus);
  const moreSet =
    storedMore && !available.includes(storedMore)
      ? (available[0] ?? null)
      : storedMore;
  const tab = tabOf(id);
  const stage = stageOf(parsed);
  const storedWay = id === "pll" ? pllWay : id === "oll" ? ollWay : null;
  const way: Way | null =
    parsed.way ??
    (id === "pll" || id === "oll" ? storedWay : id === "coll" ? "cube" : null);
  const lastLayer = id === "pll" || id === "oll" ? id : null;
  const storedHand = id === "pll" ? pllHand : id === "oll" ? ollHand : null;
  // An address that names a one-handed set says the hand; otherwise the hand kept.
  const hand: Hand | null =
    lastLayer && parsed.set && parsed.set !== lastLayer
      ? handOf(parsed.set)
      : storedHand;
  const set: TrainSet | null =
    lastLayer && way === "cube"
      ? hand
        ? handSet(lastLayer, hand)
        : null
      : (parsed.set ?? (id === "more" ? moreSet : null));
  // An old one-handed address keeps its hand as the choice from then on.
  useEffect(() => {
    if (!lastLayer || !parsed.set || parsed.set === lastLayer) return;
    const named = handOf(parsed.set);
    if (lastLayer === "pll" && pllHand !== named) setPllHand(named);
    if (lastLayer === "oll" && ollHand !== named) setOllHand(named);
  }, [lastLayer, parsed.set, pllHand, ollHand, setPllHand, setOllHand]);
  // The address names the way and the set, so the activity record counts a drill on the
  // cube as a drill and a reload opens what was open.
  useLayoutEffect(() => {
    if (mode !== "practice") return;
    if (lastLayer && way === "cube" && set && set !== lastLayer) {
      if (parsed.set !== set) replaceRoute(`#/trainers/${set}/practice`);
    } else if (lastLayer && (!parsed.way || parsed.set !== lastLayer) && way)
      replaceRoute(`#/trainers/${id}/practice/${way}`);
    else if (id === "more" && !parsed.set && set)
      replaceRoute(`#/trainers/${set}/practice`);
  }, [id, mode, lastLayer, parsed.way, parsed.set, way, set]);
  // The route the tab and the mode lead to: More opens the set last drilled.
  const stageRoute = (each: Stage, inMode: TrainerMode) =>
    each === "cross"
      ? `#/trainers/cross/${inMode}`
      : each === "xcross"
        ? `#/trainers/xcross/${inMode}`
        : each === "track"
          ? `#/trainers/pair/${inMode}`
          : `#/trainers/f2l/${inMode}/${each}`;
  const routeOf = (each: TrainerId, inMode: TrainerMode) =>
    each === "more"
      ? `#/trainers/${(id === "more" ? set : null) ?? moreSet ?? "more"}/${inMode}`
      : each === "cross"
        ? stageRoute(
            tab === "cross" && stage ? stage : (crossStage ?? "cross"),
            inMode,
          )
        : each === "f2l"
          ? stageRoute(
              tab === "f2l" && stage ? stage : (f2lStage ?? "first"),
              inMode,
            )
          : `#/trainers/${each}/${inMode}`;
  // The one plate of the header: the stage's exercises, then its guide. The address is
  // replaced, so Back, the browser's swipe and the way back all leave the exercise in one
  // step, never walk the ones looked at on the way.
  const exercises = exercisesOf(tab, t, view.settings.hiddenMenus, set);
  const exercise =
    mode === "guide"
      ? "guide"
      : tab === "cross"
        ? id === "xcross"
          ? "xcross"
          : (parsed.group ?? "cross")
        : tab === "f2l"
          ? stage
          : tab === "more"
            ? set
            : tab === "slow"
              ? "slow"
              : way;
  const chooseExercise = (next: string) => {
    if (next === "guide") {
      replaceRoute(stage ? stageRoute(stage, "guide") : routeOf(id, "guide"));
      return;
    }
    if (tab === "cross") setCrossStage(next === "xcross" ? "xcross" : "cross");
    else if (tab === "f2l")
      setF2lStage(F2L_STAGES.find((each) => each === next) ?? "first");
    else if (tab === "more") {
      if (isMoreSet(next)) setMoreSet(next);
    } else if (id === "pll" && wayOf("pll")(next)) setPllWay(next);
    else if (id === "oll" && wayOf("oll")(next)) setOllWay(next);
    const found = exercises.find((each) => each.id === next);
    if (found) replaceRoute(found.route);
  };
  const latestLeave = useRef(leave);
  latestLeave.current = leave;
  useEffect(() => {
    function close(event: KeyboardEvent) {
      if (event.defaultPrevented || event.key !== "Escape") return;
      event.preventDefault();
      if (!event.repeat) latestLeave.current();
    }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  const props = { app, view, t };
  // Slow turning times as the timer does: its screen is the surface a finger holds and
  // Space reaches (Slow.tsx), and only the frame round it is kept from the timer.
  const timed =
    mode === "practice" &&
    (id === "slow" || ((id === "pll" || id === "oll") && way === "attack"));
  const apart = timed ? "" : undefined;
  // PLL and OLL on the cube: the hand, a line of the drill's panel.
  const handChoice =
    lastLayer && way === "cube" && hand ? (
      <Choice
        value={hand}
        data-look="menu"
        data-size="compact"
        data-action="tr-hand"
        data-hand={hand}
        aria-label={t.hand.label}
        onChange={(next) => {
          if (!isHand(next)) return;
          if (lastLayer === "pll") setPllHand(next);
          else setOllHand(next);
          replaceRoute(
            next === "two"
              ? `#/trainers/${lastLayer}/practice/cube`
              : `#/trainers/${handSet(lastLayer, next)}/practice`,
          );
        }}
      >
        {HANDS.map((each) => (
          <option key={each} value={each}>
            {t.hand[each]}
          </option>
        ))}
      </Choice>
    ) : null;
  if (home)
    return (
      <main data-part="practice-home" data-look="page" data-no-timer="">
        <Back
          href={origin?.route ?? "#/"}
          data-action="train-close"
          onClick={
            origin
              ? (e) => {
                  e.preventDefault();
                  leave();
                }
              : undefined
          }
        >
          {back}
        </Back>
        <PracticeHome
          ru={language === "ru"}
          hidden={view.settings.hiddenMenus}
          t={t}
          faces={holdingFaces(view.settings.holding) as Record<string, string>}
          weak={weakWords[language].title}
          plan={todayWords[language].title}
          library={words.train.title}
        />
      </main>
    );
  return (
    <ToolsPlace.Provider value={tools}>
      <main
        data-no-timer={timed ? undefined : ""}
        data-look="page"
        data-part="train"
        data-trainers={id}
        data-mode={mode}
        data-way={way ?? undefined}
      >
        <header data-part="trainers-head" data-no-timer={apart}>
          <div data-part="trainers-way">
            <Back
              href={origin ? origin.route : "#/"}
              data-action="train-close"
              onClick={(click) => {
                // Back to another screen: over the trainers' own entries, not one step.
                if (!origin) return;
                click.preventDefault();
                leave();
              }}
            >
              {back}
            </Back>
            <GoalBack app={app} view={view} route={route} />
          </div>
          <h1>{exerciseName(route, t)}</h1>
          <Tabs
            part="trainer-tabs"
            ids={stagesOf(view.settings.hiddenMenus, tab)}
            selected={tab}
            label={t.title}
            name={(each) => t.tabShort[each] ?? t.tabs[each]}
            href={(each) => routeOf(each, mode)}
            choose={(each) => replaceRoute(routeOf(each, mode))}
            item={(each) => ({
              "data-action": "trainer",
              "data-trainer": each,
              // Read as shown first, so the word seen is the name heard.
              "aria-label": t.names[each].startsWith(
                t.tabShort[each] ?? t.tabs[each],
              )
                ? t.names[each]
                : `${t.tabShort[each] ?? t.tabs[each]}, ${t.names[each]}`,
            })}
          />
          {exercise && (
            <Choice
              value={exercise}
              data-look="menu"
              data-size="compact"
              data-action="tr-exercise"
              data-exercise={exercise}
              aria-label={t.exercise}
              marks={
                tab === "more"
                  ? setMarks(
                      exercises.map((each) => each.id as TrainSet),
                      holdingFaces(view.settings.holding),
                    )
                  : undefined
              }
              face={
                <span data-part="choice-value">
                  {tab !== "cross" && tab !== "more" && tab !== "slow" && (
                    <span data-part="tr-exercise-stage">{t.tabs[tab]}</span>
                  )}
                  {exercise === "guide"
                    ? t.modes.guide
                    : exercises.find((each) => each.id === exercise)?.name}
                </span>
              }
              onChange={chooseExercise}
            >
              {exercises.map((each) => (
                <option key={each.id} value={each.id}>
                  {each.name}
                </option>
              ))}
              <option value="guide">{t.modes.guide}</option>
            </Choice>
          )}
          {exercise && mode !== "guide" && <Tools at={setTools} />}
        </header>
        {mode === "guide" ? (
          <Suspense fallback={null}>
            <Guide
              id={id === "f2l" && stage === "cases" ? "f2l" : id}
              language={language}
              holding={view.settings.holding}
              t={t}
            />
          </Suspense>
        ) : id === "cross" ? (
          <Cross {...props} part={parsed.group} />
        ) : id === "xcross" ? (
          <XCross {...props} />
        ) : id === "pair" ? (
          <Pair {...props} />
        ) : id === "slow" ? (
          <Slow {...props} />
        ) : id === "f2l" && !parsed.set ? (
          <F2l
            key={parsed.group ?? "cases"}
            {...props}
            part={(parsed.group ?? "cases") as F2lPart}
          />
        ) : way === null || set === null ? (
          // The remembered way or set is still being read.
          <section data-part="tr-task" data-phase="loading" />
        ) : way === "predict" && id === "pll" ? (
          <Predict {...props} />
        ) : way === "attack" && (id === "pll" || id === "oll") ? (
          <Attack key={id} {...props} set={id} />
        ) : way === "cube" ? (
          <Suspense
            fallback={<section data-part="tr-task" data-phase="loading" />}
          >
            <OnCube
              key={set}
              app={app}
              view={view}
              words={words}
              set={set}
              aside={handChoice}
              t={t}
              group={parsed.group}
            />
          </Suspense>
        ) : (
          <Recognise
            key={id}
            {...props}
            set={id as "pll" | "oll"}
            group={parsed.group}
          />
        )}
      </main>
    </ToolsPlace.Provider>
  );
}
