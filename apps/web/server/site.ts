/**
 * The site's own pages and files (everything but /api): which address answers what, and
 * the headers every response carries. The Worker (scripts/deploy-web-worker.mjs) and the
 * e2e preview (vite.config.ts) both use this, so the tests run under the live policy.
 * The iPhone and desktop apps load the same files from their own schemes and get none of
 * these headers.
 */

/**
 * The first-paint theme script in index.html, by hash. vite.config.ts fails the build when
 * the page's inline scripts are not exactly these.
 */
export const inlineScriptHashes = [
  "sha256-3PwcWCTIUpaIGHFowrxcAwyxkbZBT2G1NN08gV13MOk=",
];

/** Where a sign-in may send the page: each provider's own sign-in site. */
const signInSites = [
  "https://accounts.google.com",
  "https://github.com",
  "https://www.worldcubeassociation.org",
  "https://appleid.apple.com",
];

/**
 * Scripts and styles only from this site (the database's WebAssembly is compiled from
 * its own file), images also from data: (small marks inlined by the build) and blob: (a
 * custom background), connections to this site, to the phone pad's socket, to the
 * page's own blobs (only the origin that made a blob can read it) and to the two AI
 * providers a person may bring a key for.
 */
export const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'wasm-unsafe-eval' ${inlineScriptHashes.map((hash) => `'${hash}'`).join(" ")}`,
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  // Ask AI (src/ai/provider.ts) talks from the page to the provider the person set up
  // with their own key: these two hosts and no other. A custom address is the desktop
  // app's, whose native code makes the request.
  "connect-src 'self' blob: wss://cubehaus.app https://api.anthropic.com https://api.openai.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  `form-action 'self' ${signInSites.join(" ")}`,
  "frame-ancestors 'none'",
].join("; ");

/**
 * What the app uses (a Bluetooth timer, a wired timer through the microphone, passkeys,
 * full screen, keeping the screen awake) for this site only; the rest is off. Only names
 * Chromium knows: an unknown one is a console warning on every page load.
 */
export const permissionsPolicy = [
  "bluetooth=(self)",
  "microphone=(self)",
  "publickey-credentials-get=(self)",
  "publickey-credentials-create=(self)",
  "fullscreen=(self)",
  "screen-wake-lock=(self)",
  "clipboard-write=(self)",
  "camera=()",
  "geolocation=()",
  "payment=()",
  "usb=()",
  "serial=()",
  "hid=()",
  "midi=()",
  "display-capture=()",
].join(", ");

/** One year, every subdomain; not on the preload list (that is hard to undo). */
export const strictTransportSecurity = "max-age=31536000; includeSubDomains";

/** Hashed build files: a new build has new names, so a copy never goes stale. */
const immutable = "public, max-age=31536000, immutable";

/**
 * Sent with every response of the site. Cloudflare serves the files themselves without
 * running the Worker, and `_headers` (headersFile below) can only match addresses, not
 * types, so the page policies go on every file: a script ignores them, and the app's
 * workers run under the same rules as its pages.
 */
const everyResponse: Record<string, string> = {
  "Strict-Transport-Security": strictTransportSecurity,
  "Content-Security-Policy": contentSecurityPolicy,
  "Permissions-Policy": permissionsPolicy,
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  // Older browsers without frame-ancestors.
  "X-Frame-Options": "DENY",
};

/**
 * Headers for one response of the site, by its address and status: what `_headers` gives
 * the files Cloudflare serves, and what the Worker adds to its own answers. HSTS only over
 * https (a browser ignores it over http anyway).
 */
export function siteHeaders(url: URL, status: number): Record<string, string> {
  const headers = { ...everyResponse };
  if (url.protocol !== "https:") delete headers["Strict-Transport-Security"];
  if (url.pathname.startsWith("/assets/") && (status === 200 || status === 304))
    headers["Cache-Control"] = immutable;
  if (
    url.pathname.startsWith("/algs/v1/") &&
    (status === 200 || status === 304)
  ) {
    headers["Access-Control-Allow-Origin"] = "*";
    if (url.pathname.startsWith("/algs/v1/sha256/"))
      headers["Cache-Control"] = immutable;
  }
  return headers;
}

/**
 * The `_headers` file of the build: the same headers for the files Cloudflare serves
 * without the Worker. Four rules (the limit is 100), each line under 2,000 characters.
 * Everything else keeps Cloudflare's `public, max-age=0, must-revalidate`.
 */
export function headersFile(): string {
  const block = (path: string, headers: Record<string, string>) =>
    `${path}\n${Object.entries(headers)
      .map(([name, value]) => `  ${name}: ${value}\n`)
      .join("")}`;
  return `# Made by the build from apps/web/server/site.ts.\n${block("/*", everyResponse)}${block("/assets/*", { "Cache-Control": immutable })}${block("/algs/v1/*", { "Access-Control-Allow-Origin": "*" })}${block("/algs/v1/sha256/*", { "Cache-Control": immutable })}`;
}

