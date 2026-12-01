import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { checkWorkerGraph } from "../apps/web/scripts/check-worker.mjs";

const hashedAsset = /^assets\/[\w.-]+-[\w-]{8}\.[\w.]+$/;

function entryFile(html) {
  const entries = [...html.matchAll(/<script\b([^>]*)>/gi)]
    .map(([, attributes]) => {
      const type = attributes.match(/\s+type\s*=\s*(["'])(.*?)\1/i)?.[2];
      const src = attributes.match(/\s+src\s*=\s*(["'])(.*?)\1/i)?.[2];
      return type === "module" && src?.replace(/^(?:\.\/|\/)/, "");
    })
    .filter((path) => path && hashedAsset.test(path) && path.endsWith(".js"));
  if (entries.length !== 1) {
    throw new Error("Expected one hashed module entry in index.html");
  }
  return entries[0];
}

function precache(worker) {
  // Vite injects the JSON after minification, as sw.ts's Object.entries argument.
  const manifests = [
    ...worker.matchAll(/\bObject\.entries\s*\(\s*(\{[^{}]*\})\s*\)/g),
  ];
  if (manifests.length !== 1) {
    throw new Error("Expected one precache manifest in live sw.js");
  }
  const assets = Object.entries(JSON.parse(manifests[0][1])).filter(([path]) =>
    hashedAsset.test(path),
  );
  if (
    !assets.length ||
    assets.some(([, hash]) => !/^sha256-[A-Za-z0-9+/]{43}=$/.test(hash))
  ) {
    throw new Error("Invalid hashed asset list in live sw.js");
  }
  return new Map(assets);
}

async function liveFile(site, path, signal, cacheBust = false) {
  const url = new URL(path, site);
  if (cacheBust) url.searchParams.set("deploy-check", String(Date.now()));
  try {
    const response = await fetch(url, {
      headers: { "Cache-Control": "no-cache" },
      redirect: "error",
      signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  } catch (error) {
    throw new Error(`Fetching ${path}: ${error.message}`, { cause: error });
  }
}

async function liveBuild(site, signal) {
  const [html, worker] = await Promise.all([
    liveFile(site, "/", signal, true),
    liveFile(site, "/sw.js", signal, true),
  ]);
  return { entry: entryFile(html.toString()), worker };
}

async function preserveAssets(directory, site) {
  const live = await liveBuild(site, AbortSignal.timeout(10_000));
  const assets = precache(live.worker.toString());
  if (!assets.has(live.entry)) {
    throw new Error(
      `Live entry ${live.entry} is missing from the live precache manifest`,
    );
  }

  let kept = 0;
  for (const [path, integrity] of assets) {
    const destination = join(directory, path);
    const exists = existsSync(destination);
    const bytes = exists
      ? await readFile(destination)
      : await liveFile(site, `/${path}`, AbortSignal.timeout(10_000));
    const hash = createHash("sha256").update(bytes).digest("base64");
    if (`sha256-${hash}` !== integrity) {
      const source = exists ? "New build asset" : "Live asset";
      throw new Error(
        `${source} ${path} differs from the live precache digest`,
      );
    }
    if (!exists) {
      await writeFile(destination, bytes, { flag: "wx" });
      kept++;
    }
  }
  console.error(
    `Retained ${kept} hashed assets from ${live.entry} (${assets.size - kept} already in the new build).`,
  );
}

async function compareLiveBuild(site, expected, signal) {
  const live = await liveBuild(site, signal);
  const differences = [];
  if (live.entry !== expected.entry) {
    differences.push(`live entry is ${live.entry}, expected ${expected.entry}`);
  }
  if (!live.worker.equals(expected.worker)) {
    differences.push("live sw.js bytes differ from the built file");
  }
  if (differences.length) throw new Error(differences.join(". "));
}

async function verifyPages(directory, site, www, signal) {
  for (const path of ["/", "/support?deploy-check=1"]) {
    const response = await fetch(new URL(path, www), {
      redirect: "manual",
      signal,
    });
    await response.body?.cancel();
    const expected = new URL(path, site).href;
    if (
      response.status !== 301 ||
      response.headers.get("location") !== expected
    ) {
      throw new Error(
        `Expected ${www}${path} to redirect to ${expected} (the dashboard's www redirect rule)`,
      );
    }
  }
  for (const page of ["privacy", "terms", "support", "licenses"]) {
    const [live, built] = await Promise.all([
      liveFile(site, `/${page}`, signal, true),
      readFile(join(directory, `${page}.html`)),
    ]);
    if (!live.equals(built))
      throw new Error(`Live /${page} differs from the build`);
  }
}

async function verify(directory, site, entry, oldSite, www) {
  const expected = { entry, worker: await readFile(join(directory, "sw.js")) };
  const deadline = performance.now() + 60_000;
  const remaining = () => Math.max(0, Math.floor(deadline - performance.now()));
  let lastError = "Timed out before reading the live site";
  while (remaining() > 0) {
    try {
      const signal = AbortSignal.timeout(Math.min(10_000, remaining()));
      await Promise.all([
        compareLiveBuild(site, expected, signal),
        oldSite ? compareLiveBuild(oldSite, expected, signal) : undefined,
        verifyPages(directory, site, www, signal),
      ]);
      return;
    } catch (error) {
      lastError = error.message;
    }
    await delay(Math.min(2_000, remaining()));
  }
  throw new Error(`Live verification failed after 60 seconds: ${lastError}`);
}

if (import.meta.main) {
  const [command, directory, site, entry, oldSite, www] = process.argv.slice(2);
  try {
    if (command === "prepare") {
      const result = checkWorkerGraph(directory);
      console.error(
        `Worker check passed (${result.entries} entries, ${result.files} files).`,
      );
      const builtEntry = entryFile(
        await readFile(join(directory, "index.html"), "utf8"),
      );
      await preserveAssets(directory, site);
      console.log(builtEntry);
    } else if (command === "verify") {
      await verify(directory, site, entry, oldSite, www);
    } else {
      throw new Error(`Unknown deploy-assets command: ${command}`);
    }
  } catch (error) {
    console.error(`deploy-web: ${error.message}`);
    process.exitCode = 1;
  }
}
