/**
 * Where account requests go. On the web: this site's /api, with its cookie. In the iPhone
 * and desktop apps the page is not on cubehaus.app, so the app's native code makes the
 * request instead: it adds the bearer token it keeps in the Keychain or the OS keyring,
 * and takes a new token out of the answer before the page sees it. The page never holds
 * a token, and no cookie crosses origins.
 */
import { inDesktopApp } from "../db/native";
import { callPhone, inPhoneApp } from "../phone-app";
import { nameOf } from "./device-name";

/** What a sign-in in the system browser came back with. */
export type BrowserResult =
  | "ok"
  | "linked"
  | "confirm"
  | "taken"
  | "failed"
  | "cancelled"
  | "unavailable";

type Answer = { status: number; body: string; type?: string };
type Ask = {
  method: string;
  path: string;
  body?: string;
  type?: string;
  encoding?: string;
};

export type NativeAccount = {
  kind: "phone" | "desktop";
  /** Sign in with Apple in the system's own sheet (the iPhone app). */
  appleSheet: boolean;
  request(ask: Ask): Promise<Answer>;
  /** A provider (or a passkey) in the system browser; resolves when it comes back. */
  browser(options: {
    provider: string;
    link: boolean;
    device?: string | undefined;
    name: string;
  }): Promise<BrowserResult>;
  apple(options: {
    link: boolean;
    device?: string | undefined;
    name: string;
  }): Promise<BrowserResult>;
  /** Forgets the token (signed out, or the account was deleted). */
  forget(): Promise<void>;
};

function toBase64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function fromBase64(text: string) {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}

async function desktopInvoke<T>(
  command: string,
  args: Record<string, unknown>,
) {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}

let cached: NativeAccount | null | undefined;

/** The app's native account code, or null on the web. */
export function nativeAccount(): NativeAccount | null {
  if (cached !== undefined) return cached;
  if (inPhoneApp())
    cached = {
      kind: "phone",
      appleSheet: true,
      request: (ask) => callPhone("apiRequest", ask),
      browser: async (options) =>
        (await callPhone("signInBrowser", options)).result,
      apple: async (options) =>
        (await callPhone("signInApple", options)).result,
      forget: () => callPhone("signOut", {}),
    };
  else if (inDesktopApp())
    cached = {
      kind: "desktop",
      appleSheet: false,
      request: (ask) => desktopInvoke<Answer>("auth_request", { ask }),
      browser: (options) =>
        desktopInvoke<BrowserResult>("auth_browser", {
          provider: options.provider,
          link: options.link,
          device: options.device ?? null,
          name: options.name,
        }),
      apple: () => Promise.resolve("unavailable"),
      forget: () => desktopInvoke<void>("auth_forget", {}),
    };
  else cached = null;
  return cached;
}

/** The name a new session gets in the device list. */
export function deviceLabel(): string {
  const navigator = globalThis.navigator;
  return nameOf(
    {
      userAgent: navigator?.userAgent ?? "",
      maxTouchPoints: navigator?.maxTouchPoints ?? 0,
    },
    nativeAccount() !== null,
  );
}

type TestApi = (path: string, init?: RequestInit) => Promise<Response>;
let testApi: TestApi | undefined;
/** Test hooks only: answers /api in the page (testing/account-fixture.ts). */
export function setTestApi(answer: TestApi) {
  if (import.meta.env.VITE_TEST_HOOKS === "1") testApi = answer;
}

/** fetch for /api, through the app's native code when there is one. */
export async function apiFetch(path: string, init: RequestInit = {}) {
  if (import.meta.env.VITE_TEST_HOOKS === "1" && testApi)
    return testApi(path, init);
  const native = nativeAccount();
  if (!native) return fetch(path, init);
  const headers = new Headers(init.headers);
  const body =
    init.body === undefined || init.body === null
      ? undefined
      : toBase64(new Uint8Array(await new Response(init.body).arrayBuffer()));
  init.signal?.throwIfAborted();
  const answer = await native.request({
    method: init.method ?? "GET",
    path,
    ...(body !== undefined && { body }),
    ...(headers.get("content-type") && {
      type: headers.get("content-type") ?? "",
    }),
    ...(headers.get("content-encoding") && {
      encoding: headers.get("content-encoding") ?? "",
    }),
  });
  init.signal?.throwIfAborted();
  return new Response(answer.status === 204 ? null : fromBase64(answer.body), {
    status: answer.status,
    headers: { "Content-Type": answer.type ?? "application/json" },
  });
}
