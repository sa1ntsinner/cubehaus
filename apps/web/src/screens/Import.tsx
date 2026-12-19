import { eventInfo, formatTime } from "@cubehaus/core";
import { useEffect, useRef, useState } from "react";
import { csvIssueCodes, type ImportPreview } from "../import";
import type { Text } from "../text";
import "../design/import-preview.css";

/** Product names, the same in every language; undefined for a plain table of times. */
export const sourceNames: Record<ImportPreview["source"], string | undefined> =
  {
    cstimer: "csTimer",
    cubedesk: "CubeDesk",
    cubetime: "CubeTime",
    twisty: "Twisty Timer",
    pending: "cubehaus",
    prisma: "Prisma Puzzle Timer",
    csv: undefined,
    cubehaus: "cubehaus",
  };

/** One sentence per session and kind of issue, in the file's order. */
function issueLines(
  preview: ImportPreview,
  t: Text["settings"],
): { id: string; text: string }[] {
  const lines: { id: string; text: string }[] = [];
  const from = sourceNames[preview.source] ?? "CSV";
  const named = new Map<string, number>();
  for (const { name } of preview.sessions)
    named.set(name, (named.get(name) ?? 0) + 1);
  for (const { key, name, event } of preview.sessions) {
    const own = preview.issues.filter(({ sessionKey }) => sessionKey === key);
    // Twisty Timer starts every puzzle with a "Normal" category: the puzzle tells them apart.
    const puzzle =
      (named.get(name) ?? 0) > 1 ? eventInfo(event).label : undefined;
    const add = (kind: string, text: string) =>
      lines.push({ id: JSON.stringify([key, kind]), text });
    for (const { code, value } of own) {
      if (code === "unknown-event")
        add(
          JSON.stringify([code, value]),
          t.importUnknownEvent(name, value, from),
        );
      if (code === "missing-session")
        add(code, t.importMissingSession(name, puzzle));
    }
    const rows = own.flatMap(({ code, row }) =>
      code === "invalid-row" && row !== null ? [row] : [],
    );
    if (rows.length) add("invalid-row", t.importUnreadRows(name, rows, puzzle));
    for (const code of csvIssueCodes) {
      const rows = own.flatMap((issue) =>
        issue.code === code && issue.row !== null ? [issue.row] : [],
      );
      if (rows.length) add(code, t.importCsvRows(name, rows, code, puzzle));
    }
  }
  const unassigned = preview.issues.flatMap(({ sessionKey, code, row }) =>
    sessionKey === "" && code === "invalid-row" && row !== null ? [row] : [],
  );
  if (unassigned.length)
    lines.push({
      id: "unassigned-rows",
      text: t.importUnreadRows(from, unassigned),
    });
  return lines;
}

/**
 * What the chosen file will add, before anything is written: its sessions with puzzle
 * and solve count, what kind of file it is when it came to the other control, what will
 * not come across, how many solves are already here, and one button to go ahead.
 */
