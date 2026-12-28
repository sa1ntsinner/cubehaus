/**
 * One history for every tab. The database's files take one owner (the Web Lock in
 * open.ts); the tab holding the lock also answers the other tabs. They send their reads
 * and writes over a BroadcastChannel, the owner passes them to its worker as its own and
 * sends the answers back, so every tab works on the same solves. Each change is announced,
 * and every other tab reads the history again.
 *
 * The owner leaves: it says so ("bye"), the browser gives the lock to a waiting tab, that
 * tab opens the files and announces itself, and what was asked of the old owner and not
 * answered is asked of the new one. A solve is kept in the pending journal until it is
 * written, so nothing waits only in a message. An owner that stops answering (a phone's
 * browser freezes a tab in the background) is given up on after a while: the tab shows
 * its own solves from the journal, as before, and takes the owner again once it answers.
 *
 * Only the owner syncs with the account: the other tabs' changes are written by its
 * worker, which tells its own sync about them, so a change goes up once.
 *
 * Two builds can be open at once, right after an update. A tab says which schema its build
 * works with, and only tabs of one schema share a history. A tab with a newer schema needs
 * the files to itself to upgrade them, so an owner that hears one gives way (open.ts).
 * Builds from before this say no schema: they are older, and hold on until they reload.
 */
import { SCHEMA_VERSION } from "@cubehaus/storage";
import type { WorkerPort } from "./client";
import { PREFIX as WAITING } from "./pending";

const CHANNEL = "cubehaus-db";
/** What a request answers with when no owner has answered for a while. */
export const OWNER_SILENT = "The tab that holds the history does not answer";
/** A failure that means the owner went quiet, not that the history is broken. */
export function ownerSilent(error: unknown): boolean {
  return String(error).includes(OWNER_SILENT);
}
/** How long a request waits for the owner, and, after it said goodbye, for the next one. */
const ANSWER_MS = 4000;
/**
 * How long one that says it lives is waited for with an import or a backup: it finished
 * the job all the same, and this tab said it had failed.
 */
const LONG_MS = 10 * 60_000;
const LONG = new Set([
  "previewImport",
  "importFile",
  "exportBackup",
  "exportFile",
  "restoreBackup",
]);
/**
 * And with anything else. The page answers for its worker, which may have stopped: then
 * this tab says so, shows its own solves and takes the owner again when it is back.
 */
const BUSY_MS = 20_000;
const HANDOVER_MS = 20_000;
/** Methods another tab may ask for: never opening, closing or replacing the files. */
const SHARED = new Set([
  "all",
  "columns",
  "batch",
  "previewImport",
  "importFile",
  "exportBackup",
  "exportFile",
  "restoreBackup",
  "progress.counts",
  "progress.read",
  "progress.coach",
  "progress.stopCoach",
  "progress.point",
  "progress.solves",
  "social.read",
]);

type Message =
  | { type: "hello"; from: string; schema?: number }
  | { type: "owner"; from: string; schema?: number }
  | { type: "bye"; from: string }
  | { type: "changed"; from: string }
  | {
      type: "request";
      from: string;
      id: number;
      method: string;
      args: unknown[];
    }
  | { type: "reply"; to: string; id: number; result?: unknown; error?: string };

/** Another tab's build beside this one, by the schema it says. */
export type OtherBuild = "older" | "same" | "newer";
function buildOf({ schema = 0 }: { schema?: number }): OtherBuild {
  if (schema === SCHEMA_VERSION) return "same";
  return schema > SCHEMA_VERSION ? "newer" : "older";
}

export const tabId: string =
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;

export function tabsAvailable(): boolean {
  return typeof BroadcastChannel === "function";
}

function channel(): BroadcastChannel {
  return new BroadcastChannel(CHANNEL);
}

let announcer: BroadcastChannel | undefined;
/** This tab changed the history: the others read it again. */
export function announceChange() {
  if (!tabsAvailable()) return;
  announcer ??= channel();
  announcer.postMessage({ type: "changed", from: tabId } satisfies Message);
}

