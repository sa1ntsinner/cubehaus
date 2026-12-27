import {
  pictureOf,
  pllArrows,
  startOf,
  type TrainerCaseData,
} from "@cubehaus/algs/trainer";
import { formatAverage, formatTime, newId } from "@cubehaus/core";
import { holdingFaces } from "@cubehaus/cube/holding";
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
import { readAlgChoices } from "../db/alg-choices";
import { haptic } from "../feel/haptics";
import { useAttemptScreen } from "../input/held-screen";
import { bindKeyboard } from "../input/keyboard";
import { watchSleep } from "../input/slept";
import { bindTouch } from "../input/touch";
import { isTouchPhone } from "../input/touch-screen";
import { keysFor } from "../keys/keymap";
import { formatRunning } from "../running";
import { CaseDiagram } from "../scramble/TrainingDiagrams";
import { Segmented } from "../screens/Segmented";
import { Switch } from "../screens/Switch";
import { type AlgChoices, myAlg } from "../train-state";
import { practiceSet } from "./algorithms";
import { Foot, StartPlate, usePhone, useSideways } from "./Round";
import { SetupRow } from "./Setup";
import { chance, type TrainerProps, useAttempts, useStored } from "./shared";
import "./attack.css";
import { Preparing, useAfterLine } from "./Preparing";
import {
  type AttackRun,
  type AttackSet,
  attackAttempt,
  attackLog,
  attackRunOf,
  bestOf,
  deckOf,
  isOrder,
  isPace,
  isRecord,
  keptName,
  type Order,
  type Pace,
  pacesFor,
  perCase,
  runsOf,
  slowest,
} from "./time-attack";

/** Where the mouse may time as Space does: the large time (DESIGN.md section 18). */
const FIGURE = '[data-trainer="attack"] [data-part="atk-time"]';
/** The empty ground around it, where the mouse holds as on the figures. */
const GROUND =
  'main[data-way="attack"], [data-part="tr-task"][data-trainer="attack"], [data-part="atk-stage"]';

type Result = { run: AttackRun; record: boolean };

/**
 * One case as a small card: its picture from above (PLL with its arrows where it stands
 * large, OLL its yellow alone) and its name, OLL's number alone in the small cards (`21`, `OLL 21` large).
 */
function Card({
  set,
  c,
  faces,
  split,
  slow,
  part = "atk-case",
  turns = 0,
}: {
  /** U turns of the picture: where the person's own algorithm for the case starts. */
  turns?: number;
  set: AttackSet;
  c: TrainerCaseData;
  faces: Record<string, string>;
  /** One by one, after a run: the time this case took. */
  split?: string | undefined;
  slow?: boolean;
  part?: string;
}) {
  const stickers = pictureOf(c, turns);
  // OLL's small cards show its number; the set's name is read out, not drawn.
  const [prefix, number] =
    set === "oll" && part === "atk-case" && c.label.startsWith("OLL ")
      ? ["OLL ", c.label.slice(4)]
      : ["", c.label];
  return (
    <li data-part={part} data-case={c.label} data-slow={slow || undefined}>
      <CaseDiagram
        stickers={stickers}
        faces={faces}
        orientationOnly={set === "oll"}
        // In the grid the picture is too small for arrows to read.
        arrows={
          set === "pll" && part !== "atk-case" ? pllArrows(stickers) : undefined
        }
      />
      <span data-part="atk-name">
        {prefix && <span data-part="atk-name-set">{prefix}</span>}
        {number}
      </span>
      {split !== undefined && <span data-part="atk-split">{split}</span>}
    </li>
  );
}

/**
 * Time attack (DESIGN.md section 14c): every case of a set done in a row on the real cube,
 * against one clock. It times as the timer does and on the timer's own parts, as Slow
 * turning does: the timer's machine (`@cubehaus/timer`), its keys and touch, no
 * inspection. A hold and its release start the run. All at once, the whole set stays in
 * view and one press stops it. One by one, the case to do stands large with the next one
 * beside it, and each press is the next case (the machine's splits), the last one the
 * stop. Esc lets go of a run and keeps nothing. OLL's 57 are one by one alone, with a line
 * of how far the run is, and wait in a place of their own that scrolls (attack.css).
 */
