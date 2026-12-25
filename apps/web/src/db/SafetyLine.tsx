import { useEffect, useState } from "react";
import type { AppState, AppView } from "../app-state";
import { backupFileName, handOff } from "../backup-file";
import { inPhoneApp } from "../phone-app";
import type { Text } from "../text";
import { inDesktopApp } from "./native";
import {
  askPersistence,
  type SafetyLine as Due,
  readPlatform,
  safetyLines,
  safetyMarks,
  wasWiped,
} from "./safety";

type Line = Due | "wiped";
/** Solves timed under a line before it leaves: by then it has been read. */
const READ_SOLVES = 3;

/**
 * The web's one quiet line about keeping the history (db/safety.ts): in the status line's
 * message place, only while the timer waits and no other database line stands there.
 */
export function SafetyLine({
  app,
  view,
  words,
  idle,
  standing,
  onLine,
}: {
  app: AppState;
  view: AppView;
  words: Text;
  idle: boolean;
  /**
   * On a phone, the kind of line that has its place on the screen, or null: every line due
   * is there to be measured, and one out of sight does not count as said. Undefined
   * elsewhere: the first one is shown.
   */
  standing: string | null | undefined;
  /** Whether a line has been said this visit (the account's offer waits). */
  onLine?: (said: boolean) => void;
}) {
  const web = !inPhoneApp() && !inDesktopApp();
  const open = web && view.dbState?.kind === "persistent";
  const [lines, setLines] = useState<readonly Line[]>([]);
  const [stood, setStood] = useState(false);
  // When the line was first seen, and the solves timed since: after a few it is over.
  const [since, setSince] = useState<number | null>(null);
  const [read, setRead] = useState<readonly string[]>([]);
  const over = read.length >= READ_SOLVES;
  const none = lines.length === 0;
  const [total, setTotal] = useState<number | null>(null);
  const last = view.rows[0]?.solve;
  const newest = last?.id;
  const sessions = view.sessions.length;

  // The live solves, counted when the history opens and after it changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are the signals.
  useEffect(() => {
    if (!open) return;
    let live = true;
    const timer = setTimeout(() => {
      void app
        .solveTotal()
        .then((n) => {
          if (live) setTotal(n);
        })
        .catch(() => {});
    }, 1000);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [app, open, newest, sessions]);

  // The first count says whether the solves went; later ones only keep the mark.
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (total === null) return;
    if (!checked) {
      setChecked(true);
      if (wasWiped(safetyMarks.count(), total)) {
        // Empty where solves were counted: wiped only if the trash is empty too.
        safetyMarks.setCount(0);
        void app
          .trash()
          .then((entries) => {
            if (wasWiped(1, 0, entries.length)) setLines(["wiped"]);
          })
          .catch(() => {});
        return;
      }
    }
    safetyMarks.setCount(total);
  }, [app, total, checked]);

  // Persistence is asked for once there is something to keep; then at most one line.
  useEffect(() => {
    if (total === null || total === 0 || !none || over) return;
    let live = true;
    void askPersistence().then((persisted) => {
      if (!live) return;
      const next = safetyLines({
        persisted,
        ...readPlatform(),
        solves: total,
        now: Date.now(),
        savedAt: safetyMarks.savedAt(),
        offeredAt: safetyMarks.offeredAt(),
        homeSaid: safetyMarks.homeSaid(),
      });
      if (next.length > 0) setLines(next);
    });
    return () => {
      live = false;
    };
  }, [total, none, over]);

  const timed =
    since !== null && last && last.startedAt >= since ? last.id : null;
  useEffect(() => {
    if (timed) setRead((ids) => (ids.includes(timed) ? ids : [...ids, timed]));
  }, [timed]);
  useEffect(() => {
    if (over) setLines((now) => (now[0] === "wiped" ? now : []));
  }, [over]);

  // A wipe is said until the first new solve; the others until a few more are timed.
  useEffect(() => {
    if (lines[0] === "wiped" && total !== null && total > 0) setLines([]);
  }, [lines, total]);

  const inRow = standing === undefined;
  const shown =
    open && idle
      ? (lines.find((line) => inRow || line === standing) ?? null)
      : null;
  useEffect(() => {
    if (!shown) return;
    // One line a visit: what waited behind it waits for another.
    setLines((now) => (now.length > 1 ? [shown] : now));
    setStood(true);
    setSince((at) => at ?? Date.now());
    if (shown === "home") safetyMarks.noteHome();
    if (shown === "copy") safetyMarks.noteOffered();
  }, [shown]);

  const said = open && (over || (!none && (inRow || stood)));
  useEffect(() => onLine?.(said), [onLine, said]);

  // The account's offer, once it stands, keeps the place.
  if (!open || !idle || standing === "account") return null;
  const t = words.safety;
  const drawn = (line: Line, plate = line !== "wiped") => (
    <p key={`${line}${plate}`} data-part="db-state" data-kind={line}>
      {line === "wiped" ? t.wiped : line === "home" ? t.home : t.copy}
      {plate && (
        <>
          {" "}
          <SaveCopy app={app} words={words} onSaved={() => setLines([])} />
        </>
      )}
    </p>
  );
  if (inRow) return lines[0] ? drawn(lines[0]) : null;
  // What the Home Screen hint asks for is in its words: on short ground they stand without
  // the plate (a small iPhone inside Safari's bars, 2026-12-24).
  return lines.map((line) =>
    line === "home" ? [drawn(line), drawn(line, false)] : drawn(line),
  );
}

/** A temporary database still needs its warning after a successful download. */
export function SaveCopy({
  app,
  words,
  onSaved,
}: {
  app: AppState;
  words: Text;
  onSaved?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function save() {
    setBusy(true);
    setFailed(false);
    try {
      const result = await handOff(backupFileName(), await app.exportBackup());
      if (result !== "left") onSaved?.();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        data-no-timer
        data-action="save-copy"
        data-look="plate"
        data-size="compact"
        aria-disabled={busy || undefined}
        onClick={() => {
          if (!busy) void save();
        }}
      >
        {words.safety.save}
      </button>
      {failed && <span role="alert"> {words.siteMove.saveFailed}</span>}
    </>
  );
}