/** Calls `listener` when another tab changed the history. */
export function watchChanges(listener: () => void): () => void {
  if (!tabsAvailable()) return () => {};
  const listen = channel();
  listen.onmessage = ({ data }: MessageEvent<Message>) => {
    if (data.type === "changed" && data.from !== tabId) listener();
  };
  return () => listen.close();
}

/** Calls `listener` when a tab announces that it holds the history. */
export function watchOwner(listener: (owner: string) => void): () => void {
  if (!tabsAvailable()) return () => {};
  const listen = channel();
  listen.onmessage = ({ data }: MessageEvent<Message>) => {
    if (data.type === "owner" && data.from !== tabId) listener(data.from);
  };
  return () => listen.close();
}

/**
 * The owner's side: other tabs' requests go to `worker` under ids of their own, and the
 * answers go back. Started once the database is open; stopped when the page goes, or by
 * the owner once `onNewer` has said that a tab with a newer schema needs the files.
 */
export function serveTabs(
  worker: WorkerPort,
  onNewer: () => void = () => {},
): () => void {
  if (!tabsAvailable()) return () => {};
  const line = channel();
  const announce = () =>
    line.postMessage({
      type: "owner",
      from: tabId,
      schema: SCHEMA_VERSION,
    } satisfies Message);
  const prefix = "tab:";
  const fromWorker = (event: Event) => {
    const { id, result, error, wrote } = (event as MessageEvent).data ?? {};
    if (typeof id !== "string" || !id.startsWith(prefix)) return;
    const split = id.lastIndexOf(":");
    const to = id.slice(prefix.length, split);
    line.postMessage({
      type: "reply",
      to,
      id: Number(id.slice(split + 1)),
      ...(error === undefined ? { result } : { error }),
    } satisfies Message);
    if (wrote)
      line.postMessage({ type: "changed", from: to } satisfies Message);
  };
  worker.addEventListener("message", fromWorker);
  line.onmessage = ({ data }: MessageEvent<Message>) => {
    if (data.type === "hello") {
      announce();
      // One that says no schema is from before this check, and works through this tab.
      if (buildOf(data) === "newer") onNewer();
    } else if (data.type === "request") {
      if (!SHARED.has(data.method)) {
        line.postMessage({
          type: "reply",
          to: data.from,
          id: data.id,
          error: `${data.method} is not available from another tab`,
        } satisfies Message);
        return;
      }
      worker.postMessage({
        id: `${prefix}${data.from}:${data.id}`,
        method: data.method,
        args: data.args,
      });
    }
  };
  announce();
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    line.postMessage({ type: "bye", from: tabId } satisfies Message);
    worker.removeEventListener("message", fromWorker);
    line.close();
  };
  window.addEventListener("pagehide", stop, { once: true });
  return stop;
}

export interface RemotePort extends WorkerPort {
  /** Resolves with the owner's build once it answers, null after `ms` without one. */
  reach(ms: number): Promise<OtherBuild | null>;
  close(): void;
}

/**
 * A worker-shaped port for a tab that does not hold the history: each request goes to
 * whichever tab holds it. A request still unanswered when a new owner announces itself is
 * asked again (a solve's insert is ignored when it is already there).
 */
