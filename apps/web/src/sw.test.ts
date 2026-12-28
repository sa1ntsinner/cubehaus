import { createHash } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";

/** The worker's own code over caches with room for so many bytes in all. */
const SITE = "https://site.invalid/";
const hash = (text: string) =>
  `sha256-${createHash("sha256").update(text).digest("base64")}`;
type Files = Record<string, string>;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

function storage(room: number) {
  const all = new Map<string, Map<string, string>>();
  const address = (request: string | Request) =>
    typeof request === "string" ? request : request.url;
  const used = () =>
    [...all.values()]
      .flatMap((cache) => [...cache.values()])
      .reduce((sum, text) => sum + text.length, 0);
  const open = async (name: string) => {
    const held = all.get(name) ?? new Map<string, string>();
    all.set(name, held);
    return {
      match: async (request: string | Request) => {
        const text = held.get(address(request));
        return text === undefined ? undefined : new Response(text);
      },
      put: async (request: string | Request, response: Response) => {
        const text = await response.text();
        if (used() + text.length > room)
          throw new DOMException("full", "QuotaExceededError");
        held.set(address(request), text);
      },
    };
  };
  return {
    /** The builds in the caches, each with how many files it has. */
    builds: () =>
      Object.fromEntries(
        [...all]
          .map(([name, files]) => [name.split(":").at(-1) ?? "", files.size])
          .filter(([name]) => name !== "builds"),
      ),
    caches: {
      open,
      keys: async () => [...all.keys()],
      delete: async (name: string) => all.delete(name),
      match: async (request: string, how?: { cacheName?: string }) => {
        for (const name of how?.cacheName ? [how.cacheName] : [...all.keys()])
          if (all.has(name)) {
            const found = await (await open(name)).match(request);
            if (found) return found;
          }
        return undefined;
      },
    },
  };
}

/** Installs a build, and puts it in charge; `served` is what the host still gives. */
async function install(
  store: ReturnType<typeof storage>,
  build: string,
  files: Files,
  served: Files = files,
): Promise<boolean> {
  vi.resetModules();
  const heard = new Map<string, (event: unknown) => void>();
  vi.stubGlobal("registration", { scope: SITE });
  vi.stubGlobal("addEventListener", (type: string, hear: () => void) =>
    heard.set(type, hear),
  );
  vi.stubGlobal("caches", store.caches);
  vi.stubGlobal("clients", { claim: async () => {} });
  vi.stubGlobal("__CUBEHAUS_BUILD__", build);
  vi.stubGlobal(
    "__CUBEHAUS_FILES__",
    Object.fromEntries(
      Object.entries(files).map(([path, text]) => [path, hash(text)]),
    ),
  );
  vi.stubGlobal("fetch", async (request: Request) => {
    const text = served[request.url.slice(SITE.length)];
    if (text === undefined) throw new TypeError("Failed to fetch");
    return new Response(text);
  });
  await import("./sw");
  const run = async (type: string) => {
    let done: Promise<unknown> = Promise.resolve();
    heard.get(type)?.({
      waitUntil: (promise: Promise<unknown>) => {
        done = promise;
      },
    });
    await done;
  };
  try {
    await run("install");
  } catch {
    return false;
  }
  await run("activate");
  return true;
}

/** A build of ten files, a hundred bytes each. */
const build = (name: string): Files =>
  Object.fromEntries(
    [
      "index.html",
      ...Array.from({ length: 9 }, (_, i) => `assets/${name}${i}.js`),
    ].map((path) => [path, `${name} ${path}`.padEnd(100, ".")]),
  );
const without = (files: Files, ...lost: string[]): Files =>
  Object.fromEntries(
    Object.entries(files).filter(([path]) => !lost.includes(path)),
  );

test("an install cut off keeps its files, and the next one of the same build goes on", async () => {
  const store = storage(10_000);
  const a = build("a");
  expect(await install(store, "A", a, without(a, "assets/a8.js"))).toBe(false);
  expect(store.builds()["A"]).toBeGreaterThan(0);
  expect(store.builds()["A"]).toBeLessThan(10);
  expect(await install(store, "A", a)).toBe(true);
  expect(store.builds()).toEqual({ A: 10 });
});

test("what is left of a build that never served makes room for the next one", async () => {
  // Room for two whole builds and a little, as much as an update needs.
  const store = storage(2_400);
  const b = build("b");
  expect(await install(store, "A", build("a"))).toBe(true);
  expect(await install(store, "B", b, without(b, "assets/b8.js"))).toBe(false);
  expect(store.builds()["B"]).toBeGreaterThan(4);
  const c = build("c");
  if (!(await install(store, "C", c)))
    // The build in charge is whole all the while, and the next try has the room.
    expect(store.builds()).toEqual({ A: 10 });
  else throw new Error("there was room from the first: the check says nothing");
  expect(await install(store, "C", c)).toBe(true);
  expect(store.builds()).toEqual({ A: 10, C: 10 });
});
