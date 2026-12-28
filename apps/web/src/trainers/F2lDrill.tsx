import {
  type Entry,
  type LayerSet,
  loadBase,
  loadLayer,
  pairSets,
  ranked,
  type Style,
} from "@cubehaus/algs/base";
import type { SetupAsk } from "@cubehaus/algs/random-setup";
import { formatTime } from "@cubehaus/core";
import type { Face } from "@cubehaus/cube";
import { cubeState } from "@cubehaus/cube";
import { holdingFaces } from "@cubehaus/cube/holding";
import { type Slot, slotCorner, slotEdge } from "@cubehaus/cube/pieces";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { readAlgChoices } from "../db/alg-choices";
import { pairPreview, pairRow, pairRows } from "../f2l-cards";
import { strayControl } from "../input/focus-intent";
import { digitOf } from "../keys/latin";
import { holdWords, Letters } from "../learn/Acts";
import { addUp } from "../learn/case-moves";
import { knowledge } from "../learn/know";
import { readSets, setHolds } from "../learn/read";
import { learnWords } from "../learn/words";
import { NoScramble } from "../scramble/NoScramble";
import { drawnUntil, setups } from "../scramble/setups";
import { SlotDiagram } from "../scramble/TrainingDiagrams";
import { Chevron } from "../screens/Chevron";
import { Choice } from "../screens/Choice";
import { Moves } from "../screens/Timer";
import { textFor } from "../text";
import { FAMILIES } from "../train-state";
import { CasePicker, type PickGroup, readPick, writePick } from "./CasePicker";
import { CubeRow, cubeSays, nowOf, slipOf } from "./CubeGuide";
import type { CubeRound } from "./cube-task";
import {
  alignSetup,
  decodeDrill,
  delayCase,
  drawDelayed,
  type Later,
  preferVariant,
} from "./drill-resume";
import { isExercise } from "./exercise";
import {
  casePosition,
  HANDS,
  type Hand,
  inverse,
  isHand,
  type Position,
  SLOT_ORDER,
  secondsText,
  styleOf,
  waySaid,
} from "./f2l-base";
import { goalOf } from "./goals";
import { f2lAttempt, LOG } from "./log";
import { Player } from "./Player";
import { pairGroups } from "./pair-picker";
import { pairPicture } from "./pair-picture";
import { Foot, giveKeysBack, Room, usePhone, useSideways } from "./Round";
import {
  chance,
  Figure,
  type TrainerProps,
  useAttempts,
  useF2lHolding,
  useLearns,
  useStored,
} from "./shared";
import { visitCubeCase } from "./trainers-return";
import { useCube } from "./useCube";
import "./f2l.css";
import { Preparing, useTask } from "./Preparing";

/**
 * F2L › Cases on the algorithm base (DESIGN.md section 14c, 2026-12-16): one case at a
 * time from every group chosen in the case picker, slots mixed (FR, FL, BR, BL), last
 * slot's inserts (LS) and the last slot sets that also orient the top (WV, VLS) or its
 * edges (VHLS, ZBLS). The case stands on the cube, seen from the front and the back, with
 * its scramble to set it up on the person's own cube; Space shows the base's best ways
 * for the hand chosen, then 1 (again) or 2 (got it) grades it and brings the next. A case
 * graded again returns after two other questions where possible.
 */
const PICK_KEY = "trainers.pick.f2l-cases";
// New drills start with the 41 basic cases. Existing g:FR etc. still mean
// every saved position of that slot, including open positions.
const SLOT_GROUPS = pairRows.flatMap((row) => row.map((c) => c.id)).join(" ");
const LAYERS: readonly LayerSet[] = ["wv", "vhls", "vls", "zbls"];
const GROUP_NAMES: Record<string, string> = {
  ls: "LS",
  wv: "WV",
  vhls: "VHLS",
  vls: "VLS",
  zbls: "ZBLS",
};

