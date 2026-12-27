import { useEffect, useLayoutEffect, useState } from "react";
import type { AppView, createAppState } from "../app-state";
import { ScreenKeys } from "../keys/KeyLines";
import { keysFor } from "../keys/keymap";
import { goBack, nameHere, replaceRoute } from "../navigation";
import { Choice } from "../screens/Choice";
import type { Text } from "../text";
import type { TrainSet } from "../train-state";
import { Attack } from "./Attack";
import { Cross } from "./Cross";
import { isMoreSet, moreChoices, type Way, wayOf } from "./cube-sets";
import { isExercise } from "./exercise";
import { exerciseName } from "./exercises";
import { F2l } from "./F2l";
import { GuideDoor } from "./GuideDoor";
import { exerciseKeys, type KeysOf } from "./keys";
import { Pair } from "./Pair";
import { Predict } from "./Predict";
import { isLook } from "./pll-lesson";
import { lessonWords } from "./pll-lesson-words";
import { rememberPractice } from "./practice-start";
import { Recognise } from "./Recognise";
import { Tools } from "./Round";
import {
  type F2lPart,
  HANDS,
  type Hand,
  handOf,
  handSet,
  isHand,
  parseTrainersRoute,
  type Stage,
  stageOf,
} from "./route";
import { ToolsPlace } from "./Setup";
import { Slow } from "./Slow";
import { useStored } from "./shared";
import { trainerWords } from "./words";
import { XCross } from "./XCross";
import "../design/safe-area.css";
import "../design/train.css";
import "./trainers.css";
import "./behavior.css";
import { useGoalCount } from "../goals/GoalBack";
import { readyLazy } from "../ready-lazy";
import { TopRow } from "../screens/TopRow";
import { WayBack } from "../screens/WayBack";
import { Waits } from "../waits";
import { practisedFrom } from "../weak/practice-return";
import { Preparing, TaskWait } from "./Preparing";

const guideScreen = readyLazy(() =>
  import("./Guide").then(({ Guide }) => Guide),
);
const Guide = guideScreen.Component;
// The drill on the real cube (screens/Drill.tsx): loaded on its own, so the other
// trainers do not wait for it.
const cubeScreen = readyLazy(() =>
  import("./OnCube").then(({ OnCube }) => OnCube),
);
const OnCube = cubeScreen.Component;

/** A stage's guide: the F2L parts that are its own screen have one each. */
const guideOf = (stage: Stage) =>
  stage === "cross" || stage === "xcross"
    ? `#/trainers/${stage}/guide`
    : stage === "track"
      ? "#/trainers/pair/guide"
      : `#/trainers/f2l/guide/${stage}`;

