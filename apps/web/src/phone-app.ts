/**
 * The iPhone app (apps/mobile, Capacitor): the same page in a WKWebView, with a small
 * native plugin (`Cubehaus`, apps/mobile/ios/App/App/CubehausPlugin.swift) for what the
 * webview lacks: haptics (no `navigator.vibrate` on iOS), keeping the screen on, the
 * status bar following the theme, and handing a file to the share sheet (a WKWebView
 * drops `<a download>`). History stays where the web keeps it: SQLite in the webview's
 * OPFS, which iOS leaves out of the phone's backups; so a copy of
 * it is kept as a file in the app's Documents folder, which is backed up.
 */
import type { BrowserResult } from "./account/transport";
import type { WakeLockHost } from "./wake-lock";

/** UIKit's own feedbacks (apps/mobile/ios/App/App/CubehausPlugin.swift). */
export type NativeHaptic =
  | "selection"
  | "light"
  | "medium"
  | "rigid"
  | "soft"
  | "success"
  | "warning";

type Bridge = { isNativePlatform?(): boolean };

/** True inside the phone app: Capacitor's bridge is in the page before any script runs. */
export function inPhoneApp(): boolean {
  const bridge = (globalThis as { Capacitor?: Bridge }).Capacitor;
  return bridge?.isNativePlatform?.() === true;
}

interface CubehausPlugin {
  /** A pattern of taps (on, off, on… in ms), or one of the platform's own feedbacks. */
  haptic(
    options:
      | { pattern: number[] }
      /** `prepare`: wake the engine for this feedback and play nothing. */
      | { style: NativeHaptic; prepare?: boolean },
  ): Promise<void>;
  feedbackPolicy(
    options: { enabled: boolean } | { cancelPattern: true },
  ): Promise<void>;
  keepAwake(options: { on: boolean }): Promise<void>;
  /** An attempt is under way: the edges' own gestures wait for a second swipe. */
  timing(options: { on: boolean }): Promise<void>;
  appearance(options: { ground: string }): Promise<void>;
  reducedTransparency(options: Record<string, never>): Promise<{ on: boolean }>;
  /** `completed`: the sheet sent the file somewhere; false when it was closed. */
  share(options: {
    name: string;
    text: string;
    base64?: boolean;
  }): Promise<{ completed?: boolean }>;
  /** Text to the share sheet (Messages, WhatsApp, Mail…); absent before 1.0.2. */
  shareText(options: { text: string }): Promise<{ completed?: boolean }>;
  keepProtectedCopy(options: { text: string }): Promise<void>;
  copySettled(options: Record<string, never>): Promise<void>;
  copyInfo(options: {
    metadataOnly?: boolean;
    recoveryFile?: string;
  }): Promise<{
    solves: number;
    exportedAt?: number;
    recovery?: string[];
    text?: string;
  }>;
  widgetSnapshot(options: { json: string }): Promise<void>;
  openedRoute(options: Record<string, never>): Promise<{ route: string }>;
  /** Account requests to https://cubehaus.app/api with the Keychain's token (transport.ts). */
  apiRequest(options: {
    method: string;
    path: string;
    body?: string;
    type?: string;
    encoding?: string;
  }): Promise<{ status: number; body: string; type?: string }>;
  signInBrowser(options: {
    provider: string;
    link: boolean;
    device?: string | undefined;
    name: string;
  }): Promise<{ result: BrowserResult }>;
  signInApple(options: {
    link: boolean;
    device?: string | undefined;
    name: string;
  }): Promise<{ result: BrowserResult }>;
  signOut(options: Record<string, never>): Promise<void>;
}

// The plugin is a proxy that answers every property, `then` too: a promise resolved with
// it would call it as a thenable. So it only ever travels in a box.
let plugin: Promise<{ cubehaus: CubehausPlugin }> | undefined;
async function callNative<K extends keyof CubehausPlugin>(
  method: K,
  options: Parameters<CubehausPlugin[K]>[0],
): Promise<Awaited<ReturnType<CubehausPlugin[K]>>> {
  plugin ??= import("@capacitor/core").then(({ registerPlugin }) => ({
    cubehaus: registerPlugin<CubehausPlugin>("Cubehaus"),
  }));
  const { cubehaus } = await plugin;
  return (cubehaus[method] as (options: unknown) => Promise<never>)(options);
}

