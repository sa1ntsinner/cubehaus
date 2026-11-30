/**
 * Sign-in for the iPhone and desktop apps. They never hold a cookie: a session is a bearer
 * token the app keeps in the Keychain or the OS keyring, and only the app's native code
 * talks to /api (no Origin header, so no browser page can reach these endpoints).
 *
 * A provider (or a passkey) signs in through the system browser: the app sends the hash of
 * a secret it keeps and gets a one-time address; the browser gets the flow's cookie there
 * and goes to the provider; the callback hands a one-time code to `cubehaus://auth`, and
 * only the app's secret turns that code into a session (PKCE between the app and here).
 * Sign in with Apple on the iPhone is the system's own sheet; its identity token comes
 * here with the nonce it was asked for.
 */
import { appleBundleId, exchangeNativeCode } from "./apple-token";
import {
  deviceId,
  equal,
  hash,
  nowSeconds,
  random,
  rate,
  session,
  startSession,
} from "./auth";
import { verifyIdToken } from "./jwt";
import {
  authorizeUrl,
  cleanEmail,
  cleanName,
  clientIp,
  credentials,
  crossSiteCookie,
  endpoints,
  type Flow,
  flowCookie,
  flowSeconds,
  linkPending,
  type Provider,
  providers,
  type Result,
  settle,
} from "./oauth";
import { ApiError, type Env, json, readBody } from "./platform";

const site = "https://cubehaus.app";
const appReturn = "cubehaus://auth";
const handoffSeconds = 120;
const secretPattern = /^[a-f0-9]{64}$/;
/** What the app may sign in with in the browser: the providers and a passkey. */
type BrowserMethod = Provider | "passkey";

function fromApp(request: Request) {
  // Browsers send Origin on every POST; the apps' native code sends none.
  if (request.headers.has("origin") || request.headers.has("sec-fetch-site"))
    throw new ApiError(403, "cross_origin");
}

function deviceName(value: unknown) {
  return typeof value === "string" ? value.trim().slice(0, 80) || null : null;
}

function secret(value: unknown, code = "invalid_request") {
  if (typeof value !== "string" || !secretPattern.test(value))
    throw new ApiError(400, code);
  return value;
}

