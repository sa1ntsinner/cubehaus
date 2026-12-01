import { handleApi, scheduled } from "../apps/web/server/api.ts";
import { route, siteHeaders } from "../apps/web/server/site.ts";
import { publicPage } from "../apps/web/server/social.ts";
import { routePad } from "./phone-pad-worker.mjs";

export { PhonePad } from "./phone-pad-worker.mjs";

/**
 * The Worker answers only what needs code: /api (the account, sync and the phone pad's
 * socket) and /.well-known, which deploy-web.sh routes to it first. Cloudflare serves
 * every file of the build itself, with _headers and _redirects made from server/site.ts,
 * and a page load of a missing address gets 404.html, all without running the Worker.
 * What still reaches the code below for the rest is a request that matched no file and
 * is not a page load (a missing script, a crawler): it gets the same answer as the site.
 */

/** The site's headers on a response (server/site.ts); a socket's upgrade is left as it is. */
function withHeaders(response, url) {
  if (response.status === 101) return response;
  const result = new Response(response.body, response);
  for (const [name, value] of Object.entries(siteHeaders(url, result.status)))
    result.headers.set(name, value);
  return result;
}

async function notFound(request, env) {
  const url = new URL("/404", request.url);
  const page = await env.ASSETS.fetch(
    new Request(url, { method: request.method }),
  );
  const response = new Response(page.body, {
    status: 404,
    headers: page.headers,
  });
  response.headers.delete("ETag");
  response.headers.set("Cache-Control", "no-cache");
  return response;
}

/** A page or file of the site: plain pages, the app, its files, or the not-found page. */
async function site(request, env, url) {
  const next = route(url, request.method);
  if ("redirect" in next)
    return new Response(null, {
      status: next.status,
      headers: { Location: next.redirect },
    });
  if ("notFound" in next) return notFound(request, env);
  const response = await env.ASSETS.fetch(new Request(next.asset, request));
  // A missing build file stays an empty 404; a page address gets the page.
  if (
    response.status === 404 &&
    (request.method === "GET" || request.method === "HEAD") &&
    !url.pathname.startsWith("/assets/")
  )
    return notFound(request, env);
  if (response.status === 405) {
    const refused = new Response(null, response);
    refused.headers.set("Allow", "GET, HEAD");
    return refused;
  }
  return response;
}

async function respond(request, env, context) {
  const url = new URL(request.url);
  if (url.hostname === "www.cubehaus.app") {
    url.protocol = "https:";
    url.host = "cubehaus.app";
    url.port = "";
    return Response.redirect(url, 301);
  }
  // Every address goes to https first, /api too: a cookie is never sent over http.
  const insecure = route(url, request.method);
  if (url.protocol === "http:" && "redirect" in insecure)
    return new Response(null, {
      status: insecure.status,
      headers: { Location: insecure.redirect },
    });
  if (url.pathname.startsWith("/api/pad/")) return routePad(request, env, url);
  if (url.pathname.startsWith("/api/")) return handleApi(request, env, context);
  // A public profile, or the site's own not-found page: the same for a private profile,
  // a hidden one and a handle nobody has.
  if (url.pathname.startsWith("/u/"))
    return (await publicPage(request, env)) ?? notFound(request, env);
  if (url.pathname === "/.well-known/apple-app-site-association") {
    if (!/^[A-Z0-9]{10}$/.test(env.APPLE_TEAM_ID ?? ""))
      return new Response(null, { status: 404 });
    const app = `${env.APPLE_TEAM_ID}.app.cubehaus.mobile`;
    return Response.json({
      applinks: {
        details: [{ appIDs: [app], components: [{ "/": "/pad" }] }],
      },
      // Passkeys and saved passwords of cubehaus.app work in the app's own sheets too.
      webcredentials: { apps: [app] },
    });
  }
  return site(request, env, url);
}

export default {
  scheduled,
  async fetch(request, env, context) {
    return withHeaders(
      await respond(request, env, context),
      new URL(request.url),
    );
  },
};
