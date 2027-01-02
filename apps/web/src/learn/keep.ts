import { gradeOf, newCard, review } from "@cubehaus/algs/trainer";
import { newId } from "@cubehaus/core";
import type { TrainerAttempt, TrainerCase } from "@cubehaus/storage";
import { drillChangeWritten, noteDrillChange } from "../db/drill-journal";
import type { Know, Said, Try } from "./know";
import { saidNow, writeUndone, writeWords } from "./know-store";
import type { App } from "./read";

/**
 * A try on the person's own cube, kept as every drill's attempt is: in the same table,
 * with the grade its time gives, and the case in turn from then on with its schedule
 * moved. `scramble` is the setup it was made from.
 */
export function tryOf(input: {
  set: string;
  caseId: string;
  ms: number;
  worked: boolean;
  setup: string;
  before: readonly Try[];
}): TrainerAttempt {
  const { set, caseId, ms, worked, setup, before } = input;
  return {
    id: newId(),
    setId: set,
    caseId,
    mode: "scramble",
    auf: 0,
    scramble: setup,
    recogMs: null,
    execMs: Math.round(ms),
    split: false,
    missed: !worked,
    // Made without the clock: there is no time to judge it by.
    grade: ms > 0 || !worked ? gradeOf(ms, !worked, before, caseId) : "good",
    at: Date.now(),
  };
}

let writes: Promise<unknown> = Promise.resolve();
const queue = <T>(write: () => Promise<T>): Promise<T> => {
  const done = writes.then(write, write);
  writes = done.catch(() => undefined);
  return done;
};
/** Resolves when what was marked and tried so far is in the database. */
export const settled = () => writes.then(() => undefined);

/** A case's schedule as it was before the try kept last: what telling it again starts from. */
let before: {
  id: string;
  /** `set/case`. */
  of: string;
  card: Awaited<ReturnType<typeof newCard>>["card"];
  /** Null for a case that was not in turn. */
  row: TrainerCase | null;
} | null = null;

export function keepTry(
  app: App,
  attempt: TrainerAttempt,
  /** What is understood has no schedule: it is not one case but any. */
  scheduled = true,
): Promise<void> {
  const store = app.trainer();
  if (!store) return Promise.resolve();
  return queue(async () => {
    await store.addAttempt(attempt);
    if (!scheduled) return;
    const { setId, caseId, grade, at } = attempt;
    const row = (await store.cases(setId)).find((c) => c.caseId === caseId);
    const card = row?.card ?? (await newCard(caseId, at)).card;
    before = {
      id: attempt.id,
      of: `${setId}/${caseId}`,
      card,
      row: row ?? null,
    };
    await store.putCase({
      setId,
      caseId,
      ...(await review(card, grade, at)),
    });
  });
}

/**
 * The try kept last, its answer taken back: the case is as it was before it, with its
 * schedule, until the answer is given again.
 */
export function takeBackTry(
  app: App,
  { id, setId, caseId }: TrainerAttempt,
): Promise<void> {
  const store = app.trainer();
  if (!store) return Promise.resolve();
  return queue(async () => {
    await writeUndone(app.storedSettings(), id, true);
    if (before?.id !== id) return;
    if (before.row) await store.putCase(before.row);
    else await store.removeCase(setId, caseId);
  });
}

/** The try kept last, told again: the other answer, and the schedule that follows from it. */
export function changeTry(
  app: App,
  attempt: TrainerAttempt,
  scheduled = true,
): Promise<void> {
  const store = app.trainer();
  if (!store) return Promise.resolve();
  return queue(async () => {
    const { id, setId, caseId, missed, grade, at } = attempt;
    await store.markAttempt(id, { missed, grade });
    await writeUndone(app.storedSettings(), id, false);
    if (!scheduled || before?.id !== id) return;
    await store.putCase({
      setId,
      caseId,
      ...(await review(before.card, grade, at)),
    });
  });
}

/**
 * Many things marked at once, until another word is tapped or the app is closed: leaving
 * the page does not take the Undo away.
 */
export type ManyMarked = {
  /** The page it was done on. */
  where: string;
  ids: readonly string[];
  as: Know;
  at: number;
  /** What the things were before. */
  was: { said: ReadonlyMap<string, Said>; inTurn: ReadonlySet<string> };
  undo(tried?: ReadonlySet<string>): Promise<void>;
};
let many: { of: ManyMarked; store: unknown } | null = null;
export const manyMarked = (app: App, where: string): ManyMarked | null =>
  many?.of.where === where && many.store === app.trainer() ? many.of : null;
export function markMany(
  app: App,
  where: string,
  set: string,
  ids: readonly string[],
  as: Know,
  was: ManyMarked["was"],
): Said {
  const { said, undo } = mark(app, set, ids, as, was.said, was.inTurn);
  const of = {
    where,
    ids,
    as,
    at: said.at,
    was,
    undo: (tried?: ReadonlySet<string>) => {
      if (many?.of === of) many = null;
      return undo(tried);
    },
  };
  many = { of, store: app.trainer() };
  return said;
}

/**
 * A word tapped for some things of a set. New takes them out of turn, the other two keep
 * them in it, as the ticks of the older builds did; no attempt is touched. Gives back
 * the way to undo it.
 */
export function mark(
  app: App,
  set: string,
  ids: readonly string[],
  as: Know,
  was: ReadonlyMap<string, Said>,
  inTurn: ReadonlySet<string>,
): { said: Said; undo(tried?: ReadonlySet<string>): Promise<void> } {
  many = null;
  // A word tapped after an answer stands: taking the answer back leaves the case in turn
  // or out of it as the word has it.
  void queue(async () => {
    if (before && ids.some((id) => before?.of === `${set}/${id}`))
      before = null;
  });
  const said = saidNow(as);
  const stored = app.storedSettings();
  const turn = (added: readonly string[], removed: readonly string[]) => {
    const store = app.trainer();
    if (!store || added.length + removed.length === 0) return Promise.resolve();
    const noted = noteDrillChange({
      set,
      added: [...added],
      removed: [...removed],
    });
    return queue(async () => {
      const at = Date.now();
      const cards = await Promise.all(
        added.map(async (caseId) => ({
          caseId,
          ...(await newCard(caseId, at)),
        })),
      );
      await store.setCaseMembership(set, cards, removed);
      drillChangeWritten(noted);
    });
  };
  void writeWords(stored, set, new Map(ids.map((id) => [id, said]))).catch(
    () => undefined,
  );
  const scheduled = !set.startsWith("tr-");
  const cases = scheduled ? ids : [];
  const added = as === "new" ? [] : cases.filter((id) => !inTurn.has(id));
  const removed = as === "new" ? cases.filter((id) => inTurn.has(id)) : [];
  void turn(added, removed).catch(() => undefined);
  app.activity.note("algorithmsMarked", ids.length);
  return {
    said,
    undo: async (tried) => {
      // Record both changes in the order pressed, before a reload or another mark.
      // The membership queue already waits for the original mark.
      const words = writeWords(
        stored,
        set,
        new Map(ids.map((id) => [id, was.get(id) ?? null])),
      ).catch(() => undefined);
      await turn(
        removed,
        added.filter((id) => !tried?.has(id)),
      ).catch(() => undefined);
      await words;
    },
  };
}