/** Screen names typed as a path: the app's address for each. */
const screens = new Map([
  ["/timer", "/"],
  ["/settings", "/#/settings"],
  ["/progress", "/#/progress"],
  ["/algorithms", "/#/train"],
  ["/train", "/#/train"],
]);

/** The plain pages, which also answer at their file's address without a redirect. */
export const plainPages = ["privacy", "terms", "support", "licenses"];

const localHosts = ["127.0.0.1", "localhost"];

export type Route =
  | { redirect: string; status: number }
  | { asset: string }
  | { notFound: true };

/**
 * What a request for a site address gets: a redirect (to https, or a screen's address),
 * the asset to serve, or the not-found page. /api and the Worker's own addresses are
 * routed before this.
 */
export function route(url: URL, method: string): Route {
  if (url.protocol === "http:" && !localHosts.includes(url.hostname)) {
    const secure = new URL(url);
    secure.protocol = "https:";
    // 308 keeps a POST a POST; a page load gets the permanent redirect every client knows.
    return {
      redirect: secure.href,
      status: method === "GET" || method === "HEAD" ? 301 : 308,
    };
  }
  const path = url.pathname.replace(/(.)\/+$/, "$1").toLowerCase();
  const screen = screens.get(path);
  if (screen) return { redirect: new URL(screen, url).href, status: 302 };
  const page = /^\/([a-z]+)\.html$/.exec(url.pathname)?.[1];
  if (page && plainPages.includes(page)) {
    const asset = new URL(url);
    asset.pathname = `/${page}`;
    return { asset: asset.href };
  }
  // The phone pad's link (the iPhone app opens it as a universal link): the app's page.
  if (url.pathname === "/pad") {
    const app = new URL(url);
    app.pathname = "/";
    return { asset: app.href };
  }
  if (url.pathname === "/404" || url.pathname === "/404.html")
    return { notFound: true };
  return { asset: url.href };
}

/** The Worker's own addresses: everything else is served by Cloudflare without it. */
/** A public profile's page (/u/<handle>) is written by the Worker (server/social.ts). */
export const workerPaths = ["/api/*", "/.well-known/*", "/u/*"];

/**
 * The `_redirects` file of the build: what route() does for addresses the Worker no
 * longer sees. Screen names go to their address; `/pad` and the plain pages' file
 * addresses are served as they are (200 is a rewrite, not a redirect).
 */
export function redirectsFile(): string {
  const lines = ["# Made by the build from apps/web/server/site.ts."];
  for (const [path, target] of screens)
    lines.push(`${path} ${target} 302`, `${path}/ ${target} 302`);
  lines.push("/pad / 200");
  for (const page of plainPages) lines.push(`/${page}.html /${page} 200`);
  return `${lines.join("\n")}\n`;
}
