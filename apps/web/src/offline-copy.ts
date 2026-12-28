/**
 * The files of a build, put into the worker's cache as it installs (sw.ts).
 *
 * A phone may put the worker away, or lose the network, long before the last of some 500
 * files is here. So each file is kept as soon as it has come and been checked, and the
 * next try goes on from there; a cache is whole once it has the page itself (`last`),
 * which goes in after everything else. A file that has not changed since the build before,
 * or that the page has just loaded, is not fetched from the host again.
 */

/** How many files are asked for at once: the page's own requests are not kept waiting. */
const AT_ONCE = 64;

export type Copy = {
  /** Every file's address and its hash, as the build wrote them. */
  files: ReadonlyMap<string, string>;
  /** The page itself: the mark of a whole copy. */
  last: string;
  /** Whether an address carries its file's hash: its file is the same in every build. */
  hashed(url: string): boolean;
  cache: Pick<Cache, "match" | "put">;
  /** The caches of the builds before. */
  older: readonly Pick<Cache, "match">[];
  fetch(url: string, init: RequestInit): Promise<Response>;
};

export async function copyBuild(copy: Copy): Promise<void> {
  const rest = [...copy.files.keys()].filter((url) => url !== copy.last);
  let failed = false;
  const take = async () => {
    // The first failure ends the try: what has come so far stays for the next one.
    for (let url = rest.shift(); url && !failed; url = rest.shift())
      try {
        await keep(copy, url);
      } catch (error) {
        failed = true;
        throw error;
      }
  };
  const ended = await Promise.allSettled(Array.from({ length: AT_ONCE }, take));
  for (const each of ended) if (each.status === "rejected") throw each.reason;
  await keep(copy, copy.last);
}

async function keep(copy: Copy, url: string): Promise<void> {
  if (await copy.cache.match(url)) return;
  const integrity = copy.files.get(url) ?? "";
  if (copy.hashed(url))
    for (const cache of copy.older) {
      const had = await cache.match(url);
      if (had && (await digest(had.clone())) === integrity)
        return copy.cache.put(url, had);
    }
  await copy.cache.put(url, await fetched(copy, url, integrity));
}

async function fetched(
  copy: Copy,
  url: string,
  integrity: string,
): Promise<Response> {
  const ask = (cache: RequestCache) =>
    // The page's own files go before these.
    copy.fetch(url, { cache, integrity, priority: "low" });
  // The browser's own copy will do where the address names the content. One that fails
  // its check is asked for again.
  const response = copy.hashed(url)
    ? await ask("default").catch(() => ask("reload"))
    : await ask("reload");
  if (!response.ok) throw new TypeError(`Precache failed: ${url}`);
  // A host may answer `index.html` with a redirect to `/`; a redirected response cannot
  // answer a navigation, so its body is stored as a plain one.
  return response.redirected
    ? new Response(await response.blob(), {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      })
    : response;
}

async function digest(response: Response): Promise<string> {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    await response.arrayBuffer(),
  );
  return `sha256-${btoa(String.fromCharCode(...new Uint8Array(hash)))}`;
}
