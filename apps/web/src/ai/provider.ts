/**
 * Ask AI: a question about the person's own solving, answered by a model they bring
 * themselves. Nothing here belongs to cubehaus: the request goes from this device
 * straight to the provider the person set up (their own API key, or on the desktop
 * their own `claude` command), and only when they ask. What is sent is the summary of
 * summary.ts and the question, never solve rows or comments.
 *
 * Plain fetch and a few lines of server-sent-event parsing, no SDK: the two wire formats
 * are small, and the page stays free of a dependency that would ship to everyone.
 */

export type AiProvider = "anthropic" | "openai" | "claude-cli";

export type AiConfig = {
  provider: AiProvider;
  /** The model's id at the provider; the CLI takes its own default when empty. */
  model: string;
  /** OpenAI-compatible endpoints: where `/chat/completions` lives. */
  baseUrl: string;
};

/** The newest Claude model, the default for the Claude API; any other id can be typed. */
export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";
export const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
export const OPENAI_BASE = "https://api.openai.com/v1";
/** Room for the answer and the model's own thinking; the answer itself is short. */
const MAX_TOKENS = 8000;

export type AiFailure =
  | "key"
  | "rate"
  | "billing"
  | "model"
  | "busy"
  | "offline"
  | "refused"
  | "cut"
  | "timeout"
  | "cli"
  | "address"
  | "provider";

export class AiError extends Error {
  readonly failure: AiFailure;
  /** What the provider said, when it said something a person can use. */
  readonly detail: string | undefined;
  constructor(failure: AiFailure, detail?: string) {
    super(failure);
    this.failure = failure;
    this.detail = detail?.slice(0, 300);
  }
}

export type AiRequest = {
  provider: AiProvider;
  url: string;
  /** Without the key: the transport adds it, so the desktop page never holds one. */
  headers: Record<string, string>;
  body: string;
  /** The CLI: the system prompt and the model go as arguments, the body to stdin. */
  system: string;
  model: string;
};

/**
 * The address a custom endpoint may have: https anywhere, plain http only on this
 * machine (a local model server). Returns the `/chat/completions` URL, or null.
 */
