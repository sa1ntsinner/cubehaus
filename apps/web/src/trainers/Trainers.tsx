import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { AppView, createAppState } from "../app-state";
import { visibleMenus } from "../menu-visibility";
import { backToTimer, depthHere, replaceRoute } from "../navigation";
import { Choice } from "../screens/Choice";
import { naturalWidths } from "../screens/plate-row";
import { Segmented } from "../screens/Segmented";
import { Tabs } from "../screens/Tabs";
import type { Text } from "../text";
import type { TrainSet } from "../train-state";
import { Attack } from "./Attack";
import { Cross } from "./Cross";
import { isMoreSet, moreChoices, type Way, wayOf, waysFor } from "./cube-sets";
import { isExercise } from "./exercise";
import { F2l } from "./F2l";
import { Pair } from "./Pair";
import { PracticeHome } from "./PracticeHome";
import { Predict } from "./Predict";
import { rememberPractice } from "./practice-start";
import { Recognise } from "./Recognise";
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
  trainerIds,
} from "./route";
import { Slow } from "./Slow";
import { useStored } from "./shared";
import { type TrainerId, type TrainerWords, trainerWords } from "./words";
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

const MODES: readonly TrainerMode[] = ["practice", "guide"];

/**
 * The trainers (DESIGN.md section 14c): planning the cross and making it without
 * looking, planning an xcross, following the first pair, PLL and OLL named at one look
 * or met on the real cube, every PLL in a row against one clock, COLL and the other algorithm sets on the real cube, and slow
 * turning to a metronome. A place of their own, reached from the timer's dumbbell: they
 * stand in a frame like Algorithms' (the trainers where the sets are, Practice and Guide
 * where the modes are). The way back is the timer.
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
  const chooseStage = (next: Stage) => {
    if ((CROSS_STAGES as readonly Stage[]).includes(next)) setCrossStage(next);
    else setF2lStage(next);
    replaceRoute(stageRoute(next, mode));
  };
  // A trainer, a mode or a way is a tab of one screen: the address is replaced, so Back,
  // the browser's swipe and the way back all leave the trainers in one step (as Settings'
  // sections do), never walk the tabs one by one.
  const go = (next: { id?: TrainerId; mode?: TrainerMode }) => {
    if (next.id) replaceRoute(routeOf(next.id, next.mode ?? mode));
    else
      replaceRoute(
        stage
          ? stageRoute(stage, next.mode ?? mode)
          : routeOf(id, next.mode ?? mode),
      );
  };
  const chooseWay = (next: Way) => {
    if (id === "pll") setPllWay(next);
    else if (id === "oll") setOllWay(next);
    replaceRoute(`#/trainers/${id}/practice/${next}`);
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
  // PLL and OLL: the look-alike quiz, or the case met on the person's own cube.
  const wayChoice =
    (id === "pll" || id === "oll") && way ? (
      <WayChoice
        key={`${id}/${language}`}
        ways={waysFor(id)}
        way={way}
        t={t}
        onChange={chooseWay}
      />
    ) : null;
  // PLL and OLL on the cube: the hand, a menu plate beside the cases.
  const handChoice =
    lastLayer && way === "cube" && hand ? (
      <Choice
        value={hand}
        data-look="menu"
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
  const setChoice =
    id === "more" && set ? (
      <Choice
        value={set}
        data-look="menu"
        data-action="tr-cube-set"
        data-set={set}
        aria-label={t.sets.label}
        onChange={(next) => {
          if (!isMoreSet(next)) return;
          setMoreSet(next);
          replaceRoute(`#/trainers/${next}/practice`);
        }}
      >
        {moreChoices(view.settings.hiddenMenus, set).map((each) => (
          <option key={each} value={each} label={t.sets.short[each]}>
            {t.sets.name[each]}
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
          routeOf={(each) => routeOf(each, "practice")}
          weak={weakWords[language].title}
          plan={todayWords[language].title}
          library={words.train.title}
        />
      </main>
    );
  return (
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
        <h1>{t.title}</h1>
        <Tabs
          part="trainer-tabs"
          ids={visibleMenus(trainerIds, view.settings.hiddenMenus, tab)}
          selected={tab}
          label={t.title}
          name={(each) => t.tabShort[each] ?? t.tabs[each]}
          href={(each) => routeOf(each, mode)}
          choose={(each) => go({ id: each })}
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
        <Tabs
          part="train-mode-tabs"
          ids={MODES}
          selected={mode}
          label={t.modeLabel}
          name={(each) => t.modes[each]}
          choose={(each) => go({ mode: each })}
          item={(each) => ({
            "data-action": "trainer-mode",
            "data-mode": each,
          })}
        />
        {stage && tab === "f2l" && (
          <div data-part="tr-stages">
            <Choice
              data-look="menu"
              data-action="f2l-stage"
              value={stage}
              aria-label={t.f2l.stage}
              onChange={(value) => {
                const next = F2L_STAGES.find((each) => each === value);
                if (next) chooseStage(next);
              }}
            >
              {F2L_STAGES.map((each) => (
                <option key={each} value={each}>
                  {t.f2l.stages[each]}
                </option>
              ))}
            </Choice>
          </div>
        )}
        {stage && tab === "cross" && (
          <Segmented
            part="tr-stages"
            size="compact"
            options={CROSS_STAGES}
            value={stage}
            label={t.f2l.stage}
            name={(each) => t.f2l.stages[each]}
            onChange={chooseStage}
            item={(each) => ({
              "data-action": "trainer",
              "data-stage": each,
              "data-trainer": each === "xcross" ? "xcross" : undefined,
            })}
          />
        )}
        {mode === "practice" && (wayChoice || setChoice) && (
          <div data-part="tr-stages" data-method>
            {wayChoice ?? setChoice}
          </div>
        )}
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
  );
}

/**
 * PLL's and OLL's way to train: a segmented row while its words fit the header, two to a
 * line where they would not (PLL's four in Russian at 320 px, 2026-12-15 and aw-52: a row
 * that scrolls hid the first way under the edge), and a menu plate only where even two
 * would not fit (a large text size). Each way's own width is measured whichever way the
 * row stands, so it opens out again when the room comes back.
 */
