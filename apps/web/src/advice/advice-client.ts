import type { Advice, AdviceRequest } from "./solve-advice";

/**
 * The advice worker, started by the first solve window that asks and kept for the page's
 * life, and the answers kept in memory: a solve opened again (or stepped back to) shows
 * its advice at once. The key holds what the advice is made of, so a reconstruction
 * typed or changed is advised anew.
 */
type Reply =
  | { id: number; ok: true; value: Advice }
  | { id: number; ok: false; error: string };

let worker: Worker | null = null;
let next = 0;
const waiting = new Map<
  number,
  { resolve(value: Advice): void; reject(error: Error): void }
>();
const kept = new Map<string, Promise<Advice>>();
const done = new Map<string, Advice>();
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

export const adviceKey = (solveId: string, request: AdviceRequest) =>
  JSON.stringify([solveId, request]);

/**
 * The advice already worked out for this key, at once, or nothing: a window opened
 * again (back from the F2L cases or an exercise) draws it in its first frame, so the
 * place it is scrolled back to is there.
 */
export const adviceNow = (key: string) => done.get(key);

export function advise(key: string, request: AdviceRequest): Promise<Advice> {
  const known = kept.get(key);
  if (known) return known;
  worker ??= start();
  const sent = worker;
  const id = ++next;
  const asked = new Promise<Advice>((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    sent.postMessage({ id, request });
  });
  kept.set(key, asked);
  asked.then(
    (value) => {
      if (kept.get(key) === asked) done.set(key, value);
    },
    () => kept.delete(key),
  );
  if (kept.size > MOST_KEPT) {
    const oldest = kept.keys().next().value;
    if (oldest !== undefined) {
      kept.delete(oldest);
      done.delete(oldest);
    }
  }
  return asked;
}
