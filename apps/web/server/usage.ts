/**
 * POST /api/usage: the anonymous usage counts the website and the apps send
 * (src/usage/count.ts, DESIGN.md Usage counts). Only sums are kept: per UTC day, app
 * surface, version, language, country and named action. No address, no browser name and
 * no account is stored, and this handler never reads the session cookie or token.
 *
 * Visitors are counted once a day without a cookie: the address and the browser's name are
 * hashed with a random salt that lives for one UTC day. The hash is kept only to count each
 * visitor once that day; when the day turns, the day's visitors become a number, and the
 * hashes and that day's salt are deleted, so no visitor can be linked from one day to the
 * next and no hash can be worked out again.
 *
 * Every answer is an empty 204, whatever was sent: a refused batch says nothing about why.
 */
import {
  readUsageBatch,
  type Surface,
  USAGE_LIMITS,
} from "../src/usage/events";
import { network, rate } from "./auth";
import type { Env } from "./platform";
import { readBody } from "./platform";

const none = () =>
  new Response(null, {
    status: 204,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });

/** The UTC day of a moment, `2026-12-16`. */
export function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

/** The day's one-way name for a visitor: the salt, the address and the browser's name. */
export async function visitorHash(salt: string, ip: string, browser: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${salt}\n${ip}\n${browser}`),
  );
  // 128 bits tell a day's visitors apart; the rest of the digest is not kept.
  return hex(digest).slice(0, 32);
}

/**
 * A new day: every earlier day's visitors become counts (one per surface, and `all` for
 * the day's distinct visitors), then the earlier hashes and salts go, in one transaction.
 * With a salt given, today's is stored in the same step (a second caller's is ignored).
 */
export async function turnDay(env: Env, today: string, salt?: string) {
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO usage_count
        (day, surface, version, language, country, event, count)
      SELECT day, surface, '', '', '', 'visitors', count(*) FROM usage_visitor
      WHERE day < ?1 GROUP BY day, surface
      ON CONFLICT (day, surface, version, language, country, event)
      DO UPDATE SET count = count + excluded.count`).bind(today),
    env.DB.prepare(`INSERT INTO usage_count
        (day, surface, version, language, country, event, count)
      SELECT day, 'all', '', '', '', 'visitors', count(DISTINCT hash) FROM usage_visitor
      WHERE day < ?1 GROUP BY day
      ON CONFLICT (day, surface, version, language, country, event)
      DO UPDATE SET count = count + excluded.count`).bind(today),
    env.DB.prepare("DELETE FROM usage_visitor WHERE day < ?").bind(today),
    env.DB.prepare("DELETE FROM usage_salt WHERE day < ?").bind(today),
    ...(salt
      ? [
          env.DB.prepare(
            "INSERT OR IGNORE INTO usage_salt (day, salt) VALUES (?, ?)",
          ).bind(today, salt),
        ]
      : []),
  ]);
}

async function saltOf(env: Env, today: string) {
  const read = () =>
    env.DB.prepare("SELECT salt FROM usage_salt WHERE day = ?")
      .bind(today)
      .first<{ salt: string }>();
  const kept = await read();
  if (kept) return kept.salt;
  const fresh = new Uint8Array(32);
  crypto.getRandomValues(fresh);
  await turnDay(env, today, hex(fresh.buffer));
  return (await read())?.salt ?? null;
}

/** Two capital letters from Cloudflare (`DE`), or nothing. */
function countryOf(request: Request) {
  const country = (request as { cf?: { country?: unknown } }).cf?.country;
  return typeof country === "string" && /^[A-Z]{2}$/.test(country)
    ? country
    : "";
}

export async function usageApi(request: Request, env: Env): Promise<Response> {
  try {
    if (request.method !== "POST") return none();
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    // Only the site's own pages, or the apps' own code (which sends no Origin).
    if (
      (origin !== null && origin !== url.origin) ||
      request.headers.get("sec-fetch-site") === "cross-site"
    )
      return none();
    const length = Number(request.headers.get("content-length") ?? "0");
    if (length > USAGE_LIMITS.bytes) return none();
    const batch = readUsageBatch(
      await readBody(request, USAGE_LIMITS.bytes).catch(() => null),
    );
    if (!batch) return none();
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    // The sign-in limits' own pattern: keyed hashes for 15 minutes (auth.ts rate).
    await rate(env, "usage", [[`ip:${network(ip)}`, 60]]);
    const today = dayOf(Date.now());
    const salt = await saltOf(env, today);
    const country = countryOf(request);
    const browser = (request.headers.get("user-agent") ?? "").slice(0, 512);
    await env.DB.batch([
      ...(salt
        ? [
            env.DB.prepare(
              "INSERT OR IGNORE INTO usage_visitor (day, surface, hash) VALUES (?, ?, ?)",
            ).bind(today, batch.surface, await visitorHash(salt, ip, browser)),
          ]
        : []),
      ...Object.entries(batch.counts).map(([event, count]) =>
        env.DB.prepare(`INSERT INTO usage_count
            (day, surface, version, language, country, event, count)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (day, surface, version, language, country, event)
          DO UPDATE SET count = count + excluded.count`).bind(
          today,
          batch.surface satisfies Surface,
          batch.version,
          batch.language,
          country,
          event,
          count ?? 0,
        ),
      ),
    ]);
  } catch {
    /* A refused or failed batch is dropped; the answer is the same. */
  }
  return none();
}
