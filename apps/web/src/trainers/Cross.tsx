import type { Fronted } from "@cubehaus/algs/cross";
import type { Face } from "@cubehaus/cube";
import { holdingFaces, holdingWithBottom } from "@cubehaus/cube/holding";
import { SLOTS, type Slot, slotCorner, slotEdge } from "@cubehaus/cube/pieces";
import {
  bestLength,
  CROSS_LEVELS,
  type CrossLevel,
  type CrossPlan,
  scrambleFor,
} from "@cubehaus/cube/plan";
import type { TrainerAttempt } from "@cubehaus/storage";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { browserCallOutputs, createCaller } from "../calls";
import { listenLink } from "../hardware/link";
import { strayControl } from "../input/focus-intent";
import { useAttemptScreen } from "../input/held-screen";
import { watchSleep } from "../input/slept";
import { ScreenKeys } from "../keys/KeyLines";
import { replaceRoute } from "../navigation";
import { Segmented } from "../screens/Segmented";
import { Stepper } from "../screens/Switch";
import { texts } from "../text";
import { CubeRow, cubeFirst, cubeSays, nowOf } from "./CubeGuide";
import { useComing } from "./coming";
import {
  checkOwnCross,
  lengthFigures,
  MAX_COUNT,
  type OwnCross,
  typeCount,
} from "./cross-length";
import { frontsFor, heldFrom, slotIn } from "./fronts";
import { crossGoal } from "./goals";
import { callsOn, inspectionClock, nextLimit } from "./inspection";
import { exerciseKeys } from "./keys";
import { crossAttempt, LOG } from "./log";
import { MovesField } from "./MovePad";
import { NoPlan } from "./NoPlan";
import { Player } from "./Player";
import { Preparing, useTask } from "./Preparing";
import { Foot, Room } from "./Round";
import { SetupRow } from "./Setup";
import {
  ENOUGH,
  FrontPick,
  howToScramble,
  InspectionChoice,
  nextSeed,
  ProgressLine,
  STILL,
  Swatch,
  TaskScramble,
  TEST,
  type TrainerProps,
  useAttempts,
  useFocusOn,
  useFrontChoice,
  useInspectionLimit,
  usePlanClient,
  useShownTask,
  useStored,
} from "./shared";
import { heldMoves, useCube } from "./useCube";
import type { CrossMode } from "./words";

const MODES: readonly CrossMode[] = ["cross", "pair"];
const isLevel = (value: string): value is CrossLevel =>
  (CROSS_LEVELS as readonly string[]).includes(value);
const isMode = (value: string): value is CrossMode =>
  (MODES as readonly string[]).includes(value);

type Phase = "ready" | "inspect" | "execute" | "answer" | "revealed";
type Task = {
  plan: CrossPlan;
  /** The holding the scramble is written for, and the fronts its answers may take. */
  holding: string;
  fronts: readonly string[];
  /** The crosses to show, each from its quickest front, quickest first; null until found. */
  answers: readonly Fronted[] | null;
  /** Each slot's shortest xcross from its quickest front, in SLOTS order (Cross + pair). */
  pairs: readonly { holding: string; moves: string[] }[] | null;
  faces: Record<Face, Face>;
  scramble: string;
  level: CrossLevel;
  mode: CrossMode;
};
type Answer = { cross: boolean; pair: boolean | null };
/** An answer: its moves written for `holding`, and the slot (named as held there). */
type Row = {
  key: string;
  slot: Slot | null;
  moves: string[];
  holding: string;
};

/** Where the count of moves starts when stepped: the level's own shortest cross. */
const BASE: Record<CrossLevel, number> = {
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  any: 7,
};
/** Two digits typed within this many milliseconds make one count. */
const DIGITS_MS = 1500;

/**
 * Planning the cross in inspection and making it without looking (DESIGN.md section
 * 14c): a scramble for the real cube, the cube as it is held, then three presses of
 * Space or the screen (start the inspection, the plan is ready, the cross is made) and
 * the person's word on what came out. The shortest crosses follow, played on the cube;
 * with the pair asked for, the shortest xcross for each slot too.
 */
