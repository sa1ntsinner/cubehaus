import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { buildCommit } from "./scripts/build-commit.mjs";
import { licensesPage } from "./scripts/licenses-page.mjs";
import {
  headersFile,
  inlineScriptHashes,
  plainPages,
  redirectsFile,
  siteHeaders,
} from "./server/site";
import { partClasses } from "./src/part-class/stylesheet";

const testApi = process.env.PW_SYNC_API;

const { version } = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
) as { version: string };

function integrity(bytes: Buffer | string): string {
  return `sha256-${createHash("sha256").update(bytes).digest("base64")}`;
}

// Safari keeps a site's icon under the icon's address for a long time and does not ask
// for it again, so each address carries its file's hash: it changes only when the icon
// does. The worker answers it from the same precached file (sw.ts ignores the query).
// The public profile's page is written by the server and names its own (profile-page.ts).
const withIconVersions = (html: string) =>
  html.replace(
    /(<link rel="(?:icon|apple-touch-icon)"[^>]* href="(?:\.?\/)?)([^"?/]+)"/g,
    (_, before: string, file: string) => {
      const bytes = readFileSync(new URL(`public/${file}`, import.meta.url));
      const version = createHash("sha256")
        .update(bytes)
        .digest("hex")
        .slice(0, 8);
      return `${before}${file}?v=${version}"`;
    },
  );

