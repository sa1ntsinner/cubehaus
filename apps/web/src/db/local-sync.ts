import {
  type Db,
  installSyncJournal,
  seedSyncJournal,
} from "@cubehaus/storage";
import type { Page } from "@cubehaus/sync";
import {
  applyChoice,
  beginStage,
  commitStage,
  devicePlan,
  dropStage,
  foldTwins,
  originsWanted,
  recordOrigins,
  type SourceDecision,
  SourceQuestion,
  stagePage,
} from "@cubehaus/sync/choice";
import {
  applyPage,
  localInfo,
  outbox,
  pruneStarter,
  refuse,
  replayParked,
  startClean,
} from "@cubehaus/sync/local";

/**
 * The device's side of sync over one database: the web's worker and the desktop file use
 * the same steps. `transaction` runs its work alone in one write transaction.
 */
export function localSync(
  db: Db,
  transaction: <T>(work: () => Promise<T>) => Promise<T>,
) {
  return {
    async init() {
      await installSyncJournal(db);
      await transaction(() => replayParked(db));
      return localInfo(db);
    },
    info: () => localInfo(db),
    attach(account: string, choice: "ask" | "merge" | "clean") {
      return transaction(async () => {
        const info = await localInfo(db);
        if (info.account === account) return { info, count: 0 };
        // History signed in under another account is that account's: the person decides.
        if (info.account !== null && choice === "ask")
          return { info, count: 0, ask: true as const };
        if (choice === "clean") {
          await startClean(db, account);
          return {
            info: await localInfo(db),
            count: 0,
            cleaned: true as const,
          };
        }
        // The account's pages wait in the stage until the person has chosen (sync/choice).
        return { info, count: 0, stage: await beginStage(db, account) };
      });
    },
    stage: (account: string, page: Page) =>
      transaction(() => stagePage(db, account, page)),
    async commit(account: string, decision: SourceDecision | null) {
      try {
        return await transaction(() =>
          commitStage(db, account, decision, seedSyncJournal()),
        );
      } catch (error) {
        // Both sides hold solves: nothing was applied (rolled back); the person chooses.
        if (error instanceof SourceQuestion) return { plan: error.plan };
        throw error;
      }
    },
    cancel: () => transaction(() => dropStage(db)),
    fold: () => transaction(() => foldTwins(db)),
    plan: () => devicePlan(db),
    choose: (decision: SourceDecision) =>
      transaction(() => applyChoice(db, decision)),
    originsWanted: () => originsWanted(db),
    origins: (page: Page) => transaction(() => recordOrigins(db, page)),
    pending: () => transaction(() => outbox(db)),
    refuse: (stamps: string[]) => transaction(() => refuse(db, stamps)),
    apply: (account: string, page: Page) =>
      transaction(() => applyPage(db, account, page)),
    prune: () => transaction(() => pruneStarter(db)),
    finish: () =>
      db.batch([{ sql: "UPDATE sync_meta SET attached = 1 WHERE id = 1" }]),
  };
}
