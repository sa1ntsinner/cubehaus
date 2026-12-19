import {
  type Change,
  compare,
  parts,
  validChange,
} from "../../../packages/sync/src/index";
import { auth, cleanup, keepSession, rate, session } from "./auth";
import {
  appleNative,
  browserHop,
  handoff,
  nativeCleanup,
  nativeStart,
} from "./native";
import {
  oauthApi,
  oauthCallback,
  oauthEndpoints,
  type Provider,
  wcaRecords,
} from "./oauth";
import { pageBatches, pageEnd } from "./page";
import { passkeyApi } from "./passkey";
import { ApiError, type Context, type Env, json, readBody } from "./platform";
import { roomApi } from "./rooms";
import { adminApi, publicPage, socialApi, socialCleanup } from "./social";
import { dayOf, turnDay, usageApi } from "./usage";

/** Only the site's own host serves accounts; workers.dev and others do not. */
const apiHosts = ["cubehaus.app", "127.0.0.1", "localhost"];

async function sync(request: Request, env: Env, endpoint: string) {
  const current = await session(request, env);
  const expected = request.headers.get("X-Cubehaus-Account");
  if (expected !== null && expected !== current.account)
    throw new ApiError(401, "signed_out");
  if (endpoint === "push" && request.method === "POST") {
    await rate(env, "push", [[`account:${current.account}`, 120]]);
    const {
      changes: input,
      base,
      account,
    } = await readBody(request, 1_600_000);
    if (account !== undefined && account !== current.account)
      throw new ApiError(401, "signed_out");
    if (
      base !== undefined &&
      (typeof base !== "number" || !Number.isSafeInteger(base) || base < 0)
    )
      throw new ApiError(400, "invalid_cursor");
    if (!Array.isArray(input) || input.length < 1 || input.length > 500)
      throw new ApiError(400, "invalid_changes");
    // A change this server cannot take is named back by its stamp; the rest are kept.
    const now = Date.now();
    const changes: Change[] = [];
    const rejected: string[] = [];
    for (const change of input as unknown[]) {
      if (validChange(change, current.device, now)) changes.push(change);
      else {
        const stamp = (change as { stamp?: unknown } | null)?.stamp;
        if (typeof stamp !== "string")
          throw new ApiError(400, "invalid_changes");
        rejected.push(stamp);
      }
    }
    if (
      changes.some((change, i) => {
        const previous = changes[i - 1];
        return previous && compare(change.stamp, previous.stamp) <= 0;
      })
    )
      throw new ApiError(400, "invalid_changes");
    const last = changes.at(-1);
    if (!last) return keepSession(env, current, json({ rejected }));
    const [ms, counter] = parts(last.stamp);
    const ordered = JSON.stringify(
      changes.map((change) => {
        const [ms, counter] = parts(change.stamp);
        return { ms, counter, change };
      }),
    );
    try {
      const [insert, , latest] = await env.DB.batch([
        env.DB.prepare(`INSERT INTO sync_batch (account, changes)
          SELECT ?1, items FROM (
            SELECT json_group_array(json(c.value->>'change') ORDER BY c.key) AS items, count(*) AS n
            FROM json_each(?2) c
            LEFT JOIN sync_device d ON d.account = ?1 AND d.device = ?3
            WHERE d.device IS NULL OR
              (c.value->>'ms', c.value->>'counter') > (d.last_ms, d.last_counter)
          ) WHERE n > 0 AND EXISTS (
            SELECT 1 FROM auth_session WHERE id = ?4 AND account = ?1
          ) AND (?5 IS NULL OR ?5 = coalesce(
            (SELECT max(cursor) FROM sync_batch WHERE account = ?1), 0
          ))`).bind(
          current.account,
          ordered,
          current.device,
          current.id,
          typeof base === "number" ? base : null,
        ),
        env.DB.prepare(`INSERT INTO sync_device (account, device, last_ms, last_counter)
          SELECT ?1, ?2, ?3, ?4 WHERE changes() > 0
          ON CONFLICT (account, device) DO UPDATE SET last_ms = excluded.last_ms,
          last_counter = excluded.last_counter`).bind(
          current.account,
          current.device,
          ms,
          counter,
        ),
        env.DB.prepare(
          "SELECT coalesce(max(cursor), 0) AS cursor FROM sync_batch WHERE account = ?",
        ).bind(current.account),
      ]);
      const newest = (latest?.results[0] as { cursor: number } | undefined)
        ?.cursor;
      if (typeof base === "number" && !insert?.meta.changes && newest !== base)
        throw new ApiError(409, "pull_first");
    } catch (error) {
      if (error instanceof Error && error.message.includes("solves <= 1000000"))
        throw new ApiError(409, "solve_limit");
      if (error instanceof Error && error.message.includes("bytes <= "))
        throw new ApiError(409, "storage_limit");
      throw error;
    }
    return keepSession(env, current, json(rejected.length ? { rejected } : {}));
  }
  if (endpoint === "pull" && request.method === "GET") {
    const cursor = new URL(request.url).searchParams.get("cursor") ?? "0";
    const from = Number(cursor);
    if (!/^\d+$/.test(cursor) || !Number.isSafeInteger(from))
      throw new ApiError(400, "invalid_cursor");
    // One page is as many batches as fit the budget, in order: an account whose solves
    // came one at a time holds one batch a solve, and a batch a request made a first
    // sync or a download of 20 000 solves 20 000 requests. Sizes are read first (from
    // the rows' headers, not their text) so a page of large batches stays small.
    const { results: sizes } =
      await env.DB.prepare(`SELECT cursor, octet_length(changes) AS size
      FROM sync_batch WHERE account = ? AND cursor > ? ORDER BY cursor LIMIT ?`)
        .bind(current.account, from, pageBatches + 1)
        .all<{ cursor: number; size: number }>();
    const upTo = pageEnd(sizes);
    const { results } = upTo
      ? await env.DB.prepare(`SELECT changes FROM sync_batch
        WHERE account = ? AND cursor > ? AND cursor <= ? ORDER BY cursor`)
          .bind(current.account, from, upTo)
          .all<{ changes: string }>()
      : { results: [] };
    // Each batch is a JSON array already: joined as text, never parsed here.
    const body = `{"account":${JSON.stringify(current.account)},"cursor":${upTo || from},"more":${
      upTo > 0 && upTo < (sizes.at(-1)?.cursor ?? 0)
    },"changes":[${results.map((row) => row.changes.trim().slice(1, -1)).join(",")}]}`;
    const stream = new Blob([body])
      .stream()
      .pipeThrough(new CompressionStream("gzip"));
    return keepSession(
      env,
      current,
      new Response(stream, {
        headers: {
          "Content-Type": "application/gzip",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      }),
    );
  }
  throw new ApiError(404, "not_found");
}

export async function handleApi(
  request: Request,
  env: Env,
  context?: Context,
): Promise<Response> {
  try {
    const url = new URL(request.url);
    if (!apiHosts.includes(url.hostname)) throw new ApiError(404, "not_found");
    // A provider's answer arrives from its own site; the state and its cookie guard it.
    const callback = /^\/api\/auth\/(google|github|wca|apple)\/callback$/.exec(
      url.pathname,
    );
    if (callback?.[1])
      return await oauthCallback(request, env, callback[1] as Provider);
    // The system browser an app opened, on its way to a provider; the hop token guards it.
    if (url.pathname === "/api/auth/browser")
      return await browserHop(request, env);
    // A public profile's page is opened from anywhere: a link in a chat, a search.
    if (url.pathname.startsWith("/u/"))
      return (
        (await publicPage(request, env)) ??
        new Response("Not found", { status: 404 })
      );
    // Usage counts answer every request with an empty 204 and make their own origin
    // check, so a refused batch says nothing (server/usage.ts).
    if (url.pathname === "/api/usage") return await usageApi(request, env);
    // The administrator's tool is not a browser: its key is its guard.
    if (url.pathname === "/api/admin/profile")
      return await adminApi(request, env);
    const origin = request.headers.get("origin");
    if (
      (origin !== null && origin !== url.origin) ||
      request.headers.get("sec-fetch-site") === "cross-site"
    )
      throw new ApiError(403, "cross_origin");
    if (url.pathname === "/api/rooms") return await roomApi(request, env);
    if (url.pathname === "/api/wca/records")
      return await wcaRecords(request, env);
    if (url.pathname === "/api/auth/apple/native")
      return await appleNative(request, env);
    const passkey = /^\/api\/auth\/passkey\/([a-z]+)$/.exec(url.pathname);
    if (passkey?.[1]) return await passkeyApi(request, env, passkey[1]);
    const social = /^\/api\/social\/([a-z]+(?:\/[a-f0-9]+)?)$/.exec(
      url.pathname,
    );
    if (social?.[1]) return await socialApi(request, env, social[1], context);
    const match = /^\/api\/(auth|sync)\/([a-z]+)$/.exec(url.pathname);
    if (!match?.[2]) throw new ApiError(404, "not_found");
    if (match[1] === "auth" && oauthEndpoints.includes(match[2]))
      return await oauthApi(request, env, match[2]);
    if (match[1] === "auth" && match[2] === "native")
      return await nativeStart(request, env);
    if (match[1] === "auth" && match[2] === "handoff")
      return await handoff(request, env);
    return match[1] === "auth"
      ? await auth(request, env, match[2], context)
      : await sync(request, env, match[2]);
  } catch (error) {
    if (error instanceof ApiError)
      return json({ error: error.code }, error.status);
    console.error(
      "API request failed",
      error instanceof Error ? error.name : "Error",
    );
    return json({ error: "server_error" }, 500);
  }
}

export async function scheduled(_event: unknown, env: Env) {
  await cleanup(env);
  await nativeCleanup(env);
  await socialCleanup(env);
  await env.DB.prepare("DELETE FROM solve_room WHERE expires<=?")
    .bind(Date.now())
    .run();
  // A day with no visitor still loses yesterday's hashes and salt within the hour.
  await turnDay(env, dayOf(Date.now()));
}

export default { fetch: handleApi, scheduled };
