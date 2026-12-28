import { frontsOf } from "@cubehaus/algs/cross";
import { type CrossColour, isCrossColour } from "@cubehaus/core";
import type { Face } from "@cubehaus/cube";
import { holdingFaces } from "@cubehaus/cube/holding";
import type { TrainerAttempt } from "@cubehaus/storage";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { AppView, createAppState } from "../app-state";
import { f2lCrossKey, holdingFor } from "../learn/held-for";
import { isFluent, storeOf } from "../learn/read";
import { Choice } from "../screens/Choice";
import { Moves } from "../screens/Timer";
import {
  dropAttempt,
  isKeptAttempt,
  keepAttempt,
  waitingAttempts,
} from "./attempt-journal";
import { exerciseChoice } from "./exercise";
import { choiceHolding, type FrontChoice, isFrontChoice } from "./fronts";
import {
  INSPECTION_LIMITS,
  type InspectionLimit,
  isInspectionLimit,
} from "./inspection";
import { type Figures, type LogSet, progressOf } from "./log";
import { createPlanKeeper, type PlanClient } from "./plan-client";
import { seeded } from "./plan-work";
import type { TrainerWords } from "./words";

export type App = ReturnType<typeof createAppState>;
export type TrainerProps = {
  app: App;
  view: AppView;
  t: TrainerWords;
};

export const TEST = import.meta.env.VITE_TEST_HOOKS === "1";

// A test build opened with `?test-seed=N` draws the same tasks every time, so a picture
// of a trainer can be compared with the one before.
const testSeed = TEST
  ? new URLSearchParams(location.search).get("test-seed")
  : null;
let drawn = testSeed === null ? 0 : Number(testSeed) || 1;
const fixed = testSeed === null ? null : seeded(drawn);
/** A seeded test build: its clocks stand still, so a picture of it can be compared. */
export const STILL = testSeed !== null;
/** A number in [0, 1): random, or the seed's sequence in a seeded test build. */
export const chance: () => number = fixed ?? Math.random;
/** The seed for the solver's next scramble, when the build is seeded. */
export const nextSeed = (): number | undefined =>
  testSeed === null ? undefined : drawn++;

const solver = createPlanKeeper(
  () =>
    new Worker(new URL("./plan-worker.ts", import.meta.url), {
      type: "module",
    }),
);

/** The solver's worker, started with the first trainer that asks and kept for the next. */
export function usePlanClient(): PlanClient {
  // Let go before the next exercise asks, which it does as it is laid out.
  useLayoutEffect(() => solver.use(), []);
  return solver.client;
}

/** Writes a choice, and drops it from the journal once the database has it. */
function keep(
  stored: NonNullable<ReturnType<App["storedSettings"]>>,
  key: string,
  journal: string,
  next: string,
) {
  void stored.set(key, next).then(() => {
    try {
      if (localStorage.getItem(journal) === next)
        localStorage.removeItem(journal);
    } catch {
      // Kept for the next read, which writes it again.
    }
  });
}

/**
 * One remembered choice (a stored setting). It is read when the database is open, not
 * before: until then there is no value (the trainer waits, as it does for its attempts),
 * so the default never stands in for a stored choice that has not been read yet. A
 * choice made in the meantime wins over what is read, and is written once there is
 * somewhere to write it. Without a database at all the default is the value. Until the
 * database has it, a choice is also kept in localStorage (as Learn's algorithm choices
 * are, db/alg-choices.ts), so a reload right after it does not lose it.
 */
