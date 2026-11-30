export const currentSite = "https://cubehaus.app";
const previousSite = "https://cubehaus.imslide.workers.dev";
const protocol = "cubehaus:site-move";

type Sites = { previous: string; current: string; test?: boolean };

export function moveSites(url: Location): Sites {
  if (
    import.meta.env.VITE_TEST_HOOKS === "1" &&
    url.protocol === "http:" &&
    (url.hostname === "127.0.0.1" || url.hostname === "localhost") &&
    new URLSearchParams(url.search).get("test-move") === "1"
  ) {
    return {
      previous: `http://127.0.0.1:${url.port}`,
      current: `http://localhost:${url.port}`,
      test: true,
    };
  }
  return { previous: previousSite, current: currentSite };
}

export function isMovingSite(
  origin: string,
  current: string,
  shell: boolean,
  test = false,
): boolean {
  if (shell || origin === "null") return false;
  const { hostname, protocol } = new URL(origin);
  return (
    /^https?:$/.test(protocol) &&
    hostname !== new URL(current).hostname &&
    (test ||
      !/(^localhost$|\.(localhost|test|invalid|example)$|^127\.|^\[::1\]$|^0\.0\.0\.0$)/.test(
        hostname,
      ))
  );
}

export function moveDecision(
  origin: string,
  current: string,
  shell: boolean,
  history: {
    solves: number;
    otherSessions: boolean;
    pending: boolean;
    persistent: boolean;
  },
  test = false,
): "none" | "move" | "redirect" {
  if (!isMovingSite(origin, current, shell, test)) return "none";
  if (history.solves || history.otherSessions || history.pending) return "move";
  return history.persistent ? "redirect" : "none";
}

export function moveOriginMatches(
  event: { origin: string; source: unknown },
  origin: string,
  peer: unknown,
): boolean {
  return peer != null && event.origin === origin && event.source === peer;
}

export function moveDestination(url: Location, sites: Sites, transfer = false) {
  const destination = new URL(sites.current);
  if (transfer) {
    if (sites.test) destination.searchParams.set("test-move", "1");
    destination.hash = "/move";
  } else {
    destination.pathname = url.pathname;
    destination.search = url.search;
    destination.hash = url.hash;
  }
  return destination.href;
}

// The caller opens the destination on the click. A hidden or disconnected opener
// may give no reply, even when window.open returned a window.
export function sendMove(
  peer: Window,
  origin: string,
  backup: () => Promise<string>,
  signal: AbortSignal,
): Promise<boolean> {
  return new Promise((resolve) => {
    let sent = false;
    let active = true;
    let timeout = setTimeout(() => finish(false), 10_000);
    function finish(done: boolean) {
      active = false;
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      window.removeEventListener("message", receive);
      resolve(done);
    }
    const abort = () => finish(false);
    async function receive(event: MessageEvent) {
      if (
        !moveOriginMatches(event, origin, peer) ||
        event.data?.move !== protocol
      )
        return;
      if (event.data.step === "ready" && !sent) {
        sent = true;
        clearTimeout(timeout);
        timeout = setTimeout(() => finish(false), 60_000);
        try {
          const text = await backup();
          if (active)
            peer.postMessage({ move: protocol, step: "backup", text }, origin);
        } catch {
          finish(false);
        }
      } else if (
        sent &&
        (event.data.step === "done" || event.data.step === "failed")
      ) {
        finish(event.data.step === "done");
      }
    }
    window.addEventListener("message", receive);
    signal.addEventListener("abort", abort, { once: true });
  });
}

export function receiveMove(
  opener: Window,
  origin: string,
  restore: (text: string) => Promise<void>,
  onFailed: () => void,
): () => void {
  const reply = (step: string) =>
    opener.postMessage({ move: protocol, step }, origin);
  let received = false;
  const timeout = setTimeout(() => {
    window.removeEventListener("message", receive);
    onFailed();
  }, 60_000);
  async function receive(event: MessageEvent) {
    if (
      received ||
      !moveOriginMatches(event, origin, opener) ||
      event.data?.move !== protocol ||
      event.data.step !== "backup" ||
      typeof event.data.text !== "string"
    )
      return;
    received = true;
    clearTimeout(timeout);
    try {
      await restore(event.data.text);
      reply("done");
    } catch {
      onFailed();
      reply("failed");
    }
  }
  window.addEventListener("message", receive);
  reply("ready");
  return () => {
    clearTimeout(timeout);
    window.removeEventListener("message", receive);
  };
}
