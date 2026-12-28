import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createDbClient } from "./client";
import {
  OWNER_SILENT,
  remotePort,
  serveTabs,
  tabId,
  watchChanges,
  watchWaiting,
} from "./tabs";

/** A worker that answers `all` with the request's id and says `batch` wrote. */
class FakeWorker extends EventTarget {
  requests: { id: unknown; method: string }[] = [];
  postMessage(request: { id: unknown; method: string; args: unknown[] }) {
    this.requests.push(request);
    const data =
      request.method === "batch"
        ? { id: request.id, result: undefined, wrote: true }
        : { id: request.id, result: [{ answer: request.args[0] }] };
    queueMicrotask(() =>
      this.dispatchEvent(new MessageEvent("message", { data })),
    );
  }
}

const page = new EventTarget();
const stops: (() => void)[] = [];
beforeEach(() => {
  vi.stubGlobal("window", page);
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.unstubAllGlobals();
});

test("another tab reads and writes through the tab that holds the history", async () => {
  const worker = new FakeWorker();
  stops.push(serveTabs(worker));
  const port = remotePort();
  stops.push(() => port.close());
  expect(await port.reach(500)).toBe("same");
  const client = createDbClient(port);
  expect(await client.all("SELECT ?", [7])).toEqual([{ answer: "SELECT ?" }]);
  // The holder's worker saw it under an id of the asking tab's own.
  expect(worker.requests[0]?.id).toBe(`tab:${tabId}:1`);
  // Opening or closing the files is never asked of another tab.
  await expect(client.close()).rejects.toThrow(/not available/);
});

test("a write through the holder is announced to the tabs", async () => {
  const worker = new FakeWorker();
  stops.push(serveTabs(worker));
  const changed = vi.fn();
  // The announcement names the tab that wrote; a tab ignores its own, so listen as another.
  const listen = new BroadcastChannel("cubehaus-db");
  stops.push(() => listen.close());
  listen.onmessage = ({ data }) => {
    if (data.type === "changed") changed(data.from);
  };
  const port = remotePort();
  stops.push(() => port.close());
  const client = createDbClient(port);
  await client.batch([{ sql: "DELETE FROM solve" }]);
  await vi.waitFor(() => expect(changed).toHaveBeenCalledWith(tabId));
  // A tab is not told of its own change.
  const mine = vi.fn();
  stops.push(watchChanges(mine));
  await client.batch([{ sql: "DELETE FROM solve" }]);
  await new Promise((done) => setTimeout(done, 50));
  expect(mine).not.toHaveBeenCalled();
});

test("an unanswered request goes to the next holder", async () => {
  const port = remotePort({ answerMs: 200, handoverMs: 2000 });
  stops.push(() => port.close());
  const client = createDbClient(port);
  const asked = client.all("SELECT 1");
  // The old holder says goodbye; the next one opens later and announces itself.
  const line = new BroadcastChannel("cubehaus-db");
  stops.push(() => line.close());
  line.postMessage({ type: "bye", from: "old" });
  await new Promise((done) => setTimeout(done, 300));
  stops.push(serveTabs(new FakeWorker()));
  expect(await asked).toEqual([{ answer: "SELECT 1" }]);
});

test("with no holder answering, every request fails as silent and the port says so", async () => {
  const silent = vi.fn();
  const port = remotePort({ answerMs: 50, onSilent: silent });
  stops.push(() => port.close());
  const client = createDbClient(port);
  const first = client.all("SELECT 1");
  const second = client.all("SELECT 2");
  await expect(first).rejects.toThrow(OWNER_SILENT);
  await expect(second).rejects.toThrow(OWNER_SILENT);
  expect(silent).toHaveBeenCalledOnce();
  // Asked again after that: it fails at once.
  await expect(client.all("SELECT 3")).rejects.toThrow(OWNER_SILENT);
});

test("a long job is waited for while the tab that does it lives, and is asked for once", async () => {
  const worker = new FakeWorker();
  const answers: (() => void)[] = [];
  worker.postMessage = (request) => {
    worker.requests.push(request);
    answers.push(() =>
      worker.dispatchEvent(
        new MessageEvent("message", {
          data: { id: request.id, result: "done" },
        }),
      ),
    );
  };
  stops.push(serveTabs(worker));
  const silent = vi.fn();
  const port = remotePort({ answerMs: 60, busyMs: 100, onSilent: silent });
  stops.push(() => port.close());
  expect(await port.reach(500)).toBe("same");
  const client = createDbClient(port);
  const copy = client.exportBackup();
  // Read meanwhile, it waits behind the long one.
  const read = client.all("SELECT 1");
  await new Promise((done) => setTimeout(done, 500));
  expect(silent).not.toHaveBeenCalled();
  expect(worker.requests).toHaveLength(2);
  for (const answer of answers) answer();
  expect(await copy).toBe("done");
  await read;
});

test("a holder whose page lives and whose worker has stopped is given up on", async () => {
  const worker = new FakeWorker();
  worker.postMessage = () => {};
  stops.push(serveTabs(worker));
  const port = remotePort({ answerMs: 40, busyMs: 200, longMs: 60_000 });
  stops.push(() => port.close());
  expect(await port.reach(500)).toBe("same");
  await expect(createDbClient(port).all("SELECT 1")).rejects.toThrow(
    OWNER_SILENT,
  );
});

test("another tab's waiting solve is heard of, and nothing else that is kept there", () => {
  const page = new EventTarget();
  vi.stubGlobal("window", page);
  try {
    const heard = vi.fn();
    const stop = watchWaiting(heard);
    const say = (key: string | null) =>
      page.dispatchEvent(Object.assign(new Event("storage"), { key }));
    say("cubehaus.pending.solve-1");
    expect(heard).toHaveBeenCalledTimes(1);
    say("cubehaus.pending-notes");
    say("cubehaus.theme");
    expect(heard).toHaveBeenCalledTimes(1);
    // All of it was cleared.
    say(null);
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    say("cubehaus.pending.solve-2");
    expect(heard).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
  }
});
