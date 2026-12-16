import { useEffect, useState } from "react";
import type { AppState, AppView } from "../app-state";
import { backupFileName } from "../backup-file";
import { inDesktopApp } from "../db/native";
import "../design/settings.css";
import { inPhoneApp } from "../phone-app";
import { moveSites, receiveMove } from "../site-move";
import type { Text } from "../text";
import { Back } from "./Back";

export default function SiteMoveReceiver({
  app,
  kind,
  words,
}: {
  app: AppState;
  kind: NonNullable<AppView["dbState"]>["kind"] | undefined;
  words: Text;
}) {
  const [sites] = useState(() => moveSites(location));
  const [opener] = useState<Window | null>(() => window.opener);
  const [result, setResult] = useState<number | "failed" | null>(null);
  const eligible =
    location.origin === sites.current && !inPhoneApp() && !inDesktopApp();

  useEffect(() => {
    if (!eligible || !opener || kind !== "persistent") return;
    return receiveMove(
      opener,
      sites.previous,
      async (text) => {
        const before = await app.solveTotal();
        const outcome = await app.restoreBackup(
          new File([text], backupFileName(), { type: "application/json" }),
        );
        if ("problem" in outcome) throw new Error(outcome.problem);
        setResult(Math.max(0, (await app.solveTotal()) - before));
      },
      () => setResult("failed"),
    );
  }, [app, eligible, kind, opener, sites.previous]);

  const t = words.siteMove;
  const failed =
    !eligible ||
    !opener ||
    kind === "failed" ||
    kind === "memory" ||
    result === "failed";
  return (
    <main
      data-look="page"
      data-part="settings"
      data-screen="site-move"
      data-no-timer
    >
      <Back href="#/" data-action="settings-close">
        {words.timer}
      </Back>
      <h1>{t.title}</h1>
      <p role="status" data-part="db-state">
        {typeof result === "number"
          ? t.received(result)
          : failed
            ? t.restoreFile
            : kind === "busy"
              ? words.dbBusy
              : t.sending}
      </p>
      {failed && (
        <p data-part="site-move-actions">
          <a href="#/settings/data" data-look="plate" data-weight="primary">
            {words.dbRestoreFile}
          </a>
        </p>
      )}
    </main>
  );
}
