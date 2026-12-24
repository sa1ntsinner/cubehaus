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
  slotAlg,
  slotOf,
  type TrainerCaseData,
  turnScramble,
  turnTop,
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
import type { createAppState } from "../app-state";
import { aimAngle, drillMemory, nextDrillCase } from "../drill-angles";
import {
  type DrillWalk,
  pickOther,
  type SessionEntry,
  sessionSummary,
  walkBack,
  walkForward,
  walkPush,
} from "../drill-session";
import { HINT_GAP } from "../gesture-hints";
import { strayControl } from "../input/focus-intent";
import { learnGesture, nudge, takeHint } from "../input/hint-store";
import { isTouchScreen } from "../input/touch-screen";
import { DEFAULT_SWIPE, useSwipe } from "../input/use-swipe";
import type { Action } from "../keys/engine";
import { Help } from "../keys/Help";
import { Letters } from "../learn/Acts";
import { caseView, plainMoves } from "../learn/algs";
import { keepsTurn } from "../learn/case-moves";
import { learnWords } from "../learn/words";
import {
  createTrainingClient,
  type TrainingClient,
  type WorkerLike,
} from "../scramble/training-client";
import { readSession, writeSession } from "../session-keep";
import type { Settings } from "../settings";
import type { Text } from "../text";
import {
  type AlgChoices,
  type Drill,
  type DrillEvent,
  drillStep,
  myAlg,
  plainCaseId,
  plainSet,
  showCase,
  type TrainSet,
  takeFirstCase,
  unmeasured,
} from "../train-state";
import { laidAt } from "../trainers/as-scrambled";
import {
  decodeDrill,
  delayCase,
  drawDelayed,
  type Later,
  leadFor,
  type Position,
} from "../trainers/drill-resume";
import { isExercise } from "../trainers/exercise";
import { LookCells } from "../trainers/LookBoard";
import { lookFigures } from "../trainers/look-memory";
import { lookWords } from "../trainers/look-words";
import {
  Foot,
  Room,
  StartPlate,
  usePhone,
  useSideways,
} from "../trainers/Round";
import { Setup, SetupRow } from "../trainers/Setup";
import { takeCubeCase } from "../trainers/trainers-return";
import { Alg, kindOf, startIn } from "./AlgChoice";
import {
  Held,
  isF2l,
  isLastSlot,
  isTwo,
  Picture,
  stickersAt,
  stickersOf,
} from "./case-picture";
import { DrillDigits } from "./DrillDigits";
import { DrillResults } from "./DrillResults";
import { resultsWords } from "./drill-results-words";
import { isGrouped } from "./grouped-sets";
import { Segmented } from "./Segmented";
import { Switch } from "./Switch";
import "../design/safe-area.css";
import "../design/sheet.css";
import "../design/train.css";
import "../input/train-behavior.css";
import { Chevron } from "./Chevron";

