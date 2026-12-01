import type { RestoreResult } from "@cubehaus/storage";
import { inDesktopApp } from "./db/native";
import { safetyMarks } from "./db/safety";
import { inPhoneApp, shareFile } from "./phone-app";

/** What restoring a backup file came to: counts, or why nothing was written. */
export type RestoreFileResult =
  | RestoreResult
  | { problem: "format" | "newer" | "reference" };

/** A file for another timer: its text, and how many solves lost which fields. */
export interface ExportFileResult {
  text: string;
  solves: number;
  fields: string[];
}

/** The local date and minute as `2026-11-26-0231`. */
function stamp(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

/** The file name a backup is saved under: the app, the word, the local date and minute. */
export function backupFileName(
  now = new Date(),
  kind = "backup",
  extension = "json",
): string {
  return `cubehaus-${kind}-${stamp(now)}.${extension}`;
}

/**
 * A session's name as a piece of a file name every system takes: lower case, `×` as
 * `x`, words joined by `-`, none of `\ / : * ? " < > |`, no control characters and no
 * dot or dash at either end. Letters of any script stay.
 */
export function fileNamePart(name: string): string {
  const part = name
    .normalize("NFC")
    .toLowerCase()
    .replaceAll("×", "x")
    .replace(/[\p{Cc}\p{Cf}\\/:*?"<>|.,;'`!#$%&=+@^~[\]{}()]+/gu, " ")
    .replace(/[\p{Z}\s_-]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return [...part].slice(0, 40).join("").replace(/-+$/, "") || "session";
}

/**
 * The file name an export is saved under: what it holds (a session's name, or all
 * sessions) and the local date and minute, as `cubehaus-3x3-practice-2026-11-26-0231.csv`.
 */
export function exportFileName(
  session: string | null,
  extension: string,
  now = new Date(),
): string {
  const scope = session === null ? "all-sessions" : fileNamePart(session);
  return `cubehaus-${scope}-${stamp(now)}.${extension}`;
}

/**
 * True where the desktop window handles downloads (apps/desktop/src-tauri/src/download.rs).
 */
export function savesToDownloads(): boolean {
  return inDesktopApp() && /^(Mac|Win|Linux)/.test(navigator.platform);
}

async function downloadToDownloads(link: HTMLAnchorElement): Promise<void> {
  try {
    const { listen } = await import("@tauri-apps/api/event");
    let complete!: (success: boolean) => void;
    const finished = new Promise<boolean>((resolve) => {
      complete = resolve;
    });
    // Listen before starting, and match this blob even if another file finishes first.
    const unlisten = await listen<{ url: string; success: boolean }>(
      "download-finished",
      ({ payload }) => {
        if (payload.url === link.href) complete(payload.success);
      },
      { target: "main" },
    );
    const timeout = setTimeout(() => complete(false), 30_000);
    try {
      link.click();
      if (!(await finished)) throw new Error("The download failed");
    } finally {
      clearTimeout(timeout);
      unlisten();
    }
  } finally {
    URL.revokeObjectURL(link.href);
  }
}

/**
 * What became of a file handed off where that can be known: in Downloads (the desktop
 * app), sent somewhere from the phone app's share sheet, or left there (the sheet closed
 * with no choice made).
 */
export type Handoff = "downloads" | "shared" | "left";

/**
 * Hands off a file and says what became of it: `download` where the browser takes it
 * (undefined: nothing comes back), and in the phone app the share sheet, resolved once it
 * closes. A backup counts as saved only once the sheet sent it.
 */
export function handOff(
  name: string,
  contents: string | Blob,
  type = "application/json",
): Promise<Handoff> | undefined {
  if (inPhoneApp())
    return shareFile(name, contents).then((sent) => {
      if (sent && name.startsWith("cubehaus-backup-")) safetyMarks.noteSaved();
      return sent ? "shared" : "left";
    });
  return download(name, contents, type)?.then(() => "downloads" as const);
}

/** Hands off a file, or waits for the native download to finish in the desktop app. */
export function download(
  name: string,
  contents: string | Blob,
  type = "application/json",
): Promise<void> | undefined {
  if (name.startsWith("cubehaus-backup-")) safetyMarks.noteSaved();
  // A WKWebView drops <a download>: the phone app hands the file to the share sheet.
  if (inPhoneApp()) {
    void shareFile(name, contents).catch(() => {});
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    typeof contents === "string" ? new Blob([contents], { type }) : contents,
  );
  link.download = name;
  if (savesToDownloads()) return downloadToDownloads(link);
  link.click();
  // Not at once: Safari reads the blob after the click returns and saves nothing from an
  // address already revoked when the file is large.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