/**
 * The trainers (DESIGN.md section 14c): planning the cross and making it without
 * looking, planning an xcross, following the first pair, PLL and OLL named at one look
 * or met on the real cube, every PLL in a row against one clock, COLL and the other algorithm sets on the real cube, and slow
 * turning to a metronome. Practice (learn/) leads to them all; an exercise's own
 * screen has one line over it: the way back, its name, the book of its guide and the round
 * plate of its options. Another exercise is chosen one level up.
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
  const back = solveBack ? words.mark.backTo(practised.no) : undefined;
  const goalCount = useGoalCount(app, view, route);
  const look = mode === "guide" && id === "pll" ? parsed.group : null;
  const ownName = isLook(look)
    ? lessonWords[language].name[look]
    : exerciseName(route, t);
  useLayoutEffect(() => {
    if (ownName && location.hash === route) nameHere(ownName);
  }, [route, ownName]);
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
  // A set's way and the set of More are the ones drilled last, however they were opened.
  useEffect(() => {
    if (mode !== "practice") return;
    if (parsed.way && id === "pll" && pllWay && parsed.way !== pllWay)
      setPllWay(parsed.way);
    if (parsed.way && id === "oll" && ollWay && parsed.way !== ollWay)
      setOllWay(parsed.way);
    if (parsed.set && isMoreSet(parsed.set) && storedMore !== parsed.set)
      setMoreSet(parsed.set);
  }, [
    mode,
    id,
    parsed.way,
    parsed.set,
    pllWay,
    ollWay,
    storedMore,
    setPllWay,
    setOllWay,
    setMoreSet,
  ]);
  useLayoutEffect(() => {
    function close(event: KeyboardEvent) {
      if (event.defaultPrevented || event.key !== "Escape") return;
      event.preventDefault();
      if (!event.repeat) goBack();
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
  // What `?` lists. The cross and the cases at one look know their own (Cross.tsx,
  // Recognise.tsx), and a drill on the cube has its list in OnCube.tsx.
  const keysOf: KeysOf | null =
    mode === "guide"
      ? null
      : id === "xcross" || id === "pair" || id === "slow"
        ? id
        : id === "f2l" && !parsed.set
          ? ({ first: "order", free: "slots", keyhole: "slots", cases: "f2l" }[
              (parsed.group ?? "cases") as F2lPart
            ] as KeysOf)
          : (id === "pll" || id === "oll") &&
              (way === "attack" || way === "predict")
            ? way
            : null;
  const wayBack = (
    <div data-part="trainers-way">
      <WayBack data-action="train-close" count={goalCount}>
        {back}
      </WayBack>
    </div>
  );
  // Their code is here before anyone opens them: they come in drawn.
  useEffect(() => {
    guideScreen.warm();
    cubeScreen.warm();
  }, []);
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
        {mode === "guide" ? (
          <TopRow key={route} data-part="trainers-head">
            {wayBack}
          </TopRow>
        ) : (
          <header data-part="trainers-head" data-no-timer={apart}>
            {wayBack}
            <h1>
              {lastLayer && way && way !== "predict" ? (
                <>
                  <span data-part="tr-exercise-stage">{t.tabs[lastLayer]}</span>{" "}
                  {t.way[way]}
                </>
              ) : (
                // `Predict PLL` names its set itself.
                (lastLayer && way && t.way[way]) || ownName
              )}
            </h1>
            <div data-part="trainers-tools" data-no-drill="">
              {/* No guide speaks of Predict PLL yet: PLL's own is about naming a case. */}
              {way !== "predict" && (
                <GuideDoor
                  route={
                    stage
                      ? guideOf(stage)
                      : `#/trainers/${id === "more" ? (set ?? "more") : id}/guide`
                  }
                  t={t}
                />
              )}
              <Tools at={setTools} />
            </div>
          </header>
        )}
        <TaskWait>
          {mode === "guide" ? (
            <Waits fallback={null}>
              <Guide
                id={id}
                part={parsed.group}
                language={language}
                holding={view.settings.holding}
                t={t}
              />
            </Waits>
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
            <section data-part="tr-task" data-phase="loading">
              <Preparing>{way === "cube" ? t.loading : t.opening}</Preparing>
            </section>
          ) : way === "predict" && id === "pll" ? (
            <Predict {...props} />
          ) : way === "attack" && (id === "pll" || id === "oll") ? (
            <Attack key={id} {...props} set={id} />
          ) : way === "cube" ? (
            <Waits
              fallback={
                <section data-part="tr-task" data-phase="loading">
                  <Preparing>{t.loading}</Preparing>
                </section>
              }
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
            </Waits>
          ) : (
            <Recognise
              key={id}
              {...props}
              set={id as "pll" | "oll"}
              group={parsed.group}
            />
          )}
        </TaskWait>
        {keysOf && (
          <ScreenKeys
            key={keysOf}
            lines={exerciseKeys(
              keysOf,
              language,
              undefined,
              (view.settings.startMode === "two-hand"
                ? ["timer.handLeft", "timer.handRight"]
                : ["timer.start"]
              ).flatMap((id) => keysFor(view.keymap, id).slice(0, 1)),
            )}
            words={words}
            closeLabel={t.title}
          />
        )}
      </main>
    </ToolsPlace.Provider>
  );
}
