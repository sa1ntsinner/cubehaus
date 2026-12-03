import type { Face } from "@cubehaus/cube";
import type { TrainerAttempt } from "@cubehaus/storage";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppView, createAppState } from "../app-state";
import type { WorkerLike } from "../scramble/training-client";
import { type Figures, type LogSet, progressOf } from "./log";
import { createPlanClient, type PlanClient } from "./plan-client";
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

/** The solver's worker, started with the first trainer that asks and ended with it. */
export function usePlanClient(): PlanClient {
  const client = useRef<PlanClient | null>(null);
  client.current ??= createPlanClient(
    () =>
      new Worker(new URL("./plan-worker.ts", import.meta.url), {
        type: "module",
      }) as unknown as WorkerLike,
  );
  useEffect(
    () => () => {
      client.current?.close();
      client.current = null;
    },
    [],
  );
  return client.current;
}

/**
 * One remembered choice (a stored setting). It is read when the database is open, not
 * before: until then there is no value (the trainer waits, as it does for its attempts),
 * so the default never stands in for a stored choice that has not been read yet. A
 * choice made in the meantime wins over what is read, and is written once there is
 * somewhere to write it. Without a database at all the default is the value.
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
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key, its fallback and its check are fixed per call.
  useEffect(() => {
    if (!stored) {
      if (!opening) setValue((was) => was ?? fallback);
      return;
    }
    if (unwritten.current !== null) {
      void stored.set(key, unwritten.current);
      unwritten.current = null;
      return;
    }
    let stale = false;
    const at = edits.current;
    void stored.get(key).then((found) => {
      if (stale || edits.current !== at) return;
      setValue(found !== null && valid(found) ? found : fallback);
    });
    return () => {
      stale = true;
    };
  }, [stored, opening]);
  const choose = useCallback(
    (next: T) => {
      edits.current++;
      setValue(next);
      if (stored) void stored.set(key, next);
      else unwritten.current = next;
    },
    [stored, key],
  );
  return [value, choose];
}

/** A trainer's attempts: read when the database is open, added to as they are made. */
export function useAttempts(app: App, view: AppView, set: LogSet) {
  const store = app.trainer();
  const opening = view.dbState === null;
  const [attempts, setAttempts] = useState<TrainerAttempt[] | null>(null);
  useEffect(() => {
    let stale = false;
    if (!store) {
      if (!opening) setAttempts([]);
      return;
    }
    void store.attempts(set).then((found) => {
      if (!stale) setAttempts(found);
    });
    return () => {
      stale = true;
    };
  }, [store, set, opening]);
  const add = useCallback(
    (attempt: TrainerAttempt) => {
      setAttempts((was) => [...(was ?? []), attempt]);
      void store?.addAttempt(attempt).catch(() => {});
    },
    [store],
  );
  return { attempts, add, kept: store !== null };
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

/** How it is going, in one line: the last twenty and the twenty before. */
export function ProgressLine({
  attempts,
  caseId,
  t,
  say,
}: {
  attempts: readonly TrainerAttempt[] | null;
  caseId?: string;
  t: TrainerWords;
  say: (figures: Figures) => string[];
}) {
  if (!attempts) return <p data-part="tr-progress" />;
  const { recent, before } = progressOf(attempts, caseId);
  if (!recent) return <p data-part="tr-progress" />;
  return (
    <p data-part="tr-progress">
      <span>
        {t.recent(recent.count)}: {say(recent).join(" · ")}
      </span>
      {before && before.count >= 5 && (
        <span>
          {t.before}: {say(before).join(" · ")}
        </span>
      )}
    </p>
  );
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
    target.current?.focus({ preventScroll: true });
  }, [key]);
  return target;
}
