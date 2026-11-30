/**
 * The desktop app's quit (DESIGN.md section 18, apps/desktop/src-tauri/src/quit.rs).
 * However the app is quit (Cmd+Q, the menu, the Dock, closing its window, a logout on a
 * Mac), it asks the page first: `settle` stops a running clock at that moment and writes
 * what is waiting, then the page answers and the app ends. The app waits 1.5 s at most, so
 * a page that does not answer never holds a quit. The page says it follows quits only once
 * this is set up; until then, and on any other page, a quit goes on at once.
 */
import { inDesktopApp } from "./db/native";

/** What the app sends (quit.rs, EVENT). */
const QUIT_EVENT = "quit-requested";

export type QuitHost = {
  listen(event: string, handler: () => void): Promise<() => void>;
  invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
};

const tauriHost: QuitHost = {
  async listen(event, handler) {
    const { listen } = await import("@tauri-apps/api/event");
    return listen(event, handler);
  },
  async invoke(command, args) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke(command, args);
  },
};

/** Follows the app's quits; returns a function that stops. Nothing outside the app. */
export function followDesktopQuit(
  settle: () => Promise<void>,
  host: QuitHost | null = inDesktopApp() ? tauriHost : null,
): () => void {
  if (!host) return () => {};
  let live = true;
  let unlisten: (() => void) | undefined;
  const answer = () =>
    void settle()
      .catch(() => {})
      .then(() => host.invoke("quit_settled"))
      .catch(() => {});
  void host
    .listen(QUIT_EVENT, answer)
    .then((stop) => {
      if (!live) {
        stop();
        return;
      }
      unlisten = stop;
      return host.invoke("quit_watch", { on: true });
    })
    .catch(() => {});
  return () => {
    live = false;
    unlisten?.();
    void host.invoke("quit_watch", { on: false }).catch(() => {});
  };
}