type App = ReturnType<typeof createAppState>;
const isBig = (set: TrainSet) => bigSize(set) !== null;
/** Sets whose drill scrambles come with their data. */
const shipsScrambles = (set: TrainSet) =>
  isTwo(set) || isBig(set) || set === "cmll" || set === "sb" || isGrouped(set);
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
  useLayoutEffect(() => {
    // Esc and ? close the list first, before the trainer hears them.
    function key(event: KeyboardEvent) {
      if (event.key !== "Escape" && event.key !== "?") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    }
    window.addEventListener("keydown", key, { capture: true });
    return () => window.removeEventListener("keydown", key, { capture: true });
  }, [onClose]);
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
  const [pictureScramble, setPictureScramble] = useState<{
    picture: Shown;
    text: string;
  } | null>(null);
  const client = useRef<TrainingClient | null>(null);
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
  // Each case's scramble shown last: the next one for it is another.
  const lastScramble = useRef(new Map<string, string>());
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
      client.current?.close();
    },
    [],
  );

  const next = useCallback(
    async (last: string | null, skip = false) => {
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
      const draw = ++sequence.current;
      drawing.current = true;
      const { rows: current } = live.current;
      const now = Date.now();
      const restore = last === null ? recovery.current : null;
      recovery.current = null;
      setQueued(false);
      let id: string | null;
      // What still wants drilling today, read after the last attempt is written.
      let left: Set<string> | null = null;
      if (!within && !over.current && repeat.current.length === 0 && !restore) {
        const written = await writes.current;
        if (draw !== sequence.current) return;
        left = new Set(
          poolToday(
            judgeNow.current(
              written
                ? [
                    ...written.before,
                    { ...written.attempt, missed: missedNow.current },
                  ]
                : live.current.attempts,
              current,
            ),
          ).left,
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
      const wanted = (caseId: string) => left === null || left.has(caseId);
      if (restore) {
        id = restore.caseId;
      } else if (onlyId) {
        id = onlyId;
      } else if (repeat.current.length > 0) {
        // The sitting's slow ones, asked for again, each once.
        id = repeat.current.shift() as string;
        setRepeating(repeat.current.length);
      } else {
        // The memory model's choice among the cases wanted today (drill-angles.ts): a
        // missed case soon again, every case in turn, new ones steadily, the rest by need.
        // With Mine, the cases added; with All, the whole set.
        const candidates =
          within || whole ? pool : current.map((r) => r.caseId);
        const scheduled = new Set(later.current.map((x) => x.id));
        const delayed = drawDelayed(
          later.current,
          candidates.filter((x) => wanted(x) || scheduled.has(x)),
        );
        later.current = delayed.pending;
        id =
          delayed.next ??
          nextDrillCase({
            ids: delayed.allowed,
            memory: drillMemory(live.current.attempts, caseById, kind),
            last,
            now,
            rng: drillChance,
            newEvery: whole ? 1 : 3,
          });
      }
      let data: TrainerCaseData | undefined;
      if (loadCase) {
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
      // A last-slot case's pair stands where its insert wants it: no U turn before. The
      // last two centres and edges of a big cube are held as their algorithm starts too.
      const held = isLastSlot(set) || (isBig(set) && set !== "four-parity");
      // A last-layer case: the angle it is met at, from the memory of each of its looks.
      const known = data ?? caseById.get(id ?? "");
      const aim =
        kind && known && id
          ? aimAngle({
              c: known,
              kind,
              memory: drillMemory(live.current.attempts, caseById, kind),
              attempts: live.current.attempts,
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
      setShown(picture);
      if (byPicture) walk.current = walkPush(walk.current, picture);
      // The first case of a sitting comes up on arrival, unasked: its wait is not reading.
      moveDrill(showCase(byPicture, split, last !== null));
      const showScramble = (written: string) => {
        // On the real cube the top is turned at the end so the case stands at the angle
        // chosen; the angle kept is the one the scramble makes.
        let text = written;
        let met = picture.auf;
        if (!byPicture && kind && known) {
          const from = angleFromScramble(known, written, kind);
          if (from !== null && aim !== null) {
            text = turnTop(written, aim - from);
            met = angleFromScramble(known, text, kind) ?? aim;
          } else if (from !== null) met = from;
        }
        if (byPicture) setPictureScramble({ picture, text });
        else {
          const entry = { ...picture, auf: met, scramble: text };
          setShown(entry);
          walk.current = walkPush(walk.current, entry);
        }
      };
      if (shipsScrambles(set)) {
        // The 2×2's and CMLL's scrambles come with the data, each one leading to its case;
        // never the one this case had last, while it has another.
        const list = (data ?? cases.find((c) => c.id === id))?.scrambles ?? [];
        const picked = byPicture
          ? list[auf % list.length]
          : pickOther(list, lastScramble.current.get(caseId), Math.random);
        if (picked !== undefined) {
          lastScramble.current.set(caseId, picked);
          showScramble(turnScramble(picked, colour));
        }
        return;
      }
      client.current ??= createTrainingClient(
        () =>
          new Worker(
            new URL("../scramble/training-worker.ts", import.meta.url),
            {
              type: "module",
            },
          ) as unknown as WorkerLike,
      );
      // Another slot's scramble is its front right case's, renamed for the slot (seen
      // after a y turn, or in the mirror).
      const at = slotOf(set);
      const other = at !== null && at !== "fr";
      // A one-handed set's cases are PLL's or OLL's own: their scrambles.
      const request = {
        kind:
          at !== null
            ? ("f2l" as const)
            : (plainSet(set) as
                | "pll"
                | "oll"
                | "coll"
                | "ls-right"
                | "ls-front"),
        caseIds: [other ? `f2l-${id.slice(-4)}` : plainCaseId(set, id)],
      } as const;
      const ask = () =>
        (client.current as TrainingClient)
          .requestTraining({ request }, draw)
          .catch(() => null);
      let result = await ask();
      // Never the scramble this case had last.
      if (
        result &&
        draw === sequence.current &&
        result.scramble === lastScramble.current.get(caseId)
      )
        result = await ask();
      if (!result || draw !== sequence.current) return;
      lastScramble.current.set(caseId, result.scramble);
      // Written for the cube as it is held while solving: the case comes up on the top
      // layer in the hand that scrambles it, with no turning over afterwards.
      showScramble(
        turnScramble(
          other ? slotAlg(result.scramble, at) : result.scramble,
          colour,
        ),
      );
    },
    [
      byPicture,
      split,
      whole,
      pool,
      set,
      cases,
      loadCase,
      moveDrill,
      kind,
      caseById,
      onlyId,
      limit,
      onPool,
      within,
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

  // The picture's first frame starts recognition. Keyed on the case shown only: a key
  // pressed before that frame must not cancel it.
  const shownRef = useRef(shown);
  shownRef.current = shown;
  useLayoutEffect(() => {
    if (!shown || !byPicture) return;
    const frame = requestAnimationFrame((at) => {
      if (shownRef.current !== shown) return;
      moveDrill(drillStep(drillNow.current, { type: "shown", at }));
    });
    return () => cancelAnimationFrame(frame);
  }, [shown, byPicture, moveDrill]);

  // Writes for the attempt on screen run one after another: a quick M right after the
  // stop waits for the attempt to be stored, then marks it.
  const writes = useRef<Promise<Saved | null>>(Promise.resolve(null));
  const missedNow = useRef(false);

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
        before,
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
            done.before,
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

  const ready = shown !== null && (byPicture || shown.scramble !== null);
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

  useLayoutEffect(() => {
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
    pool.length > 0,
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
      {plate && (
        <StartPlate
          label={ready ? t.start : t.preparing}
          onStart={(at, down) => step({ type: "start", down, at })}
        />
      )}
      {head ?? (!only && !within && poolChoice)}
      <Setup label={t.setUp}>
        {setup}
        {head && !only && !within && poolChoice && (
          <SetupRow label={t.pool}>{poolChoice}</SetupRow>
        )}
        {rows1}
      </Setup>
    </div>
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

  const c = shown?.data ?? cases.find((x) => x.id === shown?.caseId);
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
  const before = saved?.before ?? attempts;
  const typical = result && c ? caseMedian(before, c.id) : null;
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
          <StartPlate
            label={ready ? t.start : t.preparing}
            onStart={(at, down) => step({ type: "start", down, at })}
          />
        </div>
      )}
    </div>
  );

  const activeContent = (
    <section
      ref={surface}
      data-part="train-drill"
      data-phase={drill.phase}
      data-show={byPicture ? "picture" : "scramble"}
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
                  : t.preparing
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
          {c && shown && !byPicture && !result && (
            <p data-part="train-scramble" data-ready={shown.scramble !== null}>
              {shown.scramble === null
                ? t.preparing
                : shown.scramble.split(" ").map((move, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: positional moves.
                    <span key={i}>
                      {i > 0 && " "}
                      <span data-move={kindOf(move)}>{move}</span>
                    </span>
                  ))}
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
              {learns && !byPicture && ready && summary.count === 0 && (
                <span data-part="train-first">{t.firstScramble}</span>
              )}
              {hold &&
                !byPicture &&
                ready &&
                (learns || summary.count === 0) && (
                  <span data-part="train-hold">{hold}</span>
                )}
              {!phone && !split && ready && summary.count === 0 && (
                <>
                  <span data-input="keys">{t.holdKey}</span>
                  {!plate && <span data-input="touch">{t.holdTouch}</span>}
                </>
              )}
              {!phone && split && summary.count === 0 && (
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
      {phone && foot}
    </section>
  );
  return (
    <>
      {only && (
        // The case it runs, in the list's words, and the plain way on to the pool.
        <p data-part="train-only">
          <span>
            {t.drillingCase(only.name)}
            {limit && (
              <span aria-live="polite">
                {" "}
                · {session.length} / {limit}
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

      {empty ? emptyContent : poolDone ? doneContent : activeContent}
      <p data-heard role="status">
        {poolDone ? rt.allDone : ""}
      </p>
      {resultsOpen && (
        <DrillResults
          rows={resultRows}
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
