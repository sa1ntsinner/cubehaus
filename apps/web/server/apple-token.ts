/**
 * Sign in with Apple refresh tokens, kept only so they can be revoked: when an account is
 * deleted or Apple is unlinked, Apple is told to end the app's authorization
 * (https://appleid.apple.com/auth/revoke), as App Store Review Guideline 5.1.1(v) asks.
 *
 * A token is stored encrypted (AES-GCM, key in the APPLE_TOKEN_KEY secret) together with
 * the client it was issued to: the Services ID for the web flow, the bundle ID for the
 * iPhone app. Revoking needs that same client and a client secret signed for it.
 */
import { nowSeconds } from "./auth";
import {
  appleClientSecret,
  base64url,
  fromBase64url,
  verifyIdToken,
} from "./jwt";
import { endpoints, fetchJson } from "./oauth";
import type { Env } from "./platform";

const text = new TextEncoder();
const version = "v1";

/** The client the iPhone app's Sign in with Apple codes and tokens are issued to. */
export function appleBundleId(env: Env) {
  return env.APPLE_BUNDLE_ID ?? "app.cubehaus.mobile";
}

/** A client secret for one of our Apple clients, or null when the key is not configured. */
export async function appleSecretFor(env: Env, clientId: string) {
  if (!env.APPLE_KEY || !env.APPLE_TEAM_ID || !env.APPLE_KEY_ID) return null;
  return appleClientSecret({
    teamId: env.APPLE_TEAM_ID,
    keyId: env.APPLE_KEY_ID,
    clientId,
    key: env.APPLE_KEY,
  });
}

/** The key is 32 bytes in base64 (either alphabet); anything else keeps no token. */
async function tokenKey(env: Env) {
  let raw: Uint8Array;
  try {
    raw = fromBase64url(
      (env.APPLE_TOKEN_KEY ?? "")
        .trim()
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, ""),
    );
  } catch {
    return null;
  }
  if (raw.byteLength !== 32) return null;
  return crypto.subtle.importKey("raw", new Uint8Array(raw), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

/** The row's subject and client are bound into the ciphertext: a token cannot be moved. */
function boundTo(subject: string, client: string) {
  return text.encode(`${subject}\n${client}`);
}

export async function sealToken(
  env: Env,
  subject: string,
  client: string,
  token: string,
) {
  const key = await tokenKey(env);
  if (!key) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: boundTo(subject, client) },
      key,
      text.encode(token),
    ),
  );
  return `${version}.${base64url(iv)}.${base64url(sealed)}`;
}

export async function openToken(
  env: Env,
  subject: string,
  client: string,
  stored: string,
) {
  const key = await tokenKey(env);
  const [tag, iv = "", sealed = ""] = stored.split(".");
  if (!key || tag !== version) return null;
  try {
    const plain = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: fromBase64url(iv),
        additionalData: boundTo(subject, client),
      },
      key,
      fromBase64url(sealed),
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

/** Keeps the newest refresh token for this person and client; never fails a sign-in. */
export async function keepAppleToken(
  env: Env,
  subject: string,
  client: string,
  refresh: unknown,
) {
  if (typeof refresh !== "string" || !refresh || refresh.length > 4096) return;
  try {
    const sealed = await sealToken(env, subject, client, refresh);
    if (!sealed) {
      console.error("Apple token not kept", "no_key");
      return;
    }
    await env.DB.prepare(`INSERT INTO auth_apple_token (subject, client, token, created)
      VALUES (?, ?, ?, ?) ON CONFLICT (subject, client) DO UPDATE SET
      token = excluded.token, created = excluded.created`)
      .bind(subject, client, sealed, nowSeconds())
      .run();
  } catch (error) {
    console.error(
      "Apple token not kept",
      error instanceof Error ? error.name : "error",
    );
  }
}

/**
 * The iPhone app's authorization code, traded with the bundle ID for Apple's tokens. Its
 * identity token must name the same person the app's identity token named. No
 * redirect_uri: the app's request had none.
 */
export async function exchangeNativeCode(
  env: Env,
  request: Request,
  code: string,
  subject: string,
) {
  const client = appleBundleId(env);
  try {
    const secret = await appleSecretFor(env, client);
    if (!secret) throw new Error("No Apple key");
    const urls = endpoints(env, request, "apple");
    const tokens = await fetchJson(urls.token, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: client,
        client_secret: secret,
      }).toString(),
    });
    if (typeof tokens.id_token !== "string") throw new Error("No ID token");
    const claims = await verifyIdToken(tokens.id_token, {
      jwks: urls.jwks ?? "",
      issuers: ["https://appleid.apple.com"],
      audience: client,
      nonce: null,
    });
    if (claims.sub !== subject) throw new Error("Other person");
    await keepAppleToken(env, subject, client, tokens.refresh_token);
  } catch (error) {
    console.error(
      "Apple code exchange failed",
      error instanceof Error ? error.message : "error",
    );
  }
}

/**
 * Tells Apple to revoke every token kept for this person, then forgets them. A failure is
 * logged by Apple's error code alone and never stops the deletion or unlink that called it.
 */
export async function revokeApple(env: Env, request: Request, subject: string) {
  const { results } = await env.DB.prepare(
    "SELECT client, token FROM auth_apple_token WHERE subject = ?",
  )
    .bind(subject)
    .all<{ client: string; token: string }>();
  const url = endpoints(env, request, "apple").revoke;
  for (const row of results) {
    try {
      const token = await openToken(env, subject, row.client, row.token);
      const secret = await appleSecretFor(env, row.client);
      if (!token || !secret || !url) throw new Error("unreadable");
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: row.client,
          client_secret: secret,
          token,
          token_type_hint: "refresh_token",
        }).toString(),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        let code = "";
        try {
          const body = (await response.json()) as { error?: unknown };
          if (
            typeof body.error === "string" &&
            /^[a-z_]{1,40}$/.test(body.error)
          )
            code = body.error;
        } catch {
          code = "";
        }
        throw new Error(code || `status_${response.status}`);
      }
    } catch (error) {
      console.error(
        "Apple revoke failed",
        error instanceof Error && /^[a-z0-9_]{1,40}$/.test(error.message)
          ? error.message
          : "error",
      );
    }
  }
  await env.DB.prepare("DELETE FROM auth_apple_token WHERE subject = ?")
    .bind(subject)
    .run();
}

/** The Apple identity of an account, if it has one: the person whose tokens to revoke. */
export async function revokeAppleFor(
  env: Env,
  request: Request,
  account: string,
) {
  const row = await env.DB.prepare(
    "SELECT subject FROM auth_identity WHERE account = ? AND provider = 'apple'",
  )
    .bind(account)
    .first<{ subject: string }>();
  if (row) await revokeApple(env, request, row.subject);
}