export function Attack({
  app,
  view,
  t,
  set,
}: TrainerProps & { set: AttackSet }) {
  const a = t.attack;
  const [order, storeOrder] = useStored<Order>(
    app,
    view,
    `trainers.attack.${set}.order`,
    "order",
    isOrder,
  );
  const paces = pacesFor(set);
  const [stored, storePace] = useStored<Pace>(
    app,
    view,
    `trainers.attack.${set}.pace`,
    paces[0] ?? "all",
    isPace,
  );
  const pace =
    stored === null
      ? null
      : paces.includes(stored)
        ? stored
        : (paces[0] ?? stored);
  const { attempts, add } = useAttempts(app, view, attackLog(set));
  const runs = useMemo(
    () =>
      (attempts ?? [])
        .map(attackRunOf)
        .filter((run): run is AttackRun => run !== null),
    [attempts],
  );
  const [cases, setCases] = useState<readonly TrainerCaseData[] | null>(null);
  const [choices, setChoices] = useState<AlgChoices>({});
  const storedSettings = app.storedSettings();
  useEffect(() => {
    let stale = false;
    void Promise.all([
      practiceSet(set, storedSettings),
      storedSettings
        ? readAlgChoices(storedSettings).catch(() => ({}))
        : ({} as AlgChoices),
    ]).then(([found, chosen]) => {
      if (stale) return;
      setCases(found);
      setChoices(chosen);
    });
    return () => {
      stale = true;
    };
  }, [set, storedSettings]);
  // Each card stands where the person's own algorithm for the case starts (start.ts).
  const turnsOf = (c: TrainerCaseData) =>
    c.algs[0] ? startOf(myAlg(c, choices, set)).turns : 0;
  const faces = useMemo(
    () => holdingFaces(view.settings.holding) as Record<string, string>,
    [view.settings.holding],
  );
  const byName = useMemo(
    () => new Map((cases ?? []).map((c) => [keptName(c.label), c])),
    [cases],
  );

  // The run's cases: the set's order, or a new shuffle for each run.
  const [deck, setDeck] = useState<TrainerCaseData[] | null>(null);
  useEffect(() => {
    if (cases && order) setDeck(deckOf(cases, order, chance));
  }, [cases, order]);

  const [state, setState] = useState<TimerState>(createTimerState);
  const machine = useRef(state);
  const [result, setResult] = useState<Result | null>(null);
  const [said, setSaid] = useState("");
  const [now, setNow] = useState(0);
  const latest = useRef<{ dispatch(input: TimerInput): void }>({
    dispatch: () => {},
  });

  const config = (): TimerConfig => ({
    ...OFFICIAL_TIMER_CONFIG,
    inspectionMs: null,
    holdMs: view.settings.holdMs,
    ...(pace === "one" && deck ? { splitNames: deck.map((c) => c.label) } : {}),
  });

  const dispatch = (input: TimerInput) => {
    if (!deck || !cases || !pace || !order) return;
    const previous = machine.current;
    const { state: next, effects } = reduceTimer(previous, input, config());
    machine.current = next;
    if (next !== previous) setState(next);
    if (next.phase === "running" && previous.phase !== "running") {
      setResult(null);
      setSaid("");
      haptic("start");
    }
    if (previous.phase === "running" && next.phase !== "running")
      haptic("stop");
    for (const effect of effects) {
      if (effect.type !== "solve") continue;
      const run: AttackRun = {
        id: newId(),
        at: Date.now(),
        pace,
        order,
        ms: effect.timeMs,
        cases: deck.map((c) => keptName(c.label)),
        splits:
          pace === "one" && effect.splits
            ? effect.splits.map((part) => part.durationMs)
            : null,
      };
      add(attackAttempt(set, run, run.id, run.at));
      const record = isRecord([...runs, run], run);
      setResult({ run, record });
      setSaid(a.heard(formatTime(run.ms), record));
      // The next run's cases are drawn before the result is read, as the timer's
      // next scramble is.
      setDeck(deckOf(cases, order, chance));
    }
  };
  latest.current = { dispatch };

  const { startMode, holdMs } = view.settings;
  const [startCode = null] = keysFor(view.keymap, "timer.start");
  const [leftCode = ""] = keysFor(view.keymap, "timer.handLeft");
  const [rightCode = ""] = keysFor(view.keymap, "timer.handRight");
  const holdRef = useRef(holdMs);
  holdRef.current = holdMs;
  const loaded =
    useAfterLine(order === null || pace === null || !cases ? null : deck) !==
    null;
  // Bound before the screen is painted: a key that follows the first frame is heard.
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
        inspecting: () => false,
        holding: () => machine.current.holdStartedAt !== null,
        handle: () => false,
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
    // Esc during a run lets go of it here and stays: heard before the screen's own Esc
    // (back to the timer), which waits for a key nobody took.
    const takeEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const phase = machine.current.phase;
      const busy =
        machine.current.holdStartedAt !== null ||
        phase === "holding" ||
        phase === "ready" ||
        phase === "running";
      if (!busy) return;
      event.preventDefault();
      unbindKeyboard.reset();
      latest.current.dispatch({ type: "cancel", at: event.timeStamp });
    };
    window.addEventListener("keydown", takeEscape, true);
    const hidden = (event: Event) => {
      if (!document.hidden) return;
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
      // Leaving mid-run: nothing is kept.
      if (machine.current.phase !== "stopped")
        latest.current.dispatch({ type: "cancel", at: performance.now() });
    };
  }, [loaded, startMode, startCode, leftCode, rightCode]);

  // The clock: the hold armed, and the running time drawn each frame.
  const phase = state.phase;
  useEffect(() => {
    if (phase !== "holding" && phase !== "running") return;
    let frame = 0;
    const tick = (at: number) => {
      if (machine.current.phase === "holding")
        latest.current.dispatch({ type: "tick", at });
      else setNow(at);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase]);

  const attempt = phase !== "idle" && phase !== "stopped";
  useAttemptScreen(attempt);

  const phone = usePhone();
  // On its side too: a hold that starts it is seen nowhere.
  const plates = useSideways() || phone;
  // The plate that starts a run: let go of it and the clock runs, as after a hold.
  const start = (at: number) => {
    dispatch({ type: "press", at: at - holdMs });
    dispatch({ type: "tick", at });
    dispatch({ type: "release", at });
  };
  if (!loaded || !cases || order === null || pace === null || deck === null)
    return (
      <section data-part="tr-task" data-trainer="attack" data-phase="loading">
        <Preparing>{t.opening}</Preparing>
      </section>
    );

  const running = phase === "running";
  const shown: "wait" | "run" | "result" = running
    ? "run"
    : (phase === "idle" || phase === "stopped") && result
      ? "result"
      : "wait";
  const precision = view.settings.precision;
  const elapsed =
    running && state.startedAt !== null
      ? Math.max(0, now - state.startedAt)
      : 0;
  const figure =
    shown === "run"
      ? formatRunning(elapsed, view.settings.running)
      : shown === "result" && result
        ? formatTime(result.run.ms, { precision })
        : formatTime(0, { precision });
  const look =
    shown === "result"
      ? "result"
      : phase === "holding"
        ? "holding"
        : phase === "ready"
          ? "ready"
          : running
            ? "running"
            : "empty";
  const at = Math.min(state.splits?.length ?? 0, deck.length - 1);
  const current = deck[at];
  const upcoming = deck[at + 1];
  const done = result?.run;
  const splitGrid = shown === "result" && done?.splits ? done.splits : null;
  const slow = new Set(splitGrid ? slowest(splitGrid) : []);
  // This run against the best of its pace and order: the best itself is drawn as a
  // record, as the timer draws a best; another best is named under it.
  const best =
    shown === "result" && done
      ? bestOf(
          runsOf(
            runs.some((run) => run.id === done.id) ? runs : [...runs, done],
            pace,
            order,
          ),
        )
      : null;
  const isBest = best !== null && best.id === done?.id;
  const other = best && !isBest ? best : null;
  const grid =
    shown === "result" && done
      ? done.cases
          .map((name) => byName.get(name))
          .filter((c): c is TrainerCaseData => c !== undefined)
      : shown === "wait"
        ? order === "order"
          ? deck
          : cases
        : deck;

  const again = (
    <button
      type="button"
      data-look="plate"
      data-weight="primary"
      data-action="atk-again"
      data-no-timer
      aria-keyshortcuts="Space"
      onClick={() => setResult(null)}
    >
      {a.again}
    </button>
  );
  return (
    <section
      data-part="tr-task"
      data-trainer="attack"
      data-set={set}
      data-phase={phase}
      data-shown={shown}
      data-pace={pace}
      data-order={order}
      data-touch-phone={isTouchPhone() || undefined}
      style={{ "--hold": `${holdMs}ms` } as CSSProperties}
    >
      <div data-part="atk-stage">
        <output
          data-part="atk-time"
          aria-live="off"
          data-look={look}
          data-armed={phase === "ready" || undefined}
          data-record={isBest || undefined}
        >
          {figure}
        </output>
        {(shown === "wait" || (shown === "run" && pace === "all")) && (
          // Its room is kept as the clock starts: the pictures under it stand still.
          <p data-part="atk-how" data-away={running ? "" : undefined}>
            <span>{a.task}</span>
            {!plates && (
              <>
                <span data-input="keys">{a.holdKey}</span>
                <span data-input="touch">{a.holdTouch}</span>
              </>
            )}
          </p>
        )}
        {shown === "result" && done && (
          <p data-part="atk-line">
            <span data-part="atk-per-case">
              {a.perCase(formatAverage(perCase(done.ms, done.cases.length)))}
            </span>
            {result?.record && <span data-part="atk-record">{a.record}</span>}
          </p>
        )}
        {splitGrid && splitGrid.length > 21 && (
          // A set too long to see at once names its slowest cases (marked in the grid).
          <p data-part="atk-slowest">
            {a.slowest(
              [...slow]
                .map((index) => byName.get(done?.cases[index] ?? "")?.label)
                .filter((name): name is string => Boolean(name))
                // A name breaks only between names.
                .map((name) => name.replaceAll(" ", "\u00a0"))
                .join(", "),
            )}
          </p>
        )}
        {shown === "run" && pace === "one" && (
          <p data-part="atk-line">
            <span data-part="atk-count">{a.count(at + 1, deck.length)}</span>
          </p>
        )}
        {shown === "run" && pace === "one" && (
          // How far the run is, as a line: the cases done over the set.
          <span
            data-part="atk-progress"
            aria-hidden="true"
            style={{ "--done": at / deck.length } as CSSProperties}
          />
        )}
        {other && (
          // The best of this pace and order, only when it is not this run: with its word.
          <p data-part="atk-best">
            {a.best(formatTime(other.ms, { precision }))}
          </p>
        )}
        {!plates && shown === "result" && again}
      </div>
      {shown === "run" && pace === "one" && current ? (
        <ol data-part="atk-now" aria-label={a.cases}>
          <Card
            set={set}
            c={current}
            turns={turnsOf(current)}
            faces={faces}
            part="atk-current"
            key={`${current.id}-${at}`}
          />
          {upcoming && (
            <Card
              set={set}
              c={upcoming}
              turns={turnsOf(upcoming)}
              faces={faces}
              part="atk-next"
            />
          )}
        </ol>
      ) : (
        <ol data-part="atk-cases" aria-label={a.cases}>
          {grid.map((c, index) => (
            <Card
              key={c.id}
              set={set}
              c={c}
              turns={turnsOf(c)}
              faces={faces}
              split={
                splitGrid
                  ? formatTime(splitGrid[index] ?? 0, { precision })
                  : undefined
              }
              slow={slow.has(index)}
            />
          ))}
        </ol>
      )}
      {plates && (
        <div data-part="tr-actions" data-look="plates">
          {shown === "result" ? (
            again
          ) : shown === "wait" ? (
            <StartPlate label={t.start} onStart={start} />
          ) : (
            <span data-part="tr-press" data-look="plate" data-weight="primary">
              {pace === "one" && at + 1 < deck.length ? t.next : t.stop}
            </span>
          )}
        </div>
      )}
      <Foot
        part="atk-controls"
        label={t.setUp}
        lead={[
          paces.length > 1
            ? {
                label: a.pace,
                control: (
                  <Segmented
                    part="atk-pace"
                    options={paces}
                    value={pace}
                    label={a.pace}
                    name={(each) => (each === "all" ? a.all : a.one)}
                    onChange={(each) => {
                      storePace(each);
                      setResult(null);
                    }}
                    item={(each) => ({
                      "data-action": "atk-pace",
                      "data-pace": each,
                    })}
                    size="compact"
                  />
                ),
              }
            : null,
        ]}
      >
        <SetupRow label={a.shuffled}>
          <Switch
            data-action="atk-order"
            data-order={order}
            aria-label={a.shuffled}
            checked={order === "shuffle"}
            onChange={(on) => {
              storeOrder(on ? "shuffle" : "order");
              setResult(null);
            }}
          />
        </SetupRow>
      </Foot>
      <p data-part="time-said" data-heard aria-live="polite">
        {said}
      </p>
    </section>
  );
}
