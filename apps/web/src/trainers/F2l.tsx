import { loadBase, loadPairs, pairSets, ranked } from "@cubehaus/algs/base";
import type { Face } from "@cubehaus/cube";
import { cubeState } from "@cubehaus/cube";
import { holdingFaces } from "@cubehaus/cube/holding";
import { SLOTS, type Slot, slotCorner, slotEdge } from "@cubehaus/cube/pieces";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { strayControl } from "../input/focus-intent";
import { digitOf } from "../keys/latin";
import { Letters } from "../learn/Acts";
import { type LearnWords, learnWords } from "../learn/words";
import { Choice } from "../screens/Choice";
import { Segmented } from "../screens/Segmented";
import { F2lDrill } from "./F2lDrill";
import {
  casePosition,
  comparable,
  ESTIMATE_DIGITS,
  freeAnswer,
  gapText,
  HANDS,
  type Hand,
  isHand,
  isSlot,
  keyholeWin,
  lostShown,
  nextAfter,
  type Option,
  openPosition,
  type Pairs,
  type Position,
  pseudoWin,
  SLOT_ORDER,
  secondsText,
  styleOf,
  type Verdict,
  verdictOf,
  waySaid,
} from "./f2l-base";
import { f2lAttempt, f2lOrderOf, LOG, missedOrders } from "./log";
import { Player } from "./Player";
import { Foot, Room, usePhone, useSideways } from "./Round";
import type { F2lPart } from "./route";
import { SetupRow } from "./Setup";
import {
  chance,
  ENOUGH,
  type TrainerProps,
  useAttempts,
  useF2lHolding,
  useLearns,
  useStored,
} from "./shared";
import "./f2l.css";
import { Preparing, useTask } from "./Preparing";

/**
 * The F2L trainer's own parts on the algorithm base (DESIGN.md section 14c, 2026-12-16):
 * Order (which open pair first, in a real position after the cross), Free slots (one
 * case with other slots open, and the best way in with them) and Keyhole (where a D turn
 * through an open slot, or a pseudo pair, beats the plain insertion). The slots are a
 * filter and the hand a setting, both remembered, as are the part's own choices.
 */
const COUNTS = ["2", "3", "4"] as const;
type Count = (typeof COUNTS)[number];
const isCount = (value: string): value is Count =>
  (COUNTS as readonly string[]).includes(value);
const CLOCKS = ["0", "5", "10"] as const;
type Clock = (typeof CLOCKS)[number];
const isClock = (value: string): value is Clock =>
  (CLOCKS as readonly string[]).includes(value);
const isSlotList = (value: string): value is string =>
  value.length > 0 && value.split(" ").every(isSlot);
type Reach = "wins" | "all";
const isReach = (value: string): value is Reach =>
  value === "wins" || value === "all";

let pairsLoad: Promise<Pairs> | null = null;
const basePairs = () => {
  pairsLoad ??= loadPairs().catch((error: unknown) => {
    pairsLoad = null;
    throw error;
  });
  return pairsLoad;
};

type Free = { kind: "free"; slot: Slot; free: Slot[]; caseId: string };
type Key =
  | { kind: "keyhole"; slot: Slot; free: Slot[]; caseId: string }
  | { kind: "pseudo"; corner: Slot; edge: Slot };
type Task = Position & {
  ask: { kind: "first"; count: number } | Free | Key;
  shownAt: number;
};

const pickOf = <T,>(list: readonly T[]) =>
  list[Math.floor(chance() * list.length) % list.length] as T;

// Open-only cases have no plain insertion to compare with. Draw from the
// eligible cases directly, so a streak of open-only draws cannot abort a round.
async function plainCases(slot: Slot) {
  const set = await loadBase(pairSets[slot]);
  return set.cases.filter((entry) =>
    entry.families.some((family) =>
      family.variants.some((v) => !v.retired && v.requires.length === 0),
    ),
  );
}
// A random starting point keeps the fallback from favouring FR and case 1.
function startingAnywhere<T>(list: readonly T[]) {
  const start = Math.floor(chance() * list.length);
  return [...list.slice(start), ...list.slice(0, start)];
}
/** The four plates as they stand, the back two over the front two; keys 1 to 4. */
const PLATES: readonly Slot[] = ["BL", "BR", "FL", "FR"];
const othersOf = (slot: Slot) => SLOTS.filter((each) => each !== slot);
const someOf = (list: readonly Slot[]) => {
  const chosen = list.filter(() => chance() < 0.5);
  return chosen.length > 0 ? chosen : [pickOf(list)];
};