export function useStored<T extends string>(
  app: App,
  view: AppView,
  key: string,
  fallback: T,
  valid: (value: string) => value is T,
): [T | null, (next: T) => void] {
  const stored = app.storedSettings();
  const opening = view.dbState === null;
  const [value, setValue] = useState<T | null>(null);
  // Counts the person's choices: a read begun before one does not replace it.
  const edits = useRef(0);
  // A choice made while there was nowhere to write it.
  const unwritten = useRef<T | null>(null);
  const journal = `cubehaus.pending-setting.${key}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key, its fallback and its check are fixed per call.
  useEffect(() => {
    const preset = exerciseChoice(key);
    if (preset !== undefined && valid(preset) && edits.current === 0) {
      setValue(preset);
      return;
    }
    if (!stored) {
      if (!opening) setValue((was) => was ?? fallback);
      return;
    }
    // A choice the database had not taken yet when the page went (a reload right after it).
    let pending: string | null = null;
    try {
      pending = localStorage.getItem(journal);
    } catch {
      // Then the database's copy is all there is.
    }
    if (unwritten.current === null && pending !== null && valid(pending))
      unwritten.current = pending;
    if (unwritten.current !== null) {
      const next = unwritten.current;
      unwritten.current = null;
      setValue((was) => was ?? next);
      keep(stored, key, journal, next);
      return;
    }
    let stale = false;
    const at = edits.current;
    void stored
      .get(key)
      .catch(() => null)
      .then((found) => {
        if (stale || edits.current !== at) return;
        setValue(found !== null && valid(found) ? found : fallback);
      });
    return () => {
      stale = true;
    };
  }, [stored, opening]);
  // Another tab beside this one: its choice passes through localStorage on its way.
  // biome-ignore lint/correctness/useExhaustiveDependencies: as above.
  useEffect(() => {
    const elsewhere = (event: StorageEvent) => {
      if (event.key !== journal || event.newValue === null) return;
      if (!valid(event.newValue)) return;
      edits.current++;
      setValue(event.newValue);
    };
    window.addEventListener("storage", elsewhere);
    return () => window.removeEventListener("storage", elsewhere);
  }, [journal]);
  const choose = useCallback(
    (next: T) => {
      edits.current++;
      setValue(next);
      try {
        localStorage.setItem(journal, next);
      } catch {
        // The database still takes it; only a reload before that loses it.
      }
      if (stored) keep(stored, key, journal, next);
      else unwritten.current = next;
    },
    [stored, key, journal],
  );
  return [value, choose];
}

/** A trainer's attempts: read when the database is open, added to as they are made. */
export function useAttempts(app: App, view: AppView, set: LogSet) {
  const store = app.trainer();
  const opening = view.dbState === null;
  const [attempts, setAttempts] = useState<TrainerAttempt[] | null>(null);
  const duringLoad = useRef<TrainerAttempt[] | null>(null);
  // Back from another tab, where the same exercise may have gone on: read again.
  const [looked, setLooked] = useState(0);
  useEffect(() => {
    const seen = () => {
      if (!document.hidden) setLooked((n) => n + 1);
    };
    // In a window beside this one nothing is hidden: an answer stored there is told of by
    // the entry it leaves in localStorage.
    const elsewhere = (event: StorageEvent) => {
      if (isKeptAttempt(event.key) && event.newValue === null)
        setLooked((n) => n + 1);
    };
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("storage", elsewhere);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("storage", elsewhere);
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `looked` asks for the list again.
  useEffect(() => {
    let stale = false;
    if (!store) {
      if (!opening) setAttempts([]);
      return;
    }
    const added: TrainerAttempt[] = [];
    duringLoad.current = added;
    void store.attempts(set).then((found) => {
      if (stale) return;
      duringLoad.current = null;
      // Answers the page closed on before the database had them.
      const stored = new Set(found.map((attempt) => attempt.id));
      const here = new Set(added.map((attempt) => attempt.id));
      for (const attempt of waitingAttempts(set)) {
        if (here.has(attempt.id)) continue;
        if (stored.has(attempt.id)) dropAttempt(attempt.id);
        else {
          found = [...found, attempt];
          void store
            .addAttempt(attempt)
            .then(() => dropAttempt(attempt.id))
            .catch(() => {});
        }
      }
      // X-cross and First Pair can be answered before the history comes back.
      if (added.length === 0) {
        const list = found;
        setAttempts((was) => (was?.length === list.length ? was : list));
        return;
      }
      const missing = new Set(added.map((attempt) => attempt.id));
      for (const attempt of found) missing.delete(attempt.id);
      setAttempts([
        ...found,
        ...added.filter((attempt) => missing.has(attempt.id)),
      ]);
    });
    return () => {
      stale = true;
      duringLoad.current = null;
    };
  }, [store, set, opening, looked]);
  const add = useCallback(
    (attempt: TrainerAttempt) => {
      duringLoad.current?.push(attempt);
      setAttempts((was) => [...(was ?? []), attempt]);
      if (!store) return;
      keepAttempt(attempt);
      void store
        .addAttempt(attempt)
        .then(() => dropAttempt(attempt.id))
        .catch(() => {});
    },
    [store],
  );
  /** An attempt kept already, its `scramble` written again (Cross's own length). */
  const rewrite = useCallback(
    (id: string, scramble: string) => {
      const change = (list: TrainerAttempt[]) =>
        list.map((attempt) =>
          attempt.id === id ? { ...attempt, scramble } : attempt,
        );
      // Rows kept while the history loads are the same list the load merges in.
      const loading = duringLoad.current;
      if (loading)
        loading.forEach((attempt, index) => {
          if (attempt.id === id) loading[index] = { ...attempt, scramble };
        });
      setAttempts((was) => (was ? change(was) : was));
      void store?.rewriteAttempt(id, { scramble }).catch(() => {});
    },
    [store],
  );
  /** An attempt kept already, said to have gone otherwise. */
  const mark = useCallback(
    (id: string, missed: boolean, grade: TrainerAttempt["grade"]) => {
      const loading = duringLoad.current;
      if (loading)
        loading.forEach((attempt, index) => {
          if (attempt.id === id) loading[index] = { ...attempt, missed, grade };
        });
      setAttempts(
        (was) =>
          was?.map((attempt) =>
            attempt.id === id ? { ...attempt, missed, grade } : attempt,
          ) ?? was,
      );
      void store?.markAttempt(id, { missed, grade }).catch(() => {});
    },
    [store],
  );
  return { attempts, add, rewrite, mark, kept: store !== null };
}

/** A colour as a small sticker, named for a screen reader. */
export function Swatch({ face, name }: { face: Face; name?: string }) {
  const style = { background: `var(--pz-${face})` };
  return name ? (
    <span data-part="tr-swatch" role="img" aria-label={name} style={style} />
  ) : (
    <span data-part="tr-swatch" aria-hidden="true" style={style} />
  );
}

/** One figure of how it is going: its name, quiet, and the figure in the ink. */
export const Figure = ({ name, value }: { name: string; value: string }) => (
  <span data-part="tr-figure">
    {name} <b>{value}</b>
  </span>
);

/** Fewer attempts than this say nothing of how it is going. */
export const ENOUGH = 5;

/** How it is going, in one line: the last twenty, each figure apart from the next. */
export function ProgressLine({
  attempts,
  caseId,
  t,
  say,
  more = [],
}: {
  attempts: readonly TrainerAttempt[] | null;
  caseId?: string;
  t: TrainerWords;
  say: (figures: Figures) => string[];
  /** Figures of the trainer's own after the two runs (Cross: its lengths). */
  more?: readonly string[];
}) {
  if (!attempts) return <p data-part="tr-progress" />;
  const { recent } = progressOf(attempts, caseId);
  const said = recent && recent.count >= ENOUGH ? recent : null;
  return (
    <p
      data-part="tr-progress"
      data-tries={recent?.count}
      data-right={recent ? Math.round(recent.rate * 100) : undefined}
    >
      {said && (
        <span>
          {t.recent(said.count)}:
          {say(said).map((figure) => (
            <Fragment key={figure}>
              {" "}
              <b>{figure}</b>
            </Fragment>
          ))}
        </span>
      )}
      {said && more.length > 0 && <span data-part="tr-progress-break" />}
      {more.map((line) => (
        <span key={line} data-part="tr-progress-more">
          {line}
        </span>
      ))}
    </p>
  );
}

/**
 * The task on the screen: the one loaded, or while the next one loads (a new level, the
 * next scramble), the one before it. The screen keeps its shape and its controls, so a
 * key pressed on the level row in that moment is heard, and only the task itself stands
 * busy (`aria-busy`, `inert`) until the new one comes. Null only before the first.
 */
export function useShownTask<T>(task: T | null): T | null {
  const last = useRef<T | null>(null);
  if (task) last.current = task;
  return task ?? last.current;
}

/**
 * The task's scramble. While the next task loads, the old scramble stays in the line
 * unseen, so the line keeps its height and its text is not taken for the new one, and
 * the loading word is drawn in its place (trainers.css).
 */
export function TaskScramble({
  text,
  loading,
  t,
  now,
}: {
  text: string;
  loading: boolean;
  t: TrainerWords;
  /** The move to make next, on a connected cube. */
  now?: number | undefined;
}) {
  // Each move in its kind's colour, by the timer's own rule (`Moves`, DESIGN.md section 4).
  return loading ? (
    <p data-part="tr-scramble" data-loading="" data-word={t.loading}>
      <span data-part="tr-stale" aria-hidden="true">
        <Moves line={text} event="333" upto={null} />
      </span>
    </p>
  ) : (
    <p data-part="tr-scramble" lang="en">
      <Moves line={text} event="333" upto={null} now={now} />
    </p>
  );
}

/**
 * How to turn the scramble, for the first task of an exercise: with the timer's own colours,
 * and then how the picture and the answers hold the cube.
 */
export const howToScramble = (holding: string, t: TrainerWords): string => {
  const { U, F } = holdingFaces(holding);
  return t.c.say.ready(
    [t.colour.U, t.colour.F],
    holding === "UF" ? null : [t.colour[U], t.colour[F]],
  );
};

/** The cube as F2L is held: the person's own way, on the cross colour chosen for F2L. */
export function useF2lHolding(app: App, view: AppView) {
  const [cross] = useStored<CrossColour | "own">(
    app,
    view,
    f2lCrossKey,
    "own",
    (value): value is CrossColour | "own" =>
      value === "own" || isCrossColour(value),
  );
  return {
    holding: holdingFor(
      view.settings.holding,
      "f2l",
      cross === "own" ? null : cross,
    ),
    loaded: cross !== null,
  };
}

/**
 * Whether the person still learns, by the pace of their solves; null until that is read.
 * What it decides (how moves are written) waits for it.
 */
export function useLearns(view: AppView): boolean | null {
  const [learns, setLearns] = useState<boolean | null>(null);
  const opening = view.dbState === null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked once the database is there.
  useEffect(() => {
    if (opening) return;
    let stale = false;
    void isFluent(storeOf(view))
      .catch(() => false)
      .then((fluent) => {
        if (!stale) setLearns(!fluent);
      });
    return () => {
      stale = true;
    };
  }, [opening]);
  return learns;
}

/** Focus goes to the task's main action when the task changes, if it was in the task. */
export function useFocusOn(key: string) {
  const target = useRef<HTMLButtonElement>(null);
  const first = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the key changes.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    // The main plate is plain to see (filled with the ink): the page's own focus on it
    // draws no ring, the next Tab does.
    target.current?.focus({
      preventScroll: true,
      focusVisible: false,
    } as FocusOptions);
  }, [key]);
  return target;
}

/**
 * The inspection's length (DESIGN.md section 14c): the app's menu plate, as a time limit
 * is (section 17c), remembered per trainer under `key`. I steps through the lengths.
 */
export function useInspectionLimit(app: App, view: AppView, key: string) {
  return useStored<InspectionLimit>(app, view, key, "15", isInspectionLimit);
}

export function InspectionChoice({
  value,
  onChange,
  t,
}: {
  value: InspectionLimit;
  onChange(next: InspectionLimit): void;
  t: TrainerWords;
}) {
  return (
    <Choice
      value={value}
      data-look="menu"
      data-size="compact"
      data-action="tr-limit"
      data-limit={value}
      aria-label={t.x.inspection}
      aria-keyshortcuts="I"
      title={`${t.x.inspection} · I`}
      onChange={(next) => onChange(next as InspectionLimit)}
    >
      {INSPECTION_LIMITS.map((id) => (
        <option key={id} value={id}>
          {t.x.limitShort(id)}
        </option>
      ))}
    </Choice>
  );
}

/**
 * The front typed moves start from (DESIGN.md section 14c, *From which front*): `any` (the
 * moves find it) or a colour, remembered once for every trainer that takes typed moves.
 */
export function useFrontChoice(app: App, view: AppView) {
  return useStored<FrontChoice>(
    app,
    view,
    "trainers.typedFront",
    "any",
    isFrontChoice,
  );
}

/** The four colours of a front, in their order around the cube: one square for any of them. */
function AnyFront({ holding }: { holding: string }) {
  return (
    <span data-part="tr-any-front" aria-hidden="true">
      {/* Clockwise from the top left, in their order around the cube. */}
      {[0, 1, 3, 2].map((at) => {
        const face = frontsOf(holding)[at]?.[1] as Face;
        return <Swatch key={face} face={face} />;
      })}
    </span>
  );
}

/**
 * The square at the left of a moves field: the front the typed moves were read from once
 * taken (`found`), before that the one chosen, and a press opens the choice of `Any` and
 * the four fronts of `holding`'s bottom.
 */
export function FrontPick({
  holding,
  choice,
  found,
  onChange,
  t,
}: {
  holding: string;
  choice: FrontChoice;
  found: string | null;
  onChange(next: FrontChoice): void;
  t: TrainerWords;
}) {
  const fixed = choiceHolding(holding, choice);
  const value = fixed ? (fixed[1] as FrontChoice) : "any";
  // A front fixed since the moves were read stands until they are read again.
  const shown = found && (!fixed || fixed === found) ? found : fixed;
  const fronts = frontsOf(holding).map((each) => each[1] as Face);
  const named = shown ? t.x.inFront(t.colour[shown[1] as Face]) : t.x.anyFront;
  return (
    <Choice
      value={value}
      data-action="tr-front-pick"
      data-look="plate"
      data-size="compact"
      data-front={shown ? shown[1] : "any"}
      aria-label={`${t.x.startFront}: ${named}`}
      title={t.x.startFront}
      face={
        shown ? (
          <Swatch face={shown[1] as Face} />
        ) : (
          <AnyFront holding={holding} />
        )
      }
      marks={{
        any: <AnyFront holding={holding} />,
        ...Object.fromEntries(
          fronts.map((face) => [face, <Swatch key={face} face={face} />]),
        ),
      }}
      onChange={(next) => {
        if (isFrontChoice(next)) onChange(next);
      }}
    >
      <option value="any">{t.x.anyFront}</option>
      {fronts.map((face) => (
        <option key={face} value={face}>
          {t.x.inFront(t.colour[face])}
        </option>
      ))}
    </Choice>
  );
}
