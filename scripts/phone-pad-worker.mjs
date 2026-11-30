import { DurableObject } from "cloudflare:workers";
import { network, rate } from "../apps/web/server/auth.ts";
import {
  admit,
  deadline,
  ENDED_KEPT_MS,
  isPair,
  PAD_EXPIRED,
  PAD_PROTOCOL,
  PAD_REPLACED,
  PAD_TAKEN,
  parseMessage,
  validCode,
} from "../apps/web/src/pad/protocol.ts";

const PAIR_KEY = "pair";

/**
 * One pairing code. The sockets hibernate; the one alarm wakes the object only when the
 * code is due to end (idle, or its computer gone) or its ended mark is due to go. Nothing
 * polls.
 */
export class PhonePad extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
  }

  async fetch(request) {
    const url = new URL(request.url);
    const role = url.pathname.split("/").at(-1);
    const [, token] = request.headers
      .get("Sec-WebSocket-Protocol")
      .split(/,\s*/);
    const { storage } = this.ctx;
    const previous = storage.kv.get(PAIR_KEY);
    const now = Date.now();
    const next = admit(
      previous,
      role,
      token,
      now,
      url.searchParams.has("resume"),
      !!this.socket("phone"),
    );
    const [client, server] = Object.values(new WebSocketPair());

    if (typeof next === "string") {
      server.accept();
      if (next === "taken") server.close(PAD_TAKEN);
      else server.close(PAD_EXPIRED, next);
      // A code that ran out while everything slept says so to whoever is still there.
      if (isPair(previous) && next === "ended") await this.expire();
    } else {
      if (isPair(previous) && next.computer !== previous.computer)
        await this.expire();
      if (next !== previous) {
        storage.kv.put(PAIR_KEY, next);
        await storage.setAlarm(deadline(next));
      }
      // Resuming with the same token replaces the old connection, including a half-open
      // socket; a phone taking a disconnected phone's place replaces that one.
      for (const socket of this.ctx.getWebSockets(role))
        socket.close(PAD_REPLACED);
      this.ctx.acceptWebSocket(server, [role]);
      server.serializeAttachment(role);
      this.presence();
    }
    return new Response(null, {
      status: 101,
      headers: { "Sec-WebSocket-Protocol": PAD_PROTOCOL },
      webSocket: client,
    });
  }

  async webSocketMessage(socket, raw) {
    const { storage } = this.ctx;
    const pair = storage.kv.get(PAIR_KEY);
    const now = Date.now();
    if (!isPair(pair) || now >= deadline(pair)) {
      await this.expire();
      return;
    }
    const role = socket.deserializeAttachment();
    if (socket.readyState !== WebSocket.OPEN) return;
    const message = parseMessage(raw, role);
    if (!message) return;
    if (message.type === "end") {
      await this.expire();
      return;
    }
    // Presence and configuration do not extend the life of an idle code.
    if (
      role === "phone" &&
      (message.type !== "inspection" || message.elapsed !== null)
    )
      storage.kv.put(PAIR_KEY, { ...pair, lastUsed: now });
    if (message.type === "active") return;
    const peer = this.socket(role === "phone" ? "computer" : "phone");
    peer?.send(JSON.stringify(message));
  }

  async webSocketClose(socket, code) {
    if (socket.readyState === WebSocket.OPEN) socket.close();
    if (code === PAD_REPLACED) return;
    this.presence(socket);
    await this.left(socket);
  }

  async webSocketError(socket) {
    socket.close();
    this.presence(socket);
    await this.left(socket);
  }

  /** The computer's last connection closed: a reload has a minute to come back. */
  async left(socket) {
    if (socket.deserializeAttachment() !== "computer") return;
    if (this.socket("computer", socket)) return;
    const { storage } = this.ctx;
    const pair = storage.kv.get(PAIR_KEY);
    if (!isPair(pair) || pair.computerLeft !== undefined) return;
    const next = { ...pair, computerLeft: Date.now() };
    storage.kv.put(PAIR_KEY, next);
    await storage.setAlarm(deadline(next));
  }

  async alarm() {
    const { storage } = this.ctx;
    const stored = storage.kv.get(PAIR_KEY);
    if (!stored) return;
    const now = Date.now();
    if (!isPair(stored)) {
      const gone = stored.endedAt + ENDED_KEPT_MS;
      if (now >= gone) await storage.deleteAll();
      else await storage.setAlarm(gone);
    } else if (now >= deadline(stored)) await this.expire();
    else await storage.setAlarm(deadline(stored));
  }

  async expire() {
    const { storage } = this.ctx;
    const now = Date.now();
    storage.kv.put(PAIR_KEY, { endedAt: now });
    await storage.setAlarm(now + ENDED_KEPT_MS);
    for (const socket of this.ctx.getWebSockets())
      if (socket.readyState === WebSocket.OPEN)
        socket.close(PAD_EXPIRED, "ended");
  }

  socket(role, omit) {
    return this.ctx
      .getWebSockets(role)
      .find(
        (socket) => socket !== omit && socket.readyState === WebSocket.OPEN,
      );
  }

  presence(omit) {
    const computer = this.socket("computer", omit);
    const phone = this.socket("phone", omit);
    computer?.send(JSON.stringify({ type: "peer", connected: !!phone }));
    phone?.send(JSON.stringify({ type: "peer", connected: !!computer }));
  }
}

// The pages that may open a pad socket: the site, and the apps' own web views (Capacitor
// on iOS; Tauri on macOS, and on Windows and Android). A page on a local host may also use
// a local worker. A browser always sends Origin with a socket; a client without one is not
// a page another site could use.
const padOrigins = [
  "https://cubehaus.app",
  "capacitor://localhost",
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
];
const loopback = ["127.0.0.1", "localhost"];

function allowedOrigin(origin, url) {
  if (origin === null || origin === url.origin || padOrigins.includes(origin))
    return true;
  if (!loopback.includes(url.hostname)) return false;
  try {
    return loopback.includes(new URL(origin).hostname);
  } catch {
    return false;
  }
}

/** Socket opens per network in 15 minutes: a phone that keeps dropping retries every 4 s. */
const padOpens = 300;

export async function routePad(request, env, url) {
  const match = /^\/api\/pad\/([^/]+)\/(computer|phone)$/.exec(url.pathname);
  if (!match || !validCode(match[1]))
    return new Response(null, { status: 404 });
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
    return new Response(null, { status: 426 });
  if (!allowedOrigin(request.headers.get("Origin"), url))
    return new Response(null, { status: 403 });
  const protocols = request.headers.get("Sec-WebSocket-Protocol") ?? "";
  if (!/^cubehaus-pad,\s*[a-f0-9]{32}$/.test(protocols))
    return new Response(null, { status: 400 });
  const net = network(request.headers.get("cf-connecting-ip") ?? "local");
  try {
    await rate(env, "pad", [[`ip:${net}`, padOpens]]);
  } catch (error) {
    // Over the limit; a count that cannot be kept (the database down) refuses no one.
    if (error?.status === 429) return new Response(null, { status: 429 });
  }
  return env.PHONE_PAD.getByName(match[1]).fetch(request);
}