/** A call into the app's plugin, for the account's transport. */
export const callPhone = callNative;

let vibrationEnabled = true;
export function setVibrationEnabled(enabled: boolean) {
  vibrationEnabled = enabled;
  if (!enabled) cancelVibration();
  if (inPhoneApp())
    void callNative("feedbackPolicy", { enabled }).catch(() => {});
}
let patternActive = false;
export function cancelVibration() {
  if (!patternActive) return;
  patternActive = false;
  if (inPhoneApp())
    void callNative("feedbackPolicy", { cancelPattern: true }).catch(() => {});
  else globalThis.navigator?.vibrate?.(0);
}

/** A vibration pattern (on, off, on… in ms): the phone app plays it as taps. */
export function vibrate(pattern: number[]): void {
  if (!vibrationEnabled) return;
  patternActive = true;
  if (inPhoneApp()) {
    void callNative("haptic", { pattern }).catch(() => {});
    return;
  }
  globalThis.navigator?.vibrate?.(pattern);
}

let nativeWake: { clients: number; started: Promise<void> } | undefined;
const nativeWakeLock: NonNullable<WakeLockHost["wakeLock"]> = {
  async request() {
    // The timer and the pad can hand off while a bridge call is still pending.
    // The native idle timer stays disabled until the last owner releases it.
    nativeWake ??= {
      clients: 0,
      started: callNative("keepAwake", { on: true }),
    };
    const lock = nativeWake;
    lock.clients++;
    try {
      await lock.started;
    } catch (error) {
      if (nativeWake === lock) nativeWake = undefined;
      throw error;
    }
    let released = false;
    return {
      async release() {
        if (released) return;
        released = true;
        if (--lock.clients === 0) {
          nativeWake = undefined;
          await callNative("keepAwake", { on: false });
        }
      },
    };
  },
};

/** The finger that stopped the clock may still slide after it: this long it is held. */
const EDGES_MS = 1000;
let edgeHolds = 0;
/**
 * While something is timed, a palm that slides up from the foot of an iPhone does not leave
 * the app at once: iOS shows its line and waits for a second swipe. Returns what ends it.
 */
export function holdEdges(): () => void {
  if (!inPhoneApp()) return () => {};
  const tell = (on: boolean) =>
    // An app from before has no such call, and goes on without it.
    void callNative("timing", { on }).catch(() => {});
  if (++edgeHolds === 1) tell(true);
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    setTimeout(() => {
      if (--edgeHolds === 0) tell(false);
    }, EDGES_MS);
  };
}

/** The app's own page in the iPhone's Settings, where a refused permission is given back. */
export async function openPhoneSettings(): Promise<void> {
  const { BleClient } = await import("@capacitor-community/bluetooth-le");
  await BleClient.openAppSettings().catch(() => {});
}

/** Where a screen wake lock comes from: the native idle timer in the app. */
export function wakeLockHost(): WakeLockHost {
  if (!inPhoneApp()) return globalThis.navigator as WakeLockHost;
  return { wakeLock: nativeWakeLock };
}

/** Whether the screen can be kept on here (the setting is shown only then). */
export function canKeepAwake(): boolean {
  return inPhoneApp() || "wakeLock" in globalThis.navigator;
}

/**
 * Keeps the status bar and the ground behind the page in step with `theme-color`,
 * which the theme sets (index.html's first-paint script, then theme.ts).
 */
export function followThemeColor(doc: Document): void {
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) return;
  let last = "";
  const send = () => {
    const ground = meta.content;
    if (ground === last || !/^#[0-9a-f]{6}$/i.test(ground)) return;
    last = ground;
    void callNative("appearance", { ground }).catch(() => {});
  };
  new MutationObserver(send).observe(meta, {
    attributes: true,
    attributeFilter: ["content"],
  });
  send();
}