export function remotePort(
  options: {
    answerMs?: number;
    longMs?: number;
    busyMs?: number;
    handoverMs?: number;
    /** No owner answered in time: every waiting request has failed, the port is shut. */
    onSilent?: () => void;
    /** The history has gone to a newer build's tab: as above, for good. */
    onNewer?: () => void;
  } = {},
): RemotePort {
  const answerMs = options.answerMs ?? ANSWER_MS;
  const longMs = options.longMs ?? LONG_MS;
  const busyMs = options.busyMs ?? BUSY_MS;
  const handoverMs = options.handoverMs ?? HANDOVER_MS;
  const target = new EventTarget();
  const line = channel();
  const waiting = new Map<
    number,
    { message: Message; timer: ReturnType<typeof setTimeout>; since: number }
  >();
  let owner: string | null = null;
  /** When the owner last said that it is there. */
  let heard = 0;
  let reached: ((build: OtherBuild) => void) | null = null;
  let closed = false;
  const answer = (data: { id: number; result?: unknown; error?: string }) => {
    const call = waiting.get(data.id);
    if (!call) return;
    clearTimeout(call.timer);
    waiting.delete(data.id);
    target.dispatchEvent(new MessageEvent("message", { data }));
  };
  const close = () => {
    if (closed) return;
    closed = true;
    for (const call of waiting.values()) clearTimeout(call.timer);
    line.close();
  };
  // One request unanswered in time: the owner is gone quiet, and every request fails.
  const giveUp = () => {
    for (const id of [...waiting.keys()]) answer({ id, error: OWNER_SILENT });
    close();
  };
  const silent = () => {
    giveUp();
    options.onSilent?.();
  };
  const timeout = (_id: number, ms: number) => setTimeout(silent, ms);
  const send = (id: number) => {
    const call = waiting.get(id);
    if (!call) return;
    clearTimeout(call.timer);
    call.since = performance.now();
    watch(id);
    line.postMessage(call.message);
  };
  /** A long job of this tab's own holds up what it asked for after it. */
  const patience = () =>
    [...waiting.values()].some(({ message }) =>
      LONG.has((message as { method: string }).method),
    )
      ? longMs
      : busyMs;
  /** Half way through its time the owner is asked whether it lives; if so, on it goes. */
  const watch = (id: number) => {
    const call = waiting.get(id);
    if (!call) return;
    call.timer = setTimeout(() => {
      const asked = performance.now();
      line.postMessage({
        type: "hello",
        from: tabId,
        schema: SCHEMA_VERSION,
      } satisfies Message);
      call.timer = setTimeout(() => {
        if (heard >= asked && performance.now() - call.since < patience())
          watch(id);
        else silent();
      }, answerMs / 2);
    }, answerMs / 2);
  };
  line.onmessage = ({ data }: MessageEvent<Message>) => {
    if (data.type === "reply" && data.to === tabId) answer(data);
    else if (data.type === "owner") {
      const build = buildOf(data);
      reached?.(build);
      if (build === "newer") {
        giveUp();
        options.onNewer?.();
        return;
      }
      heard = performance.now();
      // Only another owner is asked again: the same one still has what it was asked.
      if (data.from === owner) return;
      owner = data.from;
      for (const id of waiting.keys()) send(id);
    } else if (data.type === "bye") {
      owner = null;
      for (const call of waiting.values()) {
        clearTimeout(call.timer);
        const id = (call.message as { id: number }).id;
        call.timer = timeout(id, handoverMs);
      }
    }
  };
  return {
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
    postMessage(message: unknown) {
      const { id, method, args } = message as {
        id: number;
        method: string;
        args: unknown[];
      };
      if (closed) {
        queueMicrotask(() =>
          target.dispatchEvent(
            new MessageEvent("message", { data: { id, error: OWNER_SILENT } }),
          ),
        );
        return;
      }
      waiting.set(id, {
        message: { type: "request", from: tabId, id, method, args },
        timer: timeout(id, answerMs),
        since: performance.now(),
      });
      send(id);
    },
    reach(ms) {
      return new Promise<OtherBuild | null>((resolve) => {
        const timer = setTimeout(() => {
          reached = null;
          resolve(null);
        }, ms);
        reached = (build) => {
          clearTimeout(timer);
          reached = null;
          resolve(build);
        };
        line.postMessage({
          type: "hello",
          from: tabId,
          schema: SCHEMA_VERSION,
        } satisfies Message);
      });
    },
    close() {
      close();
      waiting.clear();
    },
  };
}

/**
 * Calls `listener` when another tab puts a solve in the journal, changes it or takes it
 * out. One that waits there changes nothing in the database, which tells of nothing then.
 */
export function watchWaiting(listener: () => void): () => void {
  const heard = (event: Event) => {
    const { key } = event as StorageEvent;
    if (key === null || key.startsWith(WAITING)) listener();
  };
  window.addEventListener("storage", heard);
  return () => window.removeEventListener("storage", heard);
}
