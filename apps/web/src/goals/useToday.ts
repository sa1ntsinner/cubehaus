import { eventInfo, isEventId } from "@cubehaus/core";
import type { Store } from "@cubehaus/storage";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppView } from "../app-state";
import { dayOfMs, dayRange } from "./model";
import { readToday, type TodayModel } from "./read";

export const storeOf = (view: AppView): Store | null =>
  view.dbState?.kind === "memory" || view.dbState?.kind === "persistent"
    ? view.dbState.store
    : null;

// Reads write the kept days, and the page writes the plan and the rest mark: one at a
// time, in the order asked, so a read never writes over a rest mark set while it ran.
let turn: Promise<unknown> = Promise.resolve();
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = turn.then(work, work);
  turn = next.catch(() => undefined);
  return next;
}

/**
 * The day's goals, counted live (read.ts): read when asked for, again a moment after the
 * solves change (never per solve while the timer runs: `delay`), when the page comes back,
 * and at local midnight. Nothing here is on the timer's path: a count is a read of the
 * database after the solve is saved. `paused` holds the reads (the timer under a screen).
 */
export function useToday(
  view: AppView,
  {
    history,
    delay,
    paused = false,
  }: { history: boolean; delay: number; paused?: boolean },
): { model: TodayModel | null; reload: () => Promise<void> } {
  const store = storeOf(view);
  // Inspection's goal is measured only with inspection on: the open session's setting, and
  // a puzzle that has it (blindfolded events and Fewest Moves do not).
  const event = view.current?.event;
  const inspectionOn =
    view.settings.inspection === "official" &&
    (!event || !isEventId(event) || eventInfo(event).inspectionMs !== null);
  const [model, setModel] = useState<TodayModel | null>(null);
  const asked = useRef(0);
  const reload = useCallback(async () => {
    if (!store) return;
    const ask = ++asked.current;
    try {
      const next = await inTurn(() =>
        readToday(store, { history, inspectionOn }),
      );
      if (ask === asked.current) setModel(next);
    } catch {
      // A read that fails leaves what is shown.
    }
  }, [store, history, inspectionOn]);

  // The solves, the sessions and the open session say when to count again.
  const rows = view.rows;
  const sessions = view.sessions;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rows and sessions say when to count again.
  useEffect(() => {
    if (paused || !store) return;
    const timer = setTimeout(() => void reload(), model ? delay : 0);
    return () => clearTimeout(timer);
  }, [reload, paused, store, rows, sessions]);

  const day = model?.today;
  useEffect(() => {
    if (paused) return;
    const again = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    // A new day: its goals start at nothing.
    const [, midnight] = dayRange(day ?? dayOfMs(Date.now()));
    const turn = setTimeout(again, midnight - Date.now() + 500);
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
      clearTimeout(turn);
    };
  }, [reload, paused, day]);

  return { model, reload };
}

const PLANNED = "cubehaus.planned";
/**
 * Whether the person has a plan for their days. Remembered, so that the timer's pictures
 * stand in their places before the database is read.
 */
export function usePlanned(model: TodayModel | null): boolean {
  const [before] = useState(() => {
    try {
      return localStorage.getItem(PLANNED) === "1";
    } catch {
      return false;
    }
  });
  const planned = model ? model.goals.length > 0 : before;
  useEffect(() => {
    if (!model) return;
    try {
      if (planned) localStorage.setItem(PLANNED, "1");
      else localStorage.removeItem(PLANNED);
    } catch {
      // Then it comes with the database.
    }
  }, [model, planned]);
  return planned;
}
