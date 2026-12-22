import type {
  AdviceRequest,
  AnalysisRecord,
  StepChoice,
  Trace,
} from "@cubehaus/coach";
import type { Store } from "@cubehaus/storage";
import { addCorrection } from "../db/corrections";
import type { CoachApi } from "./advice-worker";
import { discardRecords, localAnalysis } from "./analysis-store";

/**
 * The advice worker, started by the first solve window that asks and kept for the page's
 * life, and the answers kept in memory: a solve opened again (or stepped back to) shows
 * its advice at once. The key holds what the advice is made of, so a reconstruction
 * typed or changed is advised anew.
 */
type Reply =
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; error: string };

let worker: Worker | null = null;
let next = 0;
const waiting = new Map<
  number,
  { resolve(value: unknown): void; reject(error: Error): void }
>();
const inflight = new Map<string, Promise<AnalysisRecord>>();
const scheduled = new Map<string, ReturnType<typeof setTimeout>>();
const done = new Map<string, AnalysisRecord>();
const MOST_KEPT = 200;

function start(): Worker {
  const created = new Worker(new URL("./advice-worker.ts", import.meta.url), {
    type: "module",
  });
  const failed = (event: Event) => {
    event.preventDefault();
    if (worker !== created) return;
    created.terminate();
    worker = null;
    for (const entry of waiting.values())
      entry.reject(new Error("The advice stopped"));
    waiting.clear();
  };
  created.addEventListener("error", failed);
  created.addEventListener("messageerror", failed);
  created.addEventListener("message", (event: MessageEvent<Reply>) => {
    const reply = event.data;
    const entry = waiting.get(reply.id);
    waiting.delete(reply.id);
    if (!entry) return;
    if (reply.ok) entry.resolve(reply.value);
    else entry.reject(new Error(reply.error));
  });
  return created;
}

export const adviceKey = (solveId: string, request: AdviceRequest | Trace) =>
  JSON.stringify([solveId, request]);

/**
 * The advice already worked out for this key, at once, or nothing: a window opened
 * again (back from the F2L cases or an exercise) draws it in its first frame, so the
 * place it is scrolled back to is there.
 */
export const adviceNow = (key: string) => done.get(key);

/** Stateless calls share the prepared worker. Only analyse() persists records. */
export function callCoach<M extends keyof CoachApi>(
  method: M,
  ...args: Parameters<CoachApi[M]>
): Promise<Awaited<ReturnType<CoachApi[M]>>> {
  worker ??= start();
  const sent = worker;
  const id = ++next;
  return new Promise((resolve, reject) => {
    waiting.set(id, {
      resolve: (value) => resolve(value as Awaited<ReturnType<CoachApi[M]>>),
      reject,
    });
    try {
      sent.postMessage({ id, method, args });
    } catch (error) {
      waiting.delete(id);
      reject(error);
    }
  });
}

export function preparePractice() {
  void callCoach("prepareCoach").catch(() => undefined);
}

export function analyse(solveId: string, request: AdviceRequest | Trace) {
  const key = adviceKey(solveId, request);
  const known = inflight.get(key);
  if (known) return known;
  const asked = localAnalysis(solveId, key, () =>
    callCoach("analyseSolve", request),
  );
  inflight.set(key, asked);
  const finish = () => {
    if (inflight.get(key) === asked) inflight.delete(key);
  };
  asked.then((record) => {
    if (inflight.get(key) !== asked) return;
    finish();
    if (solveId.startsWith("practice:")) return;
    done.set(key, record);
    const oldest = done.keys().next().value;
    if (done.size > MOST_KEPT && oldest !== undefined) done.delete(oldest);
  }, finish);
  return asked;
}

export function scheduleAdvice(id: string, request: AdviceRequest | Trace) {
  clearTimeout(scheduled.get(id));
  scheduled.set(
    id,
    setTimeout(() => {
      scheduled.delete(id);
      analyse(id, request).catch(() => undefined);
    }, 600),
  );
}

export function forgetAnalysis(ids?: readonly string[]) {
  const removed = ids ? new Set(ids) : null;
  for (const [id, timer] of scheduled)
    if (!removed || removed.has(id)) {
      clearTimeout(timer);
      scheduled.delete(id);
    }
  for (const map of [done, inflight]) {
    for (const key of map.keys())
      if (!removed || removed.has(JSON.parse(key)[0])) map.delete(key);
  }
  return discardRecords(ids);
}

/**
 * The person's own word for a step of a solve, kept with their settings. The solve asked
 * about again, and every later one with the same turns, is read with it.
 */
export async function correctAnalysis(
  store: Store["settings"],
  solveId: string,
  request: AdviceRequest | Trace,
  index: number,
  choice: StepChoice,
) {
  const before = await analyse(solveId, request);
  const { record, correction } = await callCoach(
    "correctStep",
    before,
    index,
    choice,
  );
  await addCorrection(store, correction);
  return record;
}