export type Item = {
  id: string;
  group: string;
  label: string;
  /** The slot the pair goes into: the group's own, FR for the last slot sets. */
  slot: Slot;
  /**
   * Its ways for a hand, best first. A pair that stands in another slot (the base's
   * open positions) has ways only through the slots its variants need free: with no
   * way while every other slot is closed, those slots count as open.
   */
  ways: (style: Style) => {
    moves: string;
    cost: number;
    variant: { moves: string; requires: readonly Slot[] };
  }[];
};
type Task = Position & { item: Item; shownAt: number; turn: string };

let itemsLoad: Promise<{
  groups: PickGroup[];
  items: Map<string, Item>;
}> | null = null;
/** Every case of every group, read once: the four slots, LS and the layer sets. */
export function loadItems() {
  itemsLoad ??= (async () => {
    const groups: PickGroup[] = [];
    const items = new Map<string, Item>();
    const add = (group: string, name: string, list: Item[]) => {
      groups.push({
        id: group,
        name,
        cases: list.map((i) => ({ id: i.id, label: i.label })),
      });
      for (const item of list) items.set(item.id, item);
    };
    for (const slot of SLOT_ORDER) {
      const set = pairSets[slot];
      const base = await loadBase(set);
      add(
        slot,
        slot,
        base.cases.map((entry: Entry) => ({
          id: entry.id,
          group: slot,
          label: pairRow(entry.id)?.[0]?.label ?? entry.label,
          slot,
          ways: (style) => {
            const closed = ranked(set, entry, style);
            return closed.length > 0
              ? closed
              : ranked(
                  set,
                  entry,
                  style,
                  SLOT_ORDER.filter((s) => s !== slot),
                );
          },
        })),
      );
    }
    const ls: Item[] = [];
    for (const set of ["ls-right", "ls-front"] as const) {
      const base = await loadBase(set);
      for (const entry of base.cases)
        ls.push({
          id: entry.id,
          group: "ls",
          label: entry.label,
          slot: "FR",
          ways: (style) => ranked(set, entry, style),
        });
    }
    add("ls", GROUP_NAMES.ls as string, ls);
    for (const set of LAYERS) {
      const layer = await loadLayer(set);
      add(
        set,
        GROUP_NAMES[set] as string,
        layer.cases.map((entry: Entry) => ({
          id: entry.id,
          group: set,
          label: entry.label,
          slot: "FR",
          ways: (style) => layer.ranked(entry, style),
        })),
      );
    }
    return { groups, items };
  })().catch((error: unknown) => {
    itemsLoad = null;
    throw error;
  });
  return itemsLoad;
}

const pairGoal = goalOf("f2l");
const U_AFTER = ["", "U", "U2", "U'"] as const;
const pickOf = <T,>(list: readonly T[]) =>
  list[Math.floor(chance() * list.length) % list.length] as T;

/** Two turns of one side in a row are written as the one they are. */
const oneTurnEach = (...moves: string[]) =>
  addUp(moves.join(" ").split(" ").filter(Boolean)).join(" ");

/**
 * The case as its best way starts, turned on U: a slot's as the pair trainer builds it.
 * These moves only say which case it is; the person gets a random scramble that leaves it.
 */
export function setUp(
  item: Item,
  style: Style,
  turn: string,
  plain = false,
): Position | null {
  const best = item.ways(style)[0] ?? item.ways("fast")[0];
  if (!best) return null;
  const moves = waySaid(best.moves, plain);
  // Turned on U after it, so a case met again is met from another side.

  if (SLOT_ORDER.includes(item.group as Slot)) {
    // The slots the way goes through stand open, as the case has them.
    const at = casePosition(item.slot, moves, [], chance);
    const open = [...new Set([item.slot, ...best.variant.requires])];
    const setup = oneTurnEach(at.setup, turn);
    return { ...at, setup, state: cubeState(3, setup), open };
  }
  const setup = oneTurnEach(inverse(moves), turn);
  return { setup, state: cubeState(3, setup), open: [item.slot] };
}