/** POST /api/auth/native: the app starts a browser sign-in and gets the address to open. */
export async function nativeStart(request: Request, env: Env) {
  if (request.method !== "POST") throw new ApiError(405, "method_not_allowed");
  fromApp(request);
  const input = await readBody(request, 4096);
  const method = input.provider;
  if (
    typeof method !== "string" ||
    !(method === "passkey" || providers.includes(method as Provider))
  )
    throw new ApiError(400, "invalid_provider");
  await rate(env, "native", [[`ip:${clientIp(request)}`, 30]]);
  if (method !== "passkey" && !credentials(env, method as Provider))
    throw new ApiError(503, "provider_unavailable");
  const challenge = secret(input.challenge);
  const link = input.link === true;
  if (link && method === "passkey") throw new ApiError(400, "invalid_provider");
  const account = link ? (await session(request, env)).account : null;
  const device = link ? null : deviceId(input.device);
  const hop = random(32);
  await env.DB.prepare(`INSERT INTO auth_native
    (hop, provider, challenge, account, device, name, expires) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(
      await hash(hop),
      method,
      challenge,
      account,
      device,
      deviceName(input.name),
      nowSeconds() + flowSeconds,
    )
    .run();
  const origin = local(request)
    ? (env.SITE_ORIGIN ?? new URL(request.url).origin)
    : site;
  return json({ url: `${origin}/api/auth/browser?hop=${hop}` });
}

function local(request: Request) {
  return ["127.0.0.1", "localhost"].includes(new URL(request.url).hostname);
}

function appBack(params: Record<string, string>, cookies: string[] = []) {
  const headers = new Headers({
    Location: `${appReturn}?${new URLSearchParams(params)}`,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  });
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(null, { status: 303, headers });
}

/**
 * GET /api/auth/browser?hop=…: in the system browser. The flow's cookie is set here, in
 * the browser that will come back, and the browser goes on to the provider (or to the
 * passkey page of the site).
 */
export async function browserHop(request: Request, env: Env) {
  if (request.method !== "GET") throw new ApiError(405, "method_not_allowed");
  try {
    await rate(env, "native-hop", [[`ip:${clientIp(request)}`, 60]]);
  } catch {
    return appBack({ result: "failed" });
  }
  const hop = new URL(request.url).searchParams.get("hop") ?? "";
  if (!secretPattern.test(hop)) return appBack({ result: "failed" });
  const row = await env.DB.prepare(
    "DELETE FROM auth_native WHERE hop = ? AND expires > ? RETURNING *",
  )
    .bind(await hash(hop), nowSeconds())
    .first<{
      provider: BrowserMethod;
      challenge: string;
      account: string | null;
      device: string | null;
      name: string | null;
    }>();
  if (!row) return appBack({ result: "failed" });
  const binder = random(32);
  const flow = { state: random(32), verifier: random(32), nonce: random(32) };
  let location: string;
  try {
    location =
      row.provider === "passkey"
        ? "/#/settings/account/passkey"
        : await authorizeUrl(env, request, row.provider, flow);
  } catch {
    return appBack({ result: "unavailable" });
  }
  await env.DB.prepare(`INSERT INTO auth_flow
    (state, binder, provider, verifier, nonce, account, device, expires, challenge, name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(
      await hash(flow.state),
      await hash(binder),
      row.provider,
      flow.verifier,
      flow.nonce,
      row.account,
      row.device,
      nowSeconds() + flowSeconds,
      row.challenge,
      row.name,
    )
    .run();
  return new Response(null, {
    status: 303,
    headers: {
      Location: location,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Set-Cookie": crossSiteCookie(flowCookie, binder, flowSeconds),
    },
  });
}

/** A one-time code for the app, kept hashed; only the app's secret redeems it. */
export async function handoffCode(
  env: Env,
  flow: { challenge: string; device: string; name?: string | null | undefined },
  account: string,
) {
  const code = random(32);
  await env.DB.prepare(`INSERT INTO auth_handoff
    (code, challenge, account, device, name, expires) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(
      await hash(code),
      flow.challenge,
      account,
      flow.device,
      flow.name ?? null,
      nowSeconds() + handoffSeconds,
    )
    .run();
  return code;
}

/** Where a provider's answer sends the browser when the app started the sign-in. */
export async function nativeBack(
  env: Env,
  flow: Flow,
  settled: { result: Result; account?: string; cookies: string[] },
  cookies: string[],
) {
  const all = [...cookies, ...settled.cookies];
  if (
    settled.result === "ok" &&
    settled.account &&
    flow.device &&
    flow.challenge
  ) {
    const code = await handoffCode(
      env,
      { challenge: flow.challenge, device: flow.device, name: flow.name },
      settled.account,
    );
    return appBack({ result: "ok", code }, all);
  }
  return appBack({ result: settled.result }, all);
}

/** POST /api/auth/handoff: the app's code and secret for a session token. */
export async function handoff(request: Request, env: Env) {
  if (request.method !== "POST") throw new ApiError(405, "method_not_allowed");
  fromApp(request);
  const input = await readBody(request, 4096);
  await rate(env, "handoff", [[`ip:${clientIp(request)}`, 30]]);
  const code = secret(input.code, "link_expired");
  const verifier = secret(input.verifier, "link_expired");
  // Used once: the row goes whether the secret matches or not.
  const row = await env.DB.prepare(
    "DELETE FROM auth_handoff WHERE code = ? AND expires > ? RETURNING *",
  )
    .bind(await hash(code), nowSeconds())
    .first<{
      challenge: string;
      account: string;
      device: string;
      name: string | null;
    }>();
  if (!row || !equal(row.challenge, await hash(verifier)))
    throw new ApiError(400, "link_expired");
  const token = await startSession(env, row.account, row.device, row.name);
  const linked = await linkPending(env, request, row.account);
  return json({ token, ...(linked?.provider && { linked: linked.provider }) });
}

/** The account a passkey signed in to, handed to the app that opened this browser. */
export async function passkeyHandoff(
  env: Env,
  binder: string | undefined,
  account: string,
) {
  if (!binder || !secretPattern.test(binder)) return null;
  const flow = await env.DB.prepare(
    "DELETE FROM auth_flow WHERE binder = ? AND provider = 'passkey' AND expires > ? RETURNING *",
  )
    .bind(await hash(binder), nowSeconds())
    .first<Flow>();
  if (!flow?.challenge || !flow.device) return null;
  const code = await handoffCode(
    env,
    { challenge: flow.challenge, device: flow.device, name: flow.name },
    account,
  );
  return `${appReturn}?${new URLSearchParams({ result: "ok", code })}`;
}

async function sha256Hex(value: string) {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/**
 * POST /api/auth/apple/native: Sign in with Apple from the iPhone app's own sheet. The
 * identity token is for the app's bundle ID, and its nonce is the SHA-256 of the one the
 * app sends, so a token taken elsewhere cannot be replayed without that secret.
 */
export async function appleNative(request: Request, env: Env) {
  if (request.method !== "POST") throw new ApiError(405, "method_not_allowed");
  fromApp(request);
  const input = await readBody(request, 16_384);
  await rate(env, "apple-native", [[`ip:${clientIp(request)}`, 30]]);
  const link = input.link === true;
  const account = link ? (await session(request, env)).account : null;
  const device = link ? null : deviceId(input.device);
  const verifier = input.verifier === undefined ? null : secret(input.verifier);
  if (
    typeof input.token !== "string" ||
    input.token.length > 8192 ||
    typeof input.nonce !== "string" ||
    !/^[A-Za-z0-9_-]{32,128}$/.test(input.nonce) ||
    (input.code !== undefined &&
      (typeof input.code !== "string" ||
        !input.code ||
        input.code.length > 2048))
  )
    throw new ApiError(400, "failed");
  const audience = appleBundleId(env);
  let claims: Awaited<ReturnType<typeof verifyIdToken>>;
  try {
    claims = await verifyIdToken(input.token, {
      jwks: endpoints(env, request, "apple").jwks ?? "",
      issuers: ["https://appleid.apple.com"],
      audience,
      nonce: await sha256Hex(input.nonce),
    });
  } catch (error) {
    console.error(
      "Native Apple sign-in failed",
      error instanceof Error ? error.message : "error",
    );
    throw new ApiError(400, "failed");
  }
  // The sheet's authorization code gives the refresh token that is revoked when the
  // account is deleted; an older app sends none, and its sign-in goes on without one.
  if (typeof input.code === "string")
    await exchangeNativeCode(env, request, input.code, claims.sub);
  const email = cleanEmail(claims.email);
  const vouched =
    claims.email_verified === true || claims.email_verified === "true";
  const given = input.fullName as
    | { givenName?: unknown; familyName?: unknown }
    | undefined;
  const name = cleanName(
    [given?.givenName, given?.familyName]
      .filter((part) => typeof part === "string")
      .join(" "),
  );
  const flow: Flow = {
    provider: "apple",
    binder: "",
    verifier: "",
    nonce: "",
    account,
    device,
    challenge: verifier ? await hash(verifier) : null,
    name: deviceName(input.name),
  };
  const settled = await settle(env, flow, {
    subject: claims.sub,
    email: vouched ? email : null,
    verified: !!(vouched && email),
    name,
    wcaId: null,
  });
  if (settled.result !== "ok" || !settled.account || !device)
    return json({ result: settled.result });
  const token = await startSession(env, settled.account, device, flow.name);
  const linked = await linkPending(env, request, settled.account);
  return json({ result: linked?.provider ? "linked" : "ok", token });
}

/** Hourly, beside the account cleanup: what the apps and passkeys left unfinished. */
export async function nativeCleanup(env: Env) {
  const now = nowSeconds();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM auth_native WHERE expires <= ?").bind(now),
    env.DB.prepare("DELETE FROM auth_handoff WHERE expires <= ?").bind(now),
    env.DB.prepare("DELETE FROM auth_challenge WHERE expires <= ?").bind(now),
  ]);
}
