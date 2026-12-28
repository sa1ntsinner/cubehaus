import { accountRows, type Change, type Page, scheduler } from "@cubehaus/sync";
import type { SourceDecision, SourcePlan } from "@cubehaus/sync/choice";
import { deriveClientKey, passwordProblem } from "@cubehaus/sync/credential";
import { backupFileName, handOff } from "../backup-file";
import type { SyncDb } from "../db/client";
import { count } from "../usage/count";
import { type DeviceKind, givenByApp, kindOf, platformOf } from "./device-name";
import { accountBackup } from "./download";
import { markedAccount, markSignedIn, watchSignedIn } from "./signed-in";
import {
  apiFetch,
  type BrowserResult,
  deviceLabel,
  nativeAccount,
} from "./transport";

export type Device = {
  id: string;
  name: string;
  current: boolean;
  /** The person typed this name; the app never corrects it (older servers: absent). */
  named?: boolean;
  /** The device's sync id, which every change it made carries (older servers: absent). */
  device?: string;
};
export type Provider = "apple" | "google" | "github" | "wca";
export type Method =
  | { provider: "email" }
  | { provider: "passkey"; id: string; created: number }
  | {
      provider: Provider;
      email: string | null;
      name: string | null;
      wcaId: string | null;
    };
export type Account = {
  id: string;
  /** Null when the account signs in only through a provider that gave no email. */
  email: string | null;
  methods?: Method[];
  device: string;
  devices: Device[];
};
type Status = "waiting" | "synced" | "offline" | "error";
type Snapshot = {
  account: Account | null;
  status: Status;
  changed: number;
  merged: number;
  available: boolean;
  /** Local history belongs to another account: add it to this one or start clean. */
  question: boolean;
  /** This device and the account both hold solves: which to keep (account/SourceSheet). */
  sources: SourcePlan | null;
};

export class AccountError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export async function accountRequest<T>(
  path: string,
  input?: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const response = await apiFetch(
    `/api/auth/${path}`,
    input
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        }
      : signal
        ? { signal }
        : {},
  );
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new AccountError(
      typeof body.error === "string" ? body.error : "server_error",
    );
  }
  return response.json();
}

/**
 * The key sent in place of the password, after the rules the server can no longer check.
 * WebCrypto runs PBKDF2 off the main thread, so typing stays smooth while it works.
 */
export async function passwordKey(
  password: string,
  email: string,
  purpose: "new" | "current",
) {
  const problem = passwordProblem(password, purpose);
  if (problem) throw new AccountError(problem);
  return deriveClientKey(password, email);
}

/** A mailed link sets a new password: its key is derived from the address it went to. */
export async function linkRequest(
  purpose: "verify" | "reset",
  token: string,
  password: string,
) {
  const problem = passwordProblem(password, "new");
  if (problem) throw new AccountError(problem);
  const { email } = await accountRequest<{ email: string }>("link", {
    purpose,
    token,
  });
  await accountRequest(purpose, {
    token,
    key: await passwordKey(password, email, "new"),
  });
}

async function syncRequest(
  path: string,
  signal: AbortSignal,
  account: string,
  value?: unknown,
) {
  const response = await apiFetch(
    `/api/sync/${path}`,
    value
      ? {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Encoding": "gzip",
          },
          body: await new Response(
            new Blob([JSON.stringify(value)])
              .stream()
              .pipeThrough(new CompressionStream("gzip")),
          ).blob(),
          signal,
        }
      : { signal, headers: { "X-Cubehaus-Account": account } },
  );
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new AccountError(
      typeof body.error === "string" ? body.error : "server_error",
    );
  }
  return response;
}

async function pullPage(
  cursor: number,
  signal: AbortSignal,
  account: string,
): Promise<Page> {
  signal.throwIfAborted();
  const response = await syncRequest(`pull?cursor=${cursor}`, signal, account);
  if (!response.body) throw new AccountError("server_error");
  const page: Page & { account?: string } = await new Response(
    response.body.pipeThrough(new DecompressionStream("gzip")),
  ).json();
  signal.throwIfAborted();
  if (page.account !== undefined && page.account !== account)
    throw new AccountError("signed_out");
  return page;
}