function WayChoice({
  ways,
  way,
  t,
  onChange,
}: {
  ways: readonly Way[];
  way: Way;
  t: TrainerWords;
  onChange: (next: Way) => void;
}) {
  const hold = useRef<HTMLDivElement>(null);
  // One line's width and two to a line's, kept from when the row last stood.
  const need = useRef({ one: 0, two: 0 });
  const [fit, setFit] = useState<"row" | "wrap" | "menu">("row");
  const menu = fit === "menu";
  useLayoutEffect(() => {
    const box = hold.current?.parentElement;
    if (!box) return;
    const check = () => {
      if (!box.isConnected || !box.clientWidth) return;
      const row = hold.current?.querySelector<HTMLElement>(
        '[data-part="tr-way"]',
      );
      if (row) {
        // Each way at its own width (its words, its padding, its bold copy), as it
        // would stand in one line, whichever way it stands now.
        const own = naturalWidths([
          ...row.querySelectorAll<HTMLElement>('[data-part="plate-option"]'),
        ]);
        const style = getComputedStyle(row);
        const frame =
          Number.parseFloat(style.paddingLeft) +
          Number.parseFloat(style.paddingRight);
        need.current = {
          one: own.reduce((sum, each) => sum + each, 0) + frame,
          two: 2 * Math.max(0, ...own) + frame,
        };
      }
      const room = box.clientWidth + 1;
      setFit(
        need.current.one <= room
          ? "row"
          : need.current.two <= room
            ? "wrap"
            : "menu",
      );
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(box);
    if (document.fonts?.status === "loading")
      void document.fonts.ready.then(check);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={hold}
      data-part="tr-way-hold"
      data-wrap={fit === "wrap" ? "" : undefined}
    >
      {menu ? (
        <Choice
          value={way}
          data-look="menu"
          data-action="tr-way-menu"
          data-way={way}
          aria-label={t.way.label}
          onChange={(next) => {
            if ((ways as readonly string[]).includes(next))
              onChange(next as Way);
          }}
        >
          {ways.map((each) => (
            <option key={each} value={each}>
              {t.way[each]}
            </option>
          ))}
        </Choice>
      ) : (
        <Segmented
          part="tr-way"
          options={ways}
          value={way}
          label={t.way.label}
          name={(each) => t.way[each]}
          onChange={onChange}
          item={(each) => ({ "data-action": "tr-way", "data-way": each })}
        />
      )}
    </div>
  );
}
