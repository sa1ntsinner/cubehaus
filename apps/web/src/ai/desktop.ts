import {
  AiError,
  type AiFailure,
  type AiProvider,
  type AiTransport,
} from "./provider";

/**
 * Ask AI in the desktop app (apps/desktop/src-tauri/src/ai.rs). The app's native code
 * makes the request: it takes the key from the system's credential store, so the page
 * never holds one, or runs the person's own `claude` command. The answer comes back
 * over a channel as it arrives.
 */

export type DesktopAi = {
  /** Whether a `claude` command was found on this machine. */
  cli: boolean;
  /** The providers a key is stored for. */
  keys: AiProvider[];
};

type Message =
  | { kind: "chunk"; text: string }
  | { kind: "error"; failure: AiFailure; detail?: string | null }
  | { kind: "end" };

async function core() {
  return import("@tauri-apps/api/core");
}

export async function desktopStatus(): Promise<DesktopAi> {
  const { invoke } = await core();
  return invoke<DesktopAi>("ai_status");
}

export async function desktopSetKey(provider: AiProvider, key: string | null) {
  const { invoke } = await core();
  await invoke("ai_set_key", { provider, key });
}

let serial = 0;

export const desktopTransport: AiTransport = async function* (request, signal) {
  const { invoke, Channel } = await core();
  const id = `ask-${Date.now()}-${++serial}`;
  const queue: Message[] = [];
  let wake: (() => void) | null = null;
  const channel = new Channel<Message>();
  channel.onmessage = (message) => {
    queue.push(message);
    wake?.();
  };
  const cancel = () => void invoke("ai_cancel", { id }).catch(() => {});
  signal.addEventListener("abort", cancel, { once: true });
  // The answer's end is the channel's own last event; the call only reports a failure
  // to start.
  void invoke("ai_ask", {
    ask: {
      id,
      provider: request.provider,
      url: request.url,
      headers: request.headers,
      body: request.body,
      system: request.system,
      model: request.model,
    },
    events: channel,
  }).catch((error: unknown) => {
    queue.push({ kind: "error", failure: "provider", detail: String(error) });
    wake?.();
  });
  try {
    for (;;) {
      const message = queue.shift();
      if (!message) {
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        wake = null;
        continue;
      }
      if (signal.aborted)
        throw new DOMException("The question was stopped", "AbortError");
      if (message.kind === "chunk") yield message.text;
      else if (message.kind === "error")
        throw new AiError(message.failure, message.detail ?? undefined);
      else return;
    }
  } finally {
    signal.removeEventListener("abort", cancel);
  }
};
