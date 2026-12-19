import { useRef, useState } from "react";
import type { AppState } from "../app-state";
import { backupFileName, exportFileName, handOff } from "../backup-file";
import type { ImportPreview } from "../import";
import type { Text } from "../text";

/** The control a message answers, so it can stand beside that control. */
export type DataControl =
  | "import"
  | "restore"
  | "backup"
  | "export"
  | "earlier";

const exportFormats = {
  cstimer: { extension: "json", type: "application/json" },
  csv: { extension: "csv", type: "text/csv;charset=utf-8" },
} as const;

/**
 * Settings › Data's files: backup, export, and any file chosen to import or restore.
 * Either control reads the file first and shows what it holds (`pending`); only the
 * preview's button writes, and a backup restores while another timer's file imports,
 * whichever control it came to. `message` says what happened and which control it
 * answers; `busy` holds every control while a file is read or written.
 */
export function useDataFiles(
  app: AppState,
  words: Text,
  /** Puts the keyboard back on the control a preview came from. */
  refocus: (control: "import" | "restore") => void,
) {
  const t = words.settings;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    text: string;
    from: DataControl;
  } | null>(null);
  const [pending, setPending] = useState<{
    file: File;
    via: "import" | "restore";
    preview: ImportPreview;
  } | null>(null);
  // Only the latest file chosen counts.
  const ticket = useRef(0);
  const say = (from: DataControl, text: string) => setMessage({ text, from });

  async function saveBackup() {
    setBusy(true);
    setMessage(null);
    try {
      // The phone's share sheet shows where the file went; Downloads is said.
      const writing = handOff(backupFileName(), await app.exportBackup());
      if ((await writing) === "downloads") say("backup", t.savedToDownloads);
    } catch {
      say("backup", t.backupFailed);
    } finally {
      setBusy(false);
    }
  }

  /** Another timer's file: every session, or one, named for what it holds. */
  async function saveExport(
    format: keyof typeof exportFormats,
    session?: { id: string; name: string },
  ) {
    const { extension, type } = exportFormats[format];
    setBusy(true);
    setMessage(null);
    try {
      const saved = await app.exportFile(format, session?.id);
      // In the phone app it is said once the share sheet has sent the file, and not at
      // all when the sheet is closed (2026-11-27: "Saved." stood under the open sheet).
      const handed = await handOff(
        exportFileName(session?.name ?? null, extension),
        saved.text,
        type,
      );
      if (handed !== "left")
        say(
          "export",
          t.exported(
            saved,
            handed === "downloads" ? t.savedToDownloads : undefined,
          ),
        );
    } catch {
      say("export", t.backupFailed);
    } finally {
      setBusy(false);
    }
  }

  async function addEarlier() {
    setBusy(true);
    setMessage(null);
    try {
      say(
        "earlier",
        (await app.mergeEarlier()) ? t.earlierAdded : t.earlierFailed,
      );
    } catch {
      say("earlier", t.earlierFailed);
    } finally {
      setBusy(false);
    }
  }

  /** Reads a file chosen at either control and shows what it holds; writes nothing. */
  async function choose(file: File, via: "import" | "restore") {
    const own = ++ticket.current;
    setBusy(true);
    setPending(null);
    say(via, t.importReading);
    try {
      const outcome = await app.previewImport(file);
      if (own !== ticket.current) return;
      if ("formatError" in outcome) {
        say(via, t.importProblem[outcome.formatError]);
        refocus(via);
      } else {
        setMessage(null);
        setPending({ file, via, preview: outcome });
      }
    } catch {
      if (own !== ticket.current) return;
      say(via, t.importFailed);
      refocus(via);
    } finally {
      if (own === ticket.current) setBusy(false);
    }
  }

  /** Writes what the preview showed. A failure leaves the database as it was. */
  async function confirm() {
    if (!pending) return;
    const { file, via, preview } = pending;
    const own = ++ticket.current;
    setBusy(true);
    say(via, preview.backup ? t.restoring : t.importing);
    try {
      const outcome = await app.importFile(file);
      if (own !== ticket.current) return;
      setPending(null);
      say(
        via,
        "formatError" in outcome
          ? t.importProblem[outcome.formatError]
          : "backup" in outcome
            ? t.restored(outcome)
            : t.imported(outcome),
      );
    } catch {
      if (own !== ticket.current) return;
      setPending(null);
      say(via, t.importFailed);
    } finally {
      if (own === ticket.current) setBusy(false);
      refocus(via);
    }
  }

  async function undoImport(token: string | undefined) {
    if (!token || app.lastImport()?.token !== token || busy || pending) return;
    const ru = words.language === "ru";
    setBusy(true);
    try {
      const done = await app.undoImport();
      say(
        "import",
        done
          ? ru
            ? "Импорт отменён."
            : "Import undone."
          : ru
            ? "Не удалось отменить импорт."
            : "Could not undo this import.",
      );
    } finally {
      setBusy(false);
      refocus("import");
    }
  }

  function cancel() {
    if (!pending) return;
    ticket.current++;
    const { via } = pending;
    setPending(null);
    setMessage(null);
    refocus(via);
  }

  return {
    busy,
    message,
    pending,
    saveBackup,
    saveExport,
    addEarlier,
    choose,
    confirm,
    undoImport,
    lastImport: app.lastImport(),
    cancel,
  };
}