export function Cross({
  app,
  view,
  t,
  part: named = null,
}: TrainerProps & {
  /** What the address names to train, as written (`cross`, `pair`); null for none. */
  part?: string | null;
}) {
  const client = usePlanClient();
  const [level, setLevel] = useStored(
    app,
    view,
    "trainers.cross.level",
    "seven",
    isLevel,
  );
  const [mode, setMode] = useStored(
    app,
    view,
    "trainers.cross.mode",
    "cross",
    isMode,
  );
  // The address names what is trained (`#/trainers/cross/practice/pair`), so a link in
  // one's notes opens it: what is named there is chosen, once, and the address then
  // follows the choice. One that names nothing opens what was trained last.
  const taken = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (mode === null) return;
    if (named !== taken.current) {
      taken.current = named;
      if (named && isMode(named) && named !== mode) {
        setMode(named);
        return;
      }
    }
    const base = "#/trainers/cross/practice";
    // Only on this screen's own address: a way out of it is not turned back.
    if (location.hash !== base && !location.hash.startsWith(`${base}/`)) return;
    replaceRoute(mode === "pair" ? `${base}/pair` : base);
  }, [mode, named, setMode]);
  // How long the inspection is: the official 15 s (with its calls), 30 s, 60 s or no
  // limit (the clock counts up); the plan's time is what is kept in every one.
  const [limit, setLimit] = useInspectionLimit(
    app,
    view,
    "trainers.cross.inspection",
  );
  const [byCube, setByCube] = useState(false);
  const { attempts, add, rewrite, mark } = useAttempts(app, view, LOG.cross);
  // The front typed moves start from: found from the moves, or fixed by the person.
  const [frontChoice, setFrontChoice] = useFrontChoice(app, view);
  // The attempt kept by Y or N, with what it was made from: the person's own length may
  // still be given or changed after it (2026-12-15), and the row is written again.
  const kept = useRef<{
    entry: Parameters<typeof crossAttempt>[0];
    attempt: TrainerAttempt;
  } | null>(null);
  const own = holdingFaces(view.settings.holding).D as Face;
  const holdingNow = view.settings.holding;
  const frontNow = view.settings.front;
  const language: "en" | "ru" = view.settings.language === "ru" ? "ru" : "en";

  const [drawn, setTask] = useState<Task | null>(null);
  const [notMade, setFailed] = useState(false);
  const [task, failed] = useTask(
    level === null || mode === null || limit === null ? null : drawn,
    notMade,
  );
  const [round, setRound] = useState(0);
  const [phase, setPhase] = useState<Phase>("ready");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [selected, setSelected] = useState(0);
  const [left, setLeft] = useState<{ shown: number; over: boolean } | null>(
    null,
  );
  // The instants of the presses, on the events' own clock.
  const marks = useRef({ start: 0, ready: 0, done: 0 });
  // The person's own cross, given after the attempt (optional): a count from the digits
  // or the stepper, or the moves typed and checked on the model.
  const [mine, setMine] = useState<OwnCross | null>(null);
  const [typing, setTyping] = useState(false);
  const [ownText, setOwnText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const lastDigit = useRef(Number.NEGATIVE_INFINITY);
  const field = useRef<HTMLInputElement>(null);
  // This sitting: the attempts made since the screen was opened.
  const [opened] = useState(() => Date.now());

  // The judge's calls at 8 and 12 seconds, as the timer makes them.
  const [outputs] = useState(browserCallOutputs);
  const settings = useRef({ calls: view.settings.calls, language });
  settings.current = { calls: view.settings.calls, language };
  const caller = useMemo(
    () =>
      createCaller(
        () => ({
          mode: settings.current.calls,
          language: settings.current.language,
        }),
        outputs,
      ),
    [outputs],
  );

  const drawnBy = [client, level, mode, own, holdingNow, frontNow];
  const draw = async (): Promise<Task> => {
    if (level === null || mode === null) throw new Error("Still being read");
    const holding = holdingWithBottom(holdingNow, own);
    const plan = await client.cross(level, nextSeed());
    return {
      plan,
      holding,
      fronts: frontsFor(holding, frontNow),
      answers: null,
      pairs: null,
      faces: holdingFaces(holding) as Record<Face, Face>,
      scramble: scrambleFor(plan.held, holding),
      level,
      mode,
    };
  };
  const [linked, setLinked] = useState(false);
  const { coming, take } = useComing(
    linked && byCube && phase === "revealed",
    round,
    drawnBy,
    draw,
  );
  /** When a smart cube was scrambled for the round about to begin: its inspection runs. */
  const readyAt = useRef<number | null>(null);
  /** Scrambled out of the cube's reach: how long the plan took is not known. */
  const unseen = useRef(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` asks for the next scramble.
  useEffect(() => {
    if (level === null || mode === null) return;
    let stale = false;
    const scrambledAt = readyAt.current;
    readyAt.current = null;
    setTask(null);
    setPhase("ready");
    setAnswer(null);
    setByCube(false);
    setSelected(0);
    setMine(null);
    kept.current = null;
    setTyping(false);
    setOwnText("");
    setNote(null);
    const begin = (task: Task) => {
      if (stale) return;
      const { plan, holding, fronts } = task;
      setFailed(false);
      setTask(task);
      // The answers from every front are searched while the person inspects: the
      // scramble does not wait for them (docs/algorithm-scoring.md, "The cross").
      void Promise.all([
        client.answers(plan.held, holding, fronts),
        mode === "pair"
          ? client.fronts(
              SLOTS.map((slot) => plan.slots[slot]),
              holding,
              fronts,
            )
          : null,
      ]).then(
        ([answers, pairs]) => {
          if (stale) return;
          setTask((was) =>
            was?.plan === plan ? { ...was, answers, pairs } : was,
          );
        },
        () => {
          if (!stale) setFailed(true);
        },
      );
    };
    const early = take(round);
    if (early) {
      begin(early);
      if (scrambledAt !== null) {
        marks.current.start = scrambledAt;
        setPhase("inspect");
      }
    } else
      draw().then(begin, () => {
        if (!stale) setFailed(true);
      });
    return () => {
      stale = true;
    };
  }, [...drawnBy, round]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new choice or language loads its clips.
  useEffect(() => {
    caller.prepare();
  }, [caller, view.settings.calls, language]);

  // The inspection clock: whole seconds left, down to zero and held there, over; with
  // no limit the seconds spent, counting up. The plan's time runs on either way.
  useEffect(() => {
    if (phase !== "inspect" || limit === null) {
      setLeft(null);
      return;
    }
    if (STILL) {
      setLeft(inspectionClock(limit, 0));
      return;
    }
    const calls = callsOn(limit);
    const called = new Set<number>();
    const tick = () => {
      const gone = performance.now() - marks.current.start;
      if (calls)
        for (const at of [8, 12] as const)
          if (gone >= at * 1000 && !called.has(at)) {
            called.add(at);
            caller.call(at);
          }
      setLeft(inspectionClock(limit, gone));
    };
    tick();
    const timer = window.setInterval(tick, 100);
    // The spoken calls, placed on the press's own clock; leaving inspection silences them.
    // The official 15 seconds only: a longer look has no judge counting it down.
    if (calls) caller.inspect(marks.current.start);
    const hidden = () => {
      if (document.hidden) caller.quiet();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", hidden);
      caller.quiet();
    };
  }, [phase, caller, limit]);

  useAttemptScreen(phase === "inspect" || phase === "execute");
  // A phone locked in the attempt slept, and the clock with it: the time went by.
  useEffect(() => {
    if (phase !== "inspect" && phase !== "execute") return;
    return watchSleep((ms) => {
      marks.current.start -= ms;
      if (phase === "execute") marks.current.ready -= ms;
    });
  }, [phase]);

  const rows = useMemo<Row[]>(() => {
    if (!task) return [];
    // The answers come ordered by the time they take, each from its quickest front.
    const crosses = (task.answers ?? []).map((answer, index) => ({
      key: `cross-${index}`,
      slot: null,
      moves: answer.moves,
      holding: answer.holding,
    }));
    if (task.mode === "cross" || !task.pairs) return crosses;
    const pairs = SLOTS.flatMap((slot, index) => {
      const answer = task.pairs?.[index];
      return answer
        ? [
            {
              key: slot,
              slot: slotIn(slot, task.holding, answer.holding),
              moves: answer.moves,
              holding: answer.holding,
            },
          ]
        : [];
    }).sort((a, b) => a.moves.length - b.moves.length);
    return [...crosses, ...pairs];
  }, [task]);

  const main = useFocusOn(`${round}/${phase}/${task ? 1 : 0}`);
  const onScreen = useShownTask(task);
  const loading = task === null;

  /**
   * The cube saw a cross, not whether the eyes stayed closed: said here to have been
   * missed, the attempt kept is written again. A second press takes that back.
   */
  const toggleMissed = () => {
    const was = kept.current;
    if (!was || !answer) return;
    const crossSolved = !answer.cross;
    // With the pair asked for, the cube ends at both or at neither.
    const pairSolved = answer.pair === null ? null : crossSolved;
    const said = { ...was.entry, crossSolved, pairSolved };
    const { missed, grade } = crossAttempt(said, 0);
    mark(was.attempt.id, missed, grade);
    kept.current = { ...was, entry: said };
    setAnswer({ cross: crossSolved, pair: pairSolved });
  };
  const record = (said: Answer, own: OwnCross | null = mine) => {
    if (!task) return;
    const { start, ready, done } = marks.current;
    const entry = {
      caseId: task.mode === "pair" ? `pair-${task.level}` : task.level,
      scramble: task.scramble,
      cross: task.plan.cross.length,
      best: bestLength(task.plan),
      planMs: unseen.current ? null : ready - start,
      execMs: done - ready,
      crossSolved: said.cross,
      pairSolved: said.pair,
      limit: limit ?? "15",
      own,
    };
    const attempt = crossAttempt(entry, Date.now());
    add(attempt);
    kept.current = { entry, attempt };
    setAnswer(said);
    setSelected(0);
    setTyping(false);
    setNote(null);
    setPhase("revealed");
  };

  // The own length given or changed once the attempt is kept: its row is written again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new length rewrites.
  useEffect(() => {
    const was = kept.current;
    if (phase !== "revealed" || !was) return;
    const { scramble } = crossAttempt({ ...was.entry, own: mine }, 0);
    if (scramble === null || scramble === was.attempt.scramble) return;
    rewrite(was.attempt.id, scramble);
    kept.current = { ...was, attempt: { ...was.attempt, scramble } };
  }, [mine]);

  /** A digit for the count: one, or two typed close together (`typeCount`). */
  const digit = (value: number, at: number) => {
    const fresh = at - lastDigit.current > DIGITS_MS;
    lastDigit.current = at;
    setMine((was) => {
      const typed = was && !was.moves ? was.count : null;
      const count = typeCount(typed, value, fresh || typed === null);
      return count === null ? was : { count, moves: null };
    });
  };
  const step = (direction: -1 | 1) => {
    lastDigit.current = Number.NEGATIVE_INFINITY;
    setMine((was) =>
      was
        ? {
            count: Math.min(MAX_COUNT, Math.max(1, was.count + direction)),
            moves: null,
          }
        : { count: task ? BASE[task.level] : 7, moves: null },
    );
  };
  const backToAnswer = () => {
    setTyping(false);
    setNote(null);
    requestAnimationFrame(() =>
      main.current?.focus({
        preventScroll: true,
        focusVisible: false,
      } as FocusOptions),
    );
  };
  const openTyping = () => {
    setOwnText(mine?.moves?.join(" ") ?? "");
    setNote(null);
    setTyping(true);
    requestAnimationFrame(() => field.current?.focus());
  };
  const applyOwn = () => {
    if (!task) return;
    const checked = checkOwnCross(task.plan.held, task.holding, ownText, {
      choice: frontChoice ?? "any",
      listed: task.answers ?? [],
    });
    if (!checked.ok) {
      setNote(
        checked.why === "noCross"
          ? t.x.noCross(checked.edges, checked.turn)
          : checked.why === "empty"
            ? t.x.empty
            : t.x.notMoves,
      );
      return;
    }
    setMine({
      count: checked.count,
      moves: checked.moves,
      holding: checked.holding,
    });
    backToAnswer();
  };

  /** The one press each phase waits for: Space, a tap or a click. */
  const press = (at: number) => {
    if (!task) return;
    if (phase === "ready") {
      if (view.settings.calls !== "off") outputs.unlock();
      marks.current.start = at;
      if (!cube.view) unseen.current = false;
      setPhase("inspect");
    } else if (phase === "inspect") {
      marks.current.ready = at;
      setPhase("execute");
    } else if (phase === "execute") {
      marks.current.done = at;
      setPhase("answer");
    } else if (phase === "revealed") setRound((n) => n + 1);
  };
  const stepLimit = () => {
    if (limit !== null) setLimit(nextLimit(limit));
  };
  const clearOwn = () => setMine(null);
  const latest = useRef({
    press,
    record,
    toggleMissed: null as (() => void) | null,
    setPhase,
    phase,
    mode: task?.mode,
    stepLimit,
    digit,
    clearOwn,
    openTyping,
  });
  latest.current = {
    press,
    record,
    toggleMissed: byCube ? toggleMissed : null,
    setPhase,
    phase,
    mode: task?.mode,
    stepLimit,
    digit,
    clearOwn,
    openTyping,
  };

  // A timer connected to the app (a Stackmat, a GAN or QiYi timer) times the cross as
  // the timer screen's solves are timed: once inspection is under way, letting go of its
  // pads ends the plan and starts the cross, and stopping it ends the cross with the
  // device's own time. Inspection still starts with Space or a tap (2026-12-15).
  useEffect(
    () =>
      listenLink((event) => {
        const now = latest.current;
        if (event.type === "running" && now.phase === "inspect") {
          marks.current.ready = event.at;
          now.setPhase("execute");
        } else if (event.type === "stopped" && now.phase === "execute") {
          marks.current.done = marks.current.ready + event.timeMs;
          now.setPhase("answer");
        }
      }),
    [],
  );

  useLayoutEffect(() => {
    const OURS =
      '[data-action="tr-primary"], [data-action="tr-solved"], [data-action="tr-cross-only"], [data-action="tr-not-solved"]';
    const kind = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return "page";
      if (target.closest("input, select, textarea, [contenteditable]"))
        return "field";
      if (target.closest(OURS)) return "ours";
      return target.closest("button, a, summary") ? "control" : "page";
    };
    function down(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;
      // A control a pointer pressed (a level, the tabs, a trainer's name) does not keep
      // Space or Enter: they are the trainer's, as on the timer (input/focus-intent.ts).
      const stray =
        event.code === "Space" || event.key === "Enter"
          ? strayControl(event.target)
          : null;
      if (stray) {
        if (event.key === "Enter") event.preventDefault();
        stray.blur();
      }
      const on = stray ? "page" : kind(event.target);
      if (event.altKey || on === "field") return;
      const now = latest.current;
      if (event.code === "Space") {
        // A control reached by keyboard keeps its Space. After a click, Space
        // continues the practice just as it does from the page.
        if (on === "control" && !strayControl(event.target)) return;
        event.preventDefault();
        if (event.repeat || now.phase === "answer") return;
        now.press(event.timeStamp);
        return;
      }
      // I steps through the inspection's lengths, as the timer's I switches inspection.
      if (event.code === "KeyI" && !event.repeat && !event.shiftKey) {
        event.preventDefault();
        now.stepLimit();
        return;
      }
      if ((now.phase !== "answer" && now.phase !== "revealed") || event.repeat)
        return;
      // The person's own cross: digits for the count, Backspace takes it back, M to type
      // the moves themselves; after Y or N too, until the next scramble.
      const typed = /^(?:Digit|Numpad)([0-9])$/.exec(event.code);
      if (typed && !event.shiftKey) {
        event.preventDefault();
        now.digit(Number(typed[1]), event.timeStamp);
        return;
      }
      if (event.code === "Backspace" || event.code === "Delete") {
        event.preventDefault();
        now.clearOwn();
        return;
      }
      if (event.code === "KeyM") {
        event.preventDefault();
        now.openTyping();
        return;
      }
      if (
        now.phase === "revealed" &&
        event.code === "KeyN" &&
        now.toggleMissed
      ) {
        event.preventDefault();
        now.toggleMissed();
        return;
      }
      if (now.phase !== "answer") return;
      const pair = now.mode === "pair";
      if (event.code === "KeyY" || (event.code === "Enter" && on === "page")) {
        event.preventDefault();
        now.record({ cross: true, pair: pair ? true : null });
      } else if (event.code === "KeyC" && pair) {
        event.preventDefault();
        now.record({ cross: true, pair: false });
      } else if (event.code === "KeyN") {
        event.preventDefault();
        now.record({ cross: false, pair: pair ? false : null });
      }
    }
    // A button activates on the release of Space: kept from doing it twice.
    function up(event: KeyboardEvent) {
      const on = strayControl(event.target) ? "page" : kind(event.target);
      if (event.code === "Space" && (on === "page" || on === "ours"))
        event.preventDefault();
    }
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  // A smart cube: the scramble's last turn begins the inspection, the first turn after it
  // ends the plan, and the cross made ends the attempt, with its own moves.
  const bottom = task?.faces.D;
  const wantsPair = task?.mode === "pair";
  const goal = useMemo(() => crossGoal(wantsPair, bottom), [wantsPair, bottom]);
  const cube = useCube({
    scramble: (coming ?? task)?.scramble ?? null,
    holding: "UF",
    goal,
    heard: {
      ready(at, seen) {
        unseen.current = !seen;
        if (phase === "ready") press(at);
        else if (coming) {
          readyAt.current = at;
          press(at);
        }
      },
      start(round) {
        if (phase === "inspect") press(round.startedAt);
      },
      // Its inspection is over, and how long it was nobody knows: from the scramble again.
      missed() {
        if (phase === "inspect") setPhase("ready");
      },
      done(round) {
        if (!task || latest.current.phase !== "execute" || round.late) return;
        marks.current.done = Math.max(
          marks.current.ready,
          round.startedAt + round.ms,
        );
        const made = checkOwnCross(
          task.plan.held,
          task.holding,
          heldMoves(round.moves, task.holding),
          { listed: task.answers ?? [] },
        );
        const own = made.ok
          ? { count: made.count, moves: made.moves, holding: made.holding }
          : null;
        if (own) setMine(own);
        setByCube(true);
        record({ cross: true, pair: wantsPair ? true : null }, own);
      },
    },
  });

  useEffect(() => setLinked(cube.link !== "none"), [cube.link]);

  if (failed)
    return (
      <NoPlan
        language={view.settings.language}
        again={() => {
          setFailed(false);
          setRound((n) => n + 1);
        }}
      />
    );
  if (!onScreen || level === null || mode === null || limit === null)
    return (
      <section data-part="tr-task" data-trainer="cross" data-phase="loading">
        <Preparing>{t.loading}</Preparing>
      </section>
    );

  const c = t.c;
  // The person's own crosses against the shortest since the screen was opened, every level
  // and both modes, the attempts with a length only.
  const lengths = lengthFigures(
    (attempts ?? []).filter(({ at }) => at >= opened),
  );
  const lengthLines =
    lengths && lengths.count >= ENOUGH && lengths.excess >= 0.05
      ? [c.sitting(lengths.excess)]
      : [];
  const pairMode = onScreen.mode === "pair";
  const shown = rows[selected] ?? rows[0];
  const marked =
    phase === "revealed" && shown?.slot
      ? [slotCorner(shown.slot), slotEdge(shown.slot)]
      : undefined;
  // Revealed, the cube is held as the chosen answer is: its front, its letters.
  const holdingShown =
    phase === "revealed" && shown ? shown.holding : onScreen.holding;
  const facesShown = holdingFaces(holdingShown) as Record<Face, Face>;
  const facesOf = (row: Row) => holdingFaces(row.holding) as Record<Face, Face>;
  const pairName = (row: Row, slot: Slot) =>
    t.pairOf(
      t.colour[facesOf(row)[slot[0] as Face]],
      t.colour[facesOf(row)[slot[1] as Face]],
    );
  // A square for the front only where there is a front to choose.
  const fronted = onScreen.fronts.length > 1;
  const slotted = rows.some((row) => row.slot !== null);
  const { start, ready, done } = marks.current;
  const said =
    phase === "ready" && cube.view
      ? (cubeSays(cube, t) ??
        (attempts?.length === 0 ? cubeFirst(cube.view, t, true) : null))
      : phase === "ready"
        ? // What to do with the scramble is said until the first attempt is kept.
          attempts?.length === 0
          ? howToScramble(onScreen.holding, t)
          : null
        : phase === "inspect"
          ? pairMode
            ? c.say.inspectPair
            : c.say.inspect
          : phase === "execute"
            ? cube.lost
              ? t.smart.lost
              : c.say.execute
            : phase === "answer"
              ? pairMode
                ? c.say.answerPair
                : c.say.answer
              : null;
  const answerWord = !answer
    ? ""
    : !answer.cross
      ? c.notSolved
      : answer.pair === null
        ? c.solved
        : answer.pair
          ? c.both
          : c.crossOnly;
  const primary =
    phase === "ready"
      ? c.start
      : phase === "inspect"
        ? c.ready
        : phase === "execute"
          ? c.done
          : t.next;

  return (
    <section
      data-part="tr-task"
      data-trainer="cross"
      data-phase={loading ? "loading" : phase}
      data-mode={onScreen.mode}
      data-own={mine ? String(mine.count) : undefined}
      data-test-cross={
        TEST && !loading ? onScreen.plan.cross.join(" ") : undefined
      }
      aria-busy={loading || undefined}
    >
      <ScreenKeys
        lines={exerciseKeys(pairMode ? "crossPair" : "cross", language)}
        words={texts[language]}
        closeLabel={t.title}
      />
      {/* The task; while the next one loads, the last one stands busy in its place. */}
      <div data-part="tr-body" inert={loading}>
        <Room>
          <div data-part="tr-top">
            <TaskScramble
              text={(coming ?? onScreen).scramble}
              loading={loading}
              t={t}
              now={nowOf(cube.view)}
            />
            {coming && (
              <p data-part="tr-cube-says" role="status">
                {cubeSays(cube, t) ?? "\u00a0"}
              </p>
            )}
          </div>
          <div data-part="tr-main">
            <div data-part="tr-left">
              {phase !== "revealed" && (
                // Kept in place before and after the inspection, so nothing under it moves.
                <p
                  data-part="tr-clock"
                  role="timer"
                  aria-label={
                    left?.over
                      ? t.x.over
                      : limit === "0"
                        ? t.x.clockUp
                        : t.x.clock
                  }
                  data-over={left?.over || undefined}
                  data-up={limit === "0" || undefined}
                  data-off={left === null || undefined}
                >
                  {left?.shown ?? ""}
                </p>
              )}
            </div>
            <Player
              held={heldFrom(
                onScreen.plan.held,
                onScreen.holding,
                holdingShown,
              )}
              moves={phase === "revealed" && shown ? shown.moves : []}
              faces={facesShown}
              marked={marked}
              label={t.cube(t.colour[onScreen.faces.D])}
              words={t.player}
              controls={phase === "revealed"}
            />
            <div data-part="tr-aside">
              {(phase === "answer" || phase === "revealed") &&
                (typing ? (
                  <div data-part="tr-own">
                    <FrontPick
                      holding={onScreen.holding}
                      choice={frontChoice ?? "any"}
                      // The front the moves were read from, while the field holds them.
                      found={
                        mine?.moves && mine.moves.join(" ") === ownText.trim()
                          ? (mine.holding ?? null)
                          : null
                      }
                      onChange={setFrontChoice}
                      t={t}
                    />
                    <MovesField
                      inputRef={field}
                      label={t.p.ownField}
                      words={t.x}
                      value={ownText}
                      onChange={(next) => {
                        setOwnText(next);
                        setNote(null);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          applyOwn();
                        } else if (event.key === "Escape") {
                          event.preventDefault();
                          backToAnswer();
                        }
                      }}
                    />
                    <button
                      type="button"
                      data-action="tr-own-use"
                      data-look="plate"
                      data-size="compact"
                      aria-keyshortcuts="Enter"
                      // The field keeps the focus (and the move keys their place).
                      onPointerDown={(down) => down.preventDefault()}
                      onClick={applyOwn}
                    >
                      {t.p.useOwn}
                    </button>
                  </div>
                ) : (
                  <div data-part="tr-length">
                    <Stepper
                      data-action="tr-length"
                      data-unset={mine ? undefined : ""}
                      title={c.lengthTip}
                      label={c.length}
                      less={c.fewer}
                      more={c.more}
                      value={mine?.count ?? BASE[onScreen.level]}
                      min={1}
                      max={MAX_COUNT}
                      format={(count) => (mine ? c.moves(count) : c.length)}
                      onStep={step}
                    />
                    <button
                      type="button"
                      data-action="tr-as-moves"
                      data-look="plate"
                      data-size="compact"
                      aria-keyshortcuts="M"
                      title={`${c.asMoves} · M`}
                      onClick={openTyping}
                    >
                      {c.asMoves}
                    </button>
                  </div>
                ))}
              {phase === "revealed" && (
                <ol
                  data-part="tr-solutions"
                  aria-label={t.x.solutions}
                  data-fronts={fronted || undefined}
                  data-named={slotted || undefined}
                >
                  {rows.map((row, index) => {
                    const front = facesOf(row).F;
                    return (
                      <li key={row.key}>
                        <button
                          type="button"
                          data-action="tr-solution"
                          data-row={row.slot ?? "cross"}
                          data-front={fronted ? front : undefined}
                          aria-pressed={index === selected}
                          onClick={() => setSelected(index)}
                        >
                          {fronted && (
                            <span data-part="tr-front">
                              <Swatch
                                face={front}
                                name={t.x.inFront(t.colour[front])}
                              />
                            </span>
                          )}
                          {slotted && (
                            <span data-part="tr-row-name">
                              {row.slot !== null && (
                                <>
                                  <span data-part="tr-row-kind">
                                    {t.tabs.xcross}
                                  </span>
                                  {row.slot}
                                  <span data-part="tr-pair-mark">
                                    <Swatch
                                      face={facesOf(row)[row.slot[0] as Face]}
                                    />
                                    <Swatch
                                      face={facesOf(row)[row.slot[1] as Face]}
                                    />
                                  </span>
                                  <span data-part="train-said">
                                    , {pairName(row, row.slot)},
                                  </span>
                                </>
                              )}
                            </span>
                          )}
                          <span data-part="tr-moves">
                            {row.moves.join(" ")}
                          </span>
                          {slotted && (
                            <span data-part="tr-count">
                              {row.slot === null ? "" : row.moves.length}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </div>
          <div data-part="tr-line">
            {(note ?? said) && (
              <p data-part="tr-said" role="status">
                {note ?? said}
              </p>
            )}
            {phase === "revealed" && (
              <p data-part="tr-verdict" role="status">
                {c.verdict(
                  answerWord,
                  ready - start,
                  done - ready,
                  mine?.count ?? null,
                )}
              </p>
            )}
            {phase === "revealed" && fronted && (
              // Its line is there for every row, so choosing one moves nothing.
              <p
                data-part="tr-turn"
                data-away={holdingShown === onScreen.holding ? "" : undefined}
              >
                {t.x.turnTo(t.colour[facesShown.F])}
              </p>
            )}
          </div>
        </Room>
        {phase === "answer" ? (
          <div data-part="tr-actions" data-look="plates">
            <button
              type="button"
              data-action="tr-not-solved"
              data-look="plate"
              aria-keyshortcuts="N"
              title="N"
              onClick={() =>
                record({ cross: false, pair: pairMode ? false : null })
              }
            >
              {c.notSolved}
            </button>
            {pairMode && (
              <button
                type="button"
                data-action="tr-cross-only"
                data-look="plate"
                aria-keyshortcuts="C"
                title="C"
                onClick={() => record({ cross: true, pair: false })}
              >
                {c.crossOnly}
              </button>
            )}
            <button
              // One button from step to step: the keyboard stays on it.
              key="main"
              ref={main}
              type="button"
              data-action="tr-solved"
              data-look="plate"
              data-weight="primary"
              aria-keyshortcuts="Y"
              title="Y"
              onClick={() =>
                record({ cross: true, pair: pairMode ? true : null })
              }
            >
              {pairMode ? c.both : c.solved}
            </button>
          </div>
        ) : (
          <div data-part="tr-actions" data-look="plates">
            {phase === "revealed" && byCube && (
              <button
                type="button"
                data-action="tr-not-solved"
                data-look="toggle"
                data-label={c.notSolved}
                aria-pressed={answer?.cross === false}
                aria-keyshortcuts="N"
                title="N"
                onClick={toggleMissed}
              >
                {c.notSolved}
              </button>
            )}
            <button
              key="main"
              ref={main}
              type="button"
              data-action="tr-primary"
              data-look="plate"
              data-weight="primary"
              aria-keyshortcuts="Space"
              title={c.space}
              onClick={(event) => press(event.timeStamp)}
            >
              {primary}
            </button>
          </div>
        )}
      </div>
      <Foot
        label={t.setUp}
        lead={[
          {
            label: t.x.level,
            control: (
              <Segmented
                part="train-show"
                options={CROSS_LEVELS}
                value={level}
                label={t.x.level}
                name={(id) => c.levels[id]}
                onChange={setLevel}
                item={(id) => ({
                  "data-action": "tr-level",
                  "data-level": id,
                  title: c.levelNames[id],
                })}
              />
            ),
          },
        ]}
        figures={
          <ProgressLine
            attempts={attempts}
            caseId={mode === "pair" ? `pair-${level}` : level}
            t={t}
            say={(figures) => [
              t.solvedRate(figures.rate),
              ...(figures.ms === null ? [] : [c.planMedian(figures.ms)]),
              ...(figures.execMs === null
                ? []
                : [c.madeMedian(figures.execMs)]),
            ]}
            more={lengthLines}
          />
        }
      >
        <SetupRow label={t.x.inspection}>
          <InspectionChoice value={limit} onChange={setLimit} t={t} />
        </SetupRow>
        <CubeRow cube={cube} t={t} />
      </Foot>
    </section>
  );
}
