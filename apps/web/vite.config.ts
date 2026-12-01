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
  redirectsFile,
  siteHeaders,
} from "./server/site";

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
function iconVersions(): Plugin {
  return {
    name: "cubehaus-icon-versions",
    transformIndexHtml: (html) =>
      html.replace(
        /(<link rel="(?:icon|apple-touch-icon)"[^>]* href="\.\/)([^"?]+)"/g,
        (_, before: string, file: string) => {
          const bytes = readFileSync(
            new URL(`public/${file}`, import.meta.url),
          );
          const version = createHash("sha256")
            .update(bytes)
            .digest("hex")
            .slice(0, 8);
          return `${before}${file}?v=${version}"`;
        },
      ),
  };
}

// The preview the e2e suite runs against sends the live site's headers (server/site.ts),
// its Content-Security-Policy included, so a test sees what a visitor's browser enforces.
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

export default defineConfig({
  base: "./",
  define: {
    __CUBEHAUS_VERSION__: JSON.stringify(version),
    __CUBEHAUS_COMMIT__: JSON.stringify(
      buildCommit(process.env, fileURLToPath(new URL(".", import.meta.url))),
    ),
  },
  plugins: [
    iconVersions(),
    inlineScriptPolicy(),
    licenses(),
    staticRules(),
    previewHeaders(),
    offlinePrecache(),
  ],
  optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
  worker: { format: "es" },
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
