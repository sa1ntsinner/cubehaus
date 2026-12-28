import type { SetupAsk } from "@cubehaus/algs/random-setup";
import {
  angleFromScramble,
  angleKind,
  bigSize,
  caseMedian,
  type Grade,
  gradeOf,
  lookOf,
  masteryOf,
  median,
  poolToday,
  recolour,
  review,
  type TrainerCaseData,
  turnScramble,
} from "@cubehaus/algs/trainer";
import { formatTime, newId } from "@cubehaus/core";
import type { TrainerAttempt, TrainerCase } from "@cubehaus/storage";
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { caseSetup } from "../alg-setup";
import type { createAppState } from "../app-state";
import { aimAngle, drillMemory, nextDrillCase, turnTo } from "../drill-angles";
import {
  type DrillWalk,
  type SessionEntry,
  sessionSummary,
  walkBack,
  walkForward,
  walkPush,
} from "../drill-session";
import { HINT_GAP } from "../gesture-hints";
import { strayControl } from "../input/focus-intent";
import { useAttemptScreen } from "../input/held-screen";
import { learnGesture, nudge, takeHint } from "../input/hint-store";
import { watchSleep } from "../input/slept";
import { isTouchScreen } from "../input/touch-screen";
import { DEFAULT_SWIPE, useSwipe } from "../input/use-swipe";
import type { Action } from "../keys/engine";
import { Help } from "../keys/Help";
import { useListKeys } from "../keys/KeyLines";
import { Letters } from "../learn/Acts";
import { caseView, plainMoves } from "../learn/algs";
import { keepsTurn, thenTurn } from "../learn/case-moves";
import { slowIn } from "../learn/slow";
import { learnWords } from "../learn/words";
import { NoScramble } from "../scramble/NoScramble";
import { drawnUntil, setups } from "../scramble/setups";
import { readSession, writeSession } from "../session-keep";
import type { Settings } from "../settings";
import type { Text } from "../text";
import {
  type AlgChoices,
  type Drill,
  type DrillEvent,
  drillStep,
  myAlg,
  sameClock,
  showCase,
  type TrainSet,
  takeFirstCase,
  unmeasured,
} from "../train-state";
import { laidAt } from "../trainers/as-scrambled";
import {
  CubeRow,
  cubeFirst,
  cubeSays,
  nowOf,
  slipOf,
} from "../trainers/CubeGuide";
import type { CubeRound } from "../trainers/cube-task";
import {
  decodeDrill,
  delayCase,
  drawDelayed,
  type Later,
  leadFor,
  type Position,
} from "../trainers/drill-resume";
import { isExercise } from "../trainers/exercise";
import { goalOf } from "../trainers/goals";
import { LookCells } from "../trainers/LookBoard";
import { lookFigures } from "../trainers/look-memory";
import { lookWords } from "../trainers/look-words";
import { Preparing, useAfterLine } from "../trainers/Preparing";
import {
  Foot,
  Room,
  StartPlate,
  usePhone,
  useSideways,
} from "../trainers/Round";
import { Setup, SetupRow } from "../trainers/Setup";
import { takeCubeCase } from "../trainers/trainers-return";
import { useCube } from "../trainers/useCube";
import { trainerWords } from "../trainers/words";
import { Alg, kindOf, startIn } from "./AlgChoice";
import {
  Held,
  isF2l,
  isLastSlot,
  Picture,
  stickersAt,
  stickersOf,
} from "./case-picture";
import { DrillDigits } from "./DrillDigits";
import { DrillResults } from "./DrillResults";
import { resultsWords } from "./drill-results-words";
import { Segmented } from "./Segmented";
import { Switch } from "./Switch";
import "../design/safe-area.css";
import "../design/sheet.css";
import "../design/train.css";
import "../input/train-behavior.css";
import { Chevron } from "./Chevron";

type App = ReturnType<typeof createAppState>;
const isBig = (set: TrainSet) => bigSize(set) !== null;
/** The top may stand at any angle before the case; VLS and SB name where the pair is. */
const turnsFreely = (set: TrainSet) => set !== "vls" && set !== "sb";
/** A finger that moves 12 px this early is a drag; later it may waver as far as `DRAG_PX`. */
const DRAG_WITHIN_MS = 250;
const DRAG_PX = 28;

/**
 * The trainer's keys, as the timer's Keys sheet lists its own. They are fixed (Space, M),
 * so they are listed as they are rather than taken from the keymap.
 */
export function TrainKeys({
  words,
  ru,
  onClose,
  back,
}: {
  words: Text;
  ru: boolean;
  onClose(): void;
  /** Where the way back leads: Practice unless named. */
  back?: string;
}) {
  useListKeys(onClose);
  const bindings = words.train.keys.map(([keys, title], i) => ({
    action: {
      id: `train.${i}`,
      title: { en: title, ru: title },
      keys: keys.split(" "),
      when: [],
      run() {},
    } satisfies Action,
    keys: keys.split(" "),
  }));
  return (
    <Help
      bindings={bindings}
      language={ru ? "ru" : "en"}
      title={words.keysTitle}
      closeLabel={back ?? words.train.trainers}
      onClose={onClose}
    />
  );
}

type Shown = {
  caseId: string;
  data?: TrainerCaseData;
  /** U turns before the picture or the scramble, and the colour turn (y). */
  auf: number;
  colour: number;
  scramble: string | null;
};
/** A case as it is met next, and what its scramble is asked for with. */
type Stood = { picture: Shown; ask: SetupAsk | null };
/** Which case comes, and what is left of those asked for again and put off. */
type Choice = { id: string | null; repeat: string[]; later: Later[] };
/** The next case, chosen while the last one's answer stands, for its scramble's sake. */
type Ahead = Stood & {
  choice: Choice;
  /** What it was chosen after: anything else since, and it is chosen anew. */
  after: Shown;
  missed: boolean;
  repeat: string[];
  later: Later[];
  by: readonly unknown[];
};
/** Its scramble, while the result still stands. */
type Coming = { ahead: Ahead; scramble: string };
type Saved = {
  attempt: TrainerAttempt;
  before: TrainerAttempt[];
  /** The card before this attempt, so marking it missed reviews it again; none for a
   * case drilled with the whole set but not added. */
  card: string | null;
};

// Test hooks only: `?test-turn=0` shows every case unturned and in its own colours.
const pinnedTurn =
  import.meta.env.VITE_TEST_HOOKS === "1"
    ? new URLSearchParams(location.search).get("test-turn")
    : null;

/** The drill's chance: fixed in test builds with `?test-turn`, so a draw is known. */
const drillChance = (): number => {
  if (pinnedTurn !== null) return 0;
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return (value[0] as number) / 2 ** 32;
};

const random4 = () => {
  if (pinnedTurn !== null) return Number(pinnedTurn) % 4;
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return (value[0] as number) % 4;
};