/**
 * Marks the page while Reduce Transparency is on in iOS. The WKWebView knows the
 * `prefers-reduced-transparency` query and never matches it, so the app says it: asked at
 * the start and each time the app comes back (the setting is changed in Settings), and the
 * app writes the same attribute itself when it changes while the page is in view. A veil
 * that blurs what is behind it then stands solid (`:root[data-reduced-transparency]`).
 */
export function followReducedTransparency(doc: Document): void {
  const ask = () =>
    void callNative("reducedTransparency", {})
      .then(({ on }) =>
        doc.documentElement.toggleAttribute("data-reduced-transparency", on),
      )
      .catch(() => {});
  doc.addEventListener("visibilitychange", () => {
    if (doc.visibilityState === "visible") ask();
  });
  ask();
}

/**
 * Hands a file to the share sheet (Save to Files, AirDrop, a cloud drive), resolved once
 * the sheet closes: true when it sent the file somewhere, false when it was closed with
 * no choice made. An app from before the sheet said so counts every close as sent.
 */
export async function shareFile(
  name: string,
  contents: string | Blob,
): Promise<boolean> {
  if (typeof contents === "string") {
    const { completed } = await callNative("share", { name, text: contents });
    return completed !== false;
  }
  const encoded = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(contents);
  });
  const { completed } = await callNative("share", {
    name,
    text: encoded,
    base64: true,
  });
  return completed !== false;
}

/** Hands text to the app's share sheet: true when it went somewhere. */
export async function shareTextNative(text: string): Promise<boolean> {
  const { completed } = await callNative("shareText", { text });
  return completed !== false;
}

/** Writes the phone app's copy of the history (Documents/cubehaus-backup.json). */
export async function writeBackupCopy(text: string): Promise<void> {
  await callNative("keepProtectedCopy", { text });
  copyFailed = false;
  globalThis.dispatchEvent?.(new Event("cubehaus-copy-written"));
}

/** Tells the app the copy is settled on leaving: iOS may suspend it now. */
export async function copySettled(): Promise<void> {
  await callNative("copySettled", {});
}

/** How many solves the phone's copy holds (0: none, or no copy). */
export async function copySolves(): Promise<number> {
  return (await callNative("copyInfo", {})).solves;
}

/** Hands the widgets' snapshot (widget-snapshot.ts) to the app, which writes it for them. */
export async function writeWidgetSnapshot(json: string): Promise<void> {
  await callNative("widgetSnapshot", { json });
}

/** A route a widget may open: the trainer's drill for a set, nothing else. */
const F2L_ROUTE =
  /^#\/train\/f2l\/learn\/(?:v1\/f2l(?:-back)?(?:-left)?-[0-9]{4}\/[0-3]|scdb\/(?:[1-9]|[1-3][0-9]|4[01])\/(?:FR|FL|BR|BL))$/;
const WIDGET_ROUTE = /^#\/train\/[a-z0-9-]+\/drill$/;

/**
 * Follows a pad, widget or capture link into the app: the route it
 * was opened with, and each later one while it runs (the app sets `location.hash` then).
 */
export async function followAppRoute(go: (hash: string) => void) {
  const { route } = await callNative("openedRoute", {});
  if (validAppRoute(route)) go(route);
}

function validAppRoute(route: string) {
  return (
    route === "#/capture" ||
    /^#\/rooms\/[a-f0-9]{32}$/.test(route) ||
    F2L_ROUTE.test(route) ||
    WIDGET_ROUTE.test(route) ||
    /^#\/pad\/[A-HJ-NP-Z2-9]{6}$/.test(route)
  );
}

/** New native shells offer the route to the foreground timer before navigating. */
export function guardAppRoutes(
  target: EventTarget,
  active: () => boolean,
  go: (hash: string) => void,
) {
  let pending: string | undefined;
  const flush = () => {
    if (!pending || active()) return;
    const next = pending;
    pending = undefined;
    go(next);
  };
  const receive = (event: Event) => {
    event.preventDefault();
    const route = (event as CustomEvent<unknown>).detail;
    if (typeof route !== "string" || !validAppRoute(route)) return;
    pending = route;
    flush();
  };
  target.addEventListener("cubehaus-open-route", receive);
  return {
    flush,
    stop: () => target.removeEventListener("cubehaus-open-route", receive),
  };
}

