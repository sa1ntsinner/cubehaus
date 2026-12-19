import { keepAppleToken, revokeApple } from "./apple-token";
import {
  clientKey,
  cookie,
  deviceId,
  equal,
  hash,
  keyHash,
  network,
  nowSeconds,
  random,
  rate,
  readCookie,
  session,
  startSession,
} from "./auth";
import { appleClientSecret, base64url, verifyIdToken } from "./jwt";
import { nativeBack } from "./native";
import { passwordScheme } from "./password";
import { pictureUrl, wcaAvatar } from "./picture";
import { ApiError, canMail, type Env, json, readBody } from "./platform";

/** Every provider, in the order a sign-in screen offers them. */
export const providers = ["google", "apple", "github", "wca"] as const;
export type Provider = (typeof providers)[number];

/** The cookie that ties a sign-in under way to the browser that started it. */
export const flowCookie = "__Host-cubehaus-oauth";
/** The cookie that ties a provider waiting to be linked to the same browser. */
const pendingCookie = "__Host-cubehaus-link";
export const flowSeconds = 600;
const pendingSeconds = 900;
const site = "https://cubehaus.app";
const localHosts = ["127.0.0.1", "localhost"];

/**
 * Apple posts its answer from its own site (form_post), and a Lax cookie is not sent on a
 * cross-site POST; these two cookies say nothing alone and are checked against a hash.
 */
export function crossSiteCookie(name: string, value: string, age: number) {
  return `${name}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=None`;
}

type Endpoints = {
  authorize: string;
  token: string;
  jwks?: string;
  user?: string;
  emails?: string;
  revoke?: string;
};

export function endpoints(
  env: Env,
  request: Request,
  provider: Provider,
): Endpoints {
  const fake = local(request) ? env.OAUTH_TEST_BASE : undefined;
  if (fake) {
    const base = `${fake.replace(/\/$/, "")}/${provider}`;
    return {
      authorize: `${base}/authorize`,
      token: `${base}/token`,
      jwks: `${base}/jwks`,
      user: `${base}/user`,
      emails: `${base}/emails`,
      revoke: `${base}/revoke`,
    };
  }
  switch (provider) {
    case "google":
      return {
        authorize: "https://accounts.google.com/o/oauth2/v2/auth",
        token: "https://oauth2.googleapis.com/token",
        jwks: "https://www.googleapis.com/oauth2/v3/certs",
      };
    case "github":
      return {
        authorize: "https://github.com/login/oauth/authorize",
        token: "https://github.com/login/oauth/access_token",
        user: "https://api.github.com/user",
        emails: "https://api.github.com/user/emails",
      };
    case "wca":
      return {
        authorize: "https://www.worldcubeassociation.org/oauth/authorize",
        token: "https://www.worldcubeassociation.org/oauth/token",
        user: "https://www.worldcubeassociation.org/api/v0/me",
      };
    case "apple":
      return {
        authorize: "https://appleid.apple.com/auth/authorize",
        token: "https://appleid.apple.com/auth/token",
        jwks: "https://appleid.apple.com/auth/keys",
        revoke: "https://appleid.apple.com/auth/revoke",
      };
  }
}

export function local(request: Request) {
  return localHosts.includes(new URL(request.url).hostname);
}

/** Where the browser comes back to; fixed for the live site, never taken from a request. */
export function redirectUri(env: Env, request: Request, provider: Provider) {
  const origin = local(request)
    ? (env.SITE_ORIGIN ?? new URL(request.url).origin)
    : site;
  return `${origin}/api/auth/${provider}/callback`;
}

export function credentials(env: Env, provider: Provider) {
  const pairs = {
    google: [env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET],
    github: [env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET],
    wca: [env.WCA_CLIENT_ID, env.WCA_CLIENT_SECRET],
    apple: [env.APPLE_SERVICES_ID, env.APPLE_KEY],
  } as const;
  const [id, secret] = pairs[provider];
  if (!id || !secret) return null;
  if (provider === "apple" && (!env.APPLE_TEAM_ID || !env.APPLE_KEY_ID))
    return null;
  return { id, secret };
}

