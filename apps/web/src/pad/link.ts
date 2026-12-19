import {
  type ComputerMessage,
  newCode,
  PAD_EXPIRED,
  PAD_PROTOCOL,
  PAD_REPLACED,
  PAD_TAKEN,
  type PhoneMessage,
  type Presence,
  type Refusal,
  type Role,
} from "./protocol";

export const PUBLIC_SITE = "https://cubehaus.app";
/**
 * `dropped`: this side's own connection is down and retrying. `away`: this side is
 * connected and the other one has gone (a phone put away, a computer reloading).
 */
type Status =
  | "connecting"
  | "waiting"
  | "connected"
  | "away"
  | "dropped"
  | "ended";
type LinkState = { code: string; status: Status; reason?: Refusal };

function socketUrl(code: string, role: Role, resume: boolean) {
  const local =
    ["localhost", "127.0.0.1"].includes(location.hostname) &&
    (location.protocol === "http:" || location.protocol === "https:");
  const url = new URL(
    `/api/pad/${code}/${role}`,
    local ? location.origin : PUBLIC_SITE,
  );
  if (resume) url.searchParams.set("resume", "1");
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

export class PadLink<R extends Role> {
  private socket: WebSocket | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private heard = 0;
  private delay = 400;
  private closed = false;
  private seenPeer = false;
  private accepted = false;
  private collisions = 0;
  state: LinkState;

  constructor(
    private role: R,
    private token: string,
    code: string,
    private onState: (state: LinkState) => void,
    private onMessage: (data: string) => void,
    /** The code was already open on this side before (a reloaded page): resume it. */
    resume = false,
  ) {
    this.accepted = resume;
    this.state = { code, status: "connecting" };
    this.connect();
  }

  private update(status: Status, reason?: Refusal) {
    this.state = { code: this.state.code, status, ...(reason && { reason }) };
    this.onState(this.state);
  }

  private connect() {
    this.heard = performance.now();
    const socket = new WebSocket(
      socketUrl(this.state.code, this.role, this.accepted),
      [PAD_PROTOCOL, this.token],
    );
    this.socket = socket;
    socket.onmessage = ({ data }: MessageEvent<string>) => {
      if (this.closed || this.socket !== socket || typeof data !== "string")
        return;
      this.heard = performance.now();
      if (data === "pong") return;
      let presence: Presence;
      try {
        presence = JSON.parse(data);
      } catch {
        return;
      }
      if (!presence || typeof presence.type !== "string") return;
      if (presence.type !== "peer") {
        this.onMessage(data);
        return;
      }
      if (typeof presence.connected !== "boolean") return;
      this.accepted = true;
      this.delay = 400;
      if (presence.connected) this.seenPeer = true;
      this.update(
        presence.connected ? "connected" : this.seenPeer ? "away" : "waiting",
      );
    };
    socket.onclose = ({ code, reason }) => {
      if (this.socket !== socket) return;
      this.socket = undefined;
      clearInterval(this.heartbeat);
      if (this.closed) return;
      if (
        code === PAD_TAKEN &&
        this.role === "computer" &&
        !this.accepted &&
        this.collisions++ < 4
      ) {
        this.state = { code: newCode(), status: "connecting" };
        this.connect();
        return;
      }
      if (code === PAD_EXPIRED) {
        this.update("ended", reason === "unknown" ? "unknown" : "ended");
        return;
      }
      if (code === PAD_TAKEN || code === PAD_REPLACED) {
        this.update("ended", "taken");
        return;
      }
      this.update(this.seenPeer || this.accepted ? "dropped" : "connecting");
      const delay = this.delay;
      this.delay = Math.min(delay * 2, 4000);
      this.retry = setTimeout(() => this.connect(), delay);
    };
    this.heartbeat = setInterval(() => {
      const elapsed = performance.now() - this.heard;
      if (elapsed > 30_000) socket.close();
      else if (socket.readyState === WebSocket.OPEN) socket.send("ping");
    }, 10_000);
  }

  send(message: R extends "computer" ? ComputerMessage : PhoneMessage) {
    if (this.socket?.readyState === WebSocket.OPEN)
      this.socket.send(JSON.stringify(message));
  }

  close() {
    this.closed = true;
    clearTimeout(this.retry);
    clearInterval(this.heartbeat);
    this.socket?.close();
  }
}
