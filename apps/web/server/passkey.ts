/**
 * Passkeys: added only to an account that is signed in, then a way to sign in to it.
 * Every ceremony's challenge is used once, lives 5 minutes and is bound to the browser
 * that asked for it by a cookie's hash (and, to add one, to the account). A browser the
 * iPhone or desktop app opened hands the session to the app (native.ts).
 */
import {
  cookie,
  deviceId,
  equal,
  hash,
  network,
  nowSeconds,
  random,
  rate,
  readCookie,
  session,
  startSession,
} from "./auth";
import { base64url } from "./jwt";
import { passkeyHandoff } from "./native";
import { flowCookie, lastMethodGuard, linkPending } from "./oauth";
import { ApiError, type Env, json, readBody } from "./platform";
import {
  bytesFrom,
  clientChallenge,
  type Expected,
  type PasskeyKey,
  verifyAssertion,
  verifyRegistration,
} from "./webauthn";

const binderCookie = "__Host-cubehaus-passkey";
const challengeSeconds = 300;
const maxPasskeys = 20;
const credentialPattern = /^[A-Za-z0-9_-]{22,1366}$/;

/** The site's origin and relying party; a local test names its own origin. */
function party(env: Env, request: Request) {
  const host = new URL(request.url).hostname;
  if (["127.0.0.1", "localhost"].includes(host) && env.WEBAUTHN_ORIGIN) {
    return {
      origin: env.WEBAUTHN_ORIGIN,
      rpId: new URL(env.WEBAUTHN_ORIGIN).hostname,
    };
  }
  return { origin: "https://cubehaus.app", rpId: "cubehaus.app" };
}