/** F2L's parts: Cases is its own drill (F2lDrill.tsx), the others share this screen. */
export function F2l(props: TrainerProps & { part: F2lPart }) {
  return props.part === "cases" ? (
    <F2lDrill {...props} />
  ) : (
    <F2lParts {...props} part={props.part} />
  );
}

function F2lParts({
  app,
  view,
  t,
  part,
}: TrainerProps & { part: Exclude<F2lPart, "cases"> }) {
  const w = t.f2l;
  const [slotsText, setSlots] = useStored(
    app,
    view,
    "trainers.f2l.slots",
    "FR FL BR BL",
    isSlotList,
  );
  const [hand, setHand] = useStored<Hand>(
    app,
    view,
    "trainers.f2l.hand",
    "fast",
    isHand,
  );
  const [count, setCount] = useStored<Count>(
    app,
    view,
    "trainers.f2l.open",
    "3",
    isCount,
  );
  const [clock, setClock] = useStored<Clock>(
    app,
    view,
    "trainers.f2l.clock",
    "0",
    isClock,
  );
  const [reach, setReach] = useStored<Reach>(
    app,
    view,
    "trainers.f2l.reach",
    "wins",
    isReach,
  );
  const slots = useMemo(
    () => (slotsText ? (slotsText.split(" ") as Slot[]) : null),
    [slotsText],
  );
  const { attempts, add } = useAttempts(app, view, LOG.f2lParts);
  const [pairs, setPairs] = useState<Pairs | null>(null);
  const [drawn, setTask] = useState<Task | null>(null);
  const [none, setMissing] = useState(false);
  const [picked, setPicked] = useState<Slot | "late" | null>(null);
  const [shown, setShown] = useState(false);
  const [round, setRound] = useState(0);
  const { holding, loaded: held } = useF2lHolding(app, view);
  const learns = useLearns(view);
  const plain = learns ?? false;
  const ready =
    held &&
    learns !== null &&
    hand !== null &&
    (part !== "first" || clock !== null);
  const [task, missing] = useTask(ready ? drawn : null, none);
  const faces = holdingFaces(holding) as Record<Face, Face>;
  const style = styleOf(hand ?? "fast");

  useEffect(() => {
    let stale = false;
    void basePairs().then((found) => {
      if (!stale) setPairs(found);
    });
    return () => {
      stale = true;
    };
  }, []);

  // A missed order comes back, while the choice of slots and pairs would still draw it.
  const weak = useMemo(
    () =>
      missedOrders((attempts ?? []).flatMap((a) => f2lOrderOf(a) ?? [])).filter(
        ({ open }) =>
          open.length === Number(count) &&
          open.every((slot) => slots?.includes(slot as Slot)),
      ),
    [attempts, slots, count],
  );
  const weakRef = useRef(weak);
  weakRef.current = weak;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` asks for the next position.
  useEffect(() => {
    if (!ready || !pairs || !slots || !count || !reach) return;
    let stale = false;
    setPicked(null);
    setShown(false);
    void makeTask(
      part,
      pairs,
      slots,
      Number(count),
      style,
      reach,
      weakRef.current,
    )
      .then((next) => {
        if (stale) return;
        setMissing(next === null);
        setTask(next);
      })
      .catch(() => {
        if (!stale) setMissing(true);
      });
    return () => {
      stale = true;
    };
  }, [ready, pairs, slotsText, count, part, style, reach, round]);

  const ranking = useMemo(
    () => (task && pairs ? pairs.rankPairs(task.state, style) : []),
    [task, pairs, style],
  );
  const next = useCallback(() => setRound((r) => r + 1), []);

  const answer = useCallback(
    (slot: Slot | "late") => {
      if (!task || picked || task.ask.kind !== "first") return;
      const judged =
        slot === "late"
          ? { verdict: "worse" as Verdict }
          : verdictOf(ranking, slot);
      setPicked(slot);
      setShown(true);
      add(
        f2lAttempt(
          {
            part: "first",
            asked: String(task.open.length),
            setup: task.setup,
            open: task.open,
            picked: slot === "late" ? "" : slot,
            lost: lostShown(ranking, slot),
            ms: performance.now() - task.shownAt,
            grade:
              slot === "late" || judged.verdict === "worse"
                ? "again"
                : judged.verdict === "near"
                  ? "hard"
                  : "good",
          },
          Date.now(),
        ),
      );
    },
    [task, picked, ranking, add],
  );
  const reveal = useCallback(() => {
    if (!task || shown || task.ask.kind === "first") return;
    setShown(true);
    const ask = task.ask;
    add(
      f2lAttempt(
        {
          part: ask.kind,
          asked:
            ask.kind === "pseudo" ? `${ask.corner}${ask.edge}` : ask.caseId,
          setup: task.setup,
          open: task.open,
          ms: performance.now() - task.shownAt,
          grade: "good",
        },
        Date.now(),
      ),
    );
  }, [task, shown, add]);

  // The order's clock: no pick in time is a miss, and the answer shows.
  useEffect(() => {
    if (task?.ask.kind !== "first" || picked || clock === "0" || !clock) return;
    const timer = window.setTimeout(() => answer("late"), Number(clock) * 1000);
    return () => window.clearTimeout(timer);
  }, [task, picked, clock, answer]);

  // Keys: 1–4 pick a slot in the order the buttons stand, Space or Enter shows the answer
  // or brings the next position.
  useLayoutEffect(() => {
    function key(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      const target = event.target as Element | null;
      if (target?.closest("input, textarea, [data-part='choice-layer']"))
        return;
      // A key held down is one press, not the next question and the one after it.
      if (event.repeat) {
        if (event.key === " " && !target?.closest("button, a, select"))
          event.preventDefault();
        return;
      }
      const digit = Number(digitOf(event));
      if (digit >= 1 && digit <= 4 && task?.ask.kind === "first" && !picked) {
        const slot = PLATES[digit - 1] as Slot;
        if (task.open.includes(slot)) {
          event.preventDefault();
          answer(slot);
        }
        return;
      }
      if (event.key === " " || event.key === "Enter") {
        // A plate a pointer pressed, or the options closed gave the focus to, is not asked.
        const stray = strayControl(target);
        if (target?.closest("button, a, select") && !stray) return;
        stray?.blur();
        event.preventDefault();
        if (shown) next();
        else reveal();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [task, picked, shown, answer, reveal, next]);

  const toggleSlot = (slot: Slot) => {
    if (!slots) return;
    const on = slots.includes(slot);
    if (on && slots.length === 1) return;
    const list = on ? slots.filter((s) => s !== slot) : [...slots, slot];
    setSlots(SLOT_ORDER.filter((s) => list.includes(s)).join(" "));
  };

  const phone = usePhone();
  // Low as well as narrow: what comes next stands at the screen's foot.
  const low = useSideways() || phone;
  const settings = (
    <Foot
      key="foot"
      low
      label={t.setUp}
      figures={
        phone && part === "first" ? (
          <OrderLine attempts={attempts} t={t} />
        ) : undefined
      }
    >
      <SetupRow label={w.slots}>
        <fieldset data-part="f2l-slots" aria-label={w.slots}>
          {SLOT_ORDER.map((slot) => (
            <button
              key={slot}
              type="button"
              data-look="toggle"
              data-size="compact"
              data-action="f2l-slot"
              data-slot={slot}
              aria-pressed={slots?.includes(slot) ?? false}
              aria-label={`${slot}, ${w.slotName[slot]}`}
              onClick={() => toggleSlot(slot)}
            >
              {slot}
            </button>
          ))}
        </fieldset>
      </SetupRow>
      {part === "first" && count && (
        <SetupRow label={w.open}>
          <Segmented
            part="f2l-count"
            size="compact"
            options={COUNTS}
            value={count}
            label={w.open}
            name={(each) => each}
            onChange={setCount}
            item={(each) => ({
              "data-action": "f2l-count",
              "data-count": each,
            })}
          />
        </SetupRow>
      )}
      {part === "first" && clock && (
        <SetupRow label={w.clock}>
          <Choice
            value={clock}
            data-look="menu"
            data-size="compact"
            data-action="f2l-clock"
            aria-label={w.clock}
            onChange={(value) => {
              if (isClock(value)) setClock(value);
            }}
          >
            {CLOCKS.map((each) => (
              <option key={each} value={each}>
                {each === "0" ? w.clockOff : w.clockOn(Number(each))}
              </option>
            ))}
          </Choice>
        </SetupRow>
      )}
      {part === "keyhole" && reach && (
        <SetupRow label={w.keyhole}>
          <Choice
            value={reach}
            data-look="menu"
            data-size="compact"
            data-action="f2l-reach"
            aria-label={w.keyhole}
            onChange={(value) => {
              if (value === "wins" || value === "all") setReach(value);
            }}
          >
            <option value="wins">{w.onlyWins}</option>
            <option value="all">{w.allCases}</option>
          </Choice>
        </SetupRow>
      )}
      {hand && (
        <SetupRow label={w.hand}>
          <Choice
            value={hand}
            data-look="menu"
            data-size="compact"
            data-action="f2l-hand"
            aria-label={w.hand}
            onChange={(value) => {
              if (isHand(value)) setHand(value);
            }}
          >
            {HANDS.map((each) => (
              <option key={each} value={each}>
                {w.hands[each]}
              </option>
            ))}
          </Choice>
        </SetupRow>
      )}
    </Foot>
  );

  if (missing)
    return (
      <section data-part="tr-task" data-f2l={part}>
        {settings}
        <p data-part="f2l-none">{w.none}</p>
      </section>
    );
  if (!task || !pairs)
    return (
      <section data-part="tr-task" data-phase="loading" data-f2l={part}>
        {settings}
        <Preparing>{t.loading}</Preparing>
      </section>
    );

  const marked = targetPieces(task);
  const openNames = task.open.join(", ");
  const best = ranking[0];
  const ask =
    task.ask.kind === "first"
      ? w.ask
      : task.ask.kind === "free"
        ? w.askFree
        : w.askKey;

  const slotMap = (
    <SlotMap
      task={task}
      ranking={shown && task.ask.kind === "first" ? ranking : []}
      picked={picked === "late" ? null : picked}
      names={w.slotName}
      legend={w.slots}
      onPick={task.ask.kind === "first" && !picked ? answer : undefined}
    />
  );
  // What comes next. In the order part the slots themselves are the answers.
  const action = shown ? (
    <button
      type="button"
      data-look="plate"
      data-weight="primary"
      data-action="f2l-next"
      onClick={next}
    >
      {t.next}
    </button>
  ) : task.ask.kind !== "first" ? (
    <button
      type="button"
      data-look="plate"
      data-weight="primary"
      data-action="f2l-show"
      onClick={reveal}
    >
      {w.show}
    </button>
  ) : null;

  return (
    <section
      data-part="tr-task"
      data-f2l={part}
      data-phase={shown ? "shown" : "asking"}
    >
      <Room>
        <div data-part="f2l-stage">
          <div data-part="f2l-picture">
            <Player
              key={`${task.setup}|${shown ? "after" : "before"}`}
              held={task.setup}
              moves={
                shown && best && task.ask.kind === "first"
                  ? split(waySaid(best.moves, plain))
                  : []
              }
              faces={faces}
              marked={marked}
              label={w.picture(openNames)}
              words={t.player}
              back={{ front: w.front, back: w.back, label: w.pictureBack }}
              controls={shown && task.ask.kind === "first"}
              // After the answer the cube stands after the best pair; ← plays it back.
              startAt={
                shown && best && task.ask.kind === "first"
                  ? split(waySaid(best.moves, plain)).length
                  : 0
              }
            />
          </div>
          <div data-part="f2l-side">
            <h2 data-part="f2l-ask">{ask}</h2>
            {!phone && slotMap}
            {shown && (
              <Answer
                task={task}
                pairs={pairs}
                ranking={ranking}
                picked={picked}
                t={t}
                style={style}
                plain={plain}
                letters={
                  learnWords[view.settings.language === "ru" ? "ru" : "en"]
                }
              />
            )}
            {!low && action && <p>{action}</p>}
            {!phone && part === "first" && (
              <OrderLine attempts={attempts} t={t} />
            )}
          </div>
        </div>
      </Room>
      {(phone || (low && action)) && (
        <div data-part="tr-actions" data-look="plates">
          {action ?? slotMap}
        </div>
      )}
      {settings}
    </section>
  );
}

const split = (moves: string) => moves.split(" ").filter(Boolean);

/** The pieces the question is about, kept in colour while the rest steps back. */
function targetPieces(task: Task): string[] {
  const ask = task.ask;
  const slots: Slot[] =
    ask.kind === "first"
      ? [...task.open]
      : ask.kind === "pseudo"
        ? [ask.corner, ask.edge]
        : [ask.slot];
  return slots.flatMap((slot) => [slotCorner(slot), slotEdge(slot)]);
}

/**
 * The four slots as they lie seen from above (back row first): open ones as plates to
 * pick in the order part, the done ones quiet. After an answer each open slot carries
 * its place in the base's order.
 */
function SlotMap({
  task,
  ranking,
  picked,
  names,
  legend,
  onPick,
}: {
  legend: string;
  task: Task;
  ranking: readonly Option[];
  picked: Slot | null;
  names: Record<string, string>;
  onPick?: ((slot: Slot) => void) | undefined;
}) {
  const ask = task.ask;
  const target =
    ask.kind === "free" || ask.kind === "keyhole"
      ? [ask.slot]
      : ask.kind === "pseudo"
        ? [ask.corner, ask.edge]
        : [];
  return (
    <fieldset data-part="f2l-slots-map">
      <legend>{legend}</legend>
      {PLATES.map((slot, index) => {
        const open = task.open.includes(slot);
        const rank = ranking.findIndex((o) => o.slot === slot);
        const key = index + 1;
        return (
          <button
            key={slot}
            type="button"
            data-look="plate"
            data-action="f2l-pick"
            data-slot={slot}
            data-open={open ? "" : undefined}
            data-target={target.includes(slot) ? "" : undefined}
            data-picked={picked === slot ? "" : undefined}
            data-rank={rank >= 0 ? rank + 1 : undefined}
            disabled={!onPick || !open}
            aria-keyshortcuts={onPick && open ? String(key) : undefined}
            aria-label={`${slot}, ${names[slot]}${rank >= 0 ? `, ${rank + 1}` : ""}`}
            onClick={() => onPick?.(slot)}
          >
            {onPick && open && (
              <span data-part="rec-option-key" aria-hidden="true">
                {key}
              </span>
            )}
            <span>{slot}</span>
            {rank >= 0 && <span data-part="f2l-rank">{rank + 1}</span>}
          </button>
        );
      })}
    </fieldset>
  );
}

function Answer({
  task,
  pairs,
  ranking,
  picked,
  t,
  style,
  plain,
  letters,
}: {
  task: Task;
  pairs: Pairs;
  ranking: readonly Option[];
  picked: Slot | "late" | null;
  t: TrainerProps["t"];
  style: ReturnType<typeof styleOf>;
  /** For a person who learns: no turn of the whole cube, and every letter told. */
  plain: boolean;
  letters: LearnWords;
}) {
  const w = t.f2l;
  const ask = task.ask;
  const told = (...ways: (string | undefined)[]) =>
    plain && (
      <Letters
        moves={ways.flatMap((way) => split(waySaid(way ?? "", plain)))}
        t={letters}
      />
    );
  if (ask.kind === "first") {
    const best = ranking[0];
    const judged =
      picked && picked !== "late" ? verdictOf(ranking, picked) : null;
    const digits = ESTIMATE_DIGITS;
    const mine = ranking.find((o) => o.slot === picked);
    const lost =
      mine && best
        ? gapText(mine.cost, best.cost, digits)
        : (0).toFixed(digits);
    const verdict =
      picked === "late"
        ? w.late
        : judged?.verdict === "best"
          ? w.best
          : judged?.verdict === "near"
            ? w.near
            : w.worse(lost);
    const then = best ? nextAfter(pairs, task.state, best) : null;
    return (
      <div data-part="f2l-answer">
        <p
          data-part="f2l-verdict"
          data-verdict={picked === "late" ? "worse" : judged?.verdict}
        >
          {verdict}
        </p>
        <ol data-part="f2l-order">
          {ranking.map((option) => (
            <li
              key={option.slot}
              // The way the cube over it has played; the person's own is said in words.
              data-picked={option === best ? "" : undefined}
            >
              <span data-part="f2l-order-slot">{option.slot}</span>
              <span data-part="f2l-moves">{waySaid(option.moves, plain)}</span>
              <span data-part="f2l-cost">
                {w.seconds(secondsText(option.cost, digits))}
              </span>
              <span data-part="f2l-why">
                {[
                  ...extras(
                    option,
                    w,
                    plain
                      ? split(waySaid(option.moves, plain)).length
                      : option.reasons.stm,
                  ),
                  ...(option.slot === picked && option !== best
                    ? [w.yours]
                    : []),
                ].join(", ")}
              </span>
            </li>
          ))}
        </ol>
        {told(...ranking.map((option) => option.moves), then?.follow)}
        {then && (
          <p data-part="f2l-then">
            {w.follow(best?.slot ?? "", then.next, then.setup)}
            {then.follow && (
              <>
                {": "}
                <span data-part="f2l-moves">{waySaid(then.follow, plain)}</span>
              </>
            )}
          </p>
        )}
      </div>
    );
  }
  if (ask.kind === "free") {
    const found = freeAnswer(pairs, task.state, ask.slot, ask.free, style);
    const digits = ESTIMATE_DIGITS;
    const saved =
      found.best && found.plain
        ? gapText(found.plain.cost, found.best.cost, digits)
        : (0).toFixed(digits);
    return (
      <div data-part="f2l-answer">
        <div data-part="f2l-compare">
          {[
            {
              label: w.plain,
              way: found.saved > 0 ? found.plain : null,
            },
            {
              label: found.best?.requires.length ? w.freeWay : w.plain,
              way: found.best,
            },
          ].map(
            ({ label, way }) =>
              way && (
                <div key={way.moves} data-part="f2l-side-by-side">
                  <span data-part="f2l-label">{label}</span>
                  <span data-part="f2l-moves">{waySaid(way.moves, plain)}</span>
                  <span data-part="f2l-cost">
                    {w.seconds(secondsText(way.cost, digits))}
                  </span>
                </div>
              ),
          )}
        </div>
        {told(found.best?.moves, found.saved > 0 ? found.plain?.moves : "")}
        <p data-part="f2l-saves">
          {found.movesSaved > 0 && comparable(found.saved)
            ? w.saves(found.movesSaved, "0")
            : comparable(found.saved)
              ? w.close
              : found.saved > 0
                ? w.saves(found.movesSaved, saved)
                : w.same}
        </p>
      </div>
    );
  }
  // Keyhole or pseudo: the plain way and the other, side by side.
  const pair =
    ask.kind === "keyhole"
      ? (() => {
          const win = keyholeWin(pairs, task.state, ask.slot, ask.free, style);
          return win
            ? {
                plain: { moves: win.plain.moves, seconds: win.plain.cost },
                other: { moves: win.keyhole.moves, seconds: win.keyhole.cost },
                saved: win.saved,
                label: w.keyhole,
              }
            : null;
        })()
      : (() => {
          const win = pseudoWin(pairs, task.state);
          return win
            ? {
                plain: { moves: win.plain, seconds: win.plainSeconds },
                other: { moves: win.route, seconds: win.seconds },
                saved: win.savedSeconds,
                label: w.pseudoPair,
              }
            : null;
        })();
  if (!pair) return <div data-part="f2l-answer" />;
  const digits = ESTIMATE_DIGITS;
  const saved = gapText(pair.plain.seconds, pair.other.seconds, digits);
  return (
    <div data-part="f2l-answer">
      <div data-part="f2l-compare">
        {[
          [w.plain, pair.plain],
          [pair.label, pair.other],
        ].map(([label, side]) => (
          <div key={label as string} data-part="f2l-side-by-side">
            <span data-part="f2l-label">{label as string}</span>
            <span data-part="f2l-moves">
              {waySaid((side as { moves: string }).moves, plain)}
            </span>
            <span data-part="f2l-cost">
              {w.seconds(
                secondsText((side as { seconds: number }).seconds, digits),
              )}
            </span>
          </div>
        ))}
      </div>
      {told(pair.plain.moves, pair.other.moves)}
      <p data-part="f2l-saves">
        {comparable(pair.saved)
          ? w.close
          : Number(saved) > 0
            ? w.saves(0, saved)
            : w.same}
      </p>
    </div>
  );
}

function extras(option: Option, w: TrainerProps["t"]["f2l"], turns: number) {
  const list: string[] = [w.moves(turns)];
  if (option.requires.length > 0) list.push(w.uses(option.requires));
  if (option.pseudo) list.push(w.pseudo);
  return list;
}

/** The order part's last twenty: how often the best was picked, and the time lost. */
function OrderLine({
  attempts,
  t,
}: {
  attempts: readonly import("@cubehaus/storage").TrainerAttempt[] | null;
  t: TrainerProps["t"];
}) {
  const rows = (attempts ?? [])
    .flatMap((a) => f2lOrderOf(a) ?? [])
    .sort((a, b) => a.at - b.at)
    .slice(-20);
  if (rows.length < ENOUGH) return <p data-part="tr-progress" />;
  const best = rows.filter((r) => r.grade === "good").length;
  const lost = rows.reduce((sum, r) => sum + r.lost, 0) / rows.length;
  return (
    <p data-part="tr-progress">
      <span>
        {t.recent(rows.length)}:
        {t.f2l.say({ count: rows.length, best, lost }).map((figure) => (
          <Fragment key={figure}>
            {" "}
            <b>{figure}</b>
          </Fragment>
        ))}
      </span>
    </p>
  );
}

export async function makeTask(
  part: F2lPart,
  pairs: Pairs,
  slots: readonly Slot[],
  count: number,
  style: ReturnType<typeof styleOf>,
  reach: Reach,
  weak: readonly { setup: string }[],
): Promise<Task | null> {
  const shownAt = performance.now();
  if (part === "first") {
    // One in three positions is a missed one again, while there are any.
    const again = weak.length > 0 && chance() < 0.33 ? pickOf(weak) : null;
    if (again) {
      const state = cubeState(3, again.setup);
      const open = pairs.rankPairs(state, style).map((o) => o.slot);
      if (open.length > 1)
        return {
          setup: again.setup,
          state,
          open,
          ask: { kind: "first", count: open.length },
          shownAt,
        };
    }
    const position = openPosition(count, chance, slots);
    return { ...position, ask: { kind: "first", count }, shownAt };
  }
  const attempts = part === "keyhole" ? 8 : 27;
  for (let tries = 0; tries < attempts; tries++) {
    if (part === "keyhole" && chance() < 0.3) {
      // A pseudo pair needs two open slots with the pieces where an offset joins them.
      const position = openPosition(
        2 + Math.floor(chance() * 2),
        chance,
        slots,
      );
      const win = pseudoWin(pairs, position.state);
      if (win && (reach === "all" || win.savedSeconds > 0))
        return {
          ...position,
          ask: { kind: "pseudo", corner: win.corner, edge: win.edge },
          shownAt,
        };
      continue;
    }
    const slot = pickOf(slots);
    const cases = await plainCases(slot);
    if (!cases.length) continue;
    const entry = pickOf(cases);
    const insertion = ranked(pairSets[slot], entry, "fast")[0]?.moves;
    if (!insertion) continue;
    const free = someOf(othersOf(slot));
    const position = casePosition(slot, insertion, free, chance);
    if (part === "free") {
      const found = freeAnswer(pairs, position.state, slot, free, style);
      if (found.saved > 0 || tries === attempts - 1)
        return {
          ...position,
          ask: { kind: "free", slot, free, caseId: entry.id },
          shownAt,
        };
      continue;
    }
    const task = keyholeTask(slot, free, position, entry.id);
    if (task) return task;
  }
  // Random positions give variety, but missing a winning example in the
  // sample says nothing about the selected slots. Try each plain case with
  // every other slot open before reporting that no position exists.
  if (part === "keyhole") {
    for (const slot of startingAnywhere(slots)) {
      const free = othersOf(slot);
      for (const entry of startingAnywhere(await plainCases(slot))) {
        const insertion = ranked(pairSets[slot], entry, "fast")[0]?.moves;
        if (!insertion) continue;
        const position = casePosition(slot, insertion, free, chance);
        const task = keyholeTask(slot, free, position, entry.id);
        if (task) return task;
      }
    }
  }
  return null;

  function keyholeTask(
    slot: Slot,
    free: Slot[],
    position: Position,
    caseId: string,
  ): Task | null {
    const win = keyholeWin(pairs, position.state, slot, free, style);
    if (!win || (reach === "wins" && win.saved <= 0)) return null;
    return {
      ...position,
      ask: { kind: "keyhole", slot, free, caseId },
      shownAt,
    };
  }
}
