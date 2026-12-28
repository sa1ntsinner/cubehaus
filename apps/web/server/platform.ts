export interface Query {
  bind(...values: (string | number | null)[]): Query;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}

export interface Env {
  DB: {
    prepare(sql: string): Query;
    batch(
      queries: Query[],
    ): Promise<{ meta: { changes: number }; results: unknown[] }[]>;
  };
  ASSETS?: { fetch(request: Request): Promise<Response> };
  DEV_EMAIL?: string;
  RESEND_API_KEY?: string;
  /** Keys the hashes in rate-limit buckets, so a bucket cannot be matched to an address. */
  RATE_KEY?: string;
  EMAIL?: { send(message: Message): Promise<unknown> };
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  WCA_CLIENT_ID?: string;
  WCA_CLIENT_SECRET?: string;
  APPLE_SERVICES_ID?: string;
  APPLE_TEAM_ID?: string;
  APPLE_KEY_ID?: string;
  /** The Sign in with Apple key (.p8), PEM or its base64 body. */
  APPLE_KEY?: string;
  /** Local tests only: a fake provider in place of the real ones, on a local host. */
  OAUTH_TEST_BASE?: string;
  /** Local tests only: the origin the browser sees, when /api sits behind a proxy. */
  SITE_ORIGIN?: string;
  /** Local tests only: the page origin passkeys are made on (a local host). */
  WEBAUTHN_ORIGIN?: string;
  /** 32 bytes, base64: encrypts the Apple refresh tokens kept for revocation. */
  APPLE_TOKEN_KEY?: string;
  /** The iPhone app's bundle ID: the audience of its Sign in with Apple tokens. */
  APPLE_BUNDLE_ID?: string;
  /** Where a report of a profile is mailed; without it reports are only kept. */
  ADMIN_EMAIL?: string;
  /** At least 32 characters: the administrator's key for /api/admin (moderation). */
  ADMIN_KEY?: string;
}

type Message = {
  from: string;
  to: string;
  subject: string;
  text: string;
  /** The same, set for a mail client that shows more than text. */
  html?: string;
};

export type Context = { waitUntil(promise: Promise<unknown>): void };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export function json(value: unknown, status = 200, headers?: HeadersInit) {
  const result = new Headers(headers);
  result.set("Cache-Control", "no-store");
  result.set("X-Content-Type-Options", "nosniff");
  return Response.json(value, { status, headers: result });
}

export async function readBody(
  request: Request,
  limit = 4_000_000,
): Promise<Record<string, unknown>> {
  const encoding = request.headers.get("content-encoding");
  let stream = request.body;
  if (encoding === "gzip")
    stream = stream?.pipeThrough(new DecompressionStream("gzip")) ?? null;
  else if (encoding) throw new ApiError(415, "unsupported_encoding");
  if (!stream) throw new ApiError(400, "invalid_request");
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let input = "";
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw new ApiError(413, "too_large");
      input += decoder.decode(value, { stream: true });
    }
    input += decoder.decode();
    const value: unknown = JSON.parse(input);
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error();
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "invalid_request");
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

interface Mailer {
  send(message: Message): Promise<void>;
}

/** Whether a new account's link can be mailed from here. */
export function canMail(env: Env, request: Request) {
  try {
    mailer(env, request);
    return true;
  } catch {
    return false;
  }
}

export function mailer(env: Env, request: Request): Mailer {
  const { hostname } = new URL(request.url);
  if (env.DEV_EMAIL === "1" && ["127.0.0.1", "localhost"].includes(hostname)) {
    return {
      async send(message) {
        console.info(message.text);
      },
    };
  }
  // A Resend key wins: the Cloudflare binding sends only to verified addresses on the free plan.
  if (env.RESEND_API_KEY) {
    const key = env.RESEND_API_KEY;
    return {
      async send(message) {
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${key}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(message),
        });
        if (!response.ok) throw new Error("Email delivery failed");
      },
    };
  }
  if (env.EMAIL) {
    const binding = env.EMAIL;
    return {
      async send(message) {
        try {
          // It takes a bare address: the name before it is Resend's.
          await binding.send({
            ...message,
            from: /<([^>]+)>$/.exec(message.from)?.[1] ?? message.from,
          });
        } catch (error) {
          // The code says why (an unverified sender, a plan limit); the address is never logged.
          console.error(
            "Email sending failed",
            (error as { code?: string }).code ?? "no_code",
          );
          throw error;
        }
      },
    };
  }
  throw new ApiError(503, "email_unavailable");
}
