/**
 * The desktop app's native half speaks the page's language: the Mac menu bar and the
 * error texts from Rust (apps/desktop/src-tauri/src/words.rs). Sent at start and on
 * every change; the app keeps it for the next start.
 */
import { inDesktopApp } from "./db/native";

export function tellDesktopLanguage(language: "en" | "ru"): void {
  if (!inDesktopApp()) return;
  void import("@tauri-apps/api/core")
    .then(({ invoke }) => invoke("set_language", { language }))
    .catch(() => {});
}
