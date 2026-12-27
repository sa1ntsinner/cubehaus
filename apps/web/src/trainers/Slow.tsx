import { formatTime } from "@cubehaus/core";
import { randomTurns, SCRAMBLE_TURNS } from "@cubehaus/cube/plan";
import {
  createTimerState,
  OFFICIAL_TIMER_CONFIG,
  reduceTimer,
  type TimerConfig,
  type TimerInput,
  type TimerState,
} from "@cubehaus/timer";
import {
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { browserCallOutputs, createCaller } from "../calls";
import { haptic } from "../feel/haptics";
import { reducedMotion } from "../feel/spring";
import { useAttemptScreen } from "../input/held-screen";
import { bindKeyboard } from "../input/keyboard";
import { watchSleep } from "../input/slept";
import { bindTouch } from "../input/touch";
import { isTouchPhone, isTouchScreen } from "../input/touch-screen";
import { keysFor } from "../keys/keymap";
import { solvesOf333 } from "../learn/read";
import { inspectionDisplay } from "../running";
import { InspectionCancel } from "../screens/InspectionCancel";
import { Segmented } from "../screens/Segmented";
import { Switch } from "../screens/Switch";
import { Moves } from "../screens/Timer";
import { CubeRow, cubeFirst, cubeSays, nowOf } from "./CubeGuide";
import { solvedGoal } from "./goals";
import { LOG, slowAttempt } from "./log";
import {
  createMetronome,
  DEFAULT_RATE,
  formatRate,
  isRate,
  type Metronome,
  parseRate,
  QUICK_RATES,
  stepRate,
} from "./metronome";
import { Preparing, useAfterLine } from "./Preparing";
import { Foot, StartPlate, usePhone, useSideways } from "./Round";
import { Setup, SetupRow } from "./Setup";
import {
  chance,
  Figure,
  TEST,
  type TrainerProps,
  useAttempts,
  useStored,
} from "./shared";
import {
  allSolves,
  atRate,
  type Beat,
  beatOf,
  isBest,
  paceOffer,
  rowOf,
  runOf,
  suggestedRate,
  usualAt,
  usualTime,
} from "./slow-coach";
import { useCube } from "./useCube";

const drawScramble = () => randomTurns(SCRAMBLE_TURNS, chance).join(" ");
/** Scrambles kept for ← (the newest twenty). */
const KEPT = 20;

/** The rate as stored: a number, or `auto` until one is chosen (then the suggestion). */
const isRateChoice = (value: string): value is string =>
  value === "auto" || isRate(value);
/** Inspection here: as on the timer (`auto`) until switched here. */
type Inspect = "auto" | "on" | "off";
const isInspect = (value: string): value is Inspect =>
  value === "auto" || value === "on" || value === "off";

/** The run whose offer was answered (its time), so that it is never lit twice. */
const isAnswered = (value: string): value is string => /^\d*$/.test(value);

/**
 * The person's usual 3×3 solve (ms) as it was at any moment, the fastest the metronome may
 * offer: from their solves of every session and the open one's newest. Undefined until read.
 */
function useUsual(
  view: TrainerProps["view"],
  solves: readonly { at: number; ms: number }[],
) {
  const [before, setBefore] = useState<readonly { at: number; ms: number }[]>();
  const latest = useRef(view);
  latest.current = view;
  const ready = view.dbState !== null;
  useEffect(() => {
    if (!ready) return;
    let gone = false;
    solvesOf333(latest.current)
      .catch(() => [])
      .then((found) => {
        if (!gone) setBefore(found);
      });
    return () => {
      gone = true;
    };
  }, [ready]);
  return useMemo(() => {
    if (!before) return undefined;
    return usualAt(allSolves(before, solves), null);
  }, [before, solves]);
}

/** Where the mouse may time as Space does: the large figure (DESIGN.md section 18). */
const FIGURE = '[data-trainer="slow"] [data-part="slow-figure"]';
/** The empty ground around it, where the mouse holds as on the figures. */
const GROUND =
  'main[data-trainers="slow"], [data-part="tr-task"][data-trainer="slow"], [data-part="slow-stage"]';

/**
 * Slow turning (DESIGN.md section 14c): a scramble for the real cube and a metronome, one
 * turn on each tick. It runs as the timer does and on the timer's own parts: the timer's
 * machine (`@cubehaus/timer`), its keys and touch (`input/keyboard.ts`, `input/touch.ts`)
 * with their rule that a clicked control never keeps Space, its inspection with the calls,
 * and its scramble line. Space starts inspection, a hold and its release start the run
 * and the beat on the same instant, any key or touch ends it; the result stays and the
 * next scramble is already there. The large figure counts the ticks: one is due per turn,
 * so the ticks a solve takes is the drill's score, lower with fewer pauses.
 */
export function Slow({ app, view, t }: TrainerProps) {
  const s = t.s;
  const [storedRate, storeRate] = useStored(
    app,
    view,
    "trainers.slow.rate",
    "auto",
    isRateChoice,
  );
  const [storedInspect, storeInspect] = useStored<Inspect>(
    app,
    view,
    "trainers.slow.inspection",
    "auto",
    isInspect,
  );
  const [answered, storeAnswered] = useStored(
    app,
    view,
    "trainers.slow.answered",
    "",
    isAnswered,
  );
  const { attempts, add } = useAttempts(app, view, LOG.slow);
  const runs = useMemo(
    () =>
      (attempts ?? [])
        .map(runOf)
        .filter((run): run is NonNullable<typeof run> => run !== null),
    [attempts],
  );

  // The person's own 3×3 results in the open session: a first rate, and the fastest.
  const event = view.current?.event;
  const solves = useMemo(
    () =>
      event === "333"
        ? view.rows.map(({ solve }) => ({
            at: solve.startedAt,
            ms: solve.dnf ? Number.NaN : solve.timeMs + 2000 * solve.plus2,
          }))
        : [],
    [event, view.rows],
  );
  const suggestion = useMemo(
    () => suggestedRate(solves.map(({ ms }) => ms)),
    [solves],
  );
  const rate =
    storedRate === null
      ? null
      : storedRate === "auto"
        ? (suggestion ?? DEFAULT_RATE)
        : Number(storedRate);
  // Another pace, when the runs ask for one (slow-coach.ts): lit in the row until it is
  // taken, another is chosen, or the next run passes it over.
  const newest = runs.at(-1);
  const usual = useUsual(view, solves);
  const raised = useMemo(
    () =>
      rate === null || usual === undefined
        ? null
        : paceOffer(runs, rate, { now: Date.now(), own: usual }),
    [runs, rate, usual],
  );
  const offer =
    raised === null || answered === null || String(raised.at) === answered
      ? null
      : raised.to;
  const inspect =
    storedInspect === null
      ? null
      : storedInspect === "auto"
        ? view.settings.inspection === "official"
        : storedInspect === "on";

  const [state, setState] = useState<TimerState>(createTimerState);
  const machine = useRef(state);
  const [deck, setDeck] = useState(() => ({ list: [drawScramble()], at: 0 }));
  const scramble = deck.list[deck.at] as string;
  const [count, setCount] = useState(0);
  const [inspectionMs, setInspectionMs] = useState(0);
  const [draft, setDraft] = useState<string | null>(null);
  // The newest run in words, with why another pace is lit, and which run that was.
  const [said, setSaid] = useState<{ at: number; words: string } | null>(null);
  const shownRow = useRef<readonly number[]>([]);
  const lamp = useRef<HTMLSpanElement>(null);
  const spokenRun = useRef<{ at: number; words: string } | null>(null);
  // The newest handlers, for listeners bound once.
  const latest = useRef<{
    dispatch(input: TimerInput): void;
    handle(key: KeyboardEvent, current: string): boolean;
  }>({ dispatch: () => {}, handle: () => false });

  // A smart cube: the scramble's last turn begins inspection, the first turn after it the
  // run, and the solved cube ends it; its turns tell how the beat was kept.
  const beat = useRef<Beat | undefined>(undefined);
  const cube = useCube({
    scramble,
    holding: "UF",
    goal: solvedGoal,
    heard: {
      ready(at) {
        const { phase, holdStartedAt } = machine.current;
        // As on the timer: a scramble put right under an inspection begins nothing.
        const free = phase === "idle" || phase === "stopped";
        if (inspect && holdStartedAt === null && free)
          latest.current.dispatch({ type: "activate", at });
      },
      start(round) {
        latest.current.dispatch({ type: "deviceStart", at: round.startedAt });
      },
      // Its inspection would count on over a solve already going.
      missed() {
        if (machine.current.phase === "inspecting")
          latest.current.dispatch({ type: "cancel", at: performance.now() });
      },
      done(round) {
        if (round.late) return;
        if (rate !== null)
          beat.current = beatOf(round.moves, round.offsets, rate);
        latest.current.dispatch({
          type: "deviceStop",
          at: round.startedAt + round.ms,
          timeMs: round.ms,
        });
        beat.current = undefined;
      },
    },
  });

  const metronome = useRef<Metronome | null>(null);
  useEffect(() => {
    const made = createMetronome({
      // A test build makes no sound unless asked (`?test-sound=1`): the beat is judged
      // by the ticks it places, never through the speakers.
      muted:
        TEST && new URLSearchParams(location.search).get("test-sound") !== "1",
      // The page went to the background or the audio was taken: a run ends unsaved, so
      // no silent beat goes on and no run is judged by a beat nobody heard.
      onStop: () => {
        if (machine.current.phase === "running")
          latest.current.dispatch({ type: "cancel", at: performance.now() });
      },
    });
    metronome.current = made;
    if (TEST)
      (window as unknown as { __slowTurning?: Metronome }).__slowTurning = made;
    return () => {
      made.close();
      metronome.current = null;
    };
  }, []);

  // The judge's calls at 8 and 12 seconds, as the timer makes them.
  const [outputs] = useState(browserCallOutputs);
  const language: "ru" | "en" = view.settings.language === "ru" ? "ru" : "en";
  const callSettings = useRef({ calls: view.settings.calls, language });
  callSettings.current = { calls: view.settings.calls, language };
  const [caller] = useState(() =>
    createCaller(
      () => ({
        mode: callSettings.current.calls,
        language: callSettings.current.language,
      }),
      outputs,
    ),
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new choice or language loads its clips.
  useEffect(() => {
    caller.prepare();
  }, [caller, view.settings.calls, language]);
  useEffect(() => () => caller.quiet(), [caller]);

  const config = (): TimerConfig => ({
    ...OFFICIAL_TIMER_CONFIG,
    inspectionMs: inspect ? 15_000 : null,
    holdMs: view.settings.holdMs,
  });

  const nextScramble = () =>
    setDeck((was) => {
      if (was.at + 1 < was.list.length) return { ...was, at: was.at + 1 };
      const list = [...was.list, drawScramble()].slice(-KEPT);
      return { list, at: list.length - 1 };
    });
  const previousScramble = () =>
    setDeck((was) => (was.at > 0 ? { ...was, at: was.at - 1 } : was));

  const choose = (next: number) => {
    setDraft(null);
    if (offer !== null && raised) storeAnswered(String(raised.at));
    storeRate(formatRate(next));
  };

  /** One input to the timer's machine, and what the beat and the calls do about it. */
  const dispatch = (input: TimerInput) => {
    const m = metronome.current;
    if (rate === null || inspect === null || !m) return;
    if (input.type === "press" || input.type === "release") {
      // WebKit wakes audio only inside a press: the beat's, and the calls'. The release of
      // the key that stopped a run is no press.
      if (input.type === "press" || machine.current.phase !== "stopped")
        m.prime();
      if (view.settings.calls !== "off") outputs.unlock();
    }
    const previous = machine.current;
    const { state: next, effects } = reduceTimer(previous, input, config());
    machine.current = next;
    app.activity.timing("slow", next);
    if (next !== previous) setState(next);

    if (
      previous.inspectionStartedAt === null &&
      next.inspectionStartedAt !== null
    )
      setInspectionMs(0);
    if (
      previous.inspectionStartedAt !== null &&
      next.inspectionStartedAt === null
    )
      caller.quiet();
    // Armed: a quiet count-in at the rate, so the first turn lands on the beat.
    if (next.phase === "ready" && previous.phase !== "ready")
      m.start(rate, { soft: true });
    if (next.phase === "running" && previous.phase !== "running") {
      // The first tick is the release itself.
      m.start(rate, m.awake() ? { lead: 0 } : {});
      setCount(0);
      setSaid(null);
      haptic("start");
    } else if (
      // Let go of before it was a run: the audio sleeps again.
      (previous.phase === "ready" ||
        previous.phase === "holding" ||
        previous.phase === "inspecting") &&
      next.phase !== previous.phase &&
      (next.phase === "idle" || next.phase === "stopped")
    )
      m.stop();
    // Let go of: the cube follows this same scramble again from where it stands.
    if (
      (input.type === "cancel" || input.type === "hidden") &&
      next !== previous
    )
      cube.again();
    if (previous.phase === "running" && next.phase !== "running") {
      m.stop();
      haptic("stop");
    }
    for (const effect of effects) {
      if (effect.type === "inspectionStarted") caller.inspect(effect.at);
      else if (effect.type === "call") caller.call(effect.seconds);
      else if (effect.type === "solve") {
        const run = slowAttempt(
          {
            rate,
            scramble,
            runMs: effect.timeMs,
            inspectionMs: effect.inspectionMs,
            beat: beat.current,
          },
          Date.now(),
        );
        add(run);
        const kept = runOf(run);
        if (kept)
          setSaid({
            at: kept.at,
            words: s.heard(
              kept.ticks,
              formatRate(rate),
              formatTime(kept.ms, { precision: view.settings.precision }),
            ),
          });
        // The next scramble is there before the result is read, as on the timer.
        nextScramble();
      }
    }
  };

  /** Keys the timer's own binding does not take: the scramble, the rate, inspection. */
  const handle = (key: KeyboardEvent, current: string): boolean => {
    const phase = machine.current.phase;
    if (current === "typing" || current === "modal") return false;
    if (key.metaKey || key.ctrlKey || key.altKey) return false;
    // Esc during an attempt is taken before this (`takeEscape` below).
    if (current === "inspecting") return false;
    if (phase !== "idle" && phase !== "stopped") return false;
    // The tabs and the rate's plates keep their arrows.
    if (
      key.target instanceof Element &&
      key.target.closest('[role="tablist"], [role="radiogroup"]')
    )
      return false;
    if (rate === null) return false;
    if (key.key === "ArrowRight") nextScramble();
    else if (key.key === "ArrowLeft") previousScramble();
    else if (key.key === "ArrowUp" || key.key === "+" || key.key === "=")
      choose(stepRate(rate, 1));
    else if (key.key === "ArrowDown" || key.key === "-" || key.key === "_")
      choose(stepRate(rate, -1));
    else if (key.code === "KeyI" && inspect !== null)
      storeInspect(inspect ? "off" : "on");
    else return false;
    return true;
  };

  latest.current = { dispatch, handle };

  const { startMode, holdMs } = view.settings;
  const [startCode = null] = keysFor(view.keymap, "timer.start");
  const [leftCode = ""] = keysFor(view.keymap, "timer.handLeft");
  const [rightCode = ""] = keysFor(view.keymap, "timer.handRight");
  const holdRef = useRef(holdMs);
  holdRef.current = holdMs;
  const loaded =
    useAfterLine(rate === null || inspect === null ? null : true) !== null;
  useLayoutEffect(() => {
    if (!loaded) return;
    const unbindKeyboard = bindKeyboard(
      window,
      (input) => latest.current.dispatch(input),
      () => machine.current.phase,
      {
        startMode,
        startCode,
        handCodes: [leftCode, rightCode],
        get holdMs() {
          return holdRef.current;
        },
        inspecting: () => machine.current.inspectionStartedAt !== null,
        holding: () => machine.current.holdStartedAt !== null,
        handle: (key, current) => latest.current.handle(key, current),
      },
    );
    const unbindTouch = bindTouch(
      window,
      (input) => latest.current.dispatch(input),
      () => machine.current.phase,
      {
        mouseOn: FIGURE,
        mouseGround: GROUND,
        holdMs: () => holdRef.current,
      },
    );
    // Esc during an attempt lets go of it here and stays: heard before the screen's own
    // Esc (back to the timer), which waits for a key nobody took.
    const takeEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const now = machine.current;
      const busy =
        now.inspectionStartedAt !== null ||
        now.holdStartedAt !== null ||
        now.phase === "holding" ||
        now.phase === "ready" ||
        now.phase === "running";
      if (!busy) return;
      event.preventDefault();
      unbindKeyboard.reset();
      latest.current.dispatch({ type: "cancel", at: event.timeStamp });
    };
    window.addEventListener("keydown", takeEscape, true);
    const hidden = (event: Event) => {
      if (!document.hidden) return;
      caller.quiet();
      unbindKeyboard.reset();
      latest.current.dispatch({ type: "hidden", at: event.timeStamp });
    };
    document.addEventListener("visibilitychange", hidden);
    const awake = watchSleep((ms) =>
      latest.current.dispatch({ type: "slept", ms }),
    );
    return () => {
      awake();
      unbindKeyboard();
      unbindTouch();
      window.removeEventListener("keydown", takeEscape, true);
      document.removeEventListener("visibilitychange", hidden);
      // Leaving mid-attempt: nothing is kept.
      if (machine.current.phase !== "stopped")
        latest.current.dispatch({ type: "cancel", at: performance.now() });
    };
  }, [loaded, startMode, startCode, leftCode, rightCode, caller]);

  // The clock: inspection counted, the hold armed, the calls made.
  const phase = state.phase;
  const inspecting = state.inspectionStartedAt !== null;
  useEffect(() => {
    if (!inspecting && phase !== "holding") return;
    let frame = 0;
    const tick = (at: number) => {
      latest.current.dispatch({ type: "tick", at });
      const started = machine.current.inspectionStartedAt;
      if (started !== null) setInspectionMs(Math.max(0, at - started));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [inspecting, phase]);

  // The beat as seen: the ticks heard so far, read each frame from the beat's own clock,
  // and the lamp lit on each one, the count-in's too.
  const beating = phase === "running" || phase === "ready";
  useEffect(() => {
    const m = metronome.current;
    if (!beating || !m || rate === null) return;
    let frame = 0;
    let shown = -1;
    const beat = 1000 / rate;
    const quiet = reducedMotion();
    const look = () => {
      frame = requestAnimationFrame(look);
      if (!m.begun()) return;
      const now = m.heard();
      const ticks = m.ticks();
      let heard = 0;
      while (heard < ticks.length && (ticks[heard] as number) <= now) heard++;
      if (heard === shown) return;
      shown = heard;
      if (phase === "running") setCount(heard);
      if (heard === 0) return;
      // Lit on the tick, dimming until the next; with reduced motion lit for the first
      // half of the beat and dim for the second, with no fade.
      lamp.current?.animate?.(
        [{ opacity: 1 }, { opacity: 0.25 }],
        quiet
          ? { duration: beat / 2, easing: "steps(1, end)", fill: "forwards" }
          : {
              duration: Math.min(beat * 0.9, 420),
              easing: "cubic-bezier(0.23, 1, 0.32, 1)",
              fill: "forwards",
            },
      );
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [beating, phase, rate]);

  const attempt = phase !== "idle" && phase !== "stopped";
  useAttemptScreen(attempt);

  const phone = usePhone();
  // On its side too: a press that starts it is seen nowhere.
  const plates = useSideways() || phone;
  // The plate that starts: let go of it and the clock runs (or inspection begins), as
  // after a hold.
  const start = (at: number) => {
    dispatch({ type: "press", at: at - holdMs });
    dispatch({ type: "tick", at });
    dispatch({ type: "release", at });
  };
  if (!loaded || rate === null || inspect === null)
    return (
      <section data-part="tr-task" data-trainer="slow" data-phase="loading">
        <Preparing>{t.opening}</Preparing>
      </section>
    );

  const precision = view.settings.precision;
  const settled = phase === "idle" || phase === "stopped";
  const touch = isTouchScreen();
  const first = attempts !== null && runs.length === 0;

  // The large figure: the ticks of the newest run at rest, the count while it runs,
  // inspection's count, and the hollow zero rising under a hold.
  const shownInspection =
    inspecting && phase !== "running" ? inspectionDisplay(inspectionMs) : null;
  const figure = shownInspection
    ? shownInspection.text
    : phase === "running"
      ? String(count)
      : settled && newest
        ? String(newest.ticks)
        : "0";
  const look = shownInspection
    ? "inspecting"
    : phase === "holding"
      ? "holding"
      : phase === "ready"
        ? "ready"
        : phase === "running"
          ? "running"
          : newest
            ? "result"
            : "empty";

  const settledOffer = settled ? offer : null;
  const reason =
    settledOffer === null || !raised
      ? ""
      : settledOffer > rate
        ? s.faster(raised.within)
        : s.slower(raised.within, raised.lost);
  // Under the figure: what it counts, then what is worth saying of the run.
  const lines = (() => {
    if (phase === "ready") return [first && !touch ? s.letGo : ""];
    // A phone gets no line telling the finger what to do (owner, 2026-11-24).
    // The large figure counts ticks a moment later: what it counts now has its name.
    if (inspecting || phase === "holding")
      return [inspecting ? s.inspection : first && !touch ? s.hold : ""];
    if (!settled) return [cube.lost ? t.smart.lost : ""];
    const asked = cubeSays(cube, t);
    if (asked && !newest) return [asked];
    if (!newest) {
      const start = cube.view
        ? cubeFirst(cube.view, t, inspect)
        : touch
          ? ""
          : inspect
            ? s.press
            : s.hold;
      return first ? [s.pace(rate), start] : [];
    }
    return [
      s.result(newest.ticks, formatTime(newest.ms, { precision })),
      ...(asked
        ? [asked]
        : [
            newest.stops === undefined
              ? ""
              : s.stops(newest.stops, formatTime(newest.longestMs ?? 0)),
            // Why another pace is lit is said of the run that lit it alone.
            raised?.at === newest.at ? reason : "",
          ]),
    ];
  })().filter(Boolean);
  const progress = atRate(runs, rate);
  // Said once and whole, when the run is among the others; an offer taken or gone since
  // does not change it.
  if (said && spokenRun.current?.at !== said.at && newest?.at === said.at)
    spokenRun.current = {
      at: said.at,
      words: [said.words, raised?.at === said.at ? reason : ""]
        .filter(Boolean)
        .join(". "),
    };
  const spoken = said ? (spokenRun.current?.words ?? "") : "";

  const paces = rowOf(QUICK_RATES, rate, shownRow.current);
  shownRow.current = paces;
  const row = paces.map(formatRate);
  const lit = settledOffer === null ? null : formatRate(settledOffer);
  const commit = (text: string) => {
    if (draft === null) return;
    const value = parseRate(text);
    if (value !== null && value !== rate) choose(value);
    else setDraft(null);
  };

  const options = (
    <>
      <SetupRow label={s.inspection}>
        <Switch
          data-action="slow-inspection"
          aria-label={s.inspection}
          aria-keyshortcuts="I"
          checked={inspect}
          onChange={(on) => storeInspect(on ? "on" : "off")}
        />
      </SetupRow>
      <CubeRow cube={cube} t={t} />
    </>
  );
  const figures = (
    <p data-part="tr-progress">
      {progress && (
        <>
          <Figure name={s.median} value={String(progress.median)} />
          <Figure name={s.best} value={String(progress.best)} />
        </>
      )}
    </p>
  );
  return (
    <section
      data-part="tr-task"
      data-trainer="slow"
      data-phase={phase}
      data-inspecting={inspecting || undefined}
      data-rate={formatRate(rate)}
      data-inspection={inspect ? "on" : "off"}
      data-touch-phone={isTouchPhone() || undefined}
      style={{ "--hold": `${holdMs}ms` } as CSSProperties}
    >
      <p data-heard data-part="scramble-heard" lang="en">
        {scramble}
      </p>
      <p data-part="slow-scramble" data-no-timer="mouse">
        <button
          type="button"
          data-no-timer
          data-action="scramble-previous"
          aria-label={s.previous}
          aria-disabled={deck.at > 0 ? undefined : true}
          title={`${s.previous} · ←`}
          onClick={previousScramble}
        />
        <span data-part="scramble-moves" aria-hidden="true">
          <Moves
            line={scramble}
            event="333"
            upto={null}
            now={nowOf(cube.view)}
          />
        </span>
        <button
          type="button"
          data-no-timer
          data-action="scramble-next"
          aria-label={s.next}
          title={`${s.next} · →`}
          onClick={nextScramble}
        />
      </p>
      <div data-part="slow-stage">
        {/* The tick is seen, never announced; a finished run is said once, below. */}
        <output
          data-part="slow-figure"
          aria-live="off"
          data-look={look}
          data-band={shownInspection?.band}
          data-penalty={shownInspection?.penalty}
          data-armed={phase === "ready" || undefined}
          data-record={(look === "result" && isBest(runs)) || undefined}
        >
          {figure}
        </output>
        <p data-part="slow-line" data-cube={cube.view ? "" : undefined}>
          {lines.map((line) => (
            <span key={line}>{line}</span>
          ))}
          {/* One small light on the beat, from the count-in to the stop. */}
          {beating && !cube.lost && (
            <i data-part="slow-lamp" ref={lamp} aria-hidden="true" />
          )}
        </p>
      </div>
      <div data-part="slow-controls" data-no-timer>
        <Segmented
          part="slow-rates"
          options={row}
          value={formatRate(rate)}
          label={s.rate}
          name={(each) => each}
          onChange={(each) => choose(Number(each))}
          item={(each) => ({
            "data-action": "tr-rate",
            "data-rate": each,
            ...(each === lit
              ? {
                  "data-offer": offer !== null && offer > rate ? "up" : "down",
                  "aria-label": `${each}. ${reason}`,
                  title: `${each} ${s.unit} (${offer !== null && offer > rate ? "↑" : "↓"})`,
                }
              : {}),
          })}
        >
          <input
            data-part="tr-rate"
            data-field="bare"
            type="text"
            inputMode="decimal"
            enterKeyHint="done"
            autoComplete="off"
            spellCheck={false}
            role="spinbutton"
            aria-label={s.otherLabel}
            aria-valuenow={rate}
            aria-valuemin={0.5}
            aria-valuemax={10}
            aria-valuetext={`${formatRate(rate)} ${s.unit}`}
            placeholder={s.other}
            value={draft ?? ""}
            onChange={(input) => setDraft(input.target.value)}
            onBlur={(input) => commit(input.currentTarget.value)}
            onKeyDown={(input) => {
              if (input.key === "Enter" || input.key === "Escape") {
                input.preventDefault();
                if (input.key === "Escape") input.currentTarget.value = "";
                input.currentTarget.blur();
              } else if (input.key === "ArrowUp" || input.key === "ArrowDown") {
                input.preventDefault();
                choose(stepRate(rate, input.key === "ArrowUp" ? 1 : -1));
              }
            }}
          />
        </Segmented>
        {!phone && <Setup label={t.setUp}>{options}</Setup>}
      </div>
      {!phone && figures}
      {phone && (
        <Foot label={t.setUp} figures={progress ? figures : undefined}>
          {options}
        </Foot>
      )}
      {plates && (
        <div data-part="tr-actions" data-look="plates">
          {phase === "running" ? (
            <span data-part="tr-press" data-look="plate" data-weight="primary">
              {t.stop}
            </span>
          ) : (
            <StartPlate
              label={inspect && !inspecting ? t.x.inspection : t.start}
              onStart={start}
            />
          )}
        </div>
      )}
      <p data-part="time-said" data-heard aria-live="polite">
        {spoken}
      </p>
      {isTouchPhone() && (
        <InspectionCancel
          label={s.cancel}
          onCancel={() =>
            latest.current.dispatch({ type: "cancel", at: performance.now() })
          }
          holdMs={holdMs}
          shown={inspecting}
        />
      )}
    </section>
  );
}
