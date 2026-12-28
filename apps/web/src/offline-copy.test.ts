import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { copyBuild } from "./offline-copy";

const site = "https://cubehaus.example.invalid/";
const page = `${site}index.html`;
const hash = (text: string) =>
  `sha256-${createHash("sha256").update(text).digest("base64")}`;
const asset = (name: string) => `${site}assets/${name}.js`;

function store(held: Record<string, string> = {}) {
  const kept = new Map(
    Object.entries(held).map(([url, text]) => [url, new Response(text)]),
  );
  return {
    kept,
    match: async (url: RequestInfo | URL) => kept.get(String(url))?.clone(),
    put: async (url: RequestInfo | URL, body: Response) => {
      kept.set(String(url), body);
    },
  };
}

/** A host with the files, and the browser's rule for a file that is not what was asked. */
function host(served: Record<string, string>) {
  const asked: string[] = [];
  let most = 0;
  let now = 0;
  return {
    served,
    asked,
    most: () => most,
    async fetch(url: string, { cache, integrity }: RequestInit) {
      asked.push(`${cache} ${url}`);
      most = Math.max(most, ++now);
      await new Promise((done) => setTimeout(done, 1));
      now--;
      const text = served[url];
      if (text === undefined) return new Response("", { status: 404 });
      if (hash(text) !== integrity) throw new TypeError("integrity");
      return new Response(text);
    },
  };
}

const build = (files: Record<string, string>) =>
  new Map(Object.entries(files).map(([url, text]) => [url, hash(text)]));
const hashed = (url: string) => url.startsWith(`${site}assets/`);
const every = (count: number): Record<string, string> => ({
  [page]: "page",
  ...Object.fromEntries(
    Array.from({ length: count }, (_, i) => [asset(`${i}`), `file ${i}`]),
  ),
});

test("a copy cut off goes on from where it was, and is whole only with the page", async () => {
  const all = every(200);
  const files = build(all);
  const cache = store();
  const { [asset("150")]: _, ...some } = all;
  const first = host(some);
  const ask = { files, last: page, hashed, cache, older: [] };
  await expect(copyBuild({ ...ask, fetch: first.fetch })).rejects.toThrow(
    "assets/150.js",
  );
  const had = cache.kept.size;
  expect(had).toBeGreaterThan(100);
  expect(cache.kept.has(page)).toBe(false);
  expect(first.most()).toBeLessThanOrEqual(64);

  const second = host(all);
  await copyBuild({ ...ask, fetch: second.fetch });
  expect(second.asked).toHaveLength(files.size - had);
  expect(second.asked.at(-1)).toBe(`reload ${page}`);
  expect([...cache.kept.keys()].sort()).toEqual([...files.keys()].sort());
});

test("a file of the build before is taken from it, one that is not the same is fetched", async () => {
  const cache = store();
  const icon = `${site}icon.png`;
  const now = {
    [page]: "new page",
    [icon]: "icon",
    [asset("same")]: "same",
    [asset("spoilt")]: "right",
    [asset("new")]: "new",
  };
  const older = store({
    [page]: "old page",
    [icon]: "icon",
    [asset("same")]: "same",
    [asset("spoilt")]: "wrong",
  });
  const { asked, fetch } = host(now);
  await copyBuild({
    files: build(now),
    last: page,
    hashed,
    cache,
    older: [older],
    fetch,
  });
  expect(asked.sort()).toEqual([
    `default ${asset("new")}`,
    `default ${asset("spoilt")}`,
    `reload ${icon}`,
    `reload ${page}`,
  ]);
  expect(await cache.kept.get(asset("spoilt"))?.text()).toBe("right");
});

test("a spoilt copy in the browser's own cache is asked for again from the host", async () => {
  const all = every(1);
  const { asked, fetch } = host(all);
  const cache = store();
  await copyBuild({
    files: build(all),
    last: page,
    hashed,
    cache,
    older: [],
    fetch: async (url, init) => {
      const response = await fetch(url, init);
      if (init.cache === "default") throw new TypeError("integrity");
      return response;
    },
  });
  expect(asked).toEqual([
    `default ${asset("0")}`,
    `reload ${asset("0")}`,
    `reload ${page}`,
  ]);
});
