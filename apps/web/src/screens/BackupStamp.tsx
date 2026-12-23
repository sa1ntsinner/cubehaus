import { useEffect, useState } from "react";
import { safetyMarks } from "../db/safety";
import { dateFormat } from "../intl";
import { inPhoneApp, phoneCopyStatus, recoveryFile } from "../phone-app";
import type { Text } from "../text";

export function BackupStamp({
  words,
  importEnabled,
  busy,
  preview,
}: {
  words: Text;
  importEnabled: boolean;
  busy: boolean;
  preview: (file: File) => Promise<void>;
}) {
  const [reading, setReading] = useState(false);
  const [failedRead, setFailedRead] = useState(false);
  const show = async (file: string) => {
    setReading(true);
    setFailedRead(false);
    try {
      await preview(await recoveryFile(file));
    } catch {
      setFailedRead(true);
    } finally {
      setReading(false);
    }
  };
  const native = inPhoneApp();
  const [status, setStatus] =
    useState<Awaited<ReturnType<typeof phoneCopyStatus>>>();
  useEffect(() => {
    if (!native || busy) return;
    let ticket = 0;
    const refresh = () => {
      const current = ++ticket;
      void phoneCopyStatus().then((value) => {
        if (ticket === current) setStatus(value);
      });
    };
    refresh();
    window.addEventListener("cubehaus-copy-written", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      ticket++;
      window.removeEventListener("cubehaus-copy-written", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [native, busy]);
  const at = native ? status?.at : safetyMarks.savedAt();
  const valid = at && Number.isFinite(new Date(at).getTime()) ? at : null;
  if (!valid && !status?.failed && !status?.recovery.length) return null;
  const ru = words.language === "ru";
  // A browser knows a download started, but not where the person kept the file.
  const label = native
    ? ru
      ? "Файлы → cubehaus"
      : "Files → cubehaus"
    : ru
      ? "Последняя выгрузка"
      : "Last export";
  return (
    <li data-part="data-under">
      <p data-part="backup-stamp">
        {label}{" "}
        {valid && (
          <>
            ·{" "}
            <time dateTime={new Date(valid).toISOString()}>
              {dateFormat(words.locale, {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(valid)}
            </time>
          </>
        )}
        {status?.recovery.map((file) => (
          <span key={file}>
            <br />
            {ru ? "Прежняя копия" : "Earlier backup"} · {file}{" "}
            <button
              type="button"
              data-look="plate"
              data-size="compact"
              disabled={!importEnabled || busy || reading}
              onClick={() => void show(file)}
            >
              {ru ? "Посмотреть" : "Preview"}
            </button>
          </span>
        ))}
        {failedRead && <span role="alert">{words.settings.importFailed}</span>}
        {status?.failed && (
          <span role="alert">
            <br />
            {ru ? "Не удалось обновить копию." : "Could not update the backup."}{" "}
            <button
              type="button"
              data-look="plate"
              data-size="compact"
              onClick={() =>
                window.dispatchEvent(new Event("cubehaus-copy-retry"))
              }
            >
              {ru ? "Повторить" : "Retry"}
            </button>
          </span>
        )}
      </p>
    </li>
  );
}
