import type { OwnAlg, OwnRecord, ReadRequest, ReadRow } from "./paste-work";

/**
 * The paste worker, started by the first paste or the first case list that shows the
 * person's own algorithms, kept for the page's life. A paste's rows come back in runs as
 * they are read; a newer paste ends the one before.
 */
type Reply =
  | { id: number; ok: true; value: OwnAlg[] }
  | { id: number; ok: true; rows: ReadRow[]; read: number; total: number }
  | { id: number; ok: true; done: true }
  | { id: number; ok: false; error: string };

type Waiting = {
  rows?(rows: ReadRow[], read: number, total: number): void;
  done?(): void;
  resolve?(value: OwnAlg[]): void;
  reject(error: Error): void;
};

let worker: Worker | null = null;
let next = 0;
const waiting = new Map<number, Waiting>();

function start(): Worker {
  const created = new Worker(new URL("./paste-worker.ts", import.meta.url), {
    type: "module",
  });
  const failed = (event: Event) => {
    event.preventDefault();
    if (worker !== created) return;
    created.terminate();
    worker = null;
    for (const entry of waiting.values())
      entry.reject(new Error("The reading stopped"));
    waiting.clear();
  };
  created.addEventListener("error", failed);
  created.addEventListener("messageerror", failed);
  created.addEventListener("message", (event: MessageEvent<Reply>) => {
    const reply = event.data;
    const entry = waiting.get(reply.id);
    if (!entry) return;
    if (!reply.ok) {
      waiting.delete(reply.id);
      entry.reject(new Error(reply.error));
    } else if ("value" in reply) {
      waiting.delete(reply.id);
      entry.resolve?.(reply.value);
    } else if ("rows" in reply)
      entry.rows?.(reply.rows, reply.read, reply.total);
    else {
      waiting.delete(reply.id);
      entry.done?.();
    }
  });
  return created;
}

/** Reads a pasted block; `rows` hears each run as it is read. Returns a way to stop hearing. */
export function readPasted(
  request: ReadRequest,
  hear: {
    rows(rows: ReadRow[], read: number, total: number): void;
    done(): void;
    failed(error: Error): void;
  },
): () => void {
  worker ??= start();
  const id = ++next;
  waiting.set(id, { rows: hear.rows, done: hear.done, reject: hear.failed });
  worker.postMessage({ id, kind: "read", request });
  return () => waiting.delete(id);
}

const owned = new Map<string, Promise<OwnAlg[]>>();

/** The person's own algorithms as the trainer shows them (kept by what was asked). */
export function readOwn(records: readonly OwnRecord[]): Promise<OwnAlg[]> {
  if (!records.length) return Promise.resolve([]);
  const key = JSON.stringify(records);
  const known = owned.get(key);
  if (known) return known;
  worker ??= start();
  const sent = worker;
  const id = ++next;
  const asked = new Promise<OwnAlg[]>((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    sent.postMessage({ id, kind: "own", records });
  });
  owned.set(key, asked);
  asked.catch(() => owned.delete(key));
  return asked;
}