/** A case drawn, and what its scramble is asked for with. */
/** The case that comes next, drawn while this one is on the screen, and by what. */
type Ahead = { drawn: Drawn; by: readonly unknown[] };
type Drawn = { item: Item; turn: string; position: Position; ask: SetupAsk };
/** A case, turned on U at random or as it `was`; one without a way is drawn again. */
function drawOf(
  id: () => string,
  items: ReadonlyMap<string, Item>,
  style: Style,
  plain: boolean,
  was?: string,
): Drawn | null {
  for (let tries = 0; tries < 10; tries++) {
    const item = items.get(id()) as Item;
    const turn = was ?? pickOf(U_AFTER);
    const position = setUp(item, style, turn, plain);
    if (!position) continue;
    const set = SLOT_ORDER.includes(item.group as Slot)
      ? "f2l"
      : item.group === "ls"
        ? "ls-right"
        : item.group;
    const algs = item.ways(style).map((way) => way.moves);
    return { item, turn, position, ask: { set, moves: position.setup, algs } };
  }
  return null;
}

export function F2lDrill({ app, view, t }: TrainerProps) {
  const w = t.f2l;
  const [hand, setHand] = useStored<Hand>(
    app,
    view,
    "trainers.f2l.hand",
    "fast",
    isHand,
  );
  const [pickText, setPickText] = useStored(
    app,
    view,
    PICK_KEY,
    SLOT_GROUPS,
    (value): value is string => value.length > 0,
  );
  const { attempts, add } = useAttempts(app, view, LOG.f2lParts);
  const [loaded, setLoaded] = useState<Awaited<
    ReturnType<typeof loadItems>
  > | null>(null);
  const [drawn, setTask] = useState<Task | null>(null);
  /** The cases did not load, or no scramble could be made: what asks for it anew. */
  const [notMade, setAgain] = useState<{ ask(): void; cases?: true } | null>(
    null,
  );
  const [shown, setShown] = useState(false);
  /** The case answered last. */
  const graded = useRef<Task | null>(null);
  // The task whose other solutions are open: the next one starts with them closed.
  const [others, setOthers] = useState<Task | null>(null);
  const [round, setRound] = useState(0);
  const [temporary] = useState(isExercise);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const stored = app.storedSettings();
  useEffect(() => {
    let stale = false;
    if (stored)
      void readAlgChoices(stored).then(
        (found) => {
          if (!stale) setChoices(found);
        },
        () => {},
      );
    return () => {
      stale = true;
    };
  }, [stored]);
  const pending = useRef<Later[]>([]);
  const scope = JSON.stringify([hand, pickText]);
  const checkpoint = "cubehaus.practice.f2l.v1";
  const loadedScope = useRef("");

  const style = styleOf(hand ?? "fast");
  const { holding, loaded: held } = useF2lHolding(app, view);
  const plain = useLearns(view);
  const [task, again] = useTask(held ? drawn : null, notMade);
  const faces = useMemo(
    () => holdingFaces(holding) as Record<Face, Face>,
    [holding],
  );

  useEffect(() => {
    let stale = false;
    const load = () => {
      setAgain(null);
      void loadItems().then(
        (found) => {
          if (!stale) setLoaded(found);
        },
        () => {
          if (!stale) setAgain({ ask: load, cases: true });
        },
      );
    };
    load();
    return () => {
      stale = true;
    };
  }, []);

  // Each case's picture as Algorithms draws a pair: the slot's own, a last slot set's
  // with its top's colour; made when its group is opened.
  const groups = useMemo(() => {
    const pictures = new Map<string, React.ReactNode>();
    return (loaded?.groups ?? []).map((group) => ({
      ...group,
      cases: group.cases.map((c) => ({
        ...c,
        picture: () => {
          if (pictures.has(c.id)) return pictures.get(c.id);
          const item = loaded?.items.get(c.id);
          const way = item?.ways("fast")[0];
          if (!item || !way) return null;
          const slotGroup = SLOT_ORDER.includes(item.group as Slot);
          const diagram = (
            <SlotDiagram
              stickers={
                pairPreview(c.id) ??
                pairPicture(inverse(way.moves), item.slot, !slotGroup)
              }
              faces={faces}
              mirrored={item.slot === "FL" || item.slot === "BL"}
            />
          );
          pictures.set(c.id, diagram);
          return diagram;
        },
      })),
    }));
  }, [loaded, faces]);
  // Keep the original groups for saved choices. Only the picker groups cards by case.
  const displayGroups = useMemo(
    () => pairGroups(groups, w.openPositions, view.settings.language === "ru"),
    [groups, w.openPositions, view.settings.language],
  );
  const chosen = useMemo(
    () => readPick(pickText ?? SLOT_GROUPS, groups),
    [pickText, groups],
  );
  // This part's own attempts, by the case's id.
  const own = useMemo(
    () =>
      (attempts ?? [])
        .filter((a) => a.caseId.startsWith("cases:"))
        .map((a) => ({ ...a, caseId: a.caseId.slice("cases:".length) })),
    [attempts],
  );
  // How well each is known, over every place it is tried in (learn/read.ts).
  const [know, setKnow] = useState(() => knowledge([]));
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again after each attempt of its own.
  useEffect(() => {
    let stale = false;
    void readSets(app, view, FAMILIES.f2l.members).then((sets) => {
      const all = [...sets.values()];
      const mine = knowledge(own);
      if (!stale)
        setKnow({
          ...mine,
          of: (id) =>
            (all.find(({ set }) => setHolds(set, id))?.know ?? mine).of(id),
        });
    });
    return () => {
      stale = true;
    };
  }, [own]);
  const knowRef = useRef(know);
  knowRef.current = know;
  const lastId = useRef<string | null>(null);
  const ahead = useRef<Ahead | null>(null);
  /** The same with its scramble, once a smart cube is to be led to it. */
  const [coming, setComing] = useState<{
    ahead: Ahead;
    after: Task;
    setup: string;
  } | null>(null);
  const comingNow = useRef(coming);
  comingNow.current = coming;
  const chosenRef = useRef(chosen);
  chosenRef.current = chosen;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` asks for the next case; a new choice of cases does too.
  useEffect(() => {
    if (!loaded || !hand || !pickText || plain === null) return;
    const ids = [...chosenRef.current].filter((id) => loaded.items.has(id));
    if (ids.length === 0) return;
    const day = new Date().setHours(0, 0, 0, 0);
    let restored = null;
    if (loadedScope.current !== scope) {
      loadedScope.current = scope;
      pending.current = [];
      if (!temporary)
        try {
          const data = decodeDrill(
            sessionStorage.getItem(checkpoint) ?? "",
            scope,
            day,
            new Set(ids),
          );
          restored = data?.current;
          pending.current = data?.pending ?? [];
        } catch {}
    }
    const delayed = restored
      ? { next: restored.caseId, allowed: ids, pending: pending.current }
      : drawDelayed(pending.current, ids);
    pending.current = delayed.pending;
    /** The case put off that is due, else one of the others, the missed ones oftener. */
    const pick = (
      { next, allowed }: Pick<typeof delayed, "next" | "allowed">,
      last: string | null,
    ) => {
      const fresh =
        allowed.length > 1 ? allowed.filter((id) => id !== last) : allowed;
      const missed = fresh.filter(
        (id) => knowRef.current.memory(id)?.lastWrong === true,
      );
      return {
        fresh,
        id: () =>
          next ??
          (missed.length > 0 && chance() < 0.33
            ? pickOf(missed)
            : pickOf(fresh)),
      };
    };
    const { fresh, id } = pick(delayed, lastId.current);
    const by = [loaded, style, plain, scope];
    const early = ahead.current;
    ahead.current = null;
    const holds =
      early !== null &&
      !restored &&
      early.by.every((each, i) => each === by[i]) &&
      (delayed.next
        ? delayed.next === early.drawn.item.id
        : fresh.includes(early.drawn.item.id));
    const drawn = holds
      ? early.drawn
      : drawOf(
          id,
          loaded.items,
          style,
          plain,
          restored ? (U_AFTER[restored.auf] ?? "") : undefined,
        );
    if (!drawn) return;
    const { item, turn, position, ask } = drawn;
    lastId.current = item.id;
    if (!temporary)
      try {
        sessionStorage.setItem(
          checkpoint,
          JSON.stringify({
            scope,
            day,
            queue: [],
            reviewed: [],
            repeat: [],
            pending: pending.current,
            current: {
              caseId: item.id,
              auf: (U_AFTER as readonly string[]).indexOf(turn),
              colour: 0,
              scramble: null,
            },
          }),
        );
      } catch {}
    let stale = false;
    const show = (setup: string) => {
      if (stale) return;
      setTask({
        ...position,
        setup,
        state: cubeState(3, setup),
        item,
        turn,
        shownAt: performance.now(),
      });
      setShown(false);
      const next = drawOf(
        pick(drawDelayed(pending.current, ids), item.id).id,
        loaded.items,
        style,
        plain,
      );
      if (!next) return;
      ahead.current = { drawn: next, by };
      setups().prepare(next.ask);
    };
    const bring = () => {
      setAgain(null);
      // On the cube already, or shown beside the answer: the same one stays.
      const made =
        holds && comingNow.current?.ahead === early
          ? comingNow.current.setup
          : setups().take(ask);
      if (made !== null) {
        show(made);
        return;
      }
      // An answered case leaves the screen: its buttons have nothing left to do.
      setTask((was) => (was && was === graded.current ? null : was));
      void drawnUntil(ask, () => stale).then(
        (scramble) => {
          if (scramble !== null) show(scramble);
        },
        () => {
          if (stale) return;
          setTask(null);
          setAgain({ ask: bring });
        },
      );
    };
    bring();
    return () => {
      stale = true;
    };
  }, [loaded, hand, style, round, pickText, scope, temporary, plain]);

  const ways = useMemo(() => {
    if (!task) return [];
    const item = task.item;
    const card = pairRow(item.id)?.find((c) => c.id === item.id);
    const preferred = card ? choices[`${card.set}/${card.id}`] : undefined;
    const ranked = item.ways(style);
    const available = ranked.length ? ranked : item.ways("fast");
    return preferVariant(available, preferred)
      .slice(0, 3)
      .map((way) => ({
        ...way,
        moves: alignSetup(waySaid(way.moves, plain === true), task.turn),
      }));
  }, [task, style, choices, plain]);
  const revealedAt = useRef<number | null>(null);
  const reveal = useCallback(() => {
    if (task && !shown) {
      revealedAt.current = performance.now();
      setShown(true);
    }
  }, [task, shown]);
  const grade = useCallback(
    (result: "again" | "good") => {
      if (!task || !shown || graded.current === task) return;
      graded.current = task;
      if (result === "again")
        pending.current = delayCase(pending.current, task.item.id);
      add(
        f2lAttempt(
          {
            part: "cases",
            asked: task.item.id,
            setup: task.setup,
            open: task.open,
            ms: (revealedAt.current ?? performance.now()) - task.shownAt,
            grade: result,
          },
          Date.now(),
        ),
      );
      setRound((r) => r + 1);
    },
    [task, shown, add],
  );

  // A smart cube: the case is set up on it, and the pair solved shows the ways, with how
  // long the look and the turning took.
  const [made, setMade] = useState<{ task: Task; round: CubeRound } | null>(
    null,
  );
  // After a pair the next one's scramble is followed at once, beside the ways; made, it
  // counts this one as got.
  const upcoming =
    shown && task && made?.task === task && coming?.after === task
      ? coming
      : null;
  const cube = useCube({
    scramble: (upcoming ?? task)?.setup ?? null,
    holding,
    goal: pairGoal,
    heard: {
      ready() {
        if (upcoming) grade("good");
      },
      done(round) {
        if (!task) return;
        setMade({ task, round });
        reveal();
      },
    },
  });
  const led = cube.link !== "none" && made?.task === task;
  useEffect(() => {
    const next = ahead.current;
    if (!led || !shown || !task || !next) return;
    // The cube was gone for a while: the one it was half way through stays.
    if (comingNow.current?.ahead === next) return;
    let stale = false;
    void drawnUntil(next.drawn.ask, () => stale).then(
      (setup) => {
        if (stale || setup === null || ahead.current !== next) return;
        setComing({ ahead: next, after: task, setup });
      },
      // None could be made: the next case asks again and says so.
      () => undefined,
    );
    return () => {
      stale = true;
    };
  }, [led, shown, task]);
  const asked = cubeSays(cube, t);
  const slip =
    made && made.task === task
      ? slipOf(
          made.round.moves,
          ways.map((way) => way.moves),
          t,
        )
      : null;

  // Keys: Space or Enter shows the ways; then 1 is again and 2 got it (Space too).
  useLayoutEffect(() => {
    function key(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.repeat
      )
        return;
      const target = event.target as Element | null;
      if (
        target?.closest("input, textarea, dialog, [data-part='choice-layer']")
      )
        return;
      const digit = digitOf(event);
      if (shown && (digit === "1" || digit === "2")) {
        event.preventDefault();
        grade(digit === "1" ? "again" : "good");
        return;
      }
      if (event.key === " " || event.key === "Enter") {
        // A plate a pointer pressed, or the options closed gave the focus to, is not asked.
        const stray = strayControl(target);
        if (target?.closest("button, a, select, summary") && !stray) return;
        stray?.blur();
        event.preventDefault();
        if (shown) grade("good");
        else reveal();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [shown, grade, reveal]);

  const phone = usePhone();
  // Low as well as narrow: what comes next stands at the screen's foot.
  const low = useSideways() || phone;
  // One foot, before the first case as after it: without the key it was built anew as the
  // case came, and the case list opened meanwhile closed under the person's hand.
  const settings = (
    <Foot
      key="foot"
      low
      label={t.setUp}
      lead={[
        loaded
          ? {
              label: t.picker.cases,
              control: (
                <CasePicker
                  groups={displayGroups}
                  chosen={chosen}
                  know={know}
                  words={t.picker}
                  back={t.tabs.f2l}
                  title={t.tabs.f2l}
                  onChange={(next) => setPickText(writePick(next, groups))}
                />
              ),
            }
          : null,
        hand
          ? {
              label: w.hand,
              control: (
                <Choice
                  value={hand}
                  data-look="menu"
                  data-action="f2l-hand"
                  aria-label={w.hand}
                  onChange={(value) => {
                    if (isHand(value)) setHand(value);
                    giveKeysBack();
                  }}
                >
                  {HANDS.map((each) => (
                    <option key={each} value={each}>
                      {w.hands[each]}
                    </option>
                  ))}
                </Choice>
              ),
            }
          : null,
      ]}
    >
      <CubeRow cube={cube} t={t} />
    </Foot>
  );

  const words = textFor(view.settings.language);
  if (!task)
    return (
      <section data-part="tr-task" data-phase="loading" data-f2l="cases">
        {settings}
        {again ? (
          <p data-part="tr-note" role="status">
            <NoScramble words={words} again={again.ask} cases={again.cases} />
          </p>
        ) : (
          <Preparing>{words.train.preparing}</Preparing>
        )}
      </section>
    );
  const slot = task.item.slot;
  const card = pairRow(task.item.id)?.find((c) => c.id === task.item.id);
  const group = GROUP_NAMES[task.item.group] ?? task.item.group;
  const show = (
    <button
      type="button"
      data-look="plate"
      data-weight="primary"
      data-action="f2l-show"
      aria-keyshortcuts="Space Enter"
      onClick={reveal}
    >
      {w.show}
    </button>
  );
  const grades = (
    <>
      {" "}
      <button
        type="button"
        data-look="plate"
        data-action="f2l-again"
        aria-keyshortcuts="1"
        onClick={() => grade("again")}
      >
        {w.again}
      </button>
      <button
        type="button"
        data-look="plate"
        data-weight="primary"
        data-action="f2l-good"
        aria-keyshortcuts="2"
        onClick={() => grade("good")}
      >
        {w.good}
      </button>
    </>
  );
  return (
    <section
      data-part="tr-task"
      data-f2l="cases"
      data-phase={shown ? "shown" : "asking"}
    >
      <Room>
        <div data-part="f2l-stage">
          <div data-part="f2l-picture">
            <Player
              key={task.setup}
              held={task.setup}
              moves={[]}
              faces={faces}
              marked={[slotCorner(slot), slotEdge(slot)]}
              label={w.picture(slot)}
              words={t.player}
              back={{ front: w.front, back: w.back, label: w.pictureBack }}
              controls={false}
            />
          </div>
          <div data-part="f2l-side">
            <h2 data-part="f2l-ask">
              {shown && card ? (
                <a
                  href={`#/train/${card.set}/learn`}
                  data-action="train-answer-case"
                  data-look="word"
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey)
                      visitCubeCase(location.hash, card.set, card.id);
                  }}
                >
                  {task.item.label}
                  <Chevron />
                </a>
              ) : shown ? (
                task.item.label
              ) : (
                w.askCase
              )}
            </h2>
            {/* The pictures are right for one hold only, so it is said, as in a lesson. */}
            {!shown && (
              <p data-part="f2l-hold">
                {holdWords(
                  holding,
                  learnWords[view.settings.language === "ru" ? "ru" : "en"],
                )}
              </p>
            )}
            <p data-part="f2l-scramble" lang="en">
              <Moves
                line={(upcoming ?? task).setup}
                event="333"
                upto={null}
                now={nowOf(cube.view)}
              />
            </p>
            {asked && (!shown || upcoming) && (
              <p data-part="tr-cube-says" role="status">
                {asked}
              </p>
            )}
            {plain && (
              <Letters
                moves={[
                  (upcoming ?? task).setup,
                  shown ? (ways[0]?.moves ?? "") : "",
                ]
                  .join(" ")
                  .split(" ")
                  .filter(Boolean)}
                t={learnWords[view.settings.language === "ru" ? "ru" : "en"]}
              />
            )}
            {shown ? (
              <div data-part="f2l-answer">
                {made?.task === task && (
                  <p data-part="tr-made">
                    {made.round.lookMs !== null && (
                      <Figure
                        name={words.train.recognition}
                        value={formatTime(made.round.lookMs)}
                      />
                    )}
                    <Figure
                      name={t.smart.turning}
                      value={formatTime(made.round.ms)}
                    />
                  </p>
                )}
                {slip && <p data-part="tr-slip">{slip}</p>}
                {group !== task.item.label && (
                  <p data-part="f2l-case">{group}</p>
                )}
                <ol data-part="f2l-order">
                  {ways.slice(0, 1).map((way) => (
                    <li key={way.moves}>
                      <span data-part="f2l-moves">{way.moves}</span>
                      <span data-part="f2l-cost">
                        {w.seconds(secondsText(way.cost))}
                      </span>
                    </li>
                  ))}
                </ol>
                {!low && <p data-part="f2l-grades">{grades}</p>}
                {ways.length > 1 && (
                  <div data-part="f2l-alternates">
                    <button
                      type="button"
                      data-look="plate"
                      data-size="compact"
                      data-action="f2l-others"
                      aria-expanded={others === task}
                      onClick={() => setOthers(others === task ? null : task)}
                    >
                      {w.otherWays}
                    </button>
                    {others === task && (
                      <ol data-part="f2l-order" start={2}>
                        {ways.slice(1).map((way) => (
                          <li key={way.moves}>
                            <span data-part="f2l-moves">{way.moves}</span>
                            <span data-part="f2l-cost">
                              {w.seconds(secondsText(way.cost))}
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}
              </div>
            ) : (
              !low && <p>{show}</p>
            )}
          </div>
        </div>
      </Room>
      {low && (
        <div data-part="tr-actions" data-look="plates">
          {shown ? grades : show}
        </div>
      )}
      {settings}
    </section>
  );
}
