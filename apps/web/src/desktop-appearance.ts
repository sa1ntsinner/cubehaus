/**
 * The desktop app's window takes the page's theme: its title bar and the system's own
 * controls are dark or light with the page, not with the system (apps/desktop/src-tauri/
 * src/appearance.rs). Sent at start and on every change; the app keeps it for the next
 * start. None leaves the window to the system, as the System theme does.
 */
import { inDesktopApp } from "./db/native";

export function tellDesktopAppearance(theme: "dark" | "light" | null): void {
  if (!inDesktopApp()) return;
  void import("@tauri-apps/api/core")
    .then(({ invoke }) => invoke("set_appearance", { theme }))
    .catch(() => {});
}
