/// <reference lib="webworker" />

import { readAlgorithm } from "./alg-cache";
import { copyBuild } from "./offline-copy";

declare const __CUBEHAUS_BUILD__: string;
declare const __CUBEHAUS_FILES__: Record<string, string>;

const worker = globalThis as unknown as ServiceWorkerGlobalScope;
const scope = worker.registration.scope;
const cachePrefix = `cubehaus:${scope}:`;
const cacheName = cachePrefix + __CUBEHAUS_BUILD__;
const files = new Map(
  Object.entries(__CUBEHAUS_FILES__).map(([path, integrity]) => [
    new URL(path, scope).href,
    integrity,
  ]),
);
const shell = new URL("index.html", scope).href;
// Remembers which build served pages last, so the next one keeps that build's files.
const buildsName = `${cachePrefix}builds`;
const servingKey = new URL("cubehaus-serving", scope).href;
const assets = new URL("assets/", scope).href;
// The static pages beside the app answer a page load as themselves, under either address
// (server/site.ts serves both).
const pages = new Map(
  ["privacy", "terms", "support", "licenses"].flatMap((name) => {
    const file = new URL(`${name}.html`, scope).href;
    return [
      [file, file],
      [new URL(name, scope).href, file],
    ];
  }),
);
// The app's own addresses. A page load of any other address goes to the server, which
// answers a screen's name with its address and anything else with the not-found page;
// offline, the app opens instead.
const app = new Set([scope, shell, new URL("pad", scope).href]);

/** Whether a build's copy has its page, which goes in last (offline-copy.ts). */
const whole = async (name: string) =>
  (await caches.match(shell, { cacheName: name })) !== undefined;

// Every file is checked before it is stored, and an install that was cut off goes on from
// there the next time (offline-copy.ts). The worker answers from this cache only once it
// has them all and is in charge.
worker.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const older = (await caches.keys()).filter(
        (name) =>
          name.startsWith(cachePrefix) &&
          name !== cacheName &&
          name !== buildsName,
      );
      const cache = await caches.open(cacheName);
      let full = false;
      try {
        await copyBuild({
          files,
          last: shell,
          hashed: (url) => url.startsWith(assets),
          cache: {
            match: (url) => cache.match(url),
            put: (url, body) =>
              cache.put(url, body).catch((error: unknown) => {
                // One among many at once: a later failure of another kind changes nothing.
                full ||= (error as Error | null)?.name === "QuotaExceededError";
                throw error;
              }),
          },
          older: await Promise.all(older.map((name) => caches.open(name))),
          fetch: (url, init) => fetch(new Request(url, init)),
        });
      } catch (error) {
        // No room for it: the part of a copy would only take what is left, and so do the
        // parts of builds before it that were cut off and never served.
        if (full)
          for (const name of [cacheName, ...older])
            if (name === cacheName || !(await whole(name)))
              await caches.delete(name);
        throw error;
      }
    })(),
  );
});

// The build that served pages until now is kept for one more version. A page still
// running it (another tab, or one that was opened while this worker took over) asks for
// its own hashed files, a lazy screen for example, and the host no longer has them.
// Older builds are deleted.
worker.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const builds = await caches.open(buildsName);
      const serving = await (await builds.match(servingKey))?.text();
      const names = (await caches.keys()).filter(
        (name) =>
          name.startsWith(cachePrefix) &&
          name !== cacheName &&
          name !== buildsName,
      );
      // Without a record (the first version that keeps one), every older build is kept
      // this once. A copy that never got its page was cut off and served nobody.
      const served = await Promise.all(names.map(whole));
      const keep = serving ? [serving] : names.filter((_, i) => served[i]);
      await Promise.all(
        names
          .filter((name) => !keep.includes(name))
          .map((name) => caches.delete(name)),
      );
      await builds.put(servingKey, new Response(cacheName));
      await worker.clients.claim();
    })(),
  );
});

worker.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  // The server answers its own addresses: a provider returns a sign-in to /api by a page
  // load, and the app's page there would swallow it.
  const { pathname } = new URL(request.url);
  if (pathname.startsWith("/api/") || pathname.startsWith("/.well-known/"))
    return;
  // A precached file is the same file under any query: the icons are addressed with their
  // hash (vite.config.ts). A page load of a file's own address is that file, an icon for
  // example, never the app.
  const bare = request.url.replace(/[?#].*$/, "");
  if (bare.startsWith(new URL("algs/v1/", scope).href)) {
    const name = `cubehaus-algs-v1:${scope}`;
    event.respondWith(
      caches.open(name).then(
        (cache) => readAlgorithm(bare, cache, () => fetch(request)),
        () => fetch(request),
      ),
    );
    return;
  }
  const navigate = request.mode === "navigate" && request.url.startsWith(scope);
  if (navigate && !pages.has(bare) && !files.has(bare) && !app.has(bare)) {
    event.respondWith(
      fetch(request).catch(async () => {
        const response = await caches.match(shell, { cacheName });
        if (!response || response.redirected) throw new TypeError("Offline");
        return response;
      }),
    );
    return;
  }
  const key = navigate
    ? (pages.get(bare) ?? (files.has(bare) ? bare : shell))
    : files.has(bare)
      ? bare
      : request.url;
  if (!files.has(key)) {
    if (request.url.startsWith(assets))
      event.respondWith(
        caches
          .match(request.url)
          .then((response) => response ?? fetch(request)),
      );
    return;
  }
  event.respondWith(
    caches
      .match(key, { cacheName })
      .then((response) =>
        response && !response.redirected ? response : fetch(request),
      ),
  );
});

worker.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") event.waitUntil(worker.skipWaiting());
  // A page asks whether its entry script belongs to this build (see offline.ts).
  else if (event.data?.type === "HAS_FILE")
    event.ports[0]?.postMessage(files.has(String(event.data.url)));
});