export function ImportPreviewPanel({
  preview,
  via,
  words,
  busy,
  onConfirm,
  onCancel,
}: {
  preview: ImportPreview;
  /** The control the file came to: a file of the other kind says what it is. */
  via: "import" | "restore";
  words: Text;
  /** Writing: nothing can change. */
  busy: boolean;
  onConfirm(): void;
  onCancel(): void;
}) {
  const t = words.settings;
  const primary = useRef<HTMLButtonElement>(null);
  const here = preview.solves - preview.added;
  const nothingNew =
    preview.added === 0 &&
    preview.created === 0 &&
    preview.penalized === 0 &&
    !preview.updated;
  useEffect(() => {
    primary.current?.focus();
  }, []);

  const kind = preview.backup
    ? via === "import"
      ? t.importIsBackup
      : undefined
    : via === "restore"
      ? t.importIsSolves(sourceNames[preview.source])
      : undefined;

  return (
    <section
      data-part="import-preview"
      data-import-source={preview.source}
      aria-label={t.importSessions}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && !nothingNew) onConfirm();
        }}
      >
        {kind && <p data-part="import-kind">{kind}</p>}
        <ul data-part="import-sessions">
          {preview.sessions.map(
            ({ key, name, event, solves, into, sample }) => (
              <li key={key}>
                <span>{name}</span>
                {/* The puzzle only where the name does not already say it. */}
                <span>
                  {eventInfo(event).label === name
                    ? ""
                    : eventInfo(event).label}
                </span>
                <span>{words.progress.solveCount(solves)}</span>
                {/* Where it goes when that is a session here; none: it makes its own. */}
                {into && (
                  <span data-part="import-into">
                    {t.importInto(into.name, solves > 0 && into.added === 0)}
                  </span>
                )}
                {sample && (
                  <details data-part="import-sample">
                    <summary>
                      {words.language === "ru"
                        ? "Сверить результаты"
                        : "Check times"}
                    </summary>
                    <div>
                      +2 × {sample.penalized} · DNF × {sample.dnf}
                    </div>
                    {sample.best && (
                      <>
                        <div>
                          {words.language === "ru"
                            ? "Лучшее в файле"
                            : "File best"}{" "}
                          · {formatTime(sample.best.ms)}
                        </div>
                        {sample.best.scramble && (
                          <bdi>{sample.best.scramble}</bdi>
                        )}
                      </>
                    )}
                  </details>
                )}
              </li>
            ),
          )}
        </ul>
        {preview.named !== undefined && (
          <p data-part="import-named">{t.importNamed(preview.named)}</p>
        )}
        {!!preview.undated && (
          <p data-part="import-undated">{t.importUndated(preview.undated)}</p>
        )}
        {issueLines(preview, t).map(({ id, text }) => (
          <p data-part="import-issue" key={id}>
            {text}
          </p>
        ))}
        {preview.added === 0 && here > 0 ? (
          <p data-part="import-here">{t.importAllHere(preview.solves)}</p>
        ) : (
          here > 0 && <p data-part="import-here">{t.importHere(here)}</p>
        )}
        {preview.penalized > 0 && (
          <p data-part="import-penalized">
            {t.importPenalized(preview.penalized)}
          </p>
        )}
        {preview.source === "cubetime" && (
          <p data-part="import-csv-penalties">{t.importCsvPenalties}</p>
        )}
        {preview.localDates > 0 && (
          <p data-part="import-csv-zone">
            {t.importCsvZone(
              new Intl.DateTimeFormat().resolvedOptions().timeZone,
            )}
          </p>
        )}
        <p data-part="import-actions">
          {!nothingNew && (
            <button
              type="submit"
              data-action="import-confirm"
              ref={primary}
              disabled={busy}
            >
              {t.importConfirm(preview.added, preview.penalized)}
            </button>
          )}
          <button
            type="button"
            data-action="import-cancel"
            ref={nothingNew ? primary : undefined}
            disabled={busy}
            onClick={onCancel}
          >
            {nothingNew ? t.importClose : t.importCancel}
          </button>
        </p>
      </form>
    </section>
  );
}

export function UndoImport({
  name,
  words,
  disabled,
  onUndo,
}: {
  name: string;
  words: Text;
  disabled: boolean;
  onUndo(): void;
}) {
  const [asking, setAsking] = useState(false);
  const ru = words.language === "ru";
  return (
    <>
      <p data-part="import-undo-note" aria-live="polite">
        <bdi>{name}</bdi> ·{" "}
        {asking
          ? ru
            ? "Новые сборки и последующие правки сохранятся."
            : "Later solves and edits will be kept."
          : ru
            ? "Можно отменить до закрытия приложения или следующего импорта."
            : "Undo is available until you close the app or import another file."}
      </p>
      <p data-part="import-actions">
        {asking ? (
          <>
            <button
              type="button"
              disabled={disabled}
              data-action="import-cancel"
              onClick={() => setAsking(false)}
            >
              {ru ? "Оставить" : "Keep import"}
            </button>
            <button
              type="button"
              disabled={disabled}
              data-action="undo-import-confirm"
              onClick={onUndo}
            >
              {ru ? "Подтвердить отмену" : "Confirm undo"}
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={disabled}
            data-action="undo-import"
            onClick={() => setAsking(true)}
          >
            {ru ? "Отменить импорт" : "Undo import"}
          </button>
        )}
      </p>
    </>
  );
}
