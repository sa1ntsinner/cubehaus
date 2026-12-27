import type { Face } from "@cubehaus/cube";
import { holdingFaces, holdingWithBottom } from "@cubehaus/cube/holding";
import { SLOTS, type Slot, slotCorner, slotEdge } from "@cubehaus/cube/pieces";
import {
  bestLength,
  type Checked,
  type Plan,
  planOf,
  scrambleFor,
  worthIt,
  X_LEVELS,
  type XLevel,
} from "@cubehaus/cube/plan";
import {
  type FormEvent,
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type FingerPress, hearPress } from "../input/double-press";
import { strayControl } from "../input/focus-intent";
import { useAttemptScreen } from "../input/held-screen";
import { watchSleep } from "../input/slept";
import { Choice } from "../screens/Choice";
import { CubeRow, cubeFirst, cubeSays, nowOf } from "./CubeGuide";
import { useComing } from "./coming";
import { frontsFor, heldFrom, readTyped, slotIn } from "./fronts";
import { crossGoal } from "./goals";
import { inspectionClock, nextLimit } from "./inspection";
import { LOG, xcrossAttempt } from "./log";
import { MovesField } from "./MovePad";
import { NoPlan } from "./NoPlan";
import { Player } from "./Player";
import { Preparing, useTask } from "./Preparing";
import type { Drawn } from "./plan-work";
import { Foot, giveKeysBack, Room } from "./Round";
import { SetupRow } from "./Setup";
import {
  chance,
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

const FACES: readonly Face[] = ["U", "D", "F", "B", "R", "L"];
type CrossChoice = Face | "any" | "own";
const isLevel = (value: string): value is XLevel =>
  (X_LEVELS as readonly string[]).includes(value);
const isCross = (value: string): value is CrossChoice =>
  value === "any" ||
  value === "own" ||
  (FACES as readonly string[]).includes(value);

type Task = {
  plan: Drawn;
  holding: string;
  fronts: readonly string[];
  /** The cross and each slot's xcross, each from its quickest front: cross, then SLOTS. */
  answers: readonly { holding: string; moves: string[] }[];
  faces: Record<Face, Face>;
  scramble: string;
  level: XLevel;
};
/** An answer: its moves written for `holding`; `slot` named as held there. */
type Row = {
  key: "cross" | Slot;
  slot: Slot | null;
  moves: string[];
  holding: string;
};

/**
 * Planning an xcross in inspection (DESIGN.md section 14c): a scramble, the cube as it is
 * held, an inspection the person starts once the scramble is made, as in Cross; then the person's own solution checked on the model, or the
 * solver's answers for the cross and each pair, shortest first, played on the cube.
 */
export function XCross({ app, view, t }: TrainerProps) {
  const client = usePlanClient();
  const [level, setLevel] = useStored(
    app,
    view,
    "trainers.xcross.level",
    "plus1",
    isLevel,
  );
  // The inspection's length (15, 30 or 60 s, or no limit), under the key it has had since
  // the trainer's first choice of 15, 30 or none.
  const [limit, setLimit] = useInspectionLimit(
    app,
    view,
    "trainers.xcross.limit",
  );
  const [cross, setCross] = useStored(
    app,
    view,
    "trainers.cross",
    "own",
    isCross,
  );
  const { attempts, add } = useAttempts(app, view, LOG.xcross);
  const own = holdingFaces(view.settings.holding).D as Face;

  const [drawn, setTask] = useState<Task | null>(null);
  const recorded = useRef<Task | null>(null);
  const [notMade, setFailed] = useState(false);
  const [task, failed] = useTask(
    level === null || limit === null || cross === null ? null : drawn,
    notMade,
  );
  const [round, setRound] = useState(0);
  const [phase, setPhase] = useState<"ready" | "plan" | "revealed">("ready");
  /** When the inspection was started, on the press's own clock. */
  const startedAt = useRef(0);
  /** The last press of a plate: what takes its place does not hear its second tap. */
  const finger = useRef<FingerPress>(null);
  const touch = useRef(false);
  const [entering, setEntering] = useState(false);
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  // The typed solution as checked: from the holding it was read from, with that
  // holding's own shortest answers (another cross colour has its own).
  const [read, setRead] = useState<{
    checked: Checked;
    holding: string;
    plan: Plan;
  } | null>(null);
  const checked = read?.checked ?? null;
  const [frontChoice, setFrontChoice] = useFrontChoice(app, view);
  const [selected, setSelected] = useState<Row["key"]>("cross");
  const [left, setLeft] = useState<{ shown: number; over: boolean } | null>(
    null,
  );
  // Worth it?: the person's first answer, before the plan.
  const [chose, setChose] = useState<"xcross" | "plus" | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const holdingNow = view.settings.holding;
  const frontNow = view.settings.front;

  const drawnBy = [client, level, cross, own, holdingNow, frontNow];
  const draw = async (): Promise<Task> => {
    if (level === null || cross === null) throw new Error("Still being read");
    const face =
      cross === "own"
        ? own
        : cross === "any"
          ? (FACES[Math.floor(chance() * 6)] as Face)
          : cross;
    const holding = holdingWithBottom(holdingNow, face);
    const fronts = frontsFor(holding, frontNow);
    const plan = await client.draw(level, false, nextSeed());
    const answers = await client.fronts(
      [plan.cross, ...SLOTS.map((slot) => plan.slots[slot])],
      holding,
      fronts,
    );
    return {
      plan,
      holding,
      fronts,
      answers,
      faces: holdingFaces(holding) as Record<Face, Face>,
      scramble: scrambleFor(plan.held, holding),
      level,
    };
  };
  const [linked, setLinked] = useState(false);
  /** The task whose answer the cube itself gave. */
  const [byCube, setByCube] = useState<Task | null>(null);
  const { coming, take } = useComing(
    linked && phase === "revealed" && task !== null && byCube === task,
    round,
    drawnBy,
    draw,
  );
  /** When a smart cube was scrambled for the round about to begin: its inspection runs. */
  const readyAt = useRef<number | null>(null);
  /** Scrambled out of the cube's reach: how long the plan took is not known. */
  const unseen = useRef(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` asks for the next scramble; clear the old one before paint.
  useLayoutEffect(() => {
    if (level === null || cross === null) return;
    let stale = false;
    const scrambledAt = readyAt.current;
    readyAt.current = null;
    setTask(null);
    setPhase("ready");
    setEntering(false);
    setText("");
    setNote(null);
    setRead(null);
    setChose(null);
    planned.current = null;
    const begin = (task: Task) => {
      if (stale) return;
      setFailed(false);
      setTask(task);
    };
    const early = take(round);
    if (early) {
      begin(early);
      if (scrambledAt !== null) {
        startedAt.current = scrambledAt;
        setPhase("plan");
      }
    } else
      draw().then(begin, () => {
        if (!stale) setFailed(true);
      });
    return () => {
      stale = true;
    };
  }, [...drawnBy, round]);

  // The inspection clock: whole seconds left, down to zero and no further; with no limit
  // the seconds spent, counting up. It judges nothing: the plan's time is what is kept.
  // Worth it? has a short clock of its own: the choice is made in a glance.
  const clockLimit = level === "worth" ? "8" : (limit ?? "15");
  useEffect(() => {
    // The next task loading: the clock keeps its place (unseen) until it comes.
    if (!task) return;
    if (phase !== "plan") {
      setLeft(null);
      return;
    }
    const of = (gone: number) => inspectionClock(clockLimit, gone);
    const tick = () => setLeft(of(performance.now() - startedAt.current));
    tick();
    if (STILL) {
      setLeft(of(0));
      return;
    }
    const timer = window.setInterval(tick, 200);
    return () => window.clearInterval(timer);
  }, [task, phase, clockLimit]);

  useAttemptScreen(phase === "plan");
  // A phone locked while planning slept, and the clock with it: the time went by.
  useEffect(
    () =>
      watchSleep((ms) => {
        startedAt.current -= ms;
        // A plan that had ended by then keeps its length.
        if (planned.current !== null) planned.current -= ms;
      }),
    [],
  );

  const rows = useMemo<Row[]>(() => {
    if (!task) return [];
    const keys: Row["key"][] = ["cross", ...SLOTS];
    const all: Row[] = keys.flatMap((key, index) => {
      const answer = task.answers[index];
      if (!answer) return [];
      return [
        {
          key,
          slot:
            key === "cross" ? null : slotIn(key, task.holding, answer.holding),
          moves: answer.moves,
          holding: answer.holding,
        },
      ];
    });
    return all.sort((a, b) => a.moves.length - b.moves.length);
  }, [task]);
  const main = useFocusOn(`${round}/${phase}/${task ? 1 : 0}`);
  const onScreen = useShownTask(task);
  const loading = task === null;
  // The keys of the loop, set on each render below (they need the task in view).
  const keys = useRef<(event: KeyboardEvent) => boolean>(() => false);
  useLayoutEffect(() => {
    /** The Space going down was the trainer's: its release presses nothing. */
    let ours = false;
    function down(event: KeyboardEvent) {
      hear(event);
      if (event.code === "Space" && !event.repeat)
        ours = event.defaultPrevented;
    }
    // A button activates on the release of Space, and by then the focus may be on one.
    function up(event: KeyboardEvent) {
      if (event.code === "Space" && ours) event.preventDefault();
    }
    function hear(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const go = event.code === "Space" || event.key === "Enter";
      const on = event.target instanceof Element ? event.target : null;
      // Space tapped along never says how it went (as in Cross), and a key held down
      // presses a button once.
      if (
        (event.code === "Space" &&
          on?.closest(
            '[data-action="tr-worked"], [data-action="tr-missed"], [data-action="tr-worth"]',
          )) ||
        (go && event.repeat && on?.closest('[data-part="tr-actions"]'))
      ) {
        event.preventDefault();
        return;
      }
      if (event.repeat) return;
      // A control a pointer pressed (a level, the tabs) gives Space and Enter back to the
      // trainer, as on the timer (input/focus-intent.ts).
      const stray = go ? strayControl(event.target) : null;
      if (stray) {
        if (event.key === "Enter") event.preventDefault();
        stray.blur();
      }
      const target = stray ? null : event.target;
      if (target instanceof Element) {
        if (
          target.closest(
            "input, select, textarea, [contenteditable], [data-part='choice']",
          )
        )
          return;
        // A control the keyboard walked to keeps its own Space and Enter.
        if (go && target.closest("button, a[href], summary")) return;
      }
      if (keys.current(event)) event.preventDefault();
    }
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  // A smart cube: the scramble's last turn begins the inspection, the first turn after it
  // ends the plan, and an xcross made is the solution, read off the cube.
  const planned = useRef<number | null>(null);
  const bottom = task?.faces.D;
  const goal = useMemo(() => crossGoal(true, bottom), [bottom]);
  const solve = useRef<(moves: string) => void>(() => {});
  const cube = useCube({
    scramble: (coming ?? task)?.scramble ?? null,
    holding: "UF",
    goal,
    heard: {
      ready(at, seen) {
        unseen.current = !seen;
        if (coming) {
          readyAt.current = at;
          setRound((n) => n + 1);
        }
        if (phase !== "ready") return;
        startedAt.current = at;
        setPhase("plan");
      },
      start(round) {
        if (phase === "plan") planned.current = round.startedAt;
      },
      // Its inspection is over, and how long it was nobody knows: from the scramble again.
      missed() {
        if (phase === "plan" && recorded.current !== task) setPhase("ready");
      },
      done(round) {
        if (!task || phase !== "plan") return;
        setByCube(task);
        solve.current(heldMoves(round.moves, task.holding));
      },
    },
  });

  const pairName = (slot: Slot, faces: Record<Face, Face>) =>
    t.pairOf(
      t.colour[faces[slot[0] as Face]],
      t.colour[faces[slot[1] as Face]],
    );

  keys.current = () => false;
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
  if (!onScreen || level === null || limit === null || cross === null)
    return (
      <section data-part="tr-task" data-trainer="xcross" data-phase="loading">
        <Preparing>{t.loading}</Preparing>
      </section>
    );

  const best = bestLength(onScreen.plan);
  const firstSlot = rows.find((row) => row.key !== "cross")?.key as Slot;
  /** One press, one step. */
  const second = (click: MouseEvent) => {
    const { again, last } = hearPress(click, finger.current, touch.current);
    finger.current = last;
    return again;
  };
  const once = (run: (click: MouseEvent) => void) => (click: MouseEvent) => {
    if (!second(click)) run(click);
  };
  const start = (at: number) => {
    startedAt.current = at;
    if (!cube.view) unseen.current = false;
    setPhase("plan");
  };
  const reveal = (
    result: { checked: Checked; holding: string; plan: Plan } | null,
  ) => {
    // The plan ends here: the answers read after it, and a phone locked over them, are no
    // part of its length.
    planned.current ??= performance.now();
    setRead(result);
    // The pair solved, named as the answers are (from the scramble's own front); a
    // cross of another colour has no row of its own.
    const slot = result?.checked.slots[0];
    const sameCross = result?.holding[0] === onScreen.holding[0];
    setSelected(
      slot && result && sameCross
        ? slotIn(slot, result.holding, onScreen.holding)
        : firstSlot,
    );
    setPhase("revealed");
  };
  const worth = onScreen.level === "worth";
  const record = (
    solved: boolean,
    solution: readonly string[] | null,
    holding: string | null = null,
  ) => {
    // Worth it? keeps its one answer, given before the plan.
    if (worth || recorded.current === onScreen) return;
    recorded.current = onScreen;
    add(
      xcrossAttempt(
        {
          level: onScreen.level,
          scramble: onScreen.scramble,
          solution,
          holding,
          best,
          planMs: unseen.current
            ? null
            : (planned.current ?? performance.now()) - startedAt.current,
          solved,
          limit: clockLimit,
        },
        Date.now(),
      ),
    );
  };
  const typed = entering && text.trim() !== "";
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (loading) return;
    // With nothing typed the way to the solutions stays open.
    if (!typed) {
      reveal(null);
      return;
    }
    check(text);
  };
  const check = (text: string) => {
    // Read from the front the person started from (found, or the one they fixed); with
    // the cross colour left to chance, from every colour's.
    const found = readTyped(onScreen.plan.held, onScreen.holding, text, {
      choice: frontChoice ?? "any",
      anyColour: cross === "any",
      listed: onScreen.answers,
      rank: (each) =>
        each.cross ? (each.slots.length > 0 ? 6 : 5) : each.edges,
    });
    const result = found.checked;
    if (!result.moves) {
      setNote(t.x.notMoves);
      return;
    }
    setNote(null);
    record(
      result.cross && result.slots.length > 0,
      result.moves,
      found.holding,
    );
    reveal({
      checked: result,
      holding: found.holding,
      plan:
        found.holding[0] === onScreen.holding[0]
          ? onScreen.plan
          : planOf(
              heldFrom(onScreen.plan.held, onScreen.holding, found.holding),
            ),
    });
  };
  solve.current = (moves) => {
    if (worth) return;
    setText(moves);
    check(moves);
  };
  const verdict = () => {
    if (!read) return t.x.best(best);
    const { checked: typed, plan } = read;
    if (!typed.cross) return t.x.noCross(typed.edges, typed.turn);
    // Against the shortest of the cross that was made, its pair named from where it was read.
    const most = bestLength(plan);
    const slot = typed.slots[0];
    if (!slot) return t.x.crossOnly(typed.count, most);
    return t.x.solved(
      pairName(slot, facesOf(read.holding)),
      typed.count,
      plan.slots[slot].length,
      most,
    );
  };
  const shown = rows.find((row) => row.key === selected) ?? rows[0];
  const marked =
    phase === "revealed" && shown?.slot
      ? [slotCorner(shown.slot), slotEdge(shown.slot)]
      : undefined;
  // Revealed, the cube is held as the chosen answer is: its front, its letters.
  const holdingShown =
    phase === "revealed" && shown ? shown.holding : onScreen.holding;
  const facesOf = (holding: string) =>
    holdingFaces(holding) as Record<Face, Face>;
  const fronted = onScreen.fronts.length > 1;
  const crossFace = onScreen.faces.D;

  const choose = (each: "xcross" | "plus") => {
    if (recorded.current === onScreen) return;
    recorded.current = onScreen;
    setChose(each);
    add(
      xcrossAttempt(
        {
          level: onScreen.level,
          scramble: onScreen.scramble,
          solution: null,
          best,
          planMs: unseen.current ? null : performance.now() - startedAt.current,
          solved: (each === "xcross") === worthIt(onScreen.plan),
          limit: clockLimit,
        },
        Date.now(),
      ),
    );
  };
  const asking = phase === "plan" && worth && chose === null;
  const answered = phase === "revealed" && !checked && !worth;
  // The practice loop from the keys alone (section 14c): Space or Enter starts the
  // inspection, shows the answers and goes on, X or C answers Worth it?, Y or N says how
  // the real cube went, which Space never does.
  // While the next task loads the last one stands busy and takes no key.
  keys.current = (event) => {
    if (loading) return false;
    // I steps through the inspection's lengths (not Worth it?'s own 8 seconds).
    if (event.code === "KeyI" && !event.shiftKey) {
      if (worth) return false;
      setLimit(nextLimit(limit));
      return true;
    }
    const go = event.code === "Space" || event.key === "Enter";
    if (phase === "ready") {
      if (go) start(event.timeStamp);
      return go;
    }
    if (phase === "plan") {
      if (asking) {
        if (event.code === "KeyX") choose("xcross");
        else if (event.code === "KeyC") choose("plus");
        else return false;
        return true;
      }
      if (go && !entering) {
        reveal(null);
        return true;
      }
      return false;
    }
    if (answered) {
      if (event.code !== "KeyY" && event.code !== "KeyN") return false;
      record(event.code === "KeyY", null);
      setRound((n) => n + 1);
      return true;
    }
    if (go) {
      setRound((n) => n + 1);
      return true;
    }
    return false;
  };

  return (
    <section
      data-part="tr-task"
      data-trainer="xcross"
      data-phase={loading ? "loading" : phase}
      data-test-worth={
        TEST && worth && !loading ? String(worthIt(onScreen.plan)) : undefined
      }
      data-test-best={
        // Written for the scramble's own front, as a typed answer is checked.
        TEST
          ? (() => {
              const key = rows.find((r) => r.key !== "cross")?.key;
              return key && key !== "cross"
                ? onScreen.plan.slots[key].join(" ")
                : undefined;
            })()
          : undefined
      }
      aria-busy={loading || undefined}
    >
      {/* The task; while the next one loads, the last one stands busy in its place. */}
      <form data-part="tr-body" onSubmit={submit} inert={loading}>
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
                // Its place is kept before the inspection, so nothing under it moves.
                <p
                  data-part="tr-clock"
                  role="timer"
                  aria-label={
                    left?.over
                      ? t.x.over
                      : clockLimit === "0"
                        ? t.x.clockUp
                        : t.x.clock
                  }
                  data-over={left?.over || undefined}
                  data-up={clockLimit === "0" || undefined}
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
              faces={facesOf(holdingShown)}
              marked={marked}
              label={t.cube(t.colour[crossFace])}
              words={t.player}
              controls={phase === "revealed"}
            />
            <div data-part="tr-aside">
              {phase === "plan" && entering && (
                <div data-part="tr-own">
                  <FrontPick
                    holding={onScreen.holding}
                    choice={frontChoice ?? "any"}
                    found={null}
                    onChange={setFrontChoice}
                    t={t}
                  />
                  <MovesField
                    inputRef={field}
                    label={t.x.field}
                    words={t.x}
                    value={text}
                    onChange={(next) => {
                      setText(next);
                      setNote(null);
                    }}
                  />
                </div>
              )}
              {phase === "revealed" && (
                <ol
                  data-part="tr-solutions"
                  aria-label={t.x.solutions}
                  data-fronts={fronted || undefined}
                  data-named=""
                >
                  {rows.map((row) => {
                    const faces = facesOf(row.holding);
                    return (
                      <li key={row.key}>
                        <button
                          type="button"
                          data-action="tr-solution"
                          data-row={row.key}
                          data-front={fronted ? faces.F : undefined}
                          aria-pressed={row.key === selected}
                          onClick={() => setSelected(row.key)}
                        >
                          {fronted && (
                            <span data-part="tr-front">
                              <Swatch
                                face={faces.F}
                                name={t.x.inFront(t.colour[faces.F])}
                              />
                            </span>
                          )}
                          <span data-part="tr-row-name">
                            {row.slot === null ? (
                              t.x.crossRow
                            ) : (
                              <>
                                <span data-part="tr-row-kind">
                                  {t.tabs.xcross}
                                </span>
                                {row.slot}
                                <span data-part="tr-pair-mark">
                                  <Swatch face={faces[row.slot[0] as Face]} />
                                  <Swatch face={faces[row.slot[1] as Face]} />
                                </span>
                                <span data-part="train-said">
                                  , {pairName(row.slot, faces)},
                                </span>
                              </>
                            )}
                          </span>
                          <span data-part="tr-moves">
                            {row.moves.join(" ")}
                          </span>
                          <span data-part="tr-count">{row.moves.length}</span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </div>
          <div data-part="tr-line">
            {phase !== "revealed" ? (
              <>
                <p data-part="tr-said" role="status">
                  {phase === "ready" && cube.view
                    ? (cubeSays(cube, t) ??
                      (attempts?.length === 0
                        ? cubeFirst(cube.view, t, true)
                        : null))
                    : phase === "ready"
                      ? attempts?.length === 0
                        ? howToScramble(onScreen.holding, t)
                        : null
                      : worth
                        ? chose === null
                          ? t.x.worth.ask
                          : (chose === "xcross") === worthIt(onScreen.plan)
                            ? t.x.worth.right(best, onScreen.plan.cross.length)
                            : t.x.worth.wrong(best, onScreen.plan.cross.length)
                        : note}
                </p>
                {worth && chose !== null && note && (
                  <p data-part="tr-said" role="status">
                    {note}
                  </p>
                )}
              </>
            ) : (
              <>
                <p data-part="tr-verdict" role="status">
                  {verdict()}
                </p>
                {answered && <p data-part="tr-said">{t.x.how}</p>}
                {fronted && (
                  // Its line is there for every row, so choosing one moves nothing.
                  <p
                    data-part="tr-turn"
                    data-away={
                      holdingShown === onScreen.holding ? "" : undefined
                    }
                  >
                    {t.x.turnTo(t.colour[facesOf(holdingShown).F])}
                  </p>
                )}
              </>
            )}
          </div>
        </Room>
        <div
          data-part="tr-actions"
          data-look="plates"
          onPointerDown={(down) => {
            touch.current = down.pointerType === "touch";
          }}
        >
          {phase === "ready" ? (
            <button
              key="start"
              ref={main}
              type="button"
              data-action="tr-primary"
              data-look="plate"
              data-weight="primary"
              aria-keyshortcuts="Space"
              title={t.c.space}
              onClick={once((click) => start(click.timeStamp))}
            >
              {t.c.start}
            </button>
          ) : phase === "plan" ? (
            asking ? (
              (["xcross", "plus"] as const).map((each, index) => (
                <button
                  key={each}
                  ref={index === 0 ? main : undefined}
                  type="button"
                  data-action="tr-worth"
                  data-value={each}
                  data-look="plate"
                  aria-keyshortcuts={each === "xcross" ? "X" : "C"}
                  title={each === "xcross" ? "X" : "C"}
                  onClick={once(() => choose(each))}
                >
                  {each === "xcross" ? t.x.worth.xcross : t.x.worth.plus}
                </button>
              ))
            ) : (
              <>
                <button
                  // Its own key: the Next plate is never reused as this submit
                  // button while its click is still on its way, which would
                  // submit the form and show the new task's answers at once.
                  key="primary"
                  ref={main}
                  type="submit"
                  data-action="tr-primary"
                  data-look="plate"
                  data-weight="primary"
                  aria-keyshortcuts={entering ? "Enter" : "Space"}
                  // While the solution is being written the field keeps the
                  // focus, as with the move keys. WebKit scrolls the page to
                  // show the focused field and scrolls it back when the
                  // field loses focus; that happened between press and
                  // release, so the release landed on another key and the
                  // check never ran.
                  onPointerDown={
                    entering ? (down) => down.preventDefault() : undefined
                  }
                  onClick={(click) => {
                    // Check is never refused, but what takes its place must know of it.
                    if (second(click) && !typed) click.preventDefault();
                  }}
                >
                  {typed ? t.x.check : t.x.reveal}
                </button>
                {!entering && (
                  <button
                    type="button"
                    data-action="tr-enter"
                    data-look="plate"
                    onClick={once(() => {
                      setEntering(true);
                      requestAnimationFrame(() => field.current?.focus());
                    })}
                  >
                    {t.x.enter}
                  </button>
                )}
              </>
            )
          ) : answered ? (
            <>
              <button
                type="button"
                data-action="tr-missed"
                data-look="plate"
                aria-keyshortcuts="N"
                title="N"
                onClick={once(() => {
                  record(false, null);
                  setRound((n) => n + 1);
                })}
              >
                {t.x.missed}
              </button>
              <button
                ref={main}
                type="button"
                data-action="tr-worked"
                data-look="plate"
                data-weight="primary"
                aria-keyshortcuts="Y"
                title="Y"
                onClick={once(() => {
                  record(true, null);
                  setRound((n) => n + 1);
                })}
              >
                {t.x.worked}
              </button>
            </>
          ) : (
            <button
              key="next"
              ref={main}
              type="button"
              data-action="tr-next"
              data-look="plate"
              data-weight="primary"
              aria-keyshortcuts="Space"
              onClick={once(() => setRound((n) => n + 1))}
            >
              {t.next}
            </button>
          )}
        </div>
        {/* Worth it? from the keys: the two answers' letters, as Recognise names its keys
            (hidden under a finger). */}
        {asking && !loading && <p data-part="tr-keys">{t.x.worth.keys}</p>}
      </form>
      <Foot
        label={t.setUp}
        lead={[
          {
            label: t.x.level,
            control: (
              <Choice
                value={level}
                data-look="menu"
                data-action="tr-level"
                data-level={level}
                aria-label={t.x.level}
                onChange={(next) => {
                  const found = X_LEVELS.find((each) => each === next);
                  if (found) setLevel(found);
                  giveKeysBack();
                }}
              >
                {X_LEVELS.map((id) => (
                  <option key={id} value={id}>
                    {t.x.levelWord(id)}
                  </option>
                ))}
              </Choice>
            ),
          },
        ]}
        figures={
          <ProgressLine
            attempts={attempts}
            caseId={level}
            t={t}
            say={(figures) =>
              level === "worth"
                ? [t.rightRate(figures.rate)]
                : [
                    t.solvedRate(figures.rate),
                    ...(figures.ms === null
                      ? []
                      : [t.c.planMedian(figures.ms)]),
                    ...(figures.extra === null ? [] : [t.extra(figures.extra)]),
                  ]
            }
          />
        }
      >
        <SetupRow label={t.x.cross}>
          <Choice
            value={cross === "own" ? own : cross}
            data-look="menu"
            data-size="compact"
            data-action="tr-cross"
            aria-label={t.x.cross}
            marks={Object.fromEntries(
              FACES.map((face) => [face, <Swatch key={face} face={face} />]),
            )}
            onChange={(next) => setCross(next as CrossChoice)}
          >
            {FACES.map((face) => (
              <option key={face} value={face}>
                {t.colour[face]}
              </option>
            ))}
            <option value="any">{t.x.anyColour}</option>
          </Choice>
        </SetupRow>
        {level !== "worth" && (
          <SetupRow label={t.x.inspection}>
            <InspectionChoice value={limit} onChange={setLimit} t={t} />
          </SetupRow>
        )}
        <CubeRow cube={cube} t={t} />
      </Foot>
    </section>
  );
}