function iconVersions(): Plugin {
  return {
    name: "cubehaus-icon-versions",
    transformIndexHtml: withIconVersions,
    // The plain pages are copied or emitted past Vite's HTML step: they get theirs in the
    // written build, before offlinePrecache (order: "post") takes every file's hash.
    writeBundle({ dir }) {
      if (!dir) return;
      for (const page of ["404", ...plainPages]) {
        const path = join(dir, `${page}.html`);
        const html = withIconVersions(readFileSync(path, "utf8"));
        if (!/ href="\/?favicon\.svg\?v=/.test(html))
          this.error(`${page}.html has no icon link to give a version to.`);
        writeFileSync(path, html);
      }
    },
  };
}

// The preview the e2e suite runs against sends the live site's headers (server/site.ts),
// its Content-Security-Policy included, so a test sees what a visitor's browser enforces.
/**
 * cubing.js starts its search worker one way and, when that fails, tries two more. In
 * this build only the first can work: the second asks for `search-worker-entry.js`
 * without its hash, which is not there, and the third gets the entry's source inlined
 * as a `data:` URL, which cubing then wraps in a `blob:` worker the page's
 * Content-Security-Policy refuses (`worker-src 'self'`). So a first start cut off (a
 * reload, a chunk that does not arrive) brought a request for a missing file and a
 * refused worker (monkey seed 1003, 2026-12-05). The two are made to fail at once.
 */
function cubingWorkerOneWay(): Plugin {
  const resolveWay =
    'function searchWorkerURLImportMetaResolve() {\n  return import.meta.resolve("./search-worker-entry.js");\n}';
  const urlWay =
    'function searchWorkerURLNewURLImportMetaURL() {\n  return new URL("./search-worker-entry.js", import.meta.url);\n}';
  const fail = (name: string) =>
    `function ${name}() {\n  throw new Error("cubehaus starts cubing's search worker one way only");\n}`;
  return {
    name: "cubehaus-cubing-worker-one-way",
    apply: "build",
    enforce: "pre",
    transform(code, id) {
      if (!/[\\/]cubing[\\/]dist[\\/]/.test(id)) return;
      if (!code.includes("function searchWorkerURLImportMetaResolve")) return;
      if (!code.includes(resolveWay) || !code.includes(urlWay))
        throw new Error(
          `cubing's worker start changed in ${id}: see cubingWorkerOneWay in vite.config.ts`,
        );
      return {
        code: code
          .replace(resolveWay, fail("searchWorkerURLImportMetaResolve"))
          .replace(urlWay, fail("searchWorkerURLNewURLImportMetaURL")),
        map: null,
      };
    },
  };
}

/**
 * The gear data explains each cube, lube and set-up in a text for whoever works on it; no
 * screen shows them, and every visitor would download them for offline use. The build
 * leaves them out (gear/gear.test.ts holds the guide to not reading them).
 */
function gearWithoutNotes(): Plugin {
  const text = '(?:"(?:[^"\\\\]|\\\\.)*"|`[^`]*`)';
  // A text written in place, or a shared one by its name.
  let seen = 0;
  const words = `(?:t\\(\\s*${text},\\s*${text},?\\s*\\)|[A-Z_]+),`;
  return {
    name: "cubehaus-gear-without-notes",
    apply: "build",
    enforce: "pre",
    transform(code, id) {
      const file =
        /[\\/]packages[\\/]gear[\\/]src[\\/]data[\\/]([\w-]+)\.ts$/.exec(
          id,
        )?.[1];
      if (!file) return;
      seen++;
      const fields = `about|suits|gives|breakIn${file === "brands" ? "|note" : ""}`;
      const left = code.replace(
        new RegExp(`^ {4}(?:${fields}): ${words}`, "gm"),
        "",
      );
      if (new RegExp(`^ {4}(?:${fields}):`, "m").test(left))
        throw new Error(
          `A text of packages/gear/src/data/${file}.ts is written another way: see gearWithoutNotes in vite.config.ts`,
        );
      return { code: left, map: null };
    },
    buildEnd(error) {
      if (!error && seen === 0)
        throw new Error(
          "No file of packages/gear/src/data was built: see gearWithoutNotes in vite.config.ts",
        );
    },
  };
}

/**
 * Vite's helper for dynamic imports also runs inside cubing's search worker, which loads
 * its solver through it. When such an import fails the helper announces it with
 * `window.dispatchEvent(…)`, and a worker has no `window`: the real failure turned into
 * `ReferenceError: Can't find variable: window` (monkey seed 1002, 2026-12-05). The page
 * and a worker both have `globalThis.dispatchEvent`, so the announcement goes there.
 */
function preloadErrorAnywhere(): Plugin {
  return {
    name: "cubehaus-preload-error-anywhere",
    apply: "build",
    renderChunk(code, chunk) {
      if (!chunk.name.startsWith("preload-helper")) return;
      const calls = code.match(/\bwindow\.dispatchEvent\(/g)?.length ?? 0;
      if (calls !== 1)
        throw new Error(
          `Vite's preload helper changed (${calls} window.dispatchEvent calls): see preloadErrorAnywhere in vite.config.ts`,
        );
      return {
        code: code.replace(
          /\bwindow\.dispatchEvent\(/,
          "globalThis.dispatchEvent(",
        ),
        map: null,
      };
    },
  };
}

/**
 * The same helper has each screen wait for its style sheets. Two things are mended in it.
 *
 * WebKit puts no new sheet to use while any other of the page is still on its way: a
 * screen whose own had all come was drawn bare because one read ahead for another had not.
 * On its way a sheet is therefore for print, which holds nothing back, and it counts for
 * all as it comes, before the screen is told. (By its own list of media: a change of the
 * link's has WebKit fetch it anew.)
 *
 * And it asks for a sheet once a visit: one that did not come was then taken as here, by
 * its name and by its link, and the next screen that shares it was drawn bare. A lost
 * sheet is forgotten and its link leaves the page, so whatever needs it asks again and
 * waits, or says it did not come.
 */
function stylesBeforeScreens(): Plugin {
  const changes = [
    [
      /link\.href = dep\.href;/,
      'if (isCss) {\n\t\t\t\t\tlink.media = "print";\n\t\t\t\t\tlink.fetchPriority = "high";\n\t\t\t\t}\n\t\t\t\tlink.href = dep.href;',
    ],
    [
      /else res\(e\);/,
      'else {\n\t\t\t\t\t\t\tif (link.sheet) link.sheet.media.mediaText = "";\n\t\t\t\t\t\t\tres(e);\n\t\t\t\t\t\t}',
    ],
    [
      /\(err\) => \{\s*seen\[href\] = void 0;/,
      "(err) => {\n\t\tdelete seen[href];",
    ],
    [
      /if \(e\.type === "error"\) rej\(/,
      'if (e.type === "error") link.remove();\n\t\t\t\t\t\tif (e.type === "error") rej(',
    ],
  ] as const;
  return {
    name: "cubehaus-styles-before-screens",
    apply: "build",
    renderChunk(code, chunk) {
      if (!chunk.name.startsWith("preload-helper")) return;
      let mended = code;
      for (const [from, to] of changes) {
        if (!from.test(mended))
          throw new Error(
            `Vite's preload helper changed (${from}): see stylesBeforeScreens in vite.config.ts`,
          );
        mended = mended.replace(from, to);
      }
      return { code: mended, map: null };
    },
  };
}

function previewHeaders(): Plugin {
  return {
    name: "cubehaus-preview-headers",
    configurePreviewServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url ?? "/", "http://127.0.0.1");
        const writeHead = response.writeHead;
        response.writeHead = function (
          this: typeof response,
          status: number,
          ...rest: unknown[]
        ) {
          const given = rest.find((part) => part && typeof part === "object") as
            | Record<string, string | undefined>
            | undefined;
          for (const [name, value] of Object.entries(siteHeaders(url, status)))
            if (!given || !(name in given)) response.setHeader(name, value);
          return writeHead.apply(this, [
            status,
            ...rest,
          ] as unknown as Parameters<typeof writeHead>);
        } as typeof writeHead;
        next();
      });
    },
  };
}

// The policy allows index.html's inline scripts by hash: a changed script without its new
// hash in server/site.ts would not run on the site, so the build stops instead.
function inlineScriptPolicy(): Plugin {
  return {
    name: "cubehaus-inline-script-policy",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        for (const [, attributes, body] of html.matchAll(
          /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
        )) {
          if (/\ssrc\s*=/.test(attributes ?? "")) continue;
          const hash = integrity(body ?? "");
          if (!inlineScriptHashes.includes(hash))
            throw new Error(
              `index.html has an inline script whose hash, ${hash}, is not in server/site.ts`,
            );
        }
        return html;
      },
    },
  };
}

