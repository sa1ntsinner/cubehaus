import { inPhoneApp, shareTextNative } from "./phone-app";

/**
 * Sharing a result as text, beside its Copy: the system's share sheet, so it goes straight
 * to Messages, WhatsApp, Telegram, Mail (owner, 2026-12-06). The phone app has a sheet of
 * its own (CubehausPlugin.swift `shareText`); a touch browser has the Web Share API. A
 * desktop browser keeps Copy alone: its sheet has little to send to.
 */
export type ShareOutcome = "shared" | "closed" | "failed";

type Ways = {
  phoneApp: boolean;
  native: (text: string) => Promise<boolean>;
  web: ((data: ShareData) => Promise<void>) | undefined;
  touch: boolean;
};

function closedByPerson(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

export function shareWith(text: string, ways: Ways) {
  const web = ways.web;
  const viaWeb = async (): Promise<ShareOutcome> => {
    if (!web) return "failed";
    try {
      await web({ text });
      return "shared";
    } catch (error) {
      return closedByPerson(error) ? "closed" : "failed";
    }
  };
  return {
    can: ways.phoneApp || (web !== undefined && ways.touch),
    async share(): Promise<ShareOutcome> {
      if (!ways.phoneApp) return viaWeb();
      try {
        return (await ways.native(text)) ? "shared" : "closed";
      } catch {
        // An app installed before its sheet took text: the webview's own sheet.
        return viaWeb();
      }
    },
  };
}

function ways(): Ways {
  const share = globalThis.navigator?.share;
  return {
    phoneApp: inPhoneApp(),
    native: shareTextNative,
    web: typeof share === "function" ? share.bind(navigator) : undefined,
    touch: globalThis.matchMedia?.("(pointer: coarse)").matches ?? false,
  };
}

/** Whether this page can hand text to a share sheet. */
export function canShareText(): boolean {
  return shareWith("", ways()).can;
}

export function shareText(text: string): Promise<ShareOutcome> {
  return shareWith(text, ways()).share();
}
