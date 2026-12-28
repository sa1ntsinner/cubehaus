import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { SyncDb } from "../db/client";
import { createAccountClient } from "./client";

/** A device whose history is another account's, and the server of the one signed in now. */
function setUp(write: () => Promise<void>) {
  const taken: string[] = [];
  const said: boolean[] = [];
  const device = { broken: false, waits: true };
  let owner = "first";
  const info = () => ({ account: owner, cursor: 0, attached: 1 });
  const db = {
    info: async () => info(),
    attach: async (account: string, choice: string) => {
      if (owner === account) return { info: info(), count: 0 };
      if (choice === "ask") return { info: info(), count: 0, ask: true };
      if (device.broken) throw new Error("full");
      taken.push(choice);
      owner = account;
      return { info: info(), count: 0, cleaned: true };
    },
    apply: async () => false,
    fold: async () => false,
    pending: async () => [],
    subscribe: () => () => {},
  } as unknown as SyncDb;
  const reread = vi.fn(async () => {});
  const client = createAccountClient(reread, undefined, {
    write,
    clear: () => {
      device.waits = false;
      return () => {
        device.waits = true;
      };
    },
  });
  client.subscribe(() => said.push(client.snapshot().question));
  client.connect(db);
  return { client, taken, said, device, reread };
}

let online = true;
/** Holds the server's answers while it stands. */
let gate: Promise<void> | undefined;
beforeEach(() => {
  gate = undefined;
  online = true;
  const account = {
    id: "second",
    email: "second@example.invalid",
    device: "d",
    devices: [{ id: "d", name: "Mine", named: true, current: true }],
  };
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal(
    "document",
    Object.assign(new EventTarget(), { visibilityState: "visible" }),
  );
  vi.stubGlobal("navigator", {
    userAgent: "",
    get onLine() {
      return online;
    },
  });
  vi.stubGlobal("location", new URL("http://127.0.0.1/"));
  vi.stubGlobal("localStorage", {
    getItem: () => JSON.stringify(account),
    setItem: () => {},
    removeItem: () => {},
  });
  vi.stubGlobal("fetch", async (path: string) => {
    await gate;
    if (!path.includes("pull")) return Response.json(account);
    const page = JSON.stringify({ cursor: 0, changes: [], more: false });
    return new Response(
      new Blob([page]).stream().pipeThrough(new CompressionStream("gzip")),
    );
  });
});
afterEach(() => vi.unstubAllGlobals());

// The next person solved on, and once there was room these went with the history removed.
test("a history that could not be removed at the press is asked about again, not removed later", async () => {
  let full = true;
  const { client, taken } = setUp(async () => {
    if (full) throw new Error("Solves still wait");
  });
  await vi.waitFor(() => expect(client.snapshot().question).toBe(true));
  client.decide("clean");
  expect(client.snapshot().question).toBe(false);
  await vi.waitFor(() => expect(client.snapshot().status).toBe("error"));
  full = false;
  client.retry();
  await vi.waitFor(() => expect(client.snapshot().status).toBe("waiting"));
  await vi.waitFor(() => expect(client.snapshot().question).toBe(true));
  expect(taken).toEqual([]);
  // Pressed again with room, it goes at once.
  client.decide("clean");
  await vi.waitFor(() => expect(client.snapshot().status).toBe("synced"));
  expect(taken).toEqual(["clean"]);
  expect(client.snapshot().question).toBe(false);
});

test("nor is it removed once the network is back", async () => {
  const { client, taken } = setUp(async () => {});
  await vi.waitFor(() => expect(client.snapshot().question).toBe(true));
  online = false;
  client.decide("clean");
  await vi.waitFor(() => expect(client.snapshot().status).toBe("offline"));
  await vi.waitFor(() => expect(client.snapshot().question).toBe(true));
  online = true;
  window.dispatchEvent(new Event("online"));
  await vi.waitFor(() => expect(client.snapshot().status).toBe("waiting"));
  expect(taken).toEqual([]);
  client.decide("clean");
  await vi.waitFor(() => expect(taken).toEqual(["clean"]));
});

// The next person looked at the history just removed, and timed into it, until a pull went well.
test("what was removed is off the screen at once, though the account's solves cannot be fetched", async () => {
  const { client, taken, reread } = setUp(async () => {});
  await vi.waitFor(() => expect(client.snapshot().question).toBe(true));
  const answers = globalThis.fetch;
  vi.stubGlobal("fetch", async (path: string) => {
    if (path.includes("pull")) throw new TypeError("Failed to fetch");
    return answers(path);
  });
  client.decide("clean");
  await vi.waitFor(() => expect(client.snapshot().status).toBe("error"));
  expect(taken).toEqual(["clean"]);
  expect(reread).toHaveBeenCalled();
});

/** The question is up, and a run begun by a look at the window waits for the server. */
async function pressedInARun() {
  const all = setUp(async () => {});
  const { client, said } = all;
  await vi.waitFor(() => expect(client.snapshot().question).toBe(true));
  let answer = () => {};
  gate = new Promise((done) => {
    answer = done;
  });
  await new Promise((done) => setTimeout(done));
  const asked = vi.spyOn(globalThis, "fetch");
  window.dispatchEvent(new Event("focus"));
  await vi.waitFor(() => expect(asked).toHaveBeenCalled());
  said.length = 0;
  client.decide("clean");
  return { ...all, answer };
}

test("pressed while a run is under way, it goes with that run and is not asked about again", async () => {
  const { client, taken, said, answer } = await pressedInARun();
  answer();
  await vi.waitFor(() => expect(client.snapshot().status).toBe("synced"));
  expect(taken).toEqual(["clean"]);
  expect(said).not.toContain(true);
});

test("a solve begun before that run could remove it keeps it, and it is asked about again", async () => {
  const { client, taken, answer } = await pressedInARun();
  client.busy(true);
  expect(client.snapshot().question).toBe(true);
  answer();
  client.busy(false);
  await vi.waitFor(() => expect(client.snapshot().status).toBe("waiting"));
  // The run after the solve comes two seconds later.
  await new Promise((done) => setTimeout(done, 2500));
  expect(taken).toEqual([]);
  expect(client.snapshot().question).toBe(true);
});

test("a removal the database refuses leaves what waited for the history", async () => {
  const { client, taken, device } = setUp(async () => {});
  await vi.waitFor(() => expect(client.snapshot().question).toBe(true));
  device.broken = true;
  client.decide("clean");
  await vi.waitFor(() => expect(client.snapshot().status).toBe("error"));
  expect(taken).toEqual([]);
  expect(device.waits).toBe(true);
  expect(client.snapshot().question).toBe(true);
});