// Cloudflare serves the build's files without the Worker; these two files give them the
// Worker's headers and redirects, from the one source in server/site.ts.
function staticRules(): Plugin {
  return {
    name: "cubehaus-static-rules",
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "_headers",
        source: headersFile(),
      });
      this.emitFile({
        type: "asset",
        fileName: "_redirects",
        source: redirectsFile(),
      });
      // A missing build file gets the nearest 404.html: under /assets, an empty one, so a
      // script asked for by an older page fails as a plain 404, not as the HTML page.
      this.emitFile({ type: "asset", fileName: "assets/404.html", source: "" });
    },
  };
}

// /licenses: made from the production dependency tree on every build, so it lists what
// this build ships.
function licenses(): Plugin {
  return {
    name: "cubehaus-licenses",
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "licenses.html",
        source: licensesPage(),
      });
    },
  };
}

function offlinePrecache(): Plugin {
  return {
    name: "cubehaus-offline-precache",
    apply: "build",
    writeBundle: {
      order: "post",
      handler({ dir }) {
        if (!dir) this.error("The offline build needs an output directory.");
        const workerPath = join(dir, "sw.js");
        const worker = readFileSync(workerPath, "utf8");
        // Read after Vite has written public files and the separate worker builds.
        const paths = readdirSync(dir, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
          // The browser manages this script itself. The not-found page is the server's
          // answer to a missing address (status 404, which no precache accepts); offline,
          // the worker opens the app there instead. _headers and _redirects are read by
          // Cloudflare and never served.
          .filter(
            (path) =>
              ![
                "sw.js",
                "404.html",
                "assets/404.html",
                "_headers",
                "_redirects",
              ].includes(path),
          )
          .sort();
        let size = 0;
        const files = Object.fromEntries(
          paths.map((path) => {
            const bytes = readFileSync(join(dir, path));
            size += bytes.length;
            return [path.split(sep).join("/"), integrity(bytes)];
          }),
        );
        const list = JSON.stringify(files);
        const build = createHash("sha256")
          .update(worker)
          .update(list)
          .digest("hex");
        writeFileSync(
          workerPath,
          worker
            .replace("__CUBEHAUS_BUILD__", JSON.stringify(build))
            .replace("__CUBEHAUS_FILES__", list),
        );
        this.info(`Precached ${paths.length} files (${size} bytes).`);
      },
    },
  };
}

// Give both builds the same default-only JSON module. Otherwise the page and
// worker wrappers differ and every set gets two content hashes in the precache.
function catalogueModules(): Plugin {
  return {
    name: "cubehaus-catalogue",
    apply: "build",
    enforce: "post",
    transform(_code, id) {
      if (
        !id.replaceAll("\\", "/").includes("/packages/algs/src/data/base/") ||
        !id.endsWith(".json")
      )
        return;
      const data = JSON.parse(readFileSync(id, "utf8"));
      return {
        code: `export default JSON.parse(${JSON.stringify(JSON.stringify(data))});`,
        map: null,
      };
    },
  };
}
export default defineConfig({
  base: "./",
  define: {
    __CUBEHAUS_VERSION__: JSON.stringify(version),
    __CUBEHAUS_COMMIT__: JSON.stringify(
      buildCommit(process.env, fileURLToPath(new URL(".", import.meta.url))),
    ),
  },
  plugins: [
    catalogueModules(),
    iconVersions(),
    inlineScriptPolicy(),
    licenses(),
    staticRules(),
    previewHeaders(),
    offlinePrecache(),
    cubingWorkerOneWay(),
    gearWithoutNotes(),
    preloadErrorAnywhere(),
    stylesBeforeScreens(),
  ],
  // `data-part` and `data-action` in the styles as classes, and the classes on the elements
  // that carry them (src/part-class).
  css: { postcss: { plugins: [partClasses] } },
  oxc: { jsx: { runtime: "automatic", importSource: "@cubehaus/part-class" } },
  resolve: {
    alias: {
      "@cubehaus/part-class": fileURLToPath(
        new URL("src/part-class", import.meta.url),
      ),
    },
  },
  optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
  worker: { format: "es", plugins: () => [catalogueModules()] },
  ...(testApi && {
    preview: {
      proxy: {
        // A public profile's page is the Worker's too (server/social.ts).
        "^/u/": { target: testApi, changeOrigin: true },
        "/api": {
          target: testApi,
          changeOrigin: true,
          configure(proxy) {
            proxy.on("proxyReq", (outgoing, incoming) => {
              if (incoming.headers.origin === `http://${incoming.headers.host}`)
                outgoing.setHeader("Origin", testApi);
            });
          },
        },
      },
    },
  }),
  build: {
    target: "es2023",
    modulePreload: {
      polyfill: false,
      // Discover the startup graph from HTML, including the React runtime. Leave
      // dynamic imports to fetch their own JS, including inside cubing's worker.
      resolveDependencies: (_file, deps, { hostType }) =>
        hostType === "html" ? deps : [],
    },
    rolldownOptions: {
      input: {
        index: fileURLToPath(new URL("index.html", import.meta.url)),
        sw: fileURLToPath(new URL("src/sw.ts", import.meta.url)),
      },
      // cubing.js imports its own search worker entry from the page, then
      // starts a module worker from that file's URL, so the worker loads the
      // page's chunks. Vite's app default (`false`) lets Rolldown merge
      // cubing's shared chunk into the page entry; the worker then imports the
      // page entry and runs `document` code at evaluation. `'strict'` keeps
      // the entry's exports exact, so that chunk stays separate.
      // The preload helper that remains in the worker graph touches `document`
      // only inside functions; scripts/check-worker.mjs verifies this.
      preserveEntrySignatures: "strict",
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react",
              test: /[/\\]node_modules[/\\](?:react|react-dom|scheduler)[/\\]/,
            },
          ],
        },
        entryFileNames: ({ name }) =>
          name === "sw" ? "sw.js" : "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
});
