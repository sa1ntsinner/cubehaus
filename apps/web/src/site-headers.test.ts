import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  contentSecurityPolicy,
  headersFile,
  inlineScriptHashes,
  redirectsFile,
  route,
  siteHeaders,
  workerPaths,
} from "../server/site";

const site = (path: string) => new URL(path, "https://cubehaus.app");

describe("route", () => {
  it("sends every http address on the live host to https", () => {
    expect(route(new URL("http://cubehaus.app/a?b=1"), "GET")).toEqual({
      redirect: "https://cubehaus.app/a?b=1",
      status: 301,
    });
    expect(route(new URL("http://cubehaus.app/api/sync/push"), "POST")).toEqual(
      { redirect: "https://cubehaus.app/api/sync/push", status: 308 },
    );
  });

  it("leaves a local http address alone", () => {
    expect(route(new URL("http://127.0.0.1:4173/"), "GET")).toEqual({
      asset: "http://127.0.0.1:4173/",
    });
  });

  it("answers a screen's name with its address", () => {
    expect(route(site("/settings"), "GET")).toEqual({
      redirect: "https://cubehaus.app/#/settings",
      status: 302,
    });
    expect(route(site("/Progress/"), "GET")).toMatchObject({
      redirect: "https://cubehaus.app/#/progress",
    });
    expect(route(site("/algorithms"), "GET")).toMatchObject({
      redirect: "https://cubehaus.app/#/train",
    });
    expect(route(site("/timer"), "GET")).toMatchObject({
      redirect: "https://cubehaus.app/",
    });
  });

  it("serves a plain page at its file's address without a redirect", () => {
    expect(route(site("/privacy.html"), "GET")).toEqual({
      asset: "https://cubehaus.app/privacy",
    });
    expect(route(site("/licenses.html?x=1"), "GET")).toEqual({
      asset: "https://cubehaus.app/licenses?x=1",
    });
    expect(route(site("/index.html"), "GET")).toEqual({
      asset: "https://cubehaus.app/index.html",
    });
  });

  it("does not serve the not-found page as a found one", () => {
    expect(route(site("/404"), "GET")).toEqual({ notFound: true });
    expect(route(site("/404.html"), "GET")).toEqual({ notFound: true });
  });
});

describe("siteHeaders", () => {
  it("puts the policies on every response", () => {
    for (const path of ["/", "/privacy", "/sw.js", "/assets/db-Ab12Cd34.js"]) {
      const headers = siteHeaders(site(path), 200);
      expect(headers["Content-Security-Policy"]).toBe(contentSecurityPolicy);
      expect(headers["Permissions-Policy"]).toContain("bluetooth=(self)");
      expect(headers["X-Frame-Options"]).toBe("DENY");
      expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    }
  });

  it("sends HSTS over https only", () => {
    expect(siteHeaders(site("/"), 200)["Strict-Transport-Security"]).toBe(
      "max-age=31536000; includeSubDomains",
    );
    expect(
      siteHeaders(new URL("http://127.0.0.1/"), 200)[
        "Strict-Transport-Security"
      ],
    ).toBeUndefined();
  });

  it("keeps hashed files for a year and revalidates the rest", () => {
    expect(
      siteHeaders(site("/assets/index-Ab12Cd34.js"), 200)["Cache-Control"],
    ).toBe("public, max-age=31536000, immutable");
    expect(
      siteHeaders(site("/assets/gone.js"), 404)["Cache-Control"],
    ).toBeUndefined();
    for (const path of ["/", "/sw.js", "/manifest.webmanifest", "/favicon.svg"])
      expect(siteHeaders(site(path), 200)["Cache-Control"]).toBeUndefined();
  });

  it("allows index.html's inline script by its hash", () => {
    const html = readFileSync(
      new URL("../index.html", import.meta.url),
      "utf8",
    );
    const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
      ([, body]) =>
        `sha256-${createHash("sha256")
          .update(body ?? "")
          .digest("base64")}`,
    );
    expect(hashes).toEqual(inlineScriptHashes);
  });
});

/** The headers a `_headers` file gives an address: rules in order, `*` matching anything. */
function fromHeadersFile(file: string, path: string): Record<string, string> {
  const headers: Record<string, string> = {};
  let applies = false;
  for (const line of file.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    if (!line.startsWith(" ")) {
      const pattern = new RegExp(
        `^${line.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`,
      );
      applies = pattern.test(path);
      continue;
    }
    const [name, ...value] = line.trim().split(": ");
    if (!applies || !name) continue;
    // Cloudflare joins a header two rules set with a comma: none may be set twice.
    expect(headers[name]).toBeUndefined();
    headers[name] = value.join(": ");
  }
  return headers;
}

describe("the build's _headers and _redirects", () => {
  const file = headersFile();

  it("give the files what the Worker would send over https", () => {
    for (const path of [
      "/",
      "/privacy",
      "/licenses.html",
      "/sw.js",
      "/manifest.webmanifest",
      "/fonts/roboto.woff2",
      "/assets/index-Ab12Cd34.js",
      "/assets/sqlite3-Ab12Cd34.wasm",
      "/nothing/here",
    ])
      expect(fromHeadersFile(file, path)).toEqual(siteHeaders(site(path), 200));
  });

  it("stay inside Cloudflare's limits", () => {
    const rules = file.split("\n").filter((line) => /^\//.test(line));
    expect(rules.length).toBeLessThanOrEqual(100);
    for (const line of file.split("\n")) expect(line.length).toBeLessThan(2000);
    for (const line of redirectsFile().split("\n"))
      expect(line.length).toBeLessThan(1000);
  });

  it("redirect and rewrite as the Worker's routes do", () => {
    for (const line of redirectsFile().split("\n")) {
      if (!line || line.startsWith("#")) continue;
      const [from = "", to = "", status] = line.split(" ");
      const expected = route(site(from), "GET");
      if (status === "200")
        expect(
          "asset" in expected ? new URL(expected.asset).pathname : from,
        ).toBe(to);
      else
        expect(expected).toEqual({
          redirect: site(to).href,
          status: Number(status),
        });
    }
  });

  it("leave only the Worker's own addresses to it", () => {
    expect(workerPaths).toEqual(["/api/*", "/.well-known/*", "/u/*"]);
  });
});

it("shares only the versioned export and caches digest paths", () => {
  for (const path of ["/algs/v1/index.json", "/algs/v1/sha256/abc.json"]) {
    const h = siteHeaders(site(path), 200);
    expect(h["Access-Control-Allow-Origin"]).toBe("*");
    expect(h["Content-Security-Policy"]).toBe(contentSecurityPolicy);
    expect(h).toEqual(fromHeadersFile(headersFile(), path));
    expect(!!h["Cache-Control"]?.includes("immutable")).toBe(
      path.includes("sha256"),
    );
  }
  expect(
    siteHeaders(site("/api/"), 200)["Access-Control-Allow-Origin"],
  ).toBeUndefined();
});
