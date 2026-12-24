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
import { bindKeyboard } from "../input/keyboard";
import { bindTouch } from "../input/touch";
import { isTouchPhone, isTouchScreen } from "../input/touch-screen";
import { keysFor } from "../keys/keymap";
import { wakeLockHost } from "../phone-app";
import { inspectionDisplay } from "../running";
import { InspectionCancel } from "../screens/InspectionCancel";
import { Segmented } from "../screens/Segmented";
import { Switch } from "../screens/Switch";
import { Moves } from "../screens/Timer";
import { keepAwake } from "../wake-lock";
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
import { Foot, StartPlate, usePhone, useSideways } from "./Round";
import { Setup, SetupRow } from "./Setup";
import {
  chance,
  TEST,
  type TrainerProps,
  useAttempts,
  useStored,
} from "./shared";
import { atRate, isBest, nextRate, runOf, suggestedRate } from "./slow-coach";

const QUICK_RATE_IDS = QUICK_RATES.map(String);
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
  const { attempts, add } = useAttempts(app, view, LOG.slow);
  const runs = useMemo(
    () =>
      (attempts ?? [])
        .map(runOf)
        .filter((run): run is NonNullable<typeof run> => run !== null),
    [attempts],
  );

  // A first rate from the person's own 3×3 results in the open session.
  const event = view.current?.event;
  const suggestion = useMemo(
    () =>
      event === "333"
        ? suggestedRate(
            view.rows.map(({ solve }) =>
              solve.dnf ? Number.NaN : solve.timeMs + 2000 * solve.plus2,
            ),
          )
        : null,
    [event, view.rows],
  );
  const rate =
    storedRate === null
      ? null
      : storedRate === "auto"
        ? (suggestion ?? DEFAULT_RATE)
        : Number(storedRate);
  const fromTimes = storedRate === "auto" && suggestion !== null;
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
  const [said, setSaid] = useState("");
  const caret = useRef<HTMLSpanElement>(null);
  // The newest handlers, for listeners bound once.
  const latest = useRef<{
    dispatch(input: TimerInput): void;
    handle(key: KeyboardEvent, current: string): boolean;
  }>({ dispatch: () => {}, handle: () => false });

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
    storeRate(formatRate(next));
  };

  /** One input to the timer's machine, and what the beat and the calls do about it. */
  const dispatch = (input: TimerInput) => {
    const m = metronome.current;
    if (rate === null || inspect === null || !m) return;
    if (input.type === "press" || input.type === "release") {
      // WebKit wakes audio only inside a press: the beat's, and the calls'.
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
      setSaid("");
      haptic("start");
    } else if (previous.phase === "ready" && next.phase !== "ready") m.stop();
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
          },
          Date.now(),
        );
        add(run);
        const kept = runOf(run);
        if (kept)
          setSaid(
            s.heard(
              kept.ticks,
              formatRate(rate),
              formatTime(kept.ms, { precision: view.settings.precision }),
            ),
          );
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
  const loaded = rate !== null && inspect !== null;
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
    return () => {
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
  // and the caret lit on each one, the count-in's too.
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
      caret.current?.animate?.(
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

  // The screen stays on through an attempt, unless the app's own setting keeps it on.
  const awake = view.settings.awake;
  const attempt = phase !== "idle" && phase !== "stopped";
  useEffect(() => {
    if (!attempt || awake) return;
    return keepAwake(wakeLockHost(), document);
  }, [attempt, awake]);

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
  if (rate === null || inspect === null)
    return (
      <section data-part="tr-task" data-trainer="slow" data-phase="loading" />
    );

  const newest = runs.at(-1);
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

  const offer =
    newest && formatRate(newest.rate) === formatRate(rate)
      ? nextRate(runs, rate)
      : null;
  const cue = (() => {
    if (phase === "ready") return first && !touch ? s.letGo : "";
    // A phone gets no line telling the finger what to do (owner, 2026-11-24).
    // The large figure counts ticks a moment later: what it counts now has its name.
    if (inspecting || phase === "holding")
      return [inspecting ? s.inspection : "", first && !touch ? s.hold : ""]
        .filter(Boolean)
        .join(" · ");
    if (!settled) return "";
    if (newest) {
      const result = s.result(
        newest.ticks,
        formatRate(newest.rate),
        formatTime(newest.ms, { precision }),
      );
      return offer === null
        ? result
        : `${result} · ${s.offer(formatRate(offer))}`;
    }
    const walk = !first || touch ? "" : inspect ? s.press : s.hold;
    const from = fromTimes ? s.fromTimes(formatRate(rate)) : "";
    return [from, walk].filter(Boolean).join(" · ");
  })();
  const progress = atRate(runs, rate);

  const quick = (QUICK_RATES as readonly number[]).includes(rate);
  const savedRate = quick ? "" : formatRate(rate);
  const commit = (text: string) => {
    if (draft === null) return;
    const value = parseRate(text);
    if (value !== null && value !== rate) choose(value);
    else setDraft(null);
  };

  const options = (
    <SetupRow label={s.inspection}>
      <Switch
        data-action="slow-inspection"
        aria-label={s.inspection}
        aria-keyshortcuts="I"
        checked={inspect}
        onChange={(on) => storeInspect(on ? "on" : "off")}
      />
    </SetupRow>
  );
  const figures = (
    <p data-part="tr-progress">
      {progress && (
        <span>
          {s.atRate(formatRate(rate), progress.median, progress.best)}
        </span>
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
      <p data-heard data-part="scramble-heard">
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
          <Moves line={scramble} event="333" upto={null} />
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
          <span
            data-part="tr-caret"
            ref={caret}
            aria-hidden="true"
            data-hidden={(shownInspection && phase !== "ready") || undefined}
          />
        </output>
        <p data-part="slow-line">{cue}</p>
      </div>
      <div data-part="slow-controls" data-no-timer>
        <Segmented
          part="slow-rates"
          options={QUICK_RATE_IDS}
          value={quick ? String(rate) : null}
          label={s.rate}
          name={(each) => each}
          onChange={(each) => choose(Number(each))}
          item={(each) => ({ "data-action": "tr-rate", "data-rate": each })}
        >
          <input
            data-part="tr-rate"
            data-field="bare"
            data-on={!quick || undefined}
            data-custom={!quick || undefined}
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
            value={draft ?? savedRate}
            onChange={(input) => setDraft(input.target.value)}
            onBlur={(input) => commit(input.currentTarget.value)}
            onKeyDown={(input) => {
              if (input.key === "Enter" || input.key === "Escape") {
                input.preventDefault();
                if (input.key === "Escape")
                  input.currentTarget.value = savedRate;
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
        {said}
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
