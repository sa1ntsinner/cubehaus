import {
  isClientKey,
  normalizeEmail,
} from "../../../packages/sync/src/credential";
import { revokeAppleFor } from "./apple-token";
import { linkMail, linkSeconds, mailFrom, mailLanguage } from "./mail";
import { accountMethods, linkPending } from "./oauth";
import { passwordScheme, storedHash } from "./password";
import { ApiError, type Env, json, mailer, readBody } from "./platform";
import { forgetProfile } from "./social";

const year = 365 * 86400;
/** A session ends this long after sign-in, however often it is used. */
const lifetime = 2 * year;
export const cookieName = "__Host-cubehaus";
const bytes = new TextEncoder();
const devicePattern = /^[a-f0-9-]{36}$/;
const tokenPattern = /^[a-f0-9]{64}$/;

export function hex(array: Uint8Array) {
  return Array.from(array, (value) => value.toString(16).padStart(2, "0")).join(
    "",
  );
}
export function random(size: number) {
  return hex(crypto.getRandomValues(new Uint8Array(size)));
}
export async function hash(token: string) {
  return hex(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes.encode(token))),
  );
}
/** Rate buckets name an address or email only through a keyed hash. */
async function bucketName(env: Env, value: string) {
  if (!env.RATE_KEY) return hash(value);
  const key = await crypto.subtle.importKey(
    "raw",
    bytes.encode(env.RATE_KEY),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(
    new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes.encode(value))),
  );
}
/** Stands in for the salt of an account that does not exist, so its check costs the same. */
const absentSalt = "0".repeat(32);
/** The client key sent in place of a password; the password itself is never seen here. */
export function clientKey(value: unknown) {
  if (!isClientKey(value)) throw new ApiError(400, "invalid_key");
  return value;
}
export function keyHash(key: string, salt: string) {
  return storedHash(key, salt || absentSalt);
}
export function equal(a: string, b: string) {
  let difference = a.length ^ b.length;
  for (let i = 0; i < a.length; i++)
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
export function cookie(token: string, age = year) {
  return `${cookieName}=${token}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
}
export function deviceId(device: unknown) {
  if (typeof device !== "string" || !devicePattern.test(device))
    throw new ApiError(400, "invalid_device");
  return device;
}
function emailAddress(value: unknown) {
  const email = typeof value === "string" ? normalizeEmail(value) : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new ApiError(400, "invalid_email");
  return email;
}
export function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

/** An IPv6 client is limited by its /64: one host can hold a whole prefix. */
export function network(ip: string) {
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? left
      : [
          ...left,
          ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill(
            "0",
          ),
          ...right,
        ];
  return `${groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

export async function rate(
  env: Env,
  scope: string,
  limits: readonly (readonly [string, number])[],
) {
  const now = nowSeconds();
  const window = Math.floor(now / 900) * 900 + 900;
  for (const [identity, max] of limits) {
    const bucket = await bucketName(env, `${scope}:${identity}`);
    const slot =
      await env.DB.prepare(`INSERT INTO auth_rate (bucket, until, hits) VALUES (?, ?, 1)
      ON CONFLICT (bucket) DO UPDATE SET until = excluded.until,
      hits = CASE WHEN auth_rate.until <= ? THEN 1 ELSE hits + 1 END
      WHERE auth_rate.until <= ? OR auth_rate.hits < ?
      RETURNING hits`)
        .bind(bucket, window, now, now, max)
        .first();
    if (!slot) throw new ApiError(429, "try_later");
  }
  // Buckets go once their window has passed (the index finds only those).
  await env.DB.prepare("DELETE FROM auth_rate WHERE until <= ?")
    .bind(now)
    .run();
}

function authLimits(request: Request, endpoint: string, email?: string) {
  const net = network(request.headers.get("cf-connecting-ip") ?? "local");
  const limits: [string, number][] = [[`ip:${net}`, 40]];
  if (email) {
    // Someone else's failures cannot lock a person out: the tight limit is per email and
    // network, and the per-email limit is only a ceiling against spread-out guessing.
    const mail = endpoint !== "login";
    limits.push([`email-ip:${email}|${net}`, mail ? 5 : 8]);
    limits.push([`email:${email}`, mail ? 20 : 100]);
  }
  const scope =
    endpoint === "resend" || endpoint === "register"
      ? "verify-email"
      : endpoint;
  return [scope, limits] as const;
}

/** Hourly: expired buckets, links and sessions, and accounts never verified. */
export async function cleanup(env: Env) {
  const now = nowSeconds();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM auth_rate WHERE until <= ?").bind(now),
    env.DB.prepare("DELETE FROM auth_link WHERE expires <= ?").bind(now),
    env.DB.prepare(
      "DELETE FROM auth_session WHERE expires <= ? OR created <= ?",
    ).bind(now, now - lifetime),
    env.DB.prepare(`DELETE FROM account WHERE verified = 0 AND created <= ?
      AND NOT EXISTS (SELECT 1 FROM auth_link WHERE auth_link.account = account.id
        AND purpose = 'verify' AND expires > ?)`).bind(now - 86400, now),
    env.DB.prepare("DELETE FROM auth_flow WHERE expires <= ?").bind(now),
    env.DB.prepare("DELETE FROM auth_pending WHERE expires <= ?").bind(now),
    // A token whose person never became an identity (a link declined or left waiting).
    env.DB.prepare(`DELETE FROM auth_apple_token WHERE created <= ?
      AND NOT EXISTS (SELECT 1 FROM auth_identity i WHERE i.provider = 'apple'
        AND i.subject = auth_apple_token.subject)
      AND NOT EXISTS (SELECT 1 FROM auth_pending p WHERE p.provider = 'apple'
        AND p.subject = auth_apple_token.subject)`).bind(now - 86400),
  ]);
}

type Account = {
  id: string;
  email: string;
  salt: string;
  password: string;
  scheme: number;
  verified: number;
};
export type Session = {
  id: string;
  account: string;
  email: string;
  device: string;
  expires: number;
  created: number;
  bearer: boolean;
  token: string;
};

function accountByEmail(env: Env, email: string) {
  return env.DB.prepare("SELECT * FROM account WHERE email = ?")
    .bind(email)
    .first<Account>();
}

async function sendLink(
  env: Env,
  request: Request,
  account: Account,
  purpose: "verify" | "reset",
  language: unknown,
) {
  const sender = mailer(env, request);
  const token = random(32);
  const digest = await hash(token);
  await env.DB.prepare(`INSERT INTO auth_link (token, account, purpose, expires) VALUES (?, ?, ?, ?)
    ON CONFLICT (account, purpose) DO UPDATE SET token = excluded.token, expires = excluded.expires`)
    .bind(digest, account.id, purpose, nowSeconds() + linkSeconds[purpose])
    .run();
  const origin =
    env.DEV_EMAIL === "1" &&
    ["127.0.0.1", "localhost"].includes(new URL(request.url).hostname)
      ? new URL(request.url).origin
      : "https://cubehaus.app";
  const link = `${origin}/?account=${purpose}#token=${token}`;
  try {
    await sender.send({
      from: mailFrom,
      to: account.email,
      ...linkMail({
        purpose,
        link,
        language: mailLanguage(
          request.headers.get("accept-language"),
          language,
        ),
        minutes: linkSeconds[purpose] / 60,
      }),
    });
  } catch {
    await env.DB.prepare("DELETE FROM auth_link WHERE token = ?")
      .bind(digest)
      .run();
    throw new ApiError(503, "email_unavailable");
  }
}

/** A new session for this account on this device; the token goes to the caller once. */
export async function startSession(
  env: Env,
  account: string,
  device: string,
  label?: unknown,
) {
  const token = random(32);
  const digest = await hash(token);
  const name = typeof label === "string" ? label.trim().slice(0, 80) : "";
  const now = nowSeconds();
  await env.DB.prepare(`INSERT INTO auth_session (id, token, account, device, name, expires, created)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (account, device) DO UPDATE SET
    id = excluded.id, token = excluded.token, expires = excluded.expires,
    created = excluded.created`)
    .bind(
      crypto.randomUUID(),
      digest,
      account,
      device,
      name || "Web",
      now + year,
      now,
    )
    .run();
  return token;
}

export function readCookie(request: Request, name: string) {
  return request.headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

export async function session(
  request: Request,
  env: Env,
  expectedAccount?: unknown,
): Promise<Session> {
  const auth = request.headers.get("authorization");
  const token = auth?.startsWith("Bearer ")
    ? auth.slice(7)
    : readCookie(request, cookieName);
  if (!token || !tokenPattern.test(token))
    throw new ApiError(401, "signed_out");
  const digest = await hash(token);
  const now = nowSeconds();
  const current =
    await env.DB.prepare(`SELECT s.id, s.account, s.device, s.expires, s.created, a.email
    FROM auth_session s JOIN account a ON a.id = s.account
    WHERE s.token = ? AND s.expires > ? AND s.created > ?`)
      .bind(digest, now, now - lifetime)
      .first<Omit<Session, "bearer" | "token">>();
  if (
    !current ||
    (expectedAccount !== undefined && expectedAccount !== current.account)
  )
    throw new ApiError(401, "signed_out");
  return { ...current, bearer: !!auth, token };
}

export async function keepSession(
  env: Env,
  current: Session,
  response: Response,
) {
  const now = nowSeconds();
  if (current.expires > now + year - 86400 || !response.ok) return response;
  const expires = Math.min(now + year, current.created + lifetime);
  await env.DB.prepare(
    "UPDATE auth_session SET expires = ? WHERE id = ? AND expires = ?",
  )
    .bind(expires, current.id, current.expires)
    .run();
  if (!current.bearer)
    response.headers.append(
      "Set-Cookie",
      cookie(current.token, Math.max(0, expires - now)),
    );
  return response;
}

async function mailFlow(
  env: Env,
  request: Request,
  endpoint: string,
  email: string,
  key: string | undefined,
  language: unknown,
) {
  const account = await accountByEmail(env, email);
  if (endpoint === "register" && !account && key) {
    const salt = random(16);
    const pending = {
      id: crypto.randomUUID(),
      email,
      salt,
      password: await keyHash(key, salt),
      scheme: passwordScheme,
      verified: 0,
    };
    const created = await env.DB.prepare(
      "INSERT INTO account (id, email, salt, password, scheme, created) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING",
    )
      .bind(
        pending.id,
        email,
        salt,
        pending.password,
        passwordScheme,
        nowSeconds(),
      )
      .run();
    if (!created.meta.changes) return;
    try {
      await sendLink(env, request, pending, "verify", language);
    } catch (error) {
      await env.DB.prepare("DELETE FROM account WHERE id = ? AND verified = 0")
        .bind(pending.id)
        .run();
      throw error;
    }
  } else if (endpoint !== "forgot" && account && !account.verified) {
    await sendLink(env, request, account, "verify", language);
  } else if (endpoint === "forgot" && account?.verified) {
    await sendLink(env, request, account, "reset", language);
  }
}

export async function auth(
  request: Request,
  env: Env,
  endpoint: string,
  context?: { waitUntil(promise: Promise<unknown>): void },
) {
  if (endpoint === "account" && request.method === "GET") {
    const current = await session(request, env);
    const { results: devices } =
      await env.DB.prepare(`SELECT id, name, device, named FROM auth_session
      WHERE account = ? AND expires > ? ORDER BY name, id`)
        .bind(current.account, nowSeconds())
        .all<{ id: string; name: string; device: string; named: number }>();
    const response = json({
      id: current.account,
      // A placeholder (no @) stands where a provider gave no email it vouches for.
      email: current.email.includes("@") ? current.email : null,
      methods: await accountMethods(env, current.account),
      device: current.device,
      devices: devices.map(({ named, ...device }) => ({
        ...device,
        // The person typed this name: no client corrects it.
        named: named === 1,
        current: device.id === current.id,
      })),
    });
    return keepSession(env, current, response);
  }
  const endpoints = [
    "register",
    "resend",
    "verify",
    "link",
    "login",
    "forgot",
    "reset",
    "logout",
    "revoke",
    "rename",
    "delete",
  ];
  if (!endpoints.includes(endpoint)) throw new ApiError(404, "not_found");
  if (request.method !== "POST") throw new ApiError(405, "method_not_allowed");
  const input = await readBody(request, 8192);
  if (["register", "resend", "login", "forgot"].includes(endpoint)) {
    const email = emailAddress(input.email);
    // Every check that does not depend on the account comes first, so the answer is the same
    // whether the address is known or not.
    // The client checked the password rules before deriving; only the key's form is left.
    const key =
      endpoint === "register" || endpoint === "login"
        ? clientKey(input.key)
        : undefined;
    if (endpoint !== "login") mailer(env, request);
    await rate(env, ...authLimits(request, endpoint, email));
    if (endpoint !== "login") {
      // The work and the mail happen after the answer; its timing says nothing either.
      const work = mailFlow(
        env,
        request,
        endpoint,
        email,
        key,
        input.language,
      ).catch((error) =>
        console.error(
          "Account email flow failed",
          error instanceof ApiError
            ? error.code
            : error instanceof Error
              ? error.name
              : "error",
        ),
      );
      if (context) context.waitUntil(work);
      else await work;
      return json({}, 202);
    }
    // An unknown address, a wrong key and a scheme-1 row run the same HMAC and give the
    // same answer. A scheme-1 row is made current by a password reset.
    const account = await accountByEmail(env, email);
    const candidate = await keyHash(key ?? "", account?.salt ?? "");
    if (
      !account ||
      account.scheme !== passwordScheme ||
      !equal(candidate, account.password)
    )
      throw new ApiError(401, "credentials");
    if (!account.verified) throw new ApiError(403, "verify_email");
    const device = deviceId(input.device);
    const token = await startSession(env, account.id, device, input.name);
    // A provider waiting for this account in this browser (or app) is linked now.
    const linked = await linkPending(env, request, account.id);
    if (input.native === true && !request.headers.has("origin"))
      return json({
        token,
        ...(linked?.provider && { linked: linked.provider }),
      });
    const headers = new Headers({ "Set-Cookie": cookie(token) });
    if (linked !== undefined) headers.append("Set-Cookie", linked.cookie);
    return json(
      linked?.provider ? { linked: linked.provider } : {},
      200,
      headers,
    );
  }
  await rate(env, ...authLimits(request, endpoint));
  if (endpoint === "link") {
    // The address a mailed link was sent to: the client derives the new key from it.
    // Only the mailbox's owner holds the token.
    const purpose = input.purpose;
    if (
      (purpose !== "verify" && purpose !== "reset") ||
      typeof input.token !== "string" ||
      !tokenPattern.test(input.token)
    )
      throw new ApiError(400, "link_expired");
    const row = await env.DB.prepare(`SELECT a.email FROM auth_link l
      JOIN account a ON a.id = l.account
      WHERE l.token = ? AND l.purpose = ? AND l.expires > ?`)
      .bind(await hash(input.token), purpose, nowSeconds())
      .first<{ email: string }>();
    if (!row) throw new ApiError(400, "link_expired");
    return json({ email: row.email });
  }
  if (endpoint === "verify" || endpoint === "reset") {
    if (typeof input.token !== "string" || !tokenPattern.test(input.token))
      throw new ApiError(400, "link_expired");
    const token = await hash(input.token);
    const now = nowSeconds();
    const account = await env.DB.prepare(
      "SELECT account FROM auth_link WHERE token = ? AND purpose = ? AND expires > ?",
    )
      .bind(token, endpoint, now)
      .first<{ account: string }>();
    if (!account) throw new ApiError(400, "link_expired");
    const proof =
      "EXISTS (SELECT 1 FROM auth_link WHERE account = ? AND token = ? AND purpose = ? AND expires > ?)";
    const args = [account.account, token, endpoint, now] as const;
    const salt = random(16);
    const password = await keyHash(clientKey(input.key), salt);
    // The mailbox owner sets the password even if somebody else started registration.
    const pending = endpoint === "verify" ? " AND verified = 0" : "";
    const queries = [
      env.DB.prepare(
        `UPDATE account SET salt = ?, password = ?, scheme = ?, verified = 1 WHERE id = ? AND ${proof}${pending}`,
      ).bind(salt, password, passwordScheme, account.account, ...args),
    ];
    if (endpoint === "reset") {
      queries.push(
        env.DB.prepare(
          `DELETE FROM auth_session WHERE account = ? AND ${proof}`,
        ).bind(account.account, ...args),
      );
    }
    queries.push(
      env.DB.prepare("DELETE FROM auth_link WHERE token = ?").bind(token),
    );
    const [updated] = await env.DB.batch(queries);
    if (!updated?.meta.changes) throw new ApiError(400, "link_expired");
    return json({});
  }
  const current = await session(request, env, input.account);
  if (endpoint === "delete") {
    const account = await env.DB.prepare("SELECT * FROM account WHERE id = ?")
      .bind(current.account)
      .first<Account>();
    if (!account) throw new ApiError(401, "signed_out");
    // An account with a password confirms with it; one that signs in only through
    // providers has none to give, and its session is the proof.
    if (account.password) {
      const candidate = await keyHash(clientKey(input.key), account.salt);
      if (
        account.scheme !== passwordScheme ||
        !equal(candidate, account.password)
      )
        throw new ApiError(401, "credentials");
    }
    // Apple is told first; a failure there is logged and the account goes anyway.
    await revokeAppleFor(env, request, current.account);
    // The profile, its photo, follows, blocks and reports go with the account's row;
    // the public page's cached copy goes here.
    await forgetProfile(request, env, current.account);
    await env.DB.prepare("DELETE FROM account WHERE id = ?")
      .bind(current.account)
      .run();
  } else if (endpoint === "logout") {
    await env.DB.prepare("DELETE FROM auth_session WHERE id = ?")
      .bind(current.id)
      .run();
  } else {
    const id = deviceId(input.id);
    if (endpoint === "rename") {
      const name = typeof input.name === "string" ? input.name.trim() : "";
      if (!name || name.length > 80)
        throw new ApiError(400, "invalid_device_name");
      // `auto`: the app correcting a name it gave. It never replaces one a person typed,
      // on this device or from another, and does not make the name the person's.
      await env.DB.prepare(
        input.auto === true
          ? "UPDATE auth_session SET name = ? WHERE id = ? AND account = ? AND named = 0"
          : "UPDATE auth_session SET name = ?, named = 1 WHERE id = ? AND account = ?",
      )
        .bind(name, id, current.account)
        .run();
    } else {
      await env.DB.prepare(
        "DELETE FROM auth_session WHERE id = ? AND account = ?",
      )
        .bind(id, current.account)
        .run();
    }
  }
  return json(
    {},
    200,
    endpoint === "delete" ||
      endpoint === "logout" ||
      (endpoint === "revoke" && input.id === current.id)
      ? { "Set-Cookie": cookie("", 0) }
      : undefined,
  );
}