/** A slow network must not outlive the background task for the local copy. */
export async function settlePhoneCopy(
  flush: () => Promise<unknown>,
  current: () => boolean,
  done: () => Promise<void> = copySettled,
) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      flush(),
      new Promise<void>((resolve) => {
        timeout = setTimeout(resolve, 2000);
      }),
    ]);
  } catch {
    // Sync has its own durable retry queue.
  } finally {
    clearTimeout(timeout);
    if (current()) await done();
  }
}

type CopyHost = {
  visibilityState: DocumentVisibilityState;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
};

/**
 * Keeps the copy of the history current: `delayMs` after the history opens, and each time
 * the app goes to the background, written only when the history changed since the last
 * copy (the export time aside) and only when it holds solves. A failed copy is tried
 * again at the next chance. On leaving, `settled` follows the copy (written or not), so
 * the app can let iOS suspend it. Returns a function that stops.
 */
export function keepBackupCopy(
  exportBackup: () => Promise<string>,
  write: (text: string) => Promise<void>,
  doc: CopyHost,
  delayMs = 10_000,
  settled: (current: () => boolean) => Promise<void> = async () => {},
): () => void {
  let last: string | undefined;
  // Copies run one after another; one asked for while another runs waits for it, so a
  // copy on leaving always exports what is there at that moment.
  let queue: Promise<void> = Promise.resolve();
  const copyNow = async () => {
    try {
      const text = await exportBackup();
      const content = text.replace(/"exportedAt":\s*\d+/, "");
      // A history with no solves never replaces the copy: after the phone is restored
      // from a backup the webview starts empty, and the copy is what brings it back.
      if (content === last || /"solve":\s*\[\]/.test(content)) return;
      await write(text);
      last = content;
    } catch {
      copyFailed = true;
      globalThis.dispatchEvent?.(new Event("cubehaus-copy-written"));
    }
  };
  const copy = () => {
    queue = queue.then(copyNow);
    return queue;
  };
  let cycle = 0;
  const onVisibility = () => {
    const id = ++cycle;
    if (doc.visibilityState === "hidden")
      void copy().then(() => settled(() => id === cycle).catch(() => {}));
  };
  doc.addEventListener("visibilitychange", onVisibility);
  const retry = () => void copy();
  globalThis.addEventListener?.("cubehaus-copy-retry", retry);
  const first = setTimeout(retry, delayMs);
  return () => {
    globalThis.removeEventListener?.("cubehaus-copy-retry", retry);
    clearTimeout(first);
    doc.removeEventListener("visibilitychange", onVisibility);
  };
}

const OFFERED = "cubehaus.copy-offered";

/** Whether the copy was offered on this install: it is said once. */
export function copyOffered(): boolean {
  try {
    return globalThis.localStorage?.getItem(OFFERED) === "1";
  } catch {
    return false;
  }
}

export function markCopyOffered(): void {
  try {
    globalThis.localStorage?.setItem(OFFERED, "1");
  } catch {
    /* Said again next time: harmless. */
  }
}

export async function recoveryFile(name: string) {
  if (!/^cubehaus-recovery-[1-3]\.json$/.test(name))
    throw new Error("Unknown recovery file");
  const { text } = await callNative("copyInfo", { recoveryFile: name });
  if (!text) throw new Error("Missing recovery file");
  return new File([text], name, { type: "application/json" });
}

let copyFailed = false;
export async function phoneCopyStatus() {
  try {
    const { exportedAt, recovery = [] } = await callNative("copyInfo", {
      metadataOnly: true,
    });
    const at =
      exportedAt && Number.isFinite(exportedAt) && exportedAt > 0
        ? exportedAt
        : null;
    return { at, recovery, failed: copyFailed };
  } catch {
    return { at: null, recovery: [], failed: copyFailed };
  }
}
export async function phoneCopyDate() {
  return (await phoneCopyStatus()).at;
}
