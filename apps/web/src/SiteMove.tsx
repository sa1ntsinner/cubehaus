import { type BackupV1, starterKey } from "@cubehaus/storage";
import { useEffect, useRef, useState } from "react";
import type { AppState, AppView } from "./app-state";
import { backupFileName, download } from "./backup-file";
import { inDesktopApp } from "./db/native";
import { readPlatform } from "./db/safety";
import { inPhoneApp } from "./phone-app";
import {
  isMovingSite,
  moveDecision,
  moveDestination,
  moveSites,
  sendMove,
} from "./site-move";
import type { Text } from "./text";

type MoveLine =
  | "offer"
  | "sending"
  | "fallback"
  | "saved"
  | "saveFailed"
  | "done";

export function useSiteMove(app: AppState, view: AppView, words: Text) {
  const [sites] = useState(() => moveSites(location));
  const [shell] = useState(() => inPhoneApp() || inDesktopApp());
  const moving = isMovingSite(
    location.origin,
    sites.current,
    shell,
    sites.test,
  );
  const [line, setLine] = useState<MoveLine>();
  const [handled, setHandled] = useState(false);
  const transfer = useRef<AbortController>(null);
  const destination = useRef<Window>(null);
  const db = view.dbState;
  const hasHistory =
    view.rows.length > 0 || view.sessions.length > 1 || view.unsaved > 0;

  useEffect(() => {
    if (
      !moving ||
      handled ||
      (db?.kind !== "persistent" && db?.kind !== "memory")
    )
      return;
    let active = true;
    async function check() {
      if (hasHistory || app.pendingSolves().length) {
        setLine("offer");
        setHandled(true);
        return;
      }
      if (db?.kind !== "persistent") return;
      // A session list alone cannot tell whether the trash holds history. Read the
      // same snapshot that would move, only when the visible history looks empty.
      const { tables } = JSON.parse(await app.exportBackup()) as BackupV1;
      if (!active || app.view.dbState !== db) return;
      const starter = tables.setting?.find(
        ({ key }) => key === starterKey,
      )?.value;
      const decision = moveDecision(
        location.origin,
        sites.current,
        shell,
        {
          solves: tables.solve?.length ?? 0,
          otherSessions:
            tables.session?.some(({ id }) => id !== starter) ?? false,
          pending: app.pendingSolves().length > 0,
          persistent: true,
        },
        sites.test,
      );
      if (decision === "redirect")
        location.replace(moveDestination(location, sites));
      else if (decision === "move") {
        setLine("offer");
        setHandled(true);
      }
    }
    void check().catch(() => {});
    return () => {
      active = false;
    };
  }, [app, db, handled, hasHistory, moving, shell, sites]);

  useEffect(() => () => transfer.current?.abort(), []);

  const t = words.siteMove;
  if (!line) return { moving, line: null };

  const href = sites.current;
  const restoreAt = new URL(href);
  restoreAt.hash = "/settings/data";

  async function backup() {
    const text = await app.exportBackup();
    if (app.pendingSolves().length)
      throw new Error("Pending solves were not saved");
    return text;
  }

  async function save() {
    try {
      await download(backupFileName(), await backup());
      setLine("saved");
    } catch {
      setLine("saveFailed");
    }
  }

  async function start() {
    const canSend =
      line === "offer" &&
      db?.kind === "persistent" &&
      location.origin === sites.previous &&
      !readPlatform().standalone;
    setLine("sending");
    if (canSend) {
      let peer: Window | null = null;
      try {
        peer = window.open(moveDestination(location, sites, true), "_blank");
      } catch {
        // The site can still move using a downloaded backup.
      }
      if (peer) {
        const controller = new AbortController();
        transfer.current = controller;
        const done = await sendMove(
          peer,
          sites.current,
          backup,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (done) destination.current = peer;
        else peer.close();
        setLine(done ? "done" : "fallback");
        return;
      }
    }
    await save();
  }

  return {
    moving,
    line: (
      <p data-part="update" data-kind="site-move" data-no-timer role="status">
        {line === "offer" && t.moved}
        {line === "sending" && t.sending}
        {line === "saveFailed" && t.saveFailed}
        {line === "fallback" && t.restoreFile}{" "}
        {line === "saved" ? (
          <>
            {t.saved}{" "}
            <a
              href={restoreAt.href}
              target="_blank"
              rel="noreferrer"
              data-look="plate"
              data-size="compact"
            >
              {t.openRestore}
            </a>
          </>
        ) : line === "done" ? (
          <>
            {t.done}{" "}
            <button
              type="button"
              data-look="plate"
              data-size="compact"
              onClick={() => {
                const peer = destination.current;
                if (peer && !peer.closed) {
                  peer.location.replace(href);
                  peer.focus();
                } else {
                  location.assign(href);
                }
                setLine(undefined);
              }}
            >
              {t.open}
            </button>
          </>
        ) : (
          line !== "sending" && (
            <button
              type="button"
              data-look="plate"
              data-size="compact"
              onClick={() => void start()}
            >
              {line === "offer" ? t.action : t.save}
            </button>
          )
        )}
      </p>
    ),
  };
}
