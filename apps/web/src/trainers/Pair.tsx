import { turnsFor } from "@cubehaus/algs/cross";
import type { Face } from "@cubehaus/cube";
import { holdingFaces, holdingWithBottom } from "@cubehaus/cube/holding";
import { SLOTS, type Slot, slotCorner, slotEdge } from "@cubehaus/cube/pieces";
import { scrambleFor, type Tracked, trackPair } from "@cubehaus/cube/plan";
import {
  type FormEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { strayControl } from "../input/focus-intent";
import { Choice } from "../screens/Choice";
import { readTyped } from "./fronts";
import { LOG, pairAttempt } from "./log";
import { NoPlan } from "./NoPlan";
import { type Placed, PlacePicker } from "./PlacePicker";
import { Player } from "./Player";
import { Preparing, useTask } from "./Preparing";
import { Foot, giveKeysBack, Room, usePhone, useSideways } from "./Round";
import {
  chance,
  FrontPick,
  howToScramble,
  nextSeed,
  ProgressLine,
  Swatch,
  TaskScramble,
  TEST,
  type TrainerProps,
  useAttempts,
  useFocusOn,
  useFrontChoice,
  usePlanClient,
  useShownTask,
  useStored,
} from "./shared";
import type { PairLevel } from "./words";

const LEVELS: readonly PairLevel[] = ["piece", "pair", "best", "after"];
const LOOKS = ["2", "3", "5"] as const;
type Look = (typeof LOOKS)[number];
const isLevel = (value: string): value is PairLevel =>
  (LEVELS as readonly string[]).includes(value);
const isLook = (value: string): value is Look =>
  (LOOKS as readonly string[]).includes(value);
const EMPTY: Placed = { place: null, facing: null };
/** How many scrambles ← walks back through, as Slow turning keeps. */
const KEPT = 20;

type Task = {
  held: string;
  scramble: string;
  faces: Record<Face, Face>;
  /** The cross the question is about: the solver's, or the person's own. */
  cross: string[];
  shortest: string[];
  pairs: Record<Slot, string[]>;
  slot: Slot;
  piece: "corner" | "edge";
  shownAt: number;
};

/**
 * Following the first pair through the cross (DESIGN.md section 14c): where a pair's
 * corner and edge are once the cross is made, answered before a move is made; then
 * choosing the pair that is quickest to solve, in inspection or in one short look at the
 * cube after the cross.
 */
export function Pair({ app, view, t }: TrainerProps) {
  const client = usePlanClient();
  const [level, setLevel] = useStored(
    app,
    view,
    "trainers.pair.level",
    "piece",
    isLevel,
  );
  const [look, setLook] = useStored(
    app,
    view,
    "trainers.pair.look",
    "3",
    isLook,
  );
  const { attempts, add } = useAttempts(app, view, LOG.pair);
  const [drawn, setTask] = useState<Task | null>(null);
  // Each scramble is written down once, whichever way it is come back to.
  const recorded = useRef(new Set<string>());
  // The scrambles shown, for ← and →: the one on screen at `at`.
  const deck = useRef<{ list: Task[]; at: number; level: PairLevel | null }>({
    list: [],
    at: -1,
    level: null,
  });
  const [visit, setVisit] = useState(0);
  const crossRequest = useRef<symbol | null>(null);
  const [notMade, setFailed] = useState(false);
  const [task, failed] = useTask(
    level === null || look === null ? null : drawn,
    notMade,
  );
  const [round, setRound] = useState(0);
  const phone = usePhone();
  const sideways = useSideways();
  const [piece, setPiece] = useState<"corner" | "edge">("corner");
  const [corner, setCorner] = useState<Placed>(EMPTY);
  const [edge, setEdge] = useState<Placed>(EMPTY);
  const [pick, setPick] = useState<Slot | null>(null);
  const [done, setDone] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [owning, setOwning] = useState(false);
  const [ownText, setOwnText] = useState("");
  const [frontChoice, setFrontChoice] = useFrontChoice(app, view);
  // The short look after the cross: not yet shown, on show, or over.
  const [seen, setSeen] = useState<"before" | "showing" | "after">("before");
  const holding = holdingWithBottom(
    view.settings.holding,
    holdingFaces(view.settings.holding).D as Face,
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` asks for the next scramble; clear the old one before paint.
  useLayoutEffect(() => {
    if (level === null) return;
    let stale = false;
    setTask(null);
    reset();
    // Another level asks other questions: the walk back starts again.
    if (deck.current.level !== level)
      deck.current = { list: [], at: -1, level };
    client.draw("any", true, nextSeed()).then(
      (plan) => {
        if (stale) return;
        const tracked = SLOTS.map((slot) =>
          trackPair(plan.held, plan.cross, slot),
        );
        // A piece the cross moves is the one worth following; any, when it moves none.
        const moved = (which: "corner" | "edge") =>
          SLOTS.filter((_, index) => {
            const at = (tracked[index] as Tracked)[which];
            return (
              at.before.place !== at.after.place ||
              Object.keys(at.before.facing).some(
                (key) => at.before.facing[key] !== at.after.facing[key],
              )
            );
          });
        const piece = chance() < 0.5 ? "corner" : "edge";
        const pool =
          level === "piece"
            ? moved(piece)
            : SLOTS.filter(
                (slot) =>
                  moved("corner").includes(slot) ||
                  moved("edge").includes(slot),
              );
        const from = pool.length ? pool : SLOTS;
        setFailed(false);
        show({
          held: plan.held,
          scramble: scrambleFor(plan.held, holding),
          faces: holdingFaces(holding) as Record<Face, Face>,
          cross: plan.cross,
          shortest: plan.cross,
          pairs: plan.pairs as Record<Slot, string[]>,
          slot: from[Math.floor(chance() * from.length)] as Slot,
          piece,
          shownAt: performance.now(),
        });
      },
      () => {
        if (!stale) setFailed(true);
      },
    );
    return () => {
      stale = true;
      crossRequest.current = null;
    };
  }, [client, level, holding, round]);

  /** The answer's state, cleared for a scramble newly on screen. */
  function reset() {
    setPiece("corner");
    setCorner(EMPTY);
    setEdge(EMPTY);
    setPick(null);
    setDone(false);
    setNote(null);
    setOwning(false);
    setOwnText("");
    setSeen("before");
  }
  /** A new scramble on screen, the newest in the walk. */
  function show(next: Task) {
    const { list, at } = deck.current;
    const kept = [...list.slice(0, at + 1), next].slice(-KEPT);
    deck.current = { ...deck.current, list: kept, at: kept.length - 1 };
    setTask(next);
  }
  /** ← and →: a scramble shown before, or the next (a new one past the newest). */
  function walk(step: -1 | 1) {
    const { list, at } = deck.current;
    const to = at + step;
    if (to < 0) return;
    if (to >= list.length) {
      setRound((n) => n + 1);
      return;
    }
    const again = { ...(list[to] as Task), shownAt: performance.now() };
    list[to] = again;
    deck.current.at = to;
    crossRequest.current = null;
    reset();
    setVisit((n) => n + 1);
    setTask(again);
  }
  const walker = useRef(walk);
  walker.current = walk;

  const seconds = Number(look ?? "3");
  useEffect(() => {
    if (seen !== "showing") return;
    const timer = window.setTimeout(() => setSeen("after"), seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [seen, seconds]);

  const main = useFocusOn(`${round}/${done}/${task ? 1 : 0}/${seen}`);
  const onScreen = useShownTask(task);
  const loading = task === null;
  // Space and Enter check, show or go on from the page, and from a choice or a playback
  // control a pointer pressed, as they do on the timer (input/focus-intent.ts). A control
  // the keyboard walked to keeps its own keys, and so does a field.
  useLayoutEffect(() => {
    function down(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;
      const button = main.current;
      const target = event.target;
      // ← and → walk the scrambles, as in Slow turning; a field, a choice's list and
      // the tabs and segmented rows keep their arrows.
      if (
        (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
        !event.altKey &&
        !event.shiftKey
      ) {
        if (!button || button.closest("[inert]")) return;
        if (
          target instanceof Element &&
          target.closest(
            "input, select, textarea, [contenteditable], [role='radiogroup'], [role='tablist'], [role='listbox'], [data-part='choice']",
          )
        )
          return;
        event.preventDefault();
        walker.current(event.key === "ArrowLeft" ? -1 : 1);
        return;
      }
      if (event.altKey || (event.code !== "Space" && event.key !== "Enter"))
        return;
      if (!button || !(target instanceof Element)) return;
      // The next task still loading: the last one stands busy and takes no key.
      if (button.closest("[inert]")) return;
      const page = target === document.body;
      if (!page) {
        if (!button.closest('[data-part="tr-task"]')?.contains(target)) return;
        if (target.closest("input, select, textarea, [data-part='choice']"))
          return;
        if (target.closest("button, a, summary") && !strayControl(target))
          return;
      }
      event.preventDefault();
      if (!event.repeat) button.click();
    }
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [main]);
  const tracked = useMemo(
    () =>
      onScreen ? trackPair(onScreen.held, onScreen.cross, onScreen.slot) : null,
    [onScreen],
  );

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
  if (!onScreen || !tracked || level === null || look === null)
    return (
      <section data-part="tr-task" data-trainer="pair" data-phase="loading">
        <Preparing>{t.loading}</Preparing>
      </section>
    );

  const choosing = level === "best" || level === "after";
  const askCorner =
    level === "pair" || (level === "piece" && onScreen.piece === "corner");
  const askEdge =
    level === "pair" || (level === "piece" && onScreen.piece === "edge");
  // The edge is asked by its first colour: the front's or the back's.
  const edgeColour = onScreen.slot[0] as Face;
  const rightCorner = {
    place: tracked.corner.after.place,
    facing: tracked.corner.after.facing.D as Face,
  };
  const rightEdge = {
    place: tracked.edge.after.place,
    facing: tracked.edge.after.facing[edgeColour] as Face,
  };
  const shortest = Math.min(
    ...SLOTS.map((slot) => onScreen.pairs[slot].length),
  );
  const bestSlot = SLOTS.find(
    (slot) => onScreen.pairs[slot].length === shortest,
  ) as Slot;
  const pairName = (slot: Slot) =>
    t.pairOf(
      t.colour[onScreen.faces[slot[0] as Face]],
      t.colour[onScreen.faces[slot[1] as Face]],
    );
  const state = (given: Placed, right: { place: number; facing: Face }) =>
    given.place !== right.place
      ? "wrong"
      : given.facing === null
        ? "place"
        : given.facing === right.facing
          ? "full"
          : "turned";

  const record = (placed: boolean, full: boolean) => {
    if (recorded.current.has(onScreen.scramble)) return;
    recorded.current.add(onScreen.scramble);
    crossRequest.current = null;
    add(
      pairAttempt(
        {
          level,
          scramble: onScreen.scramble,
          cross: onScreen.cross,
          ms: performance.now() - onScreen.shownAt,
          placed,
          full,
        },
        Date.now(),
      ),
    );
  };
  // A pair on a phone is asked in two steps, its corner and then its edge: the drawings of
  // both do not fit one screen.
  const stepped = (phone || sideways) && level === "pair" && !done;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (loading) return;
    if (done) {
      setRound((n) => n + 1);
      return;
    }
    if (choosing) {
      if (level === "after" && seen !== "after") {
        if (seen === "before") setSeen("showing");
        return;
      }
      if (!pick) {
        setNote(t.p.pick);
        return;
      }
      const right = onScreen.pairs[pick].length === shortest;
      record(right, right);
    } else {
      if (stepped && piece === "corner" && corner.place !== null) {
        setNote(null);
        setPiece("edge");
        return;
      }
      if (
        (askCorner && corner.place === null) ||
        (askEdge && edge.place === null)
      ) {
        setNote(t.p.pick);
        return;
      }
      const states = [
        ...(askCorner ? [state(corner, rightCorner)] : []),
        ...(askEdge ? [state(edge, rightEdge)] : []),
      ];
      record(
        states.every((each) => each !== "wrong"),
        states.every((each) => each === "full"),
      );
    }
    setNote(null);
    setDone(true);
  };

  const changeCross = (cross: string[]) => {
    const request = Symbol();
    crossRequest.current = request;
    void client.pairs(onScreen.held, cross).then(
      (pairs) => {
        if (crossRequest.current !== request) return;
        crossRequest.current = null;
        const changed = { ...onScreen, cross, pairs };
        const { list, at } = deck.current;
        if (list[at] === onScreen) list[at] = changed;
        setTask(changed);
        setOwning(false);
        setNote(null);
      },
      () => {
        if (crossRequest.current !== request) return;
        crossRequest.current = null;
        setFailed(true);
      },
    );
  };
  const applyOwn = () => {
    // Read from the front the person started from (found, or the one they fixed), then
    // written for the scramble's own front, as the rest of the task is.
    const read = readTyped(onScreen.held, holding, ownText, {
      choice: frontChoice ?? "any",
      rank: (each) => (each.cross ? 5 : each.edges),
    });
    const { checked } = read;
    if (
      !checked.moves ||
      !checked.cross ||
      checked.moves.some((m) => /^[xyzMES]|w/.test(m))
    ) {
      setNote(t.p.ownBad);
      return;
    }
    changeCross(turnsFor(checked.moves, read.holding, holding));
  };

  const shownSlot = choosing ? (done ? bestSlot : null) : onScreen.slot;
  const marked =
    done && shownSlot
      ? [slotCorner(shownSlot), slotEdge(shownSlot)]
      : undefined;
  const hidden = level === "after" && !done && seen !== "showing";
  const moves = done
    ? choosing
      ? [...onScreen.cross, ...onScreen.pairs[bestSlot]]
      : onScreen.cross
    : level === "after"
      ? onScreen.cross
      : [];
  const startAt = level === "after" ? onScreen.cross.length : 0;
  const pieceLine = (
    name: string,
    spot: { name: string },
    colour: Face,
    facing: Face,
  ) =>
    t.p.at(
      name,
      spot.name,
      t.colour[onScreen.faces[colour]],
      t.p.facing[facing],
    );

  return (
    <section
      data-part="tr-task"
      data-trainer="pair"
      data-phase={loading ? "loading" : done ? "revealed" : "plan"}
      data-level={level}
      data-looking={seen === "showing" || undefined}
      aria-busy={loading || undefined}
      data-test-answer={
        TEST && !loading
          ? JSON.stringify({
              corner: tracked.corner.after.name,
              cornerFacing: rightCorner.facing,
              edge: tracked.edge.after.name,
              edgeFacing: rightEdge.facing,
              best: bestSlot,
              ask: choosing
                ? "best"
                : level === "pair"
                  ? "pair"
                  : onScreen.piece,
            })
          : undefined
      }
    >
      {/* The task; while the next one loads, the last one stands busy in its place. */}
      <form data-part="tr-body" onSubmit={submit} inert={loading}>
        <Room>
          <div data-part="tr-top">
            <TaskScramble text={onScreen.scramble} loading={loading} t={t} />
            {attempts?.length === 0 && !done && (
              <p data-part="tr-how">{howToScramble(holding, t)}</p>
            )}
            {level !== "after" && (
              <p data-part="tr-cross">
                <span data-part="tr-label">{t.p.cross}</span>
                <span data-part="tr-moves">{onScreen.cross.join(" ")}</span>
                {!done &&
                  (onScreen.cross !== onScreen.shortest ? (
                    <button
                      type="button"
                      data-action="tr-shortest"
                      data-look="plate"
                      data-size="compact"
                      onClick={() => changeCross(onScreen.shortest)}
                    >
                      {t.p.shortest}
                    </button>
                  ) : (
                    !owning && (
                      <button
                        type="button"
                        data-action="tr-own"
                        data-look="plate"
                        data-size="compact"
                        onClick={() => setOwning(true)}
                      >
                        {t.p.own}
                      </button>
                    )
                  ))}
              </p>
            )}
            {owning && !done && (
              <div data-part="tr-own">
                <FrontPick
                  holding={holding}
                  choice={frontChoice ?? "any"}
                  found={null}
                  onChange={setFrontChoice}
                  t={t}
                />
                <input
                  data-part="tr-field"
                  type="text"
                  aria-label={t.p.ownField}
                  autoCapitalize="off"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  value={ownText}
                  // biome-ignore lint/a11y/noAutofocus: opened by the person's own press.
                  autoFocus
                  onChange={(event) => setOwnText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    event.preventDefault();
                    applyOwn();
                  }}
                />
                <button
                  type="button"
                  data-action="tr-own-use"
                  data-look="plate"
                  onClick={applyOwn}
                >
                  {t.p.useOwn}
                </button>
              </div>
            )}
          </div>
          <div data-part="tr-main">
            <div data-part="tr-left" />
            {hidden ? (
              <div data-part="tr-stage">
                <p data-part="tr-hidden">{t.cubeHidden}</p>
              </div>
            ) : (
              <Player
                key={`${round}/${visit}/${done}/${level}`}
                held={onScreen.held}
                moves={moves}
                faces={onScreen.faces}
                marked={marked}
                label={t.cube(t.colour[onScreen.faces.D])}
                words={t.player}
                controls={done}
                startAt={startAt}
                autoPlay={done}
              />
            )}
            <div data-part="tr-aside">
              {/* Under the drawings a phone has no room for it: what is missing is said
                  where the question stood, until there is an answer. */}
              <p
                data-part="tr-ask"
                aria-live={phone || sideways ? "polite" : undefined}
              >
                {(phone || sideways) && note
                  ? note
                  : choosing
                    ? t.p.ask[level]
                    : stepped
                      ? t.p.ask[piece]
                      : level === "pair"
                        ? t.p.ask.pair
                        : t.p.ask[onScreen.piece]}
                {/* The piece in question stays in sight whatever is said of it. */}
                {!choosing && (
                  <span data-part="tr-pair-mark">
                    {askCorner &&
                      (!askEdge || (stepped && piece === "corner")) && (
                        <Swatch face={onScreen.faces.D} />
                      )}
                    <Swatch
                      face={onScreen.faces[onScreen.slot[0] as Face]}
                      name={pairName(onScreen.slot)}
                    />
                    <Swatch face={onScreen.faces[onScreen.slot[1] as Face]} />
                  </span>
                )}
              </p>
              {choosing ? (
                (level !== "after" || seen === "after" || done) && (
                  <fieldset data-part="tr-pairs" aria-label={t.p.ask[level]}>
                    {SLOTS.map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        data-action="tr-pair"
                        data-slot={slot}
                        aria-pressed={pick === slot}
                        aria-label={
                          done
                            ? `${pairName(slot)}, ${onScreen.pairs[slot].length}`
                            : pairName(slot)
                        }
                        data-right={
                          done && onScreen.pairs[slot].length === shortest
                            ? ""
                            : undefined
                        }
                        data-wrong={
                          done &&
                          pick === slot &&
                          onScreen.pairs[slot].length !== shortest
                            ? ""
                            : undefined
                        }
                        disabled={done}
                        onClick={() => {
                          setPick(slot);
                          setNote(null);
                        }}
                      >
                        <Swatch face={onScreen.faces[slot[0] as Face]} />
                        <Swatch face={onScreen.faces[slot[1] as Face]} />
                        {done && (
                          <span data-part="tr-count">
                            {onScreen.pairs[slot].length}
                          </span>
                        )}
                      </button>
                    ))}
                  </fieldset>
                )
              ) : (
                <div data-part="tr-pickers">
                  {askCorner && (!stepped || piece === "corner") && (
                    <PlacePicker
                      kind="corner"
                      value={corner}
                      onChange={(next) => {
                        setCorner(next);
                        if (
                          stepped &&
                          next.place !== null &&
                          next.facing !== null
                        )
                          setPiece("edge");
                        setNote(null);
                      }}
                      faces={onScreen.faces}
                      colour="D"
                      t={t}
                      right={done ? rightCorner : undefined}
                    />
                  )}
                  {askEdge && (!stepped || piece === "edge") && (
                    <PlacePicker
                      kind="edge"
                      value={edge}
                      onChange={(next) => {
                        setEdge(next);
                        setNote(null);
                      }}
                      faces={onScreen.faces}
                      colour={edgeColour}
                      t={t}
                      right={done ? rightEdge : undefined}
                    />
                  )}
                </div>
              )}
            </div>
          </div>
          <div data-part="tr-line">
            <div data-part="tr-verdict" role="status">
              {done && choosing && pick && (
                <p>
                  {onScreen.pairs[pick].length === shortest
                    ? t.p.bestRight(pairName(pick), shortest)
                    : t.p.bestWrong(
                        pairName(bestSlot),
                        shortest,
                        onScreen.pairs[pick].length,
                      )}
                </p>
              )}
              {done && !choosing && (
                <>
                  {askCorner && (
                    <p>
                      {t.p.verdict[state(corner, rightCorner)]}{" "}
                      {pieceLine(
                        t.p.corner,
                        tracked.corner.after,
                        "D",
                        rightCorner.facing,
                      )}
                    </p>
                  )}
                  {askEdge && (
                    <p>
                      {t.p.verdict[state(edge, rightEdge)]}{" "}
                      {pieceLine(
                        t.p.edge,
                        tracked.edge.after,
                        edgeColour,
                        rightEdge.facing,
                      )}
                    </p>
                  )}
                </>
              )}
            </div>
            <p data-part="tr-said" role="status">
              {phone || sideways ? null : note}
            </p>
          </div>
        </Room>
        <div data-part="tr-actions" data-look="plates">
          {stepped && piece === "edge" && (
            <button
              type="button"
              data-action="tr-back-to-corner"
              data-look="plate"
              onClick={() => setPiece("corner")}
            >
              {t.p.corner}
            </button>
          )}
          <button
            ref={main}
            type="submit"
            data-action="tr-primary"
            data-look="plate"
            data-weight="primary"
            aria-keyshortcuts="Space"
          >
            {done || (stepped && piece === "corner")
              ? t.next
              : level === "after" && seen !== "after"
                ? t.p.show(seconds)
                : t.p.check}
          </button>
        </div>
      </form>
      <Foot
        label={t.setUp}
        lead={[
          {
            label: t.p.level,
            control: (
              <Choice
                value={level}
                data-look="menu"
                data-action="tr-level"
                data-level={level}
                aria-label={t.p.level}
                onChange={(next) => {
                  const found = LEVELS.find((each) => each === next);
                  if (found) setLevel(found);
                  giveKeysBack();
                }}
              >
                {LEVELS.map((id) => (
                  <option key={id} value={id}>
                    {t.p.levels[id]}
                  </option>
                ))}
              </Choice>
            ),
          },
          level === "after"
            ? {
                label: t.p.look,
                control: (
                  <Choice
                    value={look}
                    data-look="menu"
                    data-action="tr-look"
                    aria-label={t.p.look}
                    onChange={(next) => setLook(next as Look)}
                  >
                    {LOOKS.map((id) => (
                      <option key={id} value={id}>
                        {t.p.lookTime(Number(id))}
                      </option>
                    ))}
                  </Choice>
                ),
              }
            : null,
        ]}
        figures={
          <ProgressLine
            attempts={attempts}
            caseId={level}
            t={t}
            say={(figures) => [
              choosing
                ? t.rightRate(figures.rate)
                : t.p.placedRate(figures.rate),
              ...(choosing || figures.full === null
                ? []
                : [t.p.fullRate(figures.full)]),
            ]}
          />
        }
      />
    </section>
  );
}