async function challenge(verifier: string) {
  return base64url(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
}

/** The provider's authorize address for a new sign-in, and the row that remembers it. */
export async function authorizeUrl(
  env: Env,
  request: Request,
  provider: Provider,
  flow: { state: string; verifier: string; nonce: string },
) {
  const client = credentials(env, provider);
  if (!client) throw new ApiError(503, "provider_unavailable");
  const url = new URL(endpoints(env, request, provider).authorize);
  const params: Record<string, string> = {
    response_type: "code",
    client_id: client.id,
    redirect_uri: redirectUri(env, request, provider),
    state: flow.state,
  };
  if (provider === "google") {
    // The fewest scopes that sign a person in: no API access, nothing kept at Google.
    params.scope = "openid email profile";
    params.nonce = flow.nonce;
    params.prompt = "select_account";
  } else if (provider === "github") {
    params.scope = "user:email";
    params.allow_signup = "true";
  } else if (provider === "wca") {
    params.scope = "public";
  } else {
    // Apple answers by POST and gives the name and email only the first time.
    params.scope = "name email";
    params.response_mode = "form_post";
    params.nonce = flow.nonce;
  }
  // Apple documents no PKCE; its client secret is a signed key and the nonce binds the token.
  if (provider !== "apple") {
    params.code_challenge = await challenge(flow.verifier);
    params.code_challenge_method = "S256";
  }
  for (const [key, value] of Object.entries(params))
    url.searchParams.set(key, value);
  return url.toString();
}

export type Profile = {
  subject: string;
  /** Kept only when the provider vouches for it; only then is it matched to accounts. */
  email: string | null;
  verified: boolean;
  name: string | null;
  wcaId: string | null;
  /**
   * The address of the picture the service shows for the person, on the service's own
   * picture host; null when it has none, absent when the service never gives one (Apple).
   */
  picture?: string | null | undefined;
  /** Apple's refresh token, kept (encrypted) only to revoke it later. */
  refresh?: string | undefined;
};

export async function fetchJson(url: string, init: RequestInit) {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  if (text.length > 200_000) throw new Error("Provider answer too large");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`Provider answered ${response.status}`);
  }
  // The provider's error code (invalid_grant, invalid_client …) says what to fix; it is
  // logged as a short word, never with the code, tokens or the person's details.
  const code = (body as { error?: unknown } | null)?.error;
  const reason =
    typeof code === "string" && /^[a-z_]{1,40}$/.test(code) ? ` ${code}` : "";
  if (!response.ok || !body || typeof body !== "object" || reason)
    throw new Error(`Provider answered ${response.status}${reason}`);
  return body as Record<string, unknown>;
}

function form(values: Record<string, string>) {
  return {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams(values).toString(),
  };
}

export function cleanEmail(value: unknown) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ? email
    : null;
}

export function cleanName(value: unknown) {
  if (typeof value !== "string") return null;
  const name = value.replace(/\s+/g, " ").trim().slice(0, 80);
  return name || null;
}

