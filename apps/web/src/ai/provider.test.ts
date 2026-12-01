import { expect, test } from "vitest";
import {
  type AiConfig,
  AiError,
  ask,
  buildRequest,
  completionsUrl,
  failureOf,
  fetchTransport,
  reader,
} from "./provider";

const claude: AiConfig = {
  provider: "anthropic",
  model: "claude-opus-5-5",
  baseUrl: "",
};
const other: AiConfig = {
  provider: "openai",
  model: "some-model",
  baseUrl: "https://api.openai.com/v1",
};

/** A response whose body arrives in the given pieces. */
function streamed(pieces: string[], status = 200) {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const piece of pieces) controller.enqueue(encoder.encode(piece));
        controller.close();
      },
    }),
    { status },
  );
}

async function said(
  config: AiConfig,
  pieces: string[],
  status = 200,
): Promise<{ text: string; calls: [string, RequestInit][] }> {
  const calls: [string, RequestInit][] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push([url, init]);
    return streamed(pieces, status);
  }) as unknown as typeof fetch;
  let text = "";
  for await (const piece of ask(
    fetchTransport(() => "sk-test-not-a-real-key", fetcher),
    config,
    "system",
    "question",
    new AbortController().signal,
  ))
    text += piece;
  return { text, calls };
}

const failed = async (run: Promise<unknown>) =>
  run.then(
    () => null,
    (error: unknown) =>
      error instanceof AiError ? [error.failure, error.detail] : String(error),
  );

test("the Claude API is asked from the page with the person's key and its browser header", async () => {
  const { text, calls } = await said(claude, [
    'event: message_start\ndata: {"type":"message_start"}\n\n',
    // A piece that ends in the middle of an event.
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"x"}}\n\nevent: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"text_del',
    'ta","text":"Evenings, "}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"13.62."}}\n\n',
    'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\nevent: message_stop\ndata: {"type":"message_stop"}\n\n',
  ]);
  expect(text).toBe("Evenings, 13.62.");
  const [url, init] = calls[0] as [string, RequestInit];
  expect(url).toBe("https://api.anthropic.com/v1/messages");
  expect(init.headers).toEqual({
    "content-type": "application/json",
    "anthropic-version": "2026-10-21",
    "x-api-key": "sk-test-not-a-real-key",
    "anthropic-dangerous-direct-browser-access": "true",
  });
  expect(init.credentials).toBe("omit");
  expect(init.referrerPolicy).toBe("no-referrer");
  expect(JSON.parse(init.body as string)).toEqual({
    model: "claude-opus-5-5",
    max_tokens: 8000,
    stream: true,
    system: "system",
    messages: [{ role: "user", content: "question" }],
  });
});

test("an OpenAI-compatible endpoint is asked with a bearer key", async () => {
  const { text, calls } = await said(other, [
    'data: {"choices":[{"delta":{"role":"assistant","content":""}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"Eight "}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":"solves."}}]}\n\n',
    'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
  ]);
  expect(text).toBe("Eight solves.");
  const [url, init] = calls[0] as [string, RequestInit];
  expect(url).toBe("https://api.openai.com/v1/chat/completions");
  expect(init.headers).toEqual({
    "content-type": "application/json",
    authorization: "Bearer sk-test-not-a-real-key",
  });
  expect(JSON.parse(init.body as string).messages).toEqual([
    { role: "system", content: "system" },
    { role: "user", content: "question" },
  ]);
});