export function Practice({
  app,
  set,
  cases,
  loadCase,
  rows,
  attempts,
  hold,
  heldAs,
  learns = false,
  words,
  ru,
  onOpenCase,
  precision,
  labels,
  running,
  byPicture,
  choices,
  onShow,
  whole,
  onWhole,
  split,
  onSplit,
  paused,
  onSaved,
  head,
  setup,
  only = null,
  onPool,
  within = null,
}: {
  /**
   * A group of the set (PLL's groups by what is seen, trainers/pll-groups.tsx): only its
   * cases are drawn, Mine or All aside, and each only at the angles that show the group.
   * The day's pool does not end it: a group is drilled for as long as it is chosen. A
   * case without angles (null: the trainers' case picker) is met at any of its angles.
   */
  within?: ReadonlyMap<string, readonly number[] | null> | null;
  /** One case drilled on its own (from its page): drawn every time, named at the top. */
  only?: { id: string; name: string; limit?: number; finish?: string } | null;
  /** From one case on to the pool. */
  onPool?: () => void;
  app: App;
  set: TrainSet;
  cases: readonly TrainerCaseData[];
  loadCase?: ((id: string) => Promise<TrainerCaseData | undefined>) | undefined;
  rows: readonly TrainerCase[];
  attempts: readonly TrainerAttempt[];
  /**
   * How to hold the cube, which is not as the exercises that begin with the cross ask for
   * it: said with a sitting's first scramble, and to a person not fluent yet with each.
   */
  hold?: string;
  /** The same as the two faces on the top and in the front (`UF`), for a smart cube. */
  heldAs?: string;
  /**
   * Not fluent yet: what the moves over the time are for is told, and the answer is the
   * moves for the cube in their hands, written as the case's own page writes them.
   */
  learns?: boolean;
  words: Text;
  ru: boolean;
  /** A line of the results opens its case in Learn. */
  onOpenCase(caseId: string): void;
  precision: 2 | 3;
  labels: ReadonlyMap<string, string>;
  running: Settings["running"];
  byPicture: boolean;
  choices: AlgChoices;
  onShow(picture: boolean): void;
  whole: boolean;
  onWhole(whole: boolean): void;
  split: boolean;
  onSplit(split: boolean): void;
  /** The key list is open: the drill hears no keys. */
  paused: boolean;
  onSaved(rows: TrainerCase[], attempts: TrainerAttempt[]): void;
  /** The plate that chooses the cases, at the drill's foot. */
  head?: ReactNode;
  /** What this drill's own owner sets once, first in the panel (the hand). */
  setup?: ReactNode;
}) {
  const t = words.train;
  const store = app.trainer();
  const heldFaces = useContext(Held);
  // A last-layer set's cases have angles (drill-angles.ts); null for any other set.
  const kind = angleKind(set);
  const caseById = useMemo(
    () => new Map(cases.map((each) => [each.id, each])),
    [cases],
  );
  const [shown, setShown] = useState<Shown | null>(null);
  const [drill, setDrill] = useState<Drill>(() => showCase(true, split));
  // The attempt as the input sees it, ahead of the next render: two events can arrive
  // before React draws the first.
  const drillNow = useRef(drill);
  const moveDrill = useCallback((next: Drill) => {
    drillNow.current = next;
    setDrill(next);
  }, []);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [missed, setMissed] = useState(false);
  const counting = drill.phase === "running" || drill.phase === "recognising";
  useAttemptScreen(counting || drill.phase === "holding");
  const [pictureScramble, setPictureScramble] = useState<{
    picture: Shown;
    text: string;
  } | null>(null);
  /** The case whose scramble could not be made, and what asks for it anew. */
  const [noScramble, setNoScramble] = useState<{
    picture: Shown;
    again(): void;
  } | null>(null);
  const sequence = useRef(0);
  const drawing = useRef(false);
  const live = useRef({ rows, attempts, choices });
  live.current = { rows, attempts, choices };

  const onlyId = only?.id ?? null;
  const limit = only?.limit;
  const submitted = useRef(0);
  const ids = useMemo(
    () =>
      onlyId
        ? [onlyId]
        : // A group's cases: its count, results and draw are the group's own.
          within
          ? cases.filter((c) => within.has(c.id)).map((c) => c.id)
          : whole
            ? cases.map((c) => c.id)
            : rows.map((r) => r.caseId),
    [onlyId, within, whole, cases, rows],
  );
  const pool = ids;
  // What was shown, for ← and →: the scramble walk, as Slow turning's (drill-session.ts).
  const walk = useRef<DrillWalk<Shown>>({ items: [], at: -1 });
  // This sitting's attempts, for its summary; the slow ones asked for again come first.
  const [session, setSession] = useState<(SessionEntry & { id: string })[]>([]);
  // A case asked for from elsewhere (weak spots) is drawn first, once, then the drill goes
  // on as it would.
  const [askedFirst] = useState(() => {
    const retry = takeCubeCase(set);
    return retry && caseById.has(retry)
      ? retry
      : takeFirstCase(set, (id) => caseById.has(id));
  });
  const repeat = useRef<string[]>(askedFirst ? [askedFirst] : []);
  const [repeating, setRepeating] = useState(0);
  const later = useRef<Later[]>([]);
  const [queued, setQueued] = useState(false);
  const recovery = useRef<Position | null>(null);
  const [source] = useState(() =>
    location.hash.startsWith("#/trainers/") ? "cube" : "algs",
  );
  const [temporary] = useState(isExercise);
  const resumeKey = `cubehaus.practice.v1.${source}.${set}.drill`;
  const scope = useMemo(
    () =>
      JSON.stringify([
        whole,
        byPicture,
        split,
        onlyId,
        within ? [...within] : [...ids].sort(),
      ]),
    [whole, byPicture, split, onlyId, within, ids],
  );
  const [resume] = useState(() =>
    temporary || onlyId
      ? null
      : decodeDrill(
          readSession(resumeKey) ?? "",
          scope,
          new Date().setHours(0, 0, 0, 0),
          new Set(ids),
        ),
  );
  const loadedResume = useRef(false);

  const [dayStart, setDayStart] = useState(() =>
    new Date().setHours(0, 0, 0, 0),
  );
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      const now = new Date();
      const at = now.getTime();
      setDayStart(now.setHours(0, 0, 0, 0));
      timer = setTimeout(refresh, now.setHours(24, 0, 0, 0) - at);
    };
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    refresh();
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);

  // Enough for today (DESIGN.md section 14a): each case of the pool judged from its
  // attempts, so the drill offers what still wants drilling and says when none does.
  const judge = useCallback(
    (
      list: readonly TrainerAttempt[],
      cards: readonly TrainerCase[],
      today?: number,
    ) => {
      const now = Date.now();
      const byCase = new Map<string, TrainerAttempt[]>();
      for (const attempt of list) {
        const group = byCase.get(attempt.caseId);
        if (group) group.push(attempt);
        else byCase.set(attempt.caseId, [attempt]);
      }
      const medians = ids
        .map((id) => caseMedian(byCase.get(id) ?? [], id))
        .filter((ms): ms is number => ms !== null);
      const setMedian = medians.length >= 3 ? median(medians) : null;
      return ids.map((id) => {
        const c = cases.find((each) => each.id === id);
        return masteryOf({
          caseId: id,
          attempts: byCase.get(id) ?? [],
          turns: c?.algs[0]
            ? myAlg(c, choices, set).metrics.moves -
              startIn(set, myAlg(c, choices, set)).dropped
            : 10,
          setMedian,
          dueAt: cards.find((card) => card.caseId === id)?.dueAt ?? null,
          now,
          dayStart: today ?? new Date(now).setHours(0, 0, 0, 0),
        });
      });
    },
    [ids, cases, choices, set],
  );
  const judgeNow = useRef(judge);
  judgeNow.current = judge;
  const masteries = useMemo(
    () => judge(attempts, rows, dayStart),
    [judge, attempts, rows, dayStart],
  );
  const tally = poolToday(masteries);
  const rt = resultsWords[ru ? "ru" : "en"];
  const [resultsOpen, setResultsOpen] = useState(false);
  // Every case is done for today; `over`: the person drills on all the same.
  const [poolDone, setPoolDone] = useState(false);
  // One case on its own is drilled for as long as asked, done for today or not.
  const over = useRef(only !== null);

  useEffect(
    () => () => {
      sequence.current++;
    },
    [],
  );

  const choose = useCallback(
    (
      last: string | null,
      list: readonly TrainerAttempt[],
      /** What still wants drilling today; null for all of them. */
      left: ReadonlySet<string> | null,
      now: number,
    ): Choice => {
      const same = { repeat: repeat.current, later: later.current };
      const wanted = (caseId: string) => left === null || left.has(caseId);
      if (onlyId) return { ...same, id: onlyId };
      // The sitting's slow ones, asked for again, each once.
      const [slow, ...rest] = repeat.current;
      if (slow !== undefined) return { ...same, id: slow, repeat: rest };
      // The memory model's choice among the cases wanted today (drill-angles.ts): a
      // missed case soon again, every case in turn, new ones steadily, the rest by need.
      // With Mine, the cases added; with All, the whole set.
      const candidates =
        within || whole ? pool : live.current.rows.map((r) => r.caseId);
      const scheduled = new Set(later.current.map((x) => x.id));
      const delayed = drawDelayed(
        later.current,
        candidates.filter((x) => wanted(x) || scheduled.has(x)),
      );
      return {
        ...same,
        later: delayed.pending,
        id:
          delayed.next ??
          nextDrillCase({
            ids: delayed.allowed,
            memory: drillMemory(list, caseById, kind),
            last,
            now,
            rng: drillChance,
            newEvery: whole ? 1 : 3,
          }),
      };
    },
    [onlyId, within, whole, pool, caseById, kind],
  );
  const stand = useCallback(
    (
      id: string,
      data: TrainerCaseData | undefined,
      list: readonly TrainerAttempt[],
      now: number,
      restore: Position | null = null,
    ): Stood => {
      // A last-slot case's pair stands where its insert wants it: no U turn before. The
      // last two centres and edges of a big cube are held as their algorithm starts too.
      const held = isLastSlot(set) || (isBig(set) && set !== "four-parity");
      // A last-layer case: the angle it is met at, from the memory of each of its looks.
      const known = data ?? caseById.get(id);
      const aim =
        kind && known
          ? aimAngle({
              c: known,
              kind,
              memory: drillMemory(list, caseById, kind),
              attempts: list,
              now,
              rng: drillChance,
              ...(within?.get(id) ? { angles: within.get(id) ?? [] } : {}),
            })
          : null;
      // A held case stands where the person's own algorithm starts (start.ts).
      const heldAt =
        known?.algs[0] && held
          ? startIn(set, myAlg(known, live.current.choices, set)).turns
          : 0;
      const auf =
        restore?.auf ?? (held && byPicture ? heldAt : (aim ?? random4()));
      // A last-layer case comes up with any side in front; an F2L or last-slot case is
      // its slot's, so its colours stay.
      // A CMLL scramble keeps its sides too: the blocks are the left and the right.
      // A big cube's case keeps its colours as well: its scrambles are written for them.
      const colour =
        restore?.colour ??
        (isF2l(set) ||
        isLastSlot(set) ||
        isBig(set) ||
        // Between two blocks held one way: its picture says which way that is.
        set === "sb" ||
        (set === "cmll" && !byPicture)
          ? 0
          : random4());
      const picture: Shown = {
        caseId: id,
        ...(data ? { data } : {}),
        auf,
        colour,
        scramble: null,
      };
      const alg = known?.algs[0];
      if (!known || !alg) return { picture, ask: null };
      // The case as its first algorithm starts, met from any side unless it is held.
      const mine = myAlg(known, live.current.choices, set);
      const own = known.algs.includes(mine) ? mine : alg;
      const made = caseSetup(set, known, own, () => false);
      // On the real cube the case stands at the angle chosen, and over a picture as the
      // picture has it: the top is turned for it in what the scramble is asked for, never
      // after the scramble is written.
      const turn =
        held || !turnsFreely(set)
          ? 0
          : turnTo(auf, startIn(set, own).turns, colour);
      return {
        picture,
        ask: {
          set,
          moves: thenTurn(made, turn),
          algs: known.algs.map((one) => one.moves),
        },
      };
    },
    [byPicture, set, kind, caseById, within],
  );
  const leftToday = useCallback(
    (list: readonly TrainerAttempt[], cards: readonly TrainerCase[]) =>
      new Set(poolToday(judgeNow.current(list, cards)).left),
    [],
  );
  const ahead = useRef<Ahead | null>(null);
  /** The case chosen to come next, for the scramble that stands beside the result. */
  const [chosen, setChosen] = useState<Ahead | null>(null);
  /** That scramble, and whether a smart cube has begun it: nothing changes it then. */
  const [coming, setComing] = useState<Coming | null>(null);
  const comingNow = useRef(coming);
  comingNow.current = coming;
  const begun = useRef(false);
  /** The case after which nothing is left for today. */
  const [lastOf, setLastOf] = useState<Shown | null>(null);

  const next = useCallback(
    async (
      last: string | null,
      skip = false,
      /** The one a smart cube was already scrambled with. */
      made: Coming | null = null,
    ) => {
      // The stop stays on screen while the previous attempt and the draw settle. A case
      // skipped unattempted (→, or the slow ones asked for) need not wait for a stop.
      if (
        last !== null &&
        (drawing.current || (!skip && drillNow.current.phase !== "stopped"))
      )
        return;
      if (limit && submitted.current >= limit) {
        if (!skip && last !== null && (await writes.current)) onPool?.();
        return;
      }
      if (begun.current && !skip) made ??= comingNow.current;
      let draw = ++sequence.current;
      drawing.current = true;
      const { rows: current } = live.current;
      const now = Date.now();
      const restore = last === null ? recovery.current : null;
      recovery.current = null;
      setQueued(false);
      const early = ahead.current;
      ahead.current = null;
      const beside = made ?? comingNow.current;
      setComing(null);
      // What still wants drilling today, read after the last attempt is written.
      let left: Set<string> | null = null;
      // What a smart cube is scrambled for stands: its first turn may follow at once.
      if (
        !made &&
        !within &&
        !over.current &&
        repeat.current.length === 0 &&
        !restore
      ) {
        const written = await writes.current;
        if (draw !== sequence.current) return;
        left = leftToday(
          written
            ? [
                ...written.before,
                { ...written.attempt, missed: missedNow.current },
              ]
            : live.current.attempts,
          current,
        );
        if (left.size === 0 && !later.current.length) {
          drawing.current = false;
          setSaved(null);
          setMissed(false);
          missedNow.current = false;
          writes.current = Promise.resolve(null);
          setShown(null);
          setPoolDone(true);
          return;
        }
        // A case added or a pool widened since: there is something to ask for again.
        setPoolDone(false);
      }
      // Chosen while the answer stood, it holds if nothing it was chosen by has changed.
      const kept =
        made?.ahead ??
        (early &&
        last !== null &&
        early.after === shownRef.current &&
        early.missed === missedNow.current &&
        early.repeat === repeat.current &&
        early.later === later.current &&
        early.by[0] === choose &&
        early.by[1] === stand &&
        (left === null ||
          left.has(early.picture.caseId) ||
          later.current.some((x) => x.id === early.picture.caseId))
          ? early
          : null);
      let id: string | null;
      if (restore) id = restore.caseId;
      else {
        const choice =
          kept?.choice ?? choose(last, live.current.attempts, left, now);
        id = choice.id;
        repeat.current = choice.repeat;
        setRepeating(choice.repeat.length);
        // Put off, or taken back, since the scramble was begun.
        const before = made?.ahead.later;
        later.current = before
          ? [
              ...choice.later.filter(
                ({ id }) =>
                  !before.some((x) => x.id === id) ||
                  later.current.some((x) => x.id === id),
              ),
              ...later.current.filter(
                ({ id }) => !before.some((x) => x.id === id),
              ),
            ]
          : choice.later;
      }
      let data = kept?.picture.data;
      if (loadCase && !kept) {
        try {
          if (id) data = await loadCase(id);
        } catch {
          // A later press draws again.
          return;
        } finally {
          if (draw === sequence.current) drawing.current = false;
        }
        if (draw !== sequence.current) return;
      }
      drawing.current = false;
      setSaved(null);
      setMissed(false);
      missedNow.current = false;
      writes.current = Promise.resolve(null);
      if (!id) {
        setShown(null);
        return;
      }
      const caseId = id;
      if (restore && !byPicture && restore.scramble) {
        const resumed = { ...restore, ...(data ? { data } : {}) };
        walk.current = walkPush(walk.current, resumed);
        setShown(resumed);
        moveDrill(showCase(byPicture, split, false));
        return;
      }
      const known = data ?? caseById.get(caseId);
      const { picture, ask } =
        kept ?? stand(caseId, data, live.current.attempts, now, restore);
      setShown(picture);
      if (byPicture) walk.current = walkPush(walk.current, picture);
      // The first case of a sitting comes up on arrival, unasked: its wait is not reading.
      moveDrill(showCase(byPicture, split, last !== null));
      const showScramble = (written: string) => {
        if (byPicture) setPictureScramble({ picture, text: written });
        else {
          // The angle kept is the one the scramble makes.
          const met =
            (kind && known ? angleFromScramble(known, written, kind) : null) ??
            picture.auf;
          const entry = { ...picture, auf: met, scramble: written };
          setShown(entry);
          walk.current = walkPush(walk.current, entry);
        }
      };
      // On the cube already, or shown beside the result: the same one stays.
      const written = kept && beside?.ahead === kept ? beside.scramble : null;
      if (written !== null) {
        showScramble(written);
        return;
      }
      if (!ask) return;
      const bring = async () => {
        let scramble = setups().take(ask);
        try {
          scramble ??= await drawnUntil(ask, () => draw !== sequence.current);
        } catch {
          // The last try failed: the person is told, and asks again when they like.
          if (draw === sequence.current)
            setNoScramble({
              picture,
              again: () => {
                // The next case is on its way already.
                if (drawing.current) return;
                // ← and → may have been to another case since.
                draw = ++sequence.current;
                setNoScramble(null);
                void bring();
              },
            });
          return;
        }
        if (scramble === null) return;
        // Written for the cube as it is held while solving: the case comes up on the top
        // layer in the hand that scrambles it, with no turning over afterwards.
        showScramble(turnScramble(scramble, picture.colour));
      };
      await bring();
    },
    [
      byPicture,
      split,
      loadCase,
      moveDrill,
      kind,
      caseById,
      limit,
      onPool,
      within,
      choose,
      stand,
      leftToday,
    ],
  );

  // A new sitting, or the way of showing changed: the first case.
  const nextRef = useRef(next);
  nextRef.current = next;

  // ← and →: a case shown before comes back as it was, scramble and all, ready for a new
  // attempt; past the newest, → draws the next (the case on screen skipped unattempted).
  const walkTo = useCallback(
    (direction: -1 | 1) => {
      const phase = drillNow.current.phase;
      if ((phase !== "shown" && phase !== "stopped") || drawing.current) return;
      const moved =
        direction < 0 ? walkBack(walk.current) : walkForward(walk.current);
      if (!moved) {
        if (direction > 0)
          void nextRef.current(shownRef.current?.caseId ?? null, true);
        return;
      }
      setQueued(false);
      setComing(null);
      walk.current = moved;
      sequence.current++;
      setSaved(null);
      setMissed(false);
      missedNow.current = false;
      writes.current = Promise.resolve(null);
      setShown(moved.items[moved.at] as Shown);
      moveDrill(showCase(byPicture, split, true));
    },
    [byPicture, split, moveDrill],
  );
  // S: the sitting's slowest cases again, each once, from the next case on.
  const summary = useMemo(() => sessionSummary(session), [session]);
  const repeatSlow = useCallback(() => {
    const phase = drillNow.current.phase;
    if (summary.slowest.length === 0) return;
    if (phase !== "shown" && phase !== "stopped") return;
    repeat.current = [...summary.slowest];
    setRepeating(repeat.current.length);
    void nextRef.current(shownRef.current?.caseId ?? null, true);
  }, [summary]);
  const empty = pool.length === 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new way of showing starts over.
  useEffect(() => {
    if (!loadedResume.current && !empty) {
      loadedResume.current = true;
      if (resume) {
        later.current = resume.pending.slice();
        repeat.current = [...repeat.current, ...resume.repeat];
        setRepeating(repeat.current.length);
        if (!askedFirst) recovery.current = resume.current;
      }
    }
    if (empty) setShown(null);
    else void nextRef.current(null);
  }, [empty, byPicture, split]);

  const finished = drill.phase === "stopped";
  // Only a task and the remaining work survive. A running clock is never restored.
  // biome-ignore lint/correctness/useExhaustiveDependencies: queued stamps a change to the delayed queue ref.
  useEffect(() => {
    if (temporary || onlyId) return;
    if (poolDone) {
      writeSession(resumeKey, null);
      return;
    }
    if (!shown || (!byPicture && shown.scramble === null)) return;
    const { caseId, auf, colour, scramble } = shown;
    const current = finished ? null : { caseId, auf, colour, scramble };
    writeSession(
      resumeKey,
      JSON.stringify({
        scope,
        day: dayStart,
        queue: [],
        reviewed: [],
        repeat: repeat.current,
        pending: later.current,
        current,
      }),
    );
  }, [
    temporary,
    onlyId,
    resumeKey,
    scope,
    dayStart,
    poolDone,
    shown,
    byPicture,
    finished,
    queued,
  ]);
  const previousDay = useRef(dayStart);
  useEffect(() => {
    if (previousDay.current === dayStart) return;
    previousDay.current = dayStart;
    over.current = false;
    if (poolDone && tally.done < tally.of) void nextRef.current(null);
  }, [dayStart, poolDone, tally.done, tally.of]);

  const cancelHold = useCallback(() => {
    const current = drillNow.current;
    if (current.phase === "holding")
      moveDrill(drillStep(current, { type: "cancel" }));
  }, [moveDrill]);
  // A case left standing while the page is hidden: the time it stood is not recognition.
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") {
        cancelHold();
        moveDrill(unmeasured(drillNow.current));
      }
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("blur", cancelHold);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("blur", cancelHold);
    };
  }, [moveDrill, cancelHold]);

  useEffect(
    () =>
      watchSleep((ms) =>
        moveDrill(drillStep(drillNow.current, { type: "slept", ms })),
      ),
    [moveDrill],
  );

  const c = shown?.data ?? cases.find((x) => x.id === shown?.caseId);
  const failed = noScramble?.picture === shown ? noScramble : null;
  const playable = !!c && !!shown && (byPicture || shown.scramble !== null);
  const loaded = useAfterLine(
    playable || empty || poolDone || failed ? true : null,
  );
  const ready = loaded && playable;

  // The picture's first frame starts recognition. Keyed on the case shown only: a key
  // pressed before that frame must not cancel it.
  const shownRef = useRef(shown);
  shownRef.current = shown;
  useLayoutEffect(() => {
    if (!ready || !shown || !byPicture) return;
    const frame = requestAnimationFrame((at) => {
      if (shownRef.current !== shown) return;
      moveDrill(drillStep(drillNow.current, { type: "shown", at }));
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, shown, byPicture, moveDrill]);

  // Writes for the attempt on screen run one after another: a quick M right after the
  // stop waits for the attempt to be stored, then marks it.
  const writes = useRef<Promise<Saved | null>>(Promise.resolve(null));
  const missedNow = useRef(false);
  // The answer on the screen as the store has it, set with the cases read back after it.
  const [noted, setNoted] = useState<{
    shown: Shown | null;
    missed: boolean;
  } | null>(null);

  // The scramble of the case that comes next is made while this one's answer stands.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a case put off or the slow ones asked for change what comes next.
  useEffect(() => {
    if (drill.phase !== "stopped" || !saved || !shown) return;
    if (begun.current) return;
    // Not before the cases know of the answer: chosen earlier, it was chosen once more and
    // the scramble made for the first choice was thrown away.
    if (noted?.shown !== shown || noted.missed !== missed) return;
    if (limit && submitted.current >= limit) return;
    let stale = false;
    const list = [...saved.before, { ...saved.attempt, missed }];
    const left =
      within || onlyId || over.current || repeat.current.length > 0
        ? null
        : leftToday(list, live.current.rows);
    if (left?.size === 0 && !later.current.length) {
      setLastOf(shown);
      ahead.current = null;
      setComing(null);
      return;
    }
    const was = { repeat: repeat.current, later: later.current };
    const now = Date.now();
    const choice = choose(shown.caseId, list, left, now);
    const { id } = choice;
    if (!id) return;
    void (async () => {
      const data = await loadCase?.(id);
      if (stale) return;
      const stood = stand(id, data, list, now);
      const found: Ahead = {
        ...stood,
        ...was,
        choice,
        after: shown,
        missed,
        by: [choose, stand],
      };
      ahead.current = found;
      setChosen(found);
      setLastOf(null);
      if (stood.ask) setups().prepare(stood.ask);
      // Not loaded, it is chosen and loaded when it is wanted.
    })().catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [
    drill.phase,
    saved,
    noted,
    missed,
    shown,
    queued,
    repeating,
    choose,
    stand,
  ]);

  const save = useCallback(
    (result: NonNullable<Drill["result"]>, at: number) => {
      if (!shown || !store) return;
      const row = live.current.rows.find((r) => r.caseId === shown.caseId);
      // A case not added is drilled with the whole set: its attempt is kept, no card.
      if (!row && !whole) return;
      submitted.current++;
      const before = [...live.current.attempts];
      const grade = gradeOf(
        result.execMs,
        false,
        sameClock(before, result.split),
        shown.caseId,
        result.recogMs,
      );
      const attempt: TrainerAttempt = {
        id: newId(),
        setId: set,
        caseId: shown.caseId,
        mode: byPicture ? "picture" : "scramble",
        auf: shown.auf,
        scramble: shown.scramble,
        recogMs: result.recogMs,
        execMs: result.execMs,
        split: result.split,
        missed: false,
        grade,
        at,
      };
      writes.current = (async () => {
        await store.addAttempt(attempt);
        if (row) {
          const scheduled = await review(row.card, grade, at);
          await store.putCase({ setId: set, caseId: row.caseId, ...scheduled });
        }
        const saved = { attempt, before, card: row?.card ?? null };
        setSession((was) => [
          ...was,
          {
            id: attempt.id,
            caseId: attempt.caseId,
            execMs: attempt.execMs,
            missed: false,
          },
        ]);
        setSaved(saved);
        onSaved(await store.cases(set), [...before, attempt]);
        setNoted({ shown, missed: false });
        return saved;
      })();
    },
    [shown, store, set, byPicture, whole, onSaved],
  );

  const toggleMissed = useCallback(() => {
    if (!store || drill.phase !== "stopped") return;
    const now = !missedNow.current;
    missedNow.current = now;
    setMissed(now);
    writes.current = writes.current.then(async (done) => {
      if (!done) return done;
      const grade: Grade = now
        ? "again"
        : gradeOf(
            done.attempt.execMs,
            false,
            sameClock(done.before, done.attempt.split),
            done.attempt.caseId,
            done.attempt.recogMs,
          );
      await store.markAttempt(done.attempt.id, { missed: now, grade });
      setSession((was) =>
        was.map((entry) =>
          entry.id === done.attempt.id ? { ...entry, missed: now } : entry,
        ),
      );
      if (done.card !== null) {
        const scheduled = await review(done.card, grade, done.attempt.at);
        await store.putCase({
          setId: set,
          caseId: done.attempt.caseId,
          ...scheduled,
        });
      }
      onSaved(await store.cases(set), await store.attempts(set));
      setNoted({ shown: shownRef.current, missed: now });
      return done;
    });
  }, [store, drill.phase, set, onSaved]);

  // Stopped on a short screen: bring the answer and its buttons into view.
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (drill.phase !== "stopped") return;
    const el = resultRef.current;
    if (!el) return;
    // Where it rests, from layout: its landing shift is a transform and must not count.
    let top = 0;
    for (
      let e: HTMLElement | null = el;
      e;
      e = e.offsetParent as HTMLElement | null
    )
      top += e.offsetTop;
    const bottom = top + el.offsetHeight;
    if (bottom > window.scrollY + window.innerHeight)
      window.scrollTo({ top: bottom - window.innerHeight });
  }, [drill.phase]);

  const step = useCallback(
    (event: Exclude<DrillEvent, { type: "cancel" | "shown" }>) => {
      if (!ready) return;
      const d = drillNow.current;
      const after = drillStep(d, event);
      if (after === d) return;
      moveDrill(after);
      if (after.phase === "stopped" && after.result)
        save(after.result, Date.now());
    },
    [ready, save, moveDrill],
  );

  // A smart cube (DESIGN.md section 14c): the scramble is followed on it, its first turn
  // after that starts the clock and the case solved stops it.
  const smart = trainerWords[ru ? "ru" : "en"];
  const goal = useMemo(() => goalOf(set), [set]);
  const [turned, setTurned] = useState<{
    shown: Shown;
    round: CubeRound;
  } | null>(null);
  // After a case the next one's scramble is followed at once: nothing is pressed, and the
  // result stands beside it until the cube is scrambled.
  const upcoming =
    drill.phase === "stopped" && coming?.ahead.after === shown ? coming : null;
  const cube = useCube({
    scramble:
      ready && goal && !byPicture
        ? ((upcoming ?? shown)?.scramble ?? null)
        : null,
    holding: heldAs ?? "UF",
    goal,
    heard: {
      ready() {
        const made = comingNow.current;
        if (drillNow.current.phase !== "stopped" || paused || resultsOpen)
          return;
        if (made && made.ahead.after === shownRef.current)
          void next(made.ahead.after.caseId, false, made);
      },
      start(round) {
        if (paused || resultsOpen) return;
        step({ type: "cubeStart", at: round.startedAt, look: round.lookMs });
      },
      done(round) {
        if (drillNow.current.phase !== "running" || !shown || round.late)
          return;
        setTurned({ shown, round });
        step({ type: "cubeStop", look: round.lookMs, exec: round.ms });
      },
    },
  });
  begun.current =
    upcoming !== null && cube.view?.phase === "setup" && cube.view.at > 0;
  const led = goal !== null && !byPicture && cube.link !== "none";
  useEffect(() => {
    if (!led || drill.phase !== "stopped" || !chosen?.ask || begun.current)
      return;
    if (chosen.after !== shown || chosen === comingNow.current?.ahead) return;
    let stale = false;
    const { ask, picture } = chosen;
    void drawnUntil(ask, () => stale).then(
      (scramble) => {
        if (stale || scramble === null || ahead.current !== chosen) return;
        // Begun while this one was being made: nothing changes under the hands.
        if (begun.current) return;
        setComing({
          ahead: chosen,
          scramble: turnScramble(scramble, picture.colour),
        });
      },
      // None could be made: Next asks again and says so.
      () => undefined,
    );
    return () => {
      stale = true;
    };
  }, [led, drill.phase, chosen, shown]);
  // Scrambled while the results or the keys lay over the drill: the round begins now. One
  // that was solved there too was timed by nobody, and is asked for again.
  const stands = upcoming ? cube.view?.phase : undefined;
  const { again } = cube;
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked when the cube or what lies over the drill changes.
  useEffect(() => {
    if (!upcoming || paused || resultsOpen) return;
    if (stands === "ready")
      void next(upcoming.ahead.after.caseId, false, upcoming);
    else if (stands === "done") again();
  }, [stands, paused, resultsOpen]);
  /** The last of the cases asked for: nothing comes after it by itself. */
  const atEnd =
    (limit !== undefined && session.length >= limit) || lastOf === shown;
  const asked =
    cubeSays(cube, smart) ??
    (cube.view && ready && summary.count === 0
      ? cubeFirst(cube.view, smart)
      : null);

  useLayoutEffect(() => {
    if (!loaded) return;
    function keepsActivation(target: EventTarget | null) {
      return (
        target instanceof Element &&
        !strayControl(target) &&
        target.closest("button, a[href], input, select, textarea, summary")
      );
    }

    function down(event: KeyboardEvent) {
      if (paused || resultsOpen || event.defaultPrevented) return;
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey)
        return;
      // R: the results, whenever no clock runs.
      if (
        event.code === "KeyR" &&
        drill.phase !== "running" &&
        drill.phase !== "recognising" &&
        drill.phase !== "holding"
      ) {
        event.preventDefault();
        setResultsOpen(true);
        return;
      }
      // A word a pointer pressed (Picture, Mine) does not take Space or Enter: the drill
      // does, as the timer does (input/focus-intent.ts).
      const stray =
        event.code === "Space" || event.key === "Enter"
          ? strayControl(event.target)
          : null;
      if (stray) {
        if (event.key === "Enter") event.preventDefault();
        stray.blur();
      }
      if (
        drill.phase === "recognising" &&
        byPicture &&
        (event.key === "Tab" || keepsActivation(event.target))
      )
        return;
      // Any fresh key marks the case recognised or stops the clock, as on the timer.
      if (
        (drill.phase === "running" || drill.phase === "recognising") &&
        event.key !== "?" &&
        event.key !== "Shift"
      ) {
        event.preventDefault();
        step({ type: "down", at: event.timeStamp });
        return;
      }
      // ← →: the scramble walk; a field, a choice's list and a row of plates keep theirs.
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        if (
          event.shiftKey ||
          (event.target instanceof Element &&
            event.target.closest(
              'input, textarea, [contenteditable], [role="radiogroup"], [role="tablist"], [data-look="segmented"], [data-part="choice"], [data-part="choice-list"]',
            ))
        )
          return;
        if (drill.phase === "shown" || drill.phase === "stopped") {
          event.preventDefault();
          walkTo(event.key === "ArrowLeft" ? -1 : 1);
        }
        return;
      }
      if (
        event.code === "KeyS" &&
        !event.shiftKey &&
        (drill.phase === "shown" || drill.phase === "stopped")
      ) {
        event.preventDefault();
        repeatSlow();
        return;
      }
      if (
        (event.code === "Space" || event.key === "Enter") &&
        keepsActivation(event.target)
      )
        return;
      if (drill.phase === "stopped") {
        if (event.code === "Space" || event.key === "Enter") {
          event.preventDefault();
          void next(shown?.caseId ?? null);
        } else if (event.code === "KeyM") {
          event.preventDefault();
          toggleMissed();
        }
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        step({ type: "down", at: event.timeStamp });
      }
    }
    function up(event: KeyboardEvent) {
      if (paused || resultsOpen || event.code !== "Space") return;
      // The focused button activates on release unless the drill is already holding.
      if (drillNow.current.phase !== "holding" && keepsActivation(event.target))
        return;
      event.preventDefault();
      step({ type: "up", at: event.timeStamp });
    }
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [
    loaded,
    drill.phase,
    byPicture,
    step,
    next,
    toggleMissed,
    shown,
    paused,
    resultsOpen,
    walkTo,
    repeatSlow,
  ]);

  // After a case: swipe left for the next, right for missed. Not in the moments after the
  // stop, when the other hand may still be coming down.
  const surface = useRef<HTMLElement>(null);
  const stoppedAt = useRef(Number.NEGATIVE_INFINITY);
  const [drillHint, setDrillHint] = useState(false);
  useEffect(() => {
    if (drill.phase !== "stopped") {
      setDrillHint(false);
      return;
    }
    stoppedAt.current = performance.now();
    if (isTouchScreen() && takeHint(["drill"], HINT_GAP) === "drill")
      setDrillHint(true);
  }, [drill.phase]);
  useEffect(() => {
    if (!drillHint) return;
    return nudge(
      surface.current?.querySelector("[data-part='train-stage']"),
      "left",
    );
  }, [drillHint]);
  useSwipe(
    surface,
    {
      config: { ...DEFAULT_SWIPE, directions: ["left", "right"] },
      subject: (element) =>
        element
          .closest("[data-part='train-drill']")
          ?.querySelector<HTMLElement>("[data-part='train-stage']") ?? null,
      enabled: () =>
        !paused &&
        drillNow.current.phase === "stopped" &&
        performance.now() - stoppedAt.current > 700,
      word: (direction) => (direction === "left" ? t.next : t.missed),
      tone: (direction) => (direction === "right" ? "error" : undefined),
      onCommit: (direction) => {
        if (direction === "left") void next(shown?.caseId ?? null);
        else toggleMissed();
        learnGesture("drill");
      },
    },
    !!loaded && pool.length > 0,
  );

  /** The control a finger or a pointer went down on, if any. */
  const pressedOn = useRef<Element | null>(null);
  // Only a finger that stays put holds: one that sets off is a drag, and starts nothing
  // (input/touch.ts has the same rule for the timer's surfaces).
  const heldAt = useRef<{ x: number; y: number; t: number } | null>(null);
  const pointer = (type: "down" | "up") => (event: ReactPointerEvent) => {
    if (drill.phase === "stopped" || !event.isPrimary || event.button !== 0)
      return;
    // The plates at the foot and an open list of choices keep their own presses. The
    // list stands in the top layer but is still inside the drill: its presses come up
    // here, and a tap on a line held and started the clock (the iPhone app, 2026-12-08).
    if (
      event.target instanceof Element &&
      event.target.closest(
        '[data-no-drill], [data-part="choice"], [data-part="choice-layer"]',
      )
    )
      return;
    if (type === "down") {
      event.currentTarget.setPointerCapture?.(event.pointerId);
      heldAt.current = {
        x: event.clientX,
        y: event.clientY,
        t: event.timeStamp,
      };
    } else heldAt.current = null;
    step({ type, at: event.timeStamp });
  };

  // The choices at the foot change nothing once an attempt is under way; a split picture
  // runs from the moment it shows, so there they stay open until the first press.
  const choosable =
    drill.phase === "shown" ||
    (drill.phase === "recognising" && byPicture && drill.recognisedAt === null);

  // Which cases: the person's own or the whole set. Mine stands only while some of the
  // set's cases, not all of them, are the person's.
  const drawn = whole ? "all" : "mine";
  const pools = (["mine", "all"] as const).filter(
    (each) =>
      each === "all" ||
      drawn === "mine" ||
      (rows.length > 0 && rows.length < cases.length),
  );
  const poolChoice = pools.length > 1 && (
    <Segmented
      part="train-pool"
      options={pools}
      value={drawn}
      label={t.pool}
      name={(each) => (each === "all" ? t.everyCase : t.mine)}
      onChange={(next) => onWhole(next === "all")}
      item={(each) => ({ "data-action": "train-pool", "data-pool": each })}
    />
  );
  // The foot, the same whatever the drill shows: the cases, and what is set once.
  const toggleLater = (id: string) => {
    later.current = queued
      ? later.current.filter((item) => item.id !== id)
      : delayCase(later.current, id);
    setQueued(!queued);
  };
  const phone = usePhone();
  // On its side there is no foot of plates, and a hold that starts the clock is seen
  // nowhere: the plate that starts it stands first in the line of choices.
  const plate = useSideways() && isTouchScreen() && !(split && byPicture);
  /** A pair's picture says how the cube is held, as everywhere in Practice. */
  const topShown = (stickers: string) =>
    isF2l(set) ? `${stickers.slice(0, 4)}U${stickers.slice(5)}` : stickers;
  const later1 =
    phone &&
    drill.phase === "stopped" &&
    !onlyId &&
    ids.length > 1 &&
    shown !== null &&
    ids.includes(shown.caseId);
  const rows1 = (
    <>
      <SetupRow label={t.shownBy}>
        <Segmented
          part="train-view"
          size="compact"
          options={["picture", "scramble"] as const}
          value={byPicture ? "picture" : "scramble"}
          label={t.shownBy}
          name={(each) => t[each]}
          onChange={(next) => onShow(next === "picture")}
          item={(each) => ({
            "data-action": "train-view",
            "data-view": each,
          })}
        />
      </SetupRow>
      <SetupRow label={t.splitLong}>
        <Switch
          data-action="train-split"
          aria-label={t.splitLong}
          checked={split}
          onChange={onSplit}
        />
      </SetupRow>
      {goal && !byPicture && <CubeRow cube={cube} t={smart} />}
      {!only && tally.of > 0 && (
        <SetupRow label={rt.results}>
          <button
            type="button"
            data-action="train-results"
            data-look="plate"
            data-size="compact"
            onClick={() => setResultsOpen(true)}
          >
            {t.open}
          </button>
        </SetupRow>
      )}
    </>
  );
  // With no scramble to start on, the plate asks for one again.
  const at = nowOf(cube.view);
  const standing = (drill.result ? upcoming : shown)?.scramble ?? null;
  const startPlate = (
    <StartPlate
      label={ready ? t.start : words.drill.retry}
      onStart={(at, down) => {
        if (!ready && failed) failed.again();
        else step({ type: "start", down, at });
      }}
    />
  );
  const foot = phone ? (
    <Foot
      label={t.setUp}
      lead={[
        head ? { label: t.pool, control: head } : null,
        !only && !within && poolChoice
          ? { label: head ? t.drawn : t.pool, control: poolChoice }
          : null,
      ]}
    >
      {setup}
      {later1 && shown && (
        <SetupRow label={ru ? "Повторить случай" : "Repeat this case"}>
          <Switch
            data-action="train-later"
            aria-label={ru ? "Повторить случай" : "Repeat this case"}
            checked={queued}
            onChange={() => toggleLater(shown.caseId)}
          />
        </SetupRow>
      )}
      {rows1}
    </Foot>
  ) : (
    <div data-part="train-show" data-no-drill inert={!choosable || undefined}>
      {plate && startPlate}
      {head ?? (!only && !within && poolChoice)}
    </div>
  );
  // It stands at the head after a case too, so nothing up there comes and goes.
  const setupPlate = !phone && (
    <Setup label={t.setUp}>
      {setup}
      {head && !only && !within && poolChoice && (
        <SetupRow label={t.pool}>{poolChoice}</SetupRow>
      )}
      {rows1}
    </Setup>
  );

  const emptyContent = (
    <div data-part="train-empty">
      <p role="status">{t.nothing}</p>
      {!whole && (
        <p>
          <button
            type="button"
            data-action="train-drill-all"
            data-look="plate"
            data-weight="primary"
            onClick={() => onWhole(true)}
          >
            {t.drillAll}
          </button>
        </p>
      )}
      {phone ? foot : <div data-part="train-show">{head ?? poolChoice}</div>}
    </div>
  );

  const result = drill.result;
  const answerStart =
    result && c?.algs[0] ? startIn(set, myAlg(c, choices, set)) : null;
  const setupTurn =
    byPicture && shown && answerStart ? leadFor(answerStart, shown.auf) : "";
  // From a scramble a person who learns is told the first turn of the top as well, and
  // sees the case as it lay on the cube.
  const lay =
    learns && !byPicture && shown?.scramble && answerStart
      ? laidAt(set, shown.scramble, answerStart)
      : null;
  const written =
    lay !== null && answerStart
      ? [leadFor(answerStart, lay), answerStart.moves].join(" ").trim()
      : null;
  const laid = written && keepsTurn(set) ? plainMoves(written) : written;
  // What the hands did against the case's algorithms, the person's own first.
  const slip = (() => {
    if (!c?.algs[0] || turned?.shown !== shown || !turned) return null;
    const mine = myAlg(c, choices, set);
    return slipOf(
      turned.round.moves,
      [
        mine.moves,
        ...c.algs.filter((one) => one !== mine).map((one) => one.moves),
      ],
      smart,
    );
  })();
  const before = saved?.before ?? attempts;
  const typical =
    result && c ? caseMedian(sameClock(before, result.split), c.id) : null;
  const format = (ms: number) => formatTime(ms, { precision });
  const faster = result && typical !== null && result.execMs < typical;

  const doneContent = (
    <div data-part="train-empty" data-done>
      <p>{rt.allDone}</p>
      <p data-part="train-done-actions">
        <button
          type="button"
          data-action="train-results"
          data-look="plate"
          onClick={() => setResultsOpen(true)}
        >
          {rt.results}
        </button>
        <button
          type="button"
          data-action="train-keep"
          data-look="plate"
          data-weight="primary"
          onClick={() => {
            over.current = true;
            setPoolDone(false);
            void next(null);
          }}
        >
          {rt.keep}
        </button>
      </p>
    </div>
  );
  // In the set's own order, so equal lines stand the same way every time.
  const place = (caseId: string) =>
    cases.findIndex((each) => each.id === caseId);
  // A last-layer set: each case's figures from each angle it was met at.
  const angleMemory =
    resultsOpen && kind ? drillMemory(attempts, caseById, kind) : null;
  const resultRows = resultsOpen
    ? [...masteries]
        .sort((a, b) => place(a.caseId) - place(b.caseId))
        .map((mastery) => {
          const data = cases.find((each) => each.id === mastery.caseId);
          // While it is being learnt, as the case's own page has it.
          const taught =
            learns && data && keepsTurn(set)
              ? caseView(set, data, choices, undefined, true)
              : null;
          return {
            mastery,
            label: labels.get(mastery.caseId) ?? data?.label ?? mastery.caseId,
            alg:
              taught?.moves.join(" ") ??
              (data?.algs[0]
                ? startIn(set, myAlg(data, choices, set)).moves
                : ""),
            picture: data ? (
              <Picture
                set={set}
                stickers={
                  taught?.stickers ??
                  stickersAt(
                    set,
                    data,
                    data.algs[0]
                      ? startIn(set, myAlg(data, choices, set))
                      : undefined,
                  )
                }
              />
            ) : null,
            angles:
              data && kind && angleMemory ? (
                <LookCells
                  looks={lookFigures(
                    data,
                    [0, 1, 2, 3].map((a) => lookOf(data, a, kind)),
                    angleMemory.looks,
                    angleMemory.typical,
                    Date.now(),
                    kind,
                  )}
                  faces={heldFaces ?? {}}
                  words={lookWords[ru ? "ru" : "en"]}
                  time={format}
                />
              ) : undefined,
          };
        })
    : [];

  const nextPlate = (id: string) => (
    <button
      type="button"
      data-action="train-next"
      aria-keyshortcuts="Space"
      data-look="plate"
      data-weight="primary"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => {
        // The button goes with the result: the keyboard and a screen reader
        // move on to the next case's picture, not to the top of the page.
        surface.current
          ?.querySelector<HTMLElement>('[data-part="train-stage"]')
          ?.focus({ preventScroll: true });
        void next(id);
      }}
    >
      {limit && session.length >= limit ? only?.finish : t.next}
    </button>
  );
  const missedPlate = (
    <button
      type="button"
      data-action="train-missed"
      aria-keyshortcuts="M"
      data-look="toggle"
      data-label={t.missed}
      aria-pressed={missed}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={toggleMissed}
    >
      {t.missed}
    </button>
  );
  // A phone: what comes next, always the same plate at the foot. While the clock runs it
  // is a part of the surface, which stops wherever it is touched.
  const hand = (
    <div data-part="tr-actions" data-look="plates">
      {drill.phase === "stopped" ? (
        c && (
          <>
            {missedPlate}
            {nextPlate(c.id)}
          </>
        )
      ) : counting || (split && byPicture) ? (
        <span data-part="tr-press" data-look="plate" data-weight="primary">
          {drill.phase === "running" ? t.stop : t.recognised}
        </span>
      ) : (
        <div data-no-drill="" data-part="tr-start-place">
          {startPlate}
        </div>
      )}
    </div>
  );

  const activeContent = !loaded ? (
    <section data-part="tr-task" data-trainer="cube" data-phase="loading">
      <Preparing>{t.preparing}</Preparing>
    </section>
  ) : (
    <section
      ref={surface}
      data-part="train-drill"
      data-phase={drill.phase}
      data-show={byPicture ? "picture" : "scramble"}
      data-big={isBig(set) || undefined}
      data-case-id={shown?.caseId}
      onPointerDown={pointer("down")}
      onPointerMove={(event) => {
        const from = heldAt.current;
        if (!from || !event.isPrimary) return;
        const far = Math.hypot(event.clientX - from.x, event.clientY - from.y);
        if (far > (event.timeStamp - from.t < DRAG_WITHIN_MS ? 12 : DRAG_PX)) {
          heldAt.current = null;
          cancelHold();
        }
      }}
      onPointerUp={pointer("up")}
      onPointerCancel={(event) => {
        if (event.isPrimary) cancelHold();
      }}
      onPointerDownCapture={(event) => {
        pressedOn.current =
          event.target instanceof Element
            ? event.target.closest("button")
            : null;
      }}
      onClickCapture={(event) => {
        // A touch screen sends the tap's click where the finger is at its end: the tap
        // that stopped the clock must not press a control the stop has just put there.
        if (event.detail === 0 || !(event.target instanceof Element)) return;
        const button = event.target.closest("button");
        if (button && button !== pressedOn.current) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <Room>
        <div
          data-part="train-stage"
          tabIndex={-1}
          data-split={split || undefined}
        >
          {c && shown && byPicture && (
            <div
              data-part="train-picture"
              role="img"
              aria-label={
                pictureScramble?.picture === shown
                  ? pictureScramble.text
                  : failed
                    ? words.noScramble
                    : t.picture
              }
            >
              <Picture
                set={set}
                stickers={recolour(
                  topShown(stickersOf(set, c, shown.auf)),
                  shown.colour,
                )}
                arrows={drill.phase === "stopped"}
              />
            </div>
          )}
          {/* The picture is enough to start on: its scramble is only for the ear. */}
          {c && shown && byPicture && !result && (
            <p
              data-part="train-failed"
              role="status"
              inert={drill.phase === "running" || undefined}
            >
              {failed && <NoScramble words={words} again={failed.again} />}
            </p>
          )}
          {c && shown && !byPicture && (!result || (led && !atEnd)) && (
            // After a case on a smart cube, the next one's: its place is kept until it is made.
            <p
              data-part="train-scramble"
              data-next={result ? "" : undefined}
              data-ready={standing !== null}
              role={failed ? "status" : undefined}
              lang={failed || standing === null ? undefined : "en"}
            >
              {failed ? (
                <NoScramble words={words} again={failed.again} />
              ) : standing === null ? null : (
                standing.split(" ").map((move, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: positional moves.
                  <span key={i}>
                    {i > 0 && " "}
                    <span
                      data-move={kindOf(move)}
                      data-turned={
                        at === undefined || i > at
                          ? undefined
                          : i < at
                            ? "done"
                            : "now"
                      }
                    >
                      {move}
                    </span>
                  </span>
                ))
              )}
            </p>
          )}
          {result && upcoming && (
            <p data-part="tr-cube-says" role="status">
              {asked ?? "\u00a0"}
            </p>
          )}
          <output
            data-part="train-time"
            aria-live="off"
            data-missed={missed ? "" : undefined}
            data-faster={faster && !missed ? "" : undefined}
            data-hidden={counting && running === "hidden" ? "" : undefined}
          >
            {result ? (
              format(result.execMs)
            ) : counting ? (
              <DrillDigits drill={drill} running={running} />
            ) : (
              format(0)
            )}
            {counting && cube.lost && (
              <span data-part="tr-cube-lost" role="status">
                {smart.smart.lost}
              </span>
            )}
          </output>
          {/* Heard once the clock stops: the case and the time, not the running figures. */}
          <p data-part="train-said" aria-live="polite">
            {drill.phase === "stopped" && result && c
              ? `${labels.get(c.id) ?? c.label}, ${format(result.execMs)}`
              : ""}
          </p>
          {drill.phase === "stopped" && result && c ? (
            <div data-part="train-result" ref={resultRef}>
              {(result.recogMs !== null || typical !== null) && (
                <p data-part="train-numbers">
                  {result.recogMs !== null && (
                    <span>
                      {t.recognition} <b>{format(result.recogMs)}</b>
                    </span>
                  )}
                  {typical !== null && (
                    <span>
                      {t.median} <b>{format(typical)}</b>
                      {/* How far from the usual time, the sign said in words too. */}
                      {!missed && result.execMs !== typical && (
                        <span
                          data-part="train-delta"
                          data-faster={faster || undefined}
                        >
                          {` ${result.execMs < typical ? "−" : "+"}${format(
                            Math.abs(result.execMs - typical),
                          )}`}
                        </span>
                      )}
                    </span>
                  )}
                </p>
              )}
              <p data-part="train-answer">
                {/* From a scramble the case was not seen before: the answer shows it. */}
                {!byPicture && (
                  <span data-part="train-answer-picture" aria-hidden="true">
                    <Picture
                      set={set}
                      stickers={topShown(
                        lay === null
                          ? stickersAt(set, c, answerStart ?? undefined)
                          : stickersOf(set, c, lay),
                      )}
                      arrows
                    />
                  </span>
                )}
                <button
                  type="button"
                  data-part="train-label"
                  data-look="word"
                  data-no-drill
                  data-action="train-answer-case"
                  onClick={() => onOpenCase(c.id)}
                >
                  {labels.get(c.id) ?? c.label}
                  <Chevron />
                </button>
                {answerStart && (
                  <span>
                    {setupTurn && (
                      <span data-part="train-auf">{setupTurn} </span>
                    )}
                    <Alg moves={laid ?? answerStart.moves} />
                  </span>
                )}
              </p>
              {slip && <p data-part="tr-slip">{slip}</p>}
              {laid !== null && (
                <Letters
                  moves={laid.split(" ")}
                  t={learnWords[ru ? "ru" : "en"]}
                />
              )}
              {!phone && (
                <p data-part="train-after">
                  {nextPlate(c.id)}
                  {missedPlate}
                  {!onlyId && ids.length > 1 && ids.includes(c.id) && (
                    <button
                      type="button"
                      data-action="train-later"
                      title={
                        ru
                          ? "Вернуть случай через две попытки"
                          : "Repeat after two more cases"
                      }
                      data-look="toggle"
                      aria-pressed={queued}
                      data-label={ru ? "Повторить" : "Repeat"}
                      onClick={() => toggleLater(c.id)}
                    >
                      {ru ? "Повторить" : "Repeat"}
                    </button>
                  )}
                  {drillHint && (
                    <span data-part="gesture-hint" data-input="touch">
                      {words.gestures.hint.drill}
                    </span>
                  )}
                </p>
              )}
            </div>
          ) : (
            // While the clock runs a tap anywhere stops it: the hint's words, gone from
            // sight, take no finger either (2026-12-05: a tap on the unseen count opened
            // the results and left the clock running).
            <p data-part="train-hint" inert={counting || undefined}>
              {cube.view && (
                // Its line is there without a word too: the time over it never moves.
                <span
                  data-part="tr-cube-says"
                  data-first={summary.count === 0 || undefined}
                  role="status"
                >
                  {asked ?? "\u00a0"}
                </span>
              )}
              {!cube.view &&
                learns &&
                !byPicture &&
                ready &&
                summary.count === 0 && (
                  <span data-part="train-first">{t.firstScramble}</span>
                )}
              {hold &&
                !byPicture &&
                ready &&
                (learns || summary.count === 0) && (
                  <span data-part="train-hold">{hold}</span>
                )}
              {!phone &&
                !cube.view &&
                !split &&
                ready &&
                summary.count === 0 && (
                  <>
                    <span data-input="keys">{t.holdKey}</span>
                    {!plate && <span data-input="touch">{t.holdTouch}</span>}
                  </>
                )}
              {!phone && !cube.view && split && summary.count === 0 && (
                <>
                  <span data-input="keys">
                    {byPicture
                      ? t.splitHint.pictureKey
                      : t.splitHint.scrambleKey}
                  </span>
                  <span data-input="touch">
                    {byPicture
                      ? t.splitHint.pictureTouch
                      : t.splitHint.scrambleTouch}
                  </span>
                </>
              )}
              {repeating > 0 ? (
                <span data-part="train-session">{t.repeating(repeating)}</span>
              ) : (
                // Three cases in, the slowest of the sitting stand on a plate that brings
                // them back.
                summary.count >= 3 &&
                summary.slowest.length > 0 && (
                  <button
                    type="button"
                    data-action="train-repeat"
                    data-look="plate"
                    data-size="compact"
                    data-no-drill
                    aria-keyshortcuts="S"
                    title={`${t.repeatSlow} · S`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={repeatSlow}
                  >
                    {`${t.repeatSlow}: ${summary.slowest
                      .map(
                        (id) =>
                          labels.get(id) ??
                          cases.find((each) => each.id === id)?.label ??
                          id,
                      )
                      .join(", ")}`}
                  </button>
                )
              )}
            </p>
          )}
          {!phone && drill.phase !== "stopped" && foot}
        </div>
      </Room>
      {phone && hand}
    </section>
  );
  return (
    <>
      {loaded && only && (
        // The case it runs, in the list's words, and the plain way on to the pool.
        <p data-part="train-only">
          <span>
            {t.drillingCase(only.name)}
            {limit && (
              <span aria-live="polite" data-part="train-only-count">
                {session.length} / {limit}
              </span>
            )}
          </span>
          <button
            type="button"
            data-action="train-only-pool"
            data-look="plate"
            data-size="compact"
            onClick={onPool}
          >
            {only.finish ?? t.drillPool}
          </button>
        </p>
      )}

      {loaded && empty
        ? emptyContent
        : loaded && poolDone
          ? doneContent
          : activeContent}
      {/* Changing how the case is drawn must keep the setup panel and its focus. */}
      {!empty && !poolDone && (phone ? foot : setupPlate)}
      {loaded && (
        <p data-heard role="status">
          {poolDone ? rt.allDone : ""}
        </p>
      )}
      {resultsOpen && (
        <DrillResults
          rows={resultRows}
          slow={slowIn({ set, cases, choices }, attempts).slow}
          t={rt}
          summary={rt.pool(tally.done, tally.of)}
          tally={tally}
          format={format}
          onClose={() => setResultsOpen(false)}
          onOpen={(caseId) => {
            setResultsOpen(false);
            onOpenCase(caseId);
          }}
        />
      )}
    </>
  );
}