/** Trades the code for the person's identity at the provider. */
export async function exchange(
  env: Env,
  request: Request,
  provider: Provider,
  input: {
    code: string;
    verifier: string;
    nonce: string;
    user?: string | undefined;
  },
): Promise<Profile> {
  const client = credentials(env, provider);
  if (!client) throw new ApiError(503, "provider_unavailable");
  const urls = endpoints(env, request, provider);
  const redirect_uri = redirectUri(env, request, provider);
  const common = {
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri,
    client_id: client.id,
  };
  if (provider === "google" || provider === "apple") {
    const secret =
      provider === "apple"
        ? await appleClientSecret({
            teamId: env.APPLE_TEAM_ID ?? "",
            keyId: env.APPLE_KEY_ID ?? "",
            clientId: client.id,
            key: client.secret,
          })
        : client.secret;
    const tokens = await fetchJson(
      urls.token,
      form({
        ...common,
        client_secret: secret,
        ...(provider === "google" && { code_verifier: input.verifier }),
      }),
    );
    if (typeof tokens.id_token !== "string") throw new Error("No ID token");
    const claims = await verifyIdToken(tokens.id_token, {
      jwks: urls.jwks ?? "",
      issuers:
        provider === "google"
          ? ["https://accounts.google.com", "accounts.google.com"]
          : ["https://appleid.apple.com"],
      audience: client.id,
      nonce: input.nonce,
    });
    const email = cleanEmail(claims.email);
    const vouched =
      claims.email_verified === true || claims.email_verified === "true";
    if (provider === "google") {
      // Google speaks for an address only for Gmail and its Workspace domains (hd).
      const authoritative =
        email?.endsWith("@gmail.com") || typeof claims.hd === "string";
      return {
        subject: claims.sub,
        email: vouched && authoritative ? email : null,
        verified: !!(vouched && authoritative && email),
        // Shown beside the method, and in place of an address Google does not vouch for.
        name: cleanName(claims.name),
        wcaId: null,
        picture: pictureUrl(env, request, "google", claims.picture),
      };
    }
    let name: string | null = null;
    try {
      // The name comes in the posted form, only the first time; it is shown, never trusted.
      const user = JSON.parse(input.user ?? "null") as {
        name?: { firstName?: unknown; lastName?: unknown };
      } | null;
      name = cleanName(
        [user?.name?.firstName, user?.name?.lastName]
          .filter((part) => typeof part === "string")
          .join(" "),
      );
    } catch {
      name = null;
    }
    return {
      subject: claims.sub,
      email: vouched ? email : null,
      verified: !!(vouched && email),
      name,
      wcaId: null,
      refresh:
        typeof tokens.refresh_token === "string"
          ? tokens.refresh_token
          : undefined,
    };
  }
  const tokens = await fetchJson(
    urls.token,
    form({
      ...common,
      client_secret: client.secret,
      code_verifier: input.verifier,
    }),
  );
  const access = tokens.access_token;
  if (typeof access !== "string" || !access) throw new Error("No token");
  const headers = {
    Authorization: `Bearer ${access}`,
    Accept: "application/json",
    "User-Agent": "cubehaus",
  };
  if (provider === "github") {
    const user = await fetchJson(urls.user ?? "", { headers });
    if (typeof user.id !== "number") throw new Error("No GitHub user");
    let email: string | null = null;
    try {
      const response = await fetch(urls.emails ?? "", {
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      const list: unknown = response.ok ? await response.json() : [];
      // Only the primary address GitHub has verified counts.
      const primary = Array.isArray(list)
        ? (
            list as { email?: unknown; primary?: unknown; verified?: unknown }[]
          ).find((item) => item?.primary === true && item.verified === true)
        : undefined;
      email = cleanEmail(primary?.email);
    } catch {
      email = null;
    }
    return {
      subject: String(user.id),
      email,
      verified: !!email,
      name: cleanName(user.login),
      wcaId: null,
      picture: pictureUrl(env, request, "github", user.avatar_url),
    };
  }
  const body = await fetchJson(urls.user ?? "", { headers });
  const me = body.me as {
    id?: unknown;
    wca_id?: unknown;
    name?: unknown;
    avatar?: unknown;
  };
  if (typeof me?.id !== "number") throw new Error("No WCA user");
  const wcaId =
    typeof me.wca_id === "string" && /^\d{4}[A-Z]{4}\d{2}$/.test(me.wca_id)
      ? me.wca_id
      : null;
  // The WCA scope `public` carries no email: these accounts are matched by nothing.
  return {
    subject: String(me.id),
    email: null,
    verified: false,
    name: cleanName(me.name),
    wcaId,
    picture: wcaAvatar(env, request, me.avatar),
  };
}

export type Flow = {
  provider: Provider;
  binder: string;
  verifier: string;
  nonce: string;
  account: string | null;
  device: string | null;
  /** The app's secret, hashed, when the iPhone or desktop app started the sign-in. */
  challenge?: string | null;
  name?: string | null;
};

export type Result =
  | "ok"
  | "linked"
  | "confirm"
  | "taken"
  | "failed"
  | "cancelled"
  | "unavailable";

export type Identity = {
  provider: Provider;
  email: string | null;
  name: string | null;
  wcaId: string | null;
};

export async function accountMethods(env: Env, account: string) {
  const [row, identities, passkeys] = await Promise.all([
    env.DB.prepare("SELECT password FROM account WHERE id = ?")
      .bind(account)
      .first<{ password: string }>(),
    env.DB.prepare(`SELECT provider, email, name, wca_id AS wcaId FROM auth_identity
      WHERE account = ? ORDER BY created, rowid`)
      .bind(account)
      .all<Identity>(),
    env.DB.prepare(`SELECT id, created FROM auth_passkey WHERE account = ?
      ORDER BY created, rowid`)
      .bind(account)
      .all<{ id: string; created: number }>(),
  ]);
  return [
    ...(row?.password ? [{ provider: "email" as const }] : []),
    ...identities.results,
    ...passkeys.results.map((passkey) => ({
      provider: "passkey" as const,
      ...passkey,
    })),
  ];
}

function insertIdentity(
  env: Env,
  account: string,
  provider: string,
  profile: Profile,
) {
  // The picture itself is fetched when the account is next loaded (picture.ts).
  return env.DB.prepare(`INSERT INTO auth_identity
    (provider, subject, account, email, verified, name, wca_id, created, picture)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`).bind(
    provider,
    profile.subject,
    account,
    profile.email,
    profile.verified ? 1 : 0,
    profile.name,
    profile.wcaId,
    nowSeconds(),
    profile.picture ?? null,
  );
}

/** The app sends the secret it started a sign-in with; a browser sends its cookie. */
export const pendingHeader = "x-cubehaus-pending";
function pendingBinder(request: Request) {
  return (
    readCookie(request, pendingCookie) ??
    request.headers.get(pendingHeader) ??
    undefined
  );
}

/**
 * After the person signed in to an account in this browser: a provider that waited for
 * exactly that account is linked. Any other sign-in drops it: the question is asked once.
 */
export async function linkPending(env: Env, request: Request, account: string) {
  const binder = pendingBinder(request);
  if (!binder || !/^[a-f0-9]{64}$/.test(binder)) return undefined;
  const clear = crossSiteCookie(pendingCookie, "", 0);
  const row = await env.DB.prepare(
    "DELETE FROM auth_pending WHERE binder = ? AND expires > ? RETURNING *",
  )
    .bind(await hash(binder), nowSeconds())
    .first<{
      target: string;
      provider: Provider;
      subject: string;
      email: string | null;
      verified: number;
      name: string | null;
      wca_id: string | null;
      picture: string | null;
    }>();
  if (!row || row.target !== account) return { cookie: clear };
  const linked = await insertIdentity(env, account, row.provider, {
    subject: row.subject,
    email: row.email,
    verified: !!row.verified,
    name: row.name,
    wcaId: row.wca_id,
    picture: row.picture,
  }).run();
  return {
    cookie: clear,
    provider: linked.meta.changes ? row.provider : undefined,
  };
}

/**
 * Decides what a provider's identity means here: sign in, link, ask, or refuse. On "ok"
 * it names the account; the caller starts the session the way its client keeps one.
 */
export async function settle(
  env: Env,
  flow: Flow,
  profile: Profile,
): Promise<{ result: Result; cookies: string[]; account?: string }> {
  const cookies: string[] = [];
  const owner = await env.DB.prepare(
    "SELECT account FROM auth_identity WHERE provider = ? AND subject = ?",
  )
    .bind(flow.provider, profile.subject)
    .first<{ account: string }>();
  if (flow.account) {
    // Linking from a signed-in account: never take an identity another account holds.
    if (owner)
      return {
        result: owner.account === flow.account ? "linked" : "taken",
        cookies,
      };
    const added = await insertIdentity(
      env,
      flow.account,
      flow.provider,
      profile,
    ).run();
    return { result: added.meta.changes ? "linked" : "taken", cookies };
  }
  if (!flow.device) return { result: "failed", cookies };
  let account = owner?.account;
  if (account) {
    // What the provider says now replaces what it said before; Apple's name stays. A
    // sign-in renews the picture's copy (fetched at the next load); a service that shows
    // no picture any more takes its copy away.
    const picture =
      profile.picture === undefined
        ? ""
        : profile.picture === null
          ? `, picture = NULL, picture_id = NULL, picture_type = NULL,
            picture_data = NULL, picture_tried = ${nowSeconds()}`
          : ", picture = ?7, picture_tried = 0";
    await env.DB.prepare(`UPDATE auth_identity SET email = ?1, verified = ?2,
      name = coalesce(?3, name), wca_id = coalesce(?4, wca_id)${picture}
      WHERE provider = ?5 AND subject = ?6`)
      .bind(
        profile.email,
        profile.verified ? 1 : 0,
        profile.name,
        profile.wcaId,
        flow.provider,
        profile.subject,
        ...(profile.picture ? [profile.picture] : []),
      )
      .run();
  } else {
    if (profile.verified && profile.email) {
      const existing = await env.DB.prepare(
        "SELECT id, verified FROM account WHERE email = ?",
      )
        .bind(profile.email)
        .first<{ id: string; verified: number }>();
      if (existing?.verified) {
        // Never merge on an email alone: ask, and link once the person signs in there.
        // An app's own secret is its binder; a browser gets a cookie.
        const binder = flow.challenge ? null : random(32);
        await env.DB.prepare(`INSERT INTO auth_pending
          (binder, target, provider, subject, email, verified, name, wca_id, expires,
            picture)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(
            binder === null ? (flow.challenge ?? "") : await hash(binder),
            existing.id,
            flow.provider,
            profile.subject,
            profile.email,
            1,
            profile.name,
            profile.wcaId,
            nowSeconds() + pendingSeconds,
            profile.picture ?? null,
          )
          .run();
        if (binder !== null)
          cookies.push(crossSiteCookie(pendingCookie, binder, pendingSeconds));
        return { result: "confirm", cookies };
      }
      if (existing) {
        // Someone started a registration with this address and never proved it; the
        // provider has proved it now. That account never had a session or data.
        await env.DB.prepare(
          "DELETE FROM account WHERE id = ? AND verified = 0",
        )
          .bind(existing.id)
          .run();
      }
    }
    const id = crypto.randomUUID();
    const email = profile.verified && profile.email ? profile.email : `~${id}`;
    const create = (address: string) =>
      env.DB.batch([
        env.DB.prepare(`INSERT INTO account (id, email, salt, password, verified, created)
          VALUES (?, ?, '', '', 1, ?)`).bind(id, address, nowSeconds()),
        insertIdentity(env, id, flow.provider, profile),
      ]);
    try {
      await create(email);
    } catch (error) {
      // The address was taken a moment ago: this account goes on without it.
      if (email.startsWith("~") || !String(error).includes("UNIQUE"))
        throw error;
      await create(`~${id}`);
    }
    const created = await env.DB.prepare(
      "SELECT account FROM auth_identity WHERE provider = ? AND subject = ?",
    )
      .bind(flow.provider, profile.subject)
      .first<{ account: string }>();
    account = created?.account;
    if (!account) return { result: "failed", cookies };
  }
  return { result: "ok", cookies, account };
}

/** A browser signed in: its session cookie, and a provider waiting for this account linked. */
export async function signInBrowser(
  env: Env,
  request: Request,
  account: string,
  device: string,
): Promise<{ result: Result; cookies: string[] }> {
  const token = await startSession(env, account, device);
  const cookies = [cookie(token)];
  const linked = await linkPending(env, request, account);
  if (linked) cookies.push(linked.cookie);
  return { result: linked?.provider ? "linked" : "ok", cookies };
}

function back(result: Result, cookies: string[]) {
  const headers = new Headers({
    Location: `/#/settings/account/oauth/${result}`,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  });
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(null, { status: 303, headers });
}

/** A posted body read only up to its limit; past it, null. */
async function smallText(request: Request, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > limit) return null;
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export function clientIp(request: Request) {
  return network(request.headers.get("cf-connecting-ip") ?? "local");
}

/** The provider sends the browser back here with a code (Apple by POST, the rest by GET). */
export async function oauthCallback(
  request: Request,
  env: Env,
  provider: Provider,
) {
  const cookies = [crossSiteCookie(flowCookie, "", 0)];
  const expected = provider === "apple" ? "POST" : "GET";
  if (request.method !== expected)
    throw new ApiError(405, "method_not_allowed");
  try {
    await rate(env, "oauth-callback", [[`ip:${clientIp(request)}`, 60]]);
  } catch {
    return back("failed", cookies);
  }
  let params: URLSearchParams;
  if (expected === "POST") {
    const type = request.headers.get("content-type") ?? "";
    const length = Number(request.headers.get("content-length") ?? 0);
    if (
      !type.startsWith("application/x-www-form-urlencoded") ||
      length > 16_384
    )
      return back("failed", cookies);
    const body = await smallText(request, 16_384);
    if (body === null) return back("failed", cookies);
    params = new URLSearchParams(body);
  } else params = new URL(request.url).searchParams;
  const state = params.get("state") ?? "";
  const binder = readCookie(request, flowCookie) ?? "";
  if (!/^[a-f0-9]{64}$/.test(state) || !/^[a-f0-9]{64}$/.test(binder))
    return back("failed", cookies);
  // Used once: the row goes whatever happens next.
  const flow = await env.DB.prepare(
    "DELETE FROM auth_flow WHERE state = ? AND expires > ? RETURNING *",
  )
    .bind(await hash(state), nowSeconds())
    .first<Flow>();
  if (
    !flow ||
    flow.provider !== provider ||
    !equal(flow.binder, await hash(binder))
  )
    return back("failed", cookies);
  const end = (result: Result) =>
    flow.challenge
      ? nativeBack(env, flow, { result, cookies: [] }, cookies)
      : back(result, cookies);
  if (params.has("error")) return end("cancelled");
  const code = params.get("code") ?? "";
  if (!code || code.length > 2048) return end("failed");
  let profile: Profile;
  try {
    profile = await exchange(env, request, provider, {
      code,
      verifier: flow.verifier,
      nonce: flow.nonce,
      user: params.get("user") ?? undefined,
    });
  } catch (error) {
    if (error instanceof ApiError) return end("unavailable");
    console.error(
      "Provider sign-in failed",
      provider,
      error instanceof Error ? error.message : "error",
    );
    return end("failed");
  }
  if (provider === "apple" && env.APPLE_SERVICES_ID)
    await keepAppleToken(
      env,
      profile.subject,
      env.APPLE_SERVICES_ID,
      profile.refresh,
    );
  const settled = await settle(env, flow, profile);
  if (flow.challenge) return nativeBack(env, flow, settled, cookies);
  if (settled.account && flow.device) {
    const signedIn = await signInBrowser(
      env,
      request,
      settled.account,
      flow.device,
    );
    return back(signedIn.result, [
      ...cookies,
      ...settled.cookies,
      ...signedIn.cookies,
    ]);
  }
  return back(settled.result, [...cookies, ...settled.cookies]);
}

export const oauthEndpoints = [
  "oauth",
  "pending",
  "unlink",
  "password",
  "providers",
];

/** The ways into account ?1; a change that would leave none is refused in its statement. */
export const lastMethodGuard = `(SELECT count(*) FROM auth_identity WHERE account = ?1)
  + (SELECT password != '' FROM account WHERE id = ?1)
  + (SELECT count(*) FROM auth_passkey WHERE account = ?1)`;

/** Start a sign-in or a link, answer the waiting question, unlink, add a password. */
export async function oauthApi(request: Request, env: Env, endpoint: string) {
  if (endpoint === "providers") {
    // What a sign-in screen offers: a provider without its client here has no button.
    if (request.method !== "GET") throw new ApiError(405, "method_not_allowed");
    return json({
      providers: providers.filter((provider) => credentials(env, provider)),
      email: canMail(env, request),
    });
  }
  if (endpoint === "pending" && request.method === "GET") {
    const binder = pendingBinder(request);
    if (!binder || !/^[a-f0-9]{64}$/.test(binder))
      throw new ApiError(404, "not_found");
    const row =
      await env.DB.prepare(`SELECT p.provider, a.email FROM auth_pending p
      JOIN account a ON a.id = p.target WHERE p.binder = ? AND p.expires > ?`)
        .bind(await hash(binder), nowSeconds())
        .first<{ provider: Provider; email: string }>();
    if (!row) throw new ApiError(404, "not_found");
    return json(row);
  }
  if (request.method !== "POST") throw new ApiError(405, "method_not_allowed");
  const input = await readBody(request, 4096);
  if (endpoint === "pending") {
    const binder = pendingBinder(request);
    if (binder && /^[a-f0-9]{64}$/.test(binder))
      await env.DB.prepare("DELETE FROM auth_pending WHERE binder = ?")
        .bind(await hash(binder))
        .run();
    return json({}, 200, {
      "Set-Cookie": crossSiteCookie(pendingCookie, "", 0),
    });
  }
  if (endpoint === "oauth") {
    const provider = input.provider;
    if (
      typeof provider !== "string" ||
      !providers.includes(provider as Provider)
    )
      throw new ApiError(400, "invalid_provider");
    await rate(env, "oauth", [[`ip:${clientIp(request)}`, 30]]);
    const link = input.link === true;
    const account = link
      ? (await session(request, env, input.account)).account
      : null;
    const device = link ? null : deviceId(input.device);
    const binder = random(32);
    const flow = { state: random(32), verifier: random(32), nonce: random(32) };
    const url = await authorizeUrl(env, request, provider as Provider, flow);
    await env.DB.prepare(`INSERT INTO auth_flow
      (state, binder, provider, verifier, nonce, account, device, expires)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(
        await hash(flow.state),
        await hash(binder),
        provider,
        flow.verifier,
        flow.nonce,
        account,
        device,
        nowSeconds() + flowSeconds,
      )
      .run();
    return json({ url }, 200, {
      "Set-Cookie": crossSiteCookie(flowCookie, binder, flowSeconds),
    });
  }
  const current = await session(request, env, input.account);
  await rate(env, endpoint, [[`account:${current.account}`, 20]]);
  if (endpoint === "unlink") {
    const method = input.provider;
    // The last way in is never removed; the check runs in the same statement as the change.
    const others = lastMethodGuard;
    let changed: { meta: { changes: number } };
    if (method === "email") {
      changed =
        await env.DB.prepare(`UPDATE account SET salt = '', password = ''
        WHERE id = ?1 AND password != '' AND ${others} > 1`)
          .bind(current.account)
          .run();
    } else if (
      typeof method === "string" &&
      providers.includes(method as Provider)
    ) {
      // Apple is told to end the app's authorization before its identity goes.
      if (method === "apple") {
        const apple = await env.DB.prepare(`SELECT subject FROM auth_identity
          WHERE account = ?1 AND provider = 'apple' AND ${others} > 1`)
          .bind(current.account)
          .first<{ subject: string }>();
        if (apple) await revokeApple(env, request, apple.subject);
      }
      changed = await env.DB.prepare(`DELETE FROM auth_identity
        WHERE account = ?1 AND provider = ?2 AND ${others} > 1`)
        .bind(current.account, method)
        .run();
    } else throw new ApiError(400, "invalid_provider");
    if (!changed.meta.changes) throw new ApiError(409, "last_method");
    return json({});
  }
  if (endpoint === "password") {
    // A password is added to an account that has a vouched email and no password yet.
    // The key was derived from the account's email, which the client already knows.
    const key = clientKey(input.key);
    const salt = random(16);
    const digest = await keyHash(key, salt);
    const changed =
      await env.DB.prepare(`UPDATE account SET salt = ?, password = ?, scheme = ?
      WHERE id = ? AND password = '' AND email LIKE '%@%'`)
        .bind(salt, digest, passwordScheme, current.account)
        .run();
    if (!changed.meta.changes) throw new ApiError(409, "password_exists");
    return json({});
  }
  throw new ApiError(404, "not_found");
}

/** The official records of the account's WCA ID, from the WCA's public API. */
export async function wcaRecords(request: Request, env: Env) {
  if (request.method !== "GET") throw new ApiError(405, "method_not_allowed");
  const current = await session(request, env);
  await rate(env, "wca", [[`account:${current.account}`, 60]]);
  const row = await env.DB.prepare(
    "SELECT wca_id FROM auth_identity WHERE account = ? AND provider = 'wca'",
  )
    .bind(current.account)
    .first<{ wca_id: string | null }>();
  const wcaId = row?.wca_id;
  if (!wcaId) return json({ wcaId: null, records: {} });
  const base =
    local(request) && env.OAUTH_TEST_BASE
      ? `${env.OAUTH_TEST_BASE.replace(/\/$/, "")}/wca/persons/`
      : "https://www.worldcubeassociation.org/api/v0/persons/";
  const response = await fetch(`${base}${wcaId}`, {
    headers: { Accept: "application/json", "User-Agent": "cubehaus" },
    signal: AbortSignal.timeout(10_000),
    // Records change after a competition at most; a day is fresh enough.
    cf: { cacheTtl: 86400, cacheEverything: true },
  } as RequestInit);
  if (!response.ok) throw new ApiError(502, "wca_unavailable");
  const body = (await response.json()) as {
    personal_records?: Record<
      string,
      { single?: { best?: unknown }; average?: { best?: unknown } }
    >;
  };
  const records: Record<string, { single?: number; average?: number }> = {};
  for (const [event, record] of Object.entries(body.personal_records ?? {})) {
    if (!/^[a-z0-9]{3,8}$/.test(event)) continue;
    const single = record?.single?.best;
    const average = record?.average?.best;
    records[event] = {
      ...(typeof single === "number" && single > 0 && { single }),
      ...(typeof average === "number" && average > 0 && { average }),
    };
  }
  return json({ wcaId, records });
}