test("what went wrong is named: the key, the limit, the model, the provider's state", async () => {
  const body =
    '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}';
  expect(await failed(said(claude, [body], 401))).toEqual([
    "key",
    "invalid x-api-key",
  ]);
  expect(await failed(said(claude, ["{}"], 429))).toEqual(["rate", undefined]);
  expect(await failed(said(claude, ["{}"], 402))).toEqual([
    "billing",
    undefined,
  ]);
  expect(
    await failed(said(other, ['{"error":{"message":"no such model"}}'], 404)),
  ).toEqual(["model", "no such model"]);
  expect(await failed(said(claude, ["oops"], 529))).toEqual([
    "busy",
    undefined,
  ]);
  expect(failureOf(400, '{"error":"bad"}').detail).toBe("bad");
  // The stream itself can fail, be refused or run out of room.
  expect(
    await failed(
      said(claude, [
        'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n',
      ]),
    ),
  ).toEqual(["busy", "Overloaded"]);
  expect(
    await failed(
      said(claude, [
        'data: {"type":"message_delta","delta":{"stop_reason":"refusal"}}\n\n',
      ]),
    ),
  ).toEqual(["refused", undefined]);
  expect(
    await failed(
      said(other, [
        'data: {"choices":[{"delta":{"content":"Half"},"finish_reason":"length"}]}\n\n',
      ]),
    ),
  ).toEqual(["cut", undefined]);
  // An empty answer is not passed off as one.
  expect(await failed(said(claude, ["\n"]))).toEqual(["provider", undefined]);
});

test("no network is said as no connection, and a stop is not an error of the provider", async () => {
  const down = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  const run = async (signal: AbortSignal) => {
    for await (const _ of ask(
      fetchTransport(() => "k", down),
      claude,
      "s",
      "q",
      signal,
    ));
  };
  expect(await failed(run(new AbortController().signal))).toEqual([
    "offline",
    undefined,
  ]);
  const stopped = new AbortController();
  stopped.abort();
  expect(await failed(run(stopped.signal))).toBe("TypeError: Failed to fetch");
});

test("the claude command's lines are read: streamed text, or the whole result", () => {
  const live = reader("claude-cli");
  expect(
    live.push(
      '{"type":"system","subtype":"init"}\n{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Warm up "}}}\n',
    ),
  ).toBe("Warm up ");
  expect(
    live.push(
      '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"8 solves."}}}\n{"type":"assistant","message":{"content":[{"type":"text","text":"Warm up 8 solves."}]}}\n{"type":"result","subtype":"success","is_error":false,"result":"Warm up 8 solves."}\n',
    ),
  ).toBe("8 solves.");
  expect(live.end()).toBe("");
  // A version that does not stream hands the answer over once.
  const whole = reader("claude-cli");
  expect(
    whole.push('{"type":"result","is_error":false,"result":"All of it."}\n'),
  ).toBe("All of it.");
  // A failure inside the run is its result.
  const broken = reader("claude-cli");
  broken.push('{"type":"result","is_error":true,"result":"Not logged in"}\n');
  expect(() => broken.end()).toThrowError(
    expect.objectContaining({ failure: "cli", detail: "Not logged in" }),
  );
});

test("a custom address is https, or http on this machine only", () => {
  expect(completionsUrl("https://api.openai.com/v1")).toBe(
    "https://api.openai.com/v1/chat/completions",
  );
  expect(completionsUrl("http://localhost:11434/v1/")).toBe(
    "http://localhost:11434/v1/chat/completions",
  );
  expect(completionsUrl("http://127.0.0.1:8080")).toBe(
    "http://127.0.0.1:8080/chat/completions",
  );
  for (const bad of [
    "http://example.test/v1",
    "ftp://example.test",
    "https://user:pw@example.test/v1",
    "https://example.test/v1?x=1",
    "javascript:alert(1)",
    "",
  ])
    expect(completionsUrl(bad)).toBeNull();
  expect(() =>
    buildRequest({ ...other, baseUrl: "http://example.test" }, "s", "q"),
  ).toThrowError(expect.objectContaining({ failure: "address" }));
  // The command gets the question on stdin and the system prompt as an argument.
  expect(
    buildRequest({ provider: "claude-cli", model: "", baseUrl: "" }, "s", "q"),
  ).toMatchObject({ provider: "claude-cli", url: "", body: "q", system: "s" });
});