export function completionsUrl(base: string): string | null {
  let url: URL;
  try {
    url = new URL(base.trim());
  } catch {
    return null;
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local))
    return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}/chat/completions`;
}

export function buildRequest(
  config: AiConfig,
  system: string,
  user: string,
): AiRequest {
  const model = config.model.trim();
  if (config.provider === "anthropic")
    return {
      provider: "anthropic",
      url: ANTHROPIC_URL,
      headers: {
        "content-type": "application/json",
        "anthropic-version": "2026-10-21",
      },
      // No sampling parameters and no thinking settings: every current model takes
      // the request as it is, whichever one the person named.
      body: JSON.stringify({
        model,
        max_tokens: MAX_TOKENS,
        stream: true,
        system,
        messages: [{ role: "user", content: user }],
      }),
      system,
      model,
    };
  if (config.provider === "openai") {
    const url = completionsUrl(config.baseUrl || OPENAI_BASE);
    if (!url) throw new AiError("address");
    return {
      provider: "openai",
      url,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model,
        stream: true,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      system,
      model,
    };
  }
  return {
    provider: "claude-cli",
    url: "",
    headers: {},
    body: user,
    system,
    model,
  };
}

/** What an HTTP status means for the person; the provider's own words ride along. */
export function failureOf(status: number, body: string): AiError {
  let detail: string | undefined;
  try {
    const parsed = JSON.parse(body) as {
      error?: { message?: unknown } | string;
    };
    const message =
      typeof parsed.error === "string" ? parsed.error : parsed.error?.message;
    if (typeof message === "string") detail = message;
  } catch {}
  const failure: AiFailure =
    status === 401 || status === 403
      ? "key"
      : status === 402
        ? "billing"
        : status === 404
          ? "model"
          : status === 429
            ? "rate"
            : status >= 500
              ? "busy"
              : "provider";
  return new AiError(failure, detail);
}

/**
 * Reads a provider's stream: feed it the text as it arrives, get the answer's new text
 * back. `end()` throws when the stream stopped for a reason the person should know.
 */
export function reader(provider: AiProvider) {
  let pending = "";
  let stop: string | null = null;
  let failed: AiError | null = null;
  let said = false;

  function event(data: string): string {
    if (data === "[DONE]") return "";
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(data) as Record<string, unknown>;
    } catch {
      return "";
    }
    if (provider === "openai") {
      const error = parsed.error as { message?: string } | undefined;
      if (error) {
        failed = new AiError("provider", error.message);
        return "";
      }
      const choice = (
        parsed.choices as Record<string, unknown>[] | undefined
      )?.[0];
      const finish = choice?.finish_reason;
      if (typeof finish === "string") stop = finish;
      const content = (choice?.delta as { content?: unknown } | undefined)
        ?.content;
      return typeof content === "string" ? content : "";
    }
    // The CLI wraps the API's own events: {"type":"stream_event","event":{…}}.
    if (provider === "claude-cli") {
      if (parsed.type === "result") {
        if (parsed.is_error === true)
          failed = new AiError(
            "cli",
            typeof parsed.result === "string" ? parsed.result : undefined,
          );
        // A CLI too old to stream text hands the whole answer over at the end.
        else if (!said && typeof parsed.result === "string")
          return parsed.result;
        return "";
      }
      if (parsed.type !== "stream_event") return "";
      parsed = (parsed.event ?? {}) as Record<string, unknown>;
    }
    if (parsed.type === "error") {
      const error = parsed.error as { type?: string; message?: string };
      failed = new AiError(
        error?.type === "overloaded_error" ? "busy" : "provider",
        error?.message,
      );
      return "";
    }
    const delta = parsed.delta as Record<string, unknown> | undefined;
    if (
      parsed.type === "message_delta" &&
      typeof delta?.stop_reason === "string"
    )
      stop = delta.stop_reason;
    if (
      parsed.type === "content_block_delta" &&
      delta?.type === "text_delta" &&
      typeof delta.text === "string"
    )
      return delta.text;
    return "";
  }

  function line(text: string): string {
    if (provider === "claude-cli") return text.trim() ? event(text.trim()) : "";
    return text.startsWith("data:") ? event(text.slice(5).trim()) : "";
  }

  return {
    push(chunk: string): string {
      pending += chunk;
      let out = "";
      for (;;) {
        const at = pending.indexOf("\n");
        if (at === -1) break;
        out += line(pending.slice(0, at).replace(/\r$/, ""));
        pending = pending.slice(at + 1);
      }
      if (out) said = true;
      return out;
    },
    end(): string {
      const out = pending ? line(pending) : "";
      pending = "";
      if (failed) throw failed;
      if (stop === "refusal" || stop === "content_filter")
        throw new AiError("refused");
      if (stop === "max_tokens" || stop === "length") throw new AiError("cut");
      return out;
    },
  };
}

/** Carries a request to the provider and hands back the body as it arrives. */
export type AiTransport = (
  request: AiRequest,
  signal: AbortSignal,
) => AsyncIterable<string>;

/** The answer, piece by piece. Throws an AiError that names what went wrong. */
export async function* ask(
  transport: AiTransport,
  config: AiConfig,
  system: string,
  user: string,
  signal: AbortSignal,
): AsyncGenerator<string> {
  const request = buildRequest(config, system, user);
  const read = reader(request.provider);
  let any = false;
  for await (const chunk of transport(request, signal)) {
    const text = read.push(chunk);
    if (text) {
      any = true;
      yield text;
    }
  }
  const last = read.end();
  if (last) {
    any = true;
    yield last;
  }
  if (!any) throw new AiError("provider");
}

/** The web's transport: fetch from the page, with the key from this browser. */
export function fetchTransport(
  key: () => string,
  fetcher: typeof fetch = fetch,
): AiTransport {
  return async function* (request, signal) {
    if (request.provider === "claude-cli") throw new AiError("cli");
    const secret = key();
    const headers: Record<string, string> = { ...request.headers };
    if (request.provider === "anthropic") {
      headers["x-api-key"] = secret;
      // The header the Claude API asks of a page that calls it directly: the person's
      // own key, in the person's own browser.
      headers["anthropic-dangerous-direct-browser-access"] = "true";
    } else if (secret) headers.authorization = `Bearer ${secret}`;
    let response: Response;
    try {
      response = await fetcher(request.url, {
        method: "POST",
        headers,
        body: request.body,
        signal,
        // Nothing of this site goes along: no cookie, no referrer.
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw new AiError("offline");
    }
    if (!response.ok)
      throw failureOf(response.status, await response.text().catch(() => ""));
    const body = response.body?.getReader();
    if (!body) throw new AiError("provider");
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { done, value } = await body.read();
        if (done) break;
        yield decoder.decode(value, { stream: true });
      }
    } catch (error) {
      if (signal.aborted) throw error;
      throw new AiError("offline");
    }
  };
}