export function createAccountClient(
  onRemoteChange: () => Promise<void>,
  flushActivity?: () => Promise<void>,
  /** What waits outside the database: solves kept, the rest dropped (db/waiting.ts). */
  waiting?: { write(): Promise<void>; clear(): () => void },
) {
  let snapshot: Snapshot = {
    account: null,
    status: "waiting",
    changed: 0,
    merged: 0,
    available: false,
    question: false,
    sources: null,
  };
  let db: SyncDb | undefined;
  let refresh = false;
  let refreshDevices = false;
  let mergeCount = 0;
  let choice: "ask" | "merge" | "clean" = "ask";
  // After a failure the next try waits longer, up to 15 minutes; any event still wakes it.
  let backoff = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  function stopRetry() {
    if (retryTimer !== undefined) clearTimeout(retryTimer);
    retryTimer = undefined;
  }
  const listeners = new Set<() => void>();

  /** The address a password of this account is derived with. */
  function ownEmail() {
    const email = snapshot.account?.email;
    if (!email) throw new AccountError("invalid_email");
    return email;
  }

  function publish(patch: Partial<Snapshot>) {
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  }

  function remember(account: Account | null) {
    markSignedIn(account && { ...account, devices: [] });
    know(account);
  }

  /** Who is signed in from here on, as the mark says already. */
  function know(account: Account | null) {
    if (account && !snapshot.account) count("account:signin");
    const switched = account && snapshot.account?.id !== account.id;
    if (switched) choice = "ask";
    publish({
      account,
      ...(account && !switched
        ? {}
        : {
            status: "waiting",
            changed: 0,
            merged: 0,
            question: false,
            sources: null,
          }),
    });
    if (!account) {
      void nativeAccount()
        ?.forget()
        .catch(() => {});
      mergeCount = 0;
      refresh = false;
      choice = "ask";
      stopRetry();
      jobs.enable(false);
    }
  }

  async function work(signal: AbortSignal) {
    const database = db;
    const account = snapshot.account;
    if (!database || !account) return;
    try {
      if (!navigator.onLine) {
        publish({ status: "offline" });
        return;
      }
      if (refreshDevices || account.devices.length === 0) {
        const current = await accountRequest<Account>(
          "account",
          undefined,
          signal,
        );
        signal.throwIfAborted();
        refreshDevices = false;
        remember(current);
        // A name the app gave follows the platform (an older client named a Mac `PC`);
        // a name the person typed stays, whatever it says: the server marks it `named`,
        // and turns the correction away should the name have been typed meanwhile.
        const own = current.devices.find((device) => device.current);
        const name = deviceName();
        if (
          own &&
          own.name !== name &&
          !own.named &&
          givenByApp(own.name) &&
          current.id === account.id
        )
          await accountRequest("rename", { id: own.id, name, auto: true })
            .then(() => {
              own.name = name;
              publish({});
            })
            .catch(() => undefined);
        if (current.id !== account.id) {
          jobs.wake();
          return;
        }
      }
      signal.throwIfAborted();
      let attached: Awaited<ReturnType<SyncDb["attach"]>>;
      for (;;) {
        const answer = choice;
        attached = await take(database, account.id, answer, signal);
        // Answered while the database was being asked: that answer counts at once.
        if (!attached.ask || choice === answer) break;
      }
      if (choice === "clean") choice = "ask";
      if (attached.ask) {
        publish({ question: true, status: "waiting" });
        return;
      }
      if (snapshot.question) publish({ question: false });
      // What was here is gone and the history is this account's: shown so at once, not
      // after a pull that may fail, and what this person timed meanwhile goes into it.
      if (attached.cleaned) await onRemoteChange();
      let { info } = attached;
      let cursor = info.cursor;
      if (attached.stage !== undefined) {
        // A first sign-in with history here: the account's pages are held, not applied,
        // so nothing changes until the person has chosen (or nothing needs choosing).
        cursor = attached.stage;
        while (true) {
          const page = await pullPage(cursor, signal, account.id);
          await database.stage(account.id, page);
          cursor = page.cursor;
          if (!page.more) break;
        }
        signal.throwIfAborted();
        const result = await database.commit(account.id, null);
        if (!("count" in result)) {
          publish({ sources: result.plan, status: "waiting" });
          return;
        }
        // Said once: how many solves the account holds now, this device's among them.
        if (result.count) mergeCount = result.total;
        await onRemoteChange();
        info = await database.info();
        cursor = info.cursor;
      }
      const owner = account.id;
      async function pull() {
        if (!database) return;
        while (true) {
          const page = await pullPage(cursor, signal, owner);
          refresh = (await database.apply(owner, page)) || refresh;
          cursor = page.cursor;
          if (!page.more) break;
        }
      }
      await pull();
      signal.throwIfAborted();
      if (!info.attached) {
        await database.prune();
        refresh = true;
      }
      if (await database.fold()) refresh = true;
      // A bounded run: a long history goes up over several runs, never in a hot loop.
      for (let round = 0; ; round++) {
        signal.throwIfAborted();
        const changes = await database.pending();
        signal.throwIfAborted();
        if (changes.length === 0) break;
        if (round === 40) {
          jobs.change();
          break;
        }
        try {
          const response = await syncRequest("push", signal, account.id, {
            account: account.id,
            changes,
            ...(!info.attached && { base: cursor }),
          });
          const { rejected } = (await response.json()) as {
            rejected?: unknown;
          };
          // Changes the server cannot take wait aside so the rest still syncs.
          if (Array.isArray(rejected) && rejected.length)
            await database.refuse(
              rejected.filter((stamp) => typeof stamp === "string"),
            );
        } catch (error) {
          if (!(error instanceof AccountError && error.code === "pull_first"))
            throw error;
        }
        await pull();
      }
      signal.throwIfAborted();
      if (!info.attached) {
        await database.finish();
        count("sync:first");
      }
      if (refresh) {
        await onRemoteChange();
        refresh = false;
      }
      publish({
        status: "synced",
        changed: Date.now(),
        ...(mergeCount ? { merged: mergeCount } : {}),
      });
      mergeCount = 0;
      backoff = 0;
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof AccountError && error.code === "signed_out") {
        remember(null);
        return;
      }
      publish({ status: !navigator.onLine ? "offline" : "error" });
      backoff = Math.min(Math.max(backoff * 2, 30_000), 15 * 60_000);
      stopRetry();
      retryTimer = setTimeout(() => {
        retryTimer = undefined;
        jobs.wake();
      }, backoff);
    } finally {
      removeNoLater();
    }
  }
  /** Removed at the press or not at all: what is solved after it is not what it was for. */
  function removeNoLater() {
    if (choice !== "clean") return;
    choice = "ask";
    if (snapshot.account) publish({ question: true });
  }
  /** The history here becomes this account's, by the answer given. */
  async function take(
    database: SyncDb,
    account: string,
    answer: typeof choice,
    signal: AbortSignal,
  ) {
    if (answer !== "clean" || (await database.info()).account === account)
      return database.attach(account, answer);
    // The history here is about to go. Its solves that still wait say whose they are and
    // wait on; nothing else of it may come after it. Before, not after, as a page closed
    // in between would leave it to the new account.
    await waiting?.write();
    signal.throwIfAborted();
    const putBack = waiting?.clear();
    try {
      return await database.attach(account, answer);
    } catch (error) {
      // It stays, and what waited for it too.
      const now = await database.info().catch(() => undefined);
      if (now && now.account !== account) putBack?.();
      throw error;
    }
  }
  // One run at a time, whether the scheduler or a flush on leaving started it.
  let chain: Promise<void> = Promise.resolve();
  const exclusive = (signal: AbortSignal) => {
    const run = chain.then(() => work(signal));
    chain = run.catch(() => {});
    return run;
  };
  let timing = false;
  const jobs = scheduler(exclusive);

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => snapshot,
    busy(value: boolean) {
      timing = value;
      if (value) removeNoLater();
      jobs.busy(value);
    },
    /**
     * Before the phone app is suspended: one run now, within the time iOS gives. Never
     * while a solve is being timed.
     */
    async flush(ms = 20_000) {
      if (!snapshot.account || !db || timing || snapshot.question) return;
      await exclusive(AbortSignal.timeout(ms)).catch(() => {});
    },
    retry() {
      refreshDevices = true;
      jobs.wake();
    },
    /** The answer to the question: add this browser's history, or start clean. */
    decide(answer: "merge" | "clean") {
      choice = answer;
      publish({ question: false });
      jobs.wake();
    },
    /**
     * The choice of a first sign-in: applied here in one transaction, online or not; what
     * it changed goes up through the outbox like any edit.
     */
    async keepSources(decision: SourceDecision) {
      const account = snapshot.account;
      if (!db || !account || !snapshot.sources) return;
      const result = await db.commit(account.id, decision);
      if (!("count" in result)) return;
      publish({ sources: null });
      await onRemoteChange();
      jobs.wake();
    },
    /** Cancel on the choice: this device signs out again and its history stays as it was. */
    async cancelSources() {
      jobs.enable(false);
      stopRetry();
      await db?.cancel();
      try {
        await accountRequest("logout", {});
      } catch {
        /* Offline or already out: this device forgets the account all the same. */
      }
      remember(null);
    },
    /** Settings › Account › Devices and solves: every source in the account. */
    async sources(signal?: AbortSignal) {
      if (!db) throw new AccountError("db_unavailable");
      // Pages pulled before origins were kept are read once more for them.
      const id = snapshot.account?.id;
      if (!id) throw new AccountError("signed_out");
      const until = await db.originsWanted();
      for (let cursor = 0; until > 0; ) {
        const page = await pullPage(
          cursor,
          signal ?? new AbortController().signal,
          id,
        );
        await db.origins(page);
        if (!page.more || page.cursor >= until) break;
        cursor = page.cursor;
      }
      return db.plan();
    },
    async chooseSources(decision: SourceDecision) {
      if (!db) throw new AccountError("db_unavailable");
      await db.choose(decision);
      await onRemoteChange();
      jobs.change();
    },
    dismissMerged() {
      publish({ merged: 0 });
    },
    connect(database: SyncDb | undefined) {
      db = database;
      if (!db) return;
      publish({ available: true });
      const previous = markedAccount<Account>();
      if (previous) {
        publish({
          account: previous,
          status: navigator.onLine ? "waiting" : "offline",
        });
        jobs.enable(true);
      }
      const unsubscribe = db.subscribe(jobs.change);
      const wake = () => {
        if (document.visibilityState === "visible") {
          refreshDevices = true;
          jobs.wake();
        }
      };
      const offline = () => {
        if (snapshot.account) publish({ status: "offline" });
      };
      // Signed in or out in another tab, while the history is this one's to sync.
      const elsewhere = () => {
        const marked = markedAccount<Account>();
        if (marked && marked.id !== snapshot.account?.id) {
          know(marked);
          jobs.enable(true);
        }
        refreshDevices = true;
        jobs.wake();
      };
      const unwatch = watchSignedIn(elsewhere);
      window.addEventListener("focus", wake);
      window.addEventListener("online", wake);
      window.addEventListener("offline", offline);
      document.addEventListener("visibilitychange", wake);
      return () => {
        jobs.enable(false);
        stopRetry();
        unsubscribe();
        document.removeEventListener("visibilitychange", wake);
        unwatch();
        window.removeEventListener("focus", wake);
        window.removeEventListener("online", wake);
        window.removeEventListener("offline", offline);
        db = undefined;
      };
    },
    async login(email: string, password: string) {
      if (!db) throw new AccountError("db_unavailable");
      const { device } = await db.info();
      const key = await passwordKey(password, email, "current");
      await accountRequest("login", {
        email,
        key,
        device,
        ...(nativeAccount() && { native: true, name: deviceName() }),
      });
      choice = "ask";
      remember(await accountRequest<Account>("account"));
      jobs.enable(true);
    },
    /** Everything the account holds, saved as the app's own backup file. */
    async download(profile?: () => Promise<unknown>) {
      const signal = AbortSignal.timeout(5 * 60_000);
      const account = await accountRequest<Account>(
        "account",
        undefined,
        signal,
      );
      // The activity in progress and anything still waiting to go up are sent first,
      // so the file holds today too; offline, the file holds what the server has.
      await flushActivity?.().catch(() => {});
      await exclusive(signal).catch(() => {});
      const changes: Change[] = [];
      for (let cursor = 0; ; ) {
        const page = await pullPage(cursor, signal, account.id);
        for (const change of page.changes) changes.push(change);
        if (!page.more || page.cursor <= cursor) break;
        cursor = page.cursor;
      }
      // The profile with its photo, the people followed and blocked, reports made: the
      // rest of what the server holds. An older server has none.
      const held = await profile?.().catch(() => undefined);
      const file = accountBackup(accountRows(changes), {
        ...account,
        ...(held !== undefined && { profile: held }),
      });
      // What became of the file where that can be known (Downloads in the desktop app,
      // the phone app's share sheet); a browser takes it and says nothing back.
      return handOff(
        backupFileName(new Date(), "account"),
        JSON.stringify(file),
      );
    },
    /**
     * Leaves for the provider; the Worker sends the browser back to Settings › Account.
     * In the apps the system browser (or Apple's sheet) opens and its result comes back.
     */
    async provider(
      provider: Provider | "passkey",
      link = false,
    ): Promise<BrowserResult | undefined> {
      let device: string | undefined;
      if (!link) {
        if (!db) throw new AccountError("db_unavailable");
        device = (await db.info()).device;
      }
      const native = nativeAccount();
      if (native) {
        const options = { link, device, name: deviceName() };
        return provider === "apple" && native.appleSheet
          ? native.apple(options)
          : native.browser({ ...options, provider });
      }
      if (provider === "passkey") {
        await passkeySignIn(device ?? "");
        return "ok";
      }
      const { url } = await accountRequest<{ url: string }>("oauth", {
        provider,
        ...(link ? { link: true, account: snapshot.account?.id } : { device }),
      });
      location.assign(url);
      return undefined;
    },
    /** Adds a passkey to the signed-in account (on the web). */
    async addPasskey() {
      const account = snapshot.account?.id;
      const options = await accountRequest<CreationJson>("passkey/options", {
        purpose: "register",
        account,
      });
      const credential = await navigator.credentials.create({
        publicKey: creationOptions(options),
      });
      if (!(credential instanceof PublicKeyCredential))
        throw new AccountError("cancelled");
      const response = credential.response as AuthenticatorAttestationResponse;
      await accountRequest("passkey/register", {
        account,
        id: credential.id,
        clientDataJSON: encode(response.clientDataJSON),
        attestationObject: encode(response.attestationObject),
      });
      remember(await accountRequest<Account>("account"));
    },
    async removePasskey(id: string) {
      await accountRequest("passkey/remove", {
        id,
        account: snapshot.account?.id,
      });
      remember(await accountRequest<Account>("account"));
    },
    /** In a browser the app opened: a passkey signs the app in; returns its address. */
    async passkeyForApp() {
      const assertion = await passkeyAssertion();
      const { url } = await accountRequest<{ url: string }>("passkey/login", {
        ...assertion,
        handoff: true,
      });
      return url;
    },
    /** After a provider sent the browser back signed in. */
    async adopt() {
      choice = "ask";
      remember(await accountRequest<Account>("account"));
      jobs.enable(true);
    },
    async methods(path: "unlink" | "password", value: string) {
      await accountRequest(
        path,
        path === "unlink"
          ? { provider: value, account: snapshot.account?.id }
          : {
              account: snapshot.account?.id,
              key: await passwordKey(value, ownEmail(), "new"),
            },
      );
      remember(await accountRequest<Account>("account"));
    },
    async devices(path: "revoke" | "rename", id: string, name?: string) {
      await accountRequest(path, { id, name, account: snapshot.account?.id });
      try {
        remember(await accountRequest<Account>("account"));
      } catch (error) {
        if (error instanceof AccountError && error.code === "signed_out")
          remember(null);
        else throw error;
      }
    },
    async leave(path: "logout" | "delete", password?: string) {
      const account = snapshot.account?.id;
      if (!account) throw new AccountError("signed_out");
      const key =
        password === undefined
          ? undefined
          : await passwordKey(password, ownEmail(), "current");
      jobs.enable(false);
      stopRetry();
      // A first sign-in still choosing leaves nothing behind.
      if (snapshot.sources) await db?.cancel();
      // What waits to go up still goes before signing out; offline it stays for next time.
      if (path === "logout" && !snapshot.question && !snapshot.sources)
        await work(AbortSignal.timeout(10_000));
      try {
        await accountRequest(path, { key, account });
        remember(null);
      } catch (error) {
        if (error instanceof AccountError && error.code === "signed_out")
          remember(null);
        else {
          jobs.enable(true);
          throw error;
        }
      }
    },
  };
}