function binderCookieLine(value: string, age: number) {
  return `${binderCookie}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
}

function ip(request: Request) {
  return network(request.headers.get("cf-connecting-ip") ?? "local");
}

/** The challenge this browser was given, taken once; null when it is not one. */
async function takeChallenge(
  env: Env,
  request: Request,
  clientDataJSON: Uint8Array,
  purpose: "register" | "login",
) {
  const binder = readCookie(request, binderCookie) ?? "";
  if (!/^[a-f0-9]{64}$/.test(binder)) return null;
  let challenge: string;
  try {
    challenge = clientChallenge(clientDataJSON);
  } catch {
    return null;
  }
  const row = await env.DB.prepare(
    "DELETE FROM auth_challenge WHERE challenge = ? AND expires > ? RETURNING *",
  )
    .bind(await hash(challenge), nowSeconds())
    .first<{ binder: string; purpose: string; account: string | null }>();
  if (!row || row.purpose !== purpose || !equal(row.binder, await hash(binder)))
    return null;
  return { challenge, account: row.account };
}

function fields(input: Record<string, unknown>, names: string[]) {
  try {
    return Object.fromEntries(
      names.map((name) => [name, bytesFrom(input[name])]),
    ) as Record<string, Uint8Array>;
  } catch {
    throw new ApiError(400, "passkey_failed");
  }
}

export const passkeyEndpoints = ["options", "register", "login", "remove"];

export async function passkeyApi(request: Request, env: Env, endpoint: string) {
  if (!passkeyEndpoints.includes(endpoint))
    throw new ApiError(404, "not_found");
  if (request.method !== "POST") throw new ApiError(405, "method_not_allowed");
  const input = await readBody(request, 32_768);
  const { origin, rpId } = party(env, request);

  if (endpoint === "options") {
    const purpose = input.purpose === "register" ? "register" : "login";
    let account: { id: string; email: string } | null = null;
    let exclude: string[] = [];
    if (purpose === "register") {
      const current = await session(request, env, input.account);
      await rate(env, "passkey-add", [[`account:${current.account}`, 20]]);
      account = { id: current.account, email: current.email };
      const { results } = await env.DB.prepare(
        "SELECT id FROM auth_passkey WHERE account = ?",
      )
        .bind(current.account)
        .all<{ id: string }>();
      if (results.length >= maxPasskeys)
        throw new ApiError(409, "passkey_limit");
      exclude = results.map((row) => row.id);
    } else {
      await rate(env, "passkey", [[`ip:${ip(request)}`, 30]]);
    }
    const challenge = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const binder = random(32);
    await env.DB.prepare(`INSERT INTO auth_challenge (challenge, binder, purpose, account, expires)
      VALUES (?, ?, ?, ?, ?)`)
      .bind(
        await hash(challenge),
        await hash(binder),
        purpose,
        account?.id ?? null,
        nowSeconds() + challengeSeconds,
      )
      .run();
    const common = {
      challenge,
      timeout: challengeSeconds * 1000,
      userVerification: "required",
    };
    const label = account?.email.includes("@") ? account.email : "cubehaus";
    const body = account
      ? {
          ...common,
          rp: { id: rpId, name: "cubehaus" },
          user: {
            id: base64url(new TextEncoder().encode(account.id)),
            name: label,
            displayName: label,
          },
          pubKeyCredParams: [
            { type: "public-key", alg: -7 },
            { type: "public-key", alg: -257 },
          ],
          excludeCredentials: exclude.map((id) => ({ type: "public-key", id })),
          authenticatorSelection: {
            residentKey: "required",
            requireResidentKey: true,
            userVerification: "required",
          },
          attestation: "none",
        }
      : { ...common, rpId, allowCredentials: [] };
    return json(body, 200, {
      "Set-Cookie": binderCookieLine(binder, challengeSeconds),
    });
  }

  if (endpoint === "register") {
    const current = await session(request, env, input.account);
    await rate(env, "passkey-add", [[`account:${current.account}`, 20]]);
    const id = input.id;
    if (typeof id !== "string" || !credentialPattern.test(id))
      throw new ApiError(400, "passkey_failed");
    const data = fields(input, ["clientDataJSON", "attestationObject"]);
    const clientDataJSON = data.clientDataJSON as Uint8Array;
    const taken = await takeChallenge(env, request, clientDataJSON, "register");
    // A challenge given to another account (or to no one) adds nothing here.
    if (!taken || taken.account !== current.account)
      throw new ApiError(400, "passkey_failed");
    let credential: Awaited<ReturnType<typeof verifyRegistration>>;
    try {
      credential = await verifyRegistration(
        {
          id,
          clientDataJSON,
          attestationObject: data.attestationObject as Uint8Array,
        },
        { challenge: taken.challenge, origin, rpId },
      );
    } catch {
      throw new ApiError(400, "passkey_failed");
    }
    const added = await env.DB.prepare(`INSERT INTO auth_passkey
      (id, account, public_key, algorithm, counter, created)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6
      WHERE (SELECT count(*) FROM auth_passkey WHERE account = ?2) < ?7
      ON CONFLICT (id) DO NOTHING`)
      .bind(
        credential.id,
        current.account,
        JSON.stringify(credential.key.jwk),
        credential.key.algorithm,
        credential.counter,
        nowSeconds(),
        maxPasskeys,
      )
      .run();
    if (!added.meta.changes) throw new ApiError(409, "passkey_exists");
    return json({}, 200, { "Set-Cookie": binderCookieLine("", 0) });
  }

  if (endpoint === "login") {
    await rate(env, "passkey", [[`ip:${ip(request)}`, 30]]);
    const id = input.id;
    if (typeof id !== "string" || !credentialPattern.test(id))
      throw new ApiError(401, "passkey_failed");
    const data = fields(input, [
      "clientDataJSON",
      "authenticatorData",
      "signature",
    ]);
    const clientDataJSON = data.clientDataJSON as Uint8Array;
    const taken = await takeChallenge(env, request, clientDataJSON, "login");
    if (!taken) throw new ApiError(401, "passkey_failed");
    const stored = await env.DB.prepare(
      "SELECT account, public_key, algorithm, counter FROM auth_passkey WHERE id = ?",
    )
      .bind(id)
      .first<{
        account: string;
        public_key: string;
        algorithm: -7 | -257;
        counter: number;
      }>();
    if (!stored) throw new ApiError(401, "passkey_failed");
    // The authenticator's user handle, when it gives one, must name the same account.
    if (input.userHandle !== undefined && input.userHandle !== null) {
      const handle =
        typeof input.userHandle === "string" ? input.userHandle : "";
      if (handle !== base64url(new TextEncoder().encode(stored.account)))
        throw new ApiError(401, "passkey_failed");
    }
    const expected: Expected = { challenge: taken.challenge, origin, rpId };
    const key: PasskeyKey & { counter: number } = {
      jwk: JSON.parse(stored.public_key) as JsonWebKey,
      algorithm: stored.algorithm,
      counter: stored.counter,
    };
    let counter: number;
    try {
      counter = await verifyAssertion(
        {
          clientDataJSON,
          authenticatorData: data.authenticatorData as Uint8Array,
          signature: data.signature as Uint8Array,
        },
        expected,
        key,
      );
    } catch {
      throw new ApiError(401, "passkey_failed");
    }
    // The counter moves only from the value checked: two uses of one assertion cannot both win.
    const moved = await env.DB.prepare(
      "UPDATE auth_passkey SET counter = ?, used = ? WHERE id = ? AND counter = ?",
    )
      .bind(counter, nowSeconds(), id, stored.counter)
      .run();
    if (!moved.meta.changes) throw new ApiError(401, "passkey_failed");
    const clear = binderCookieLine("", 0);
    if (input.handoff === true) {
      // A browser the app opened: the session goes to the app, not to this browser.
      const url = await passkeyHandoff(
        env,
        readCookie(request, flowCookie),
        stored.account,
      );
      if (!url) throw new ApiError(400, "link_expired");
      return json({ url }, 200, { "Set-Cookie": clear });
    }
    const device = deviceId(input.device);
    const token = await startSession(env, stored.account, device, input.name);
    const headers = new Headers({ "Set-Cookie": cookie(token) });
    headers.append("Set-Cookie", clear);
    const linked = await linkPending(env, request, stored.account);
    if (linked) headers.append("Set-Cookie", linked.cookie);
    return json(
      linked?.provider ? { linked: linked.provider } : {},
      200,
      headers,
    );
  }

  // remove
  const current = await session(request, env, input.account);
  await rate(env, "passkey-add", [[`account:${current.account}`, 20]]);
  if (typeof input.id !== "string" || !credentialPattern.test(input.id))
    throw new ApiError(400, "invalid_request");
  const removed = await env.DB.prepare(`DELETE FROM auth_passkey
    WHERE id = ?2 AND account = ?1 AND ${lastMethodGuard} > 1`)
    .bind(current.account, input.id)
    .run();
  if (!removed.meta.changes) throw new ApiError(409, "last_method");
  return json({});
}