export type AccountClient = ReturnType<typeof createAccountClient>;

type CreationJson = {
  challenge: string;
  rp: { id: string; name: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: { type: "public-key"; alg: number }[];
  excludeCredentials: { type: "public-key"; id: string }[];
  authenticatorSelection: AuthenticatorSelectionCriteria;
  attestation: AttestationConveyancePreference;
  timeout: number;
};
type RequestJson = {
  challenge: string;
  rpId: string;
  timeout: number;
  userVerification: UserVerificationRequirement;
};

function decode(value: string) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(
    atob(padded + "=".repeat((4 - (padded.length % 4)) % 4)),
    (char) => char.charCodeAt(0),
  );
}

function encode(buffer: ArrayBuffer | null) {
  if (!buffer) return null;
  let binary = "";
  for (const byte of new Uint8Array(buffer))
    binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function creationOptions(
  json: CreationJson,
): PublicKeyCredentialCreationOptions {
  return {
    ...json,
    challenge: decode(json.challenge),
    user: { ...json.user, id: decode(json.user.id) },
    excludeCredentials: json.excludeCredentials.map((item) => ({
      ...item,
      id: decode(item.id),
    })),
  };
}

/** Whether this browser can use a passkey (never inside the apps' own page). */
export function passkeysHere() {
  return (
    !nativeAccount() &&
    typeof globalThis.PublicKeyCredential === "function" &&
    !!globalThis.navigator?.credentials
  );
}

async function passkeyAssertion() {
  const options = await accountRequest<RequestJson>("passkey/options", {
    purpose: "login",
  });
  const credential = await navigator.credentials.get({
    publicKey: {
      challenge: decode(options.challenge),
      rpId: options.rpId,
      timeout: options.timeout,
      userVerification: options.userVerification,
      allowCredentials: [],
    },
  });
  if (!(credential instanceof PublicKeyCredential))
    throw new AccountError("cancelled");
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id,
    clientDataJSON: encode(response.clientDataJSON),
    authenticatorData: encode(response.authenticatorData),
    signature: encode(response.signature),
    userHandle: encode(response.userHandle),
  };
}

async function passkeySignIn(device: string) {
  const assertion = await passkeyAssertion();
  await accountRequest("passkey/login", { ...assertion, device });
}

/** This device's kind and name, from the browser it runs in. */
function agent() {
  return {
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
  };
}
export function deviceKind(): DeviceKind {
  return kindOf(agent());
}
export function devicePlatform() {
  return platformOf(agent());
}
export function deviceName() {
  return deviceLabel();
}
