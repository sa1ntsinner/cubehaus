import { inDesktopApp } from "../db/native";
import {
  type AiConfig,
  type AiProvider,
  DEFAULT_CLAUDE_MODEL,
  OPENAI_BASE,
} from "./provider";

/**
 * Ask AI's settings, for this device only: the browser's own storage, never the solve
 * database, so they are not synced, not in a backup and not in an export. On the web the
 * key is kept beside them (a page has nowhere safer); in the desktop app it is in the
 * system's credential store and the page never reads it back.
 */

const CONFIG_KEY = "cubehaus.ai";
const KEY_PREFIX = "cubehaus.ai.key.";
const LAST_KEY = "cubehaus.ai.last";

const providers: readonly AiProvider[] = ["anthropic", "openai", "claude-cli"];

export function defaultConfig(provider: AiProvider): AiConfig {
  return {
    provider,
    model: provider === "anthropic" ? DEFAULT_CLAUDE_MODEL : "",
    baseUrl: provider === "openai" ? OPENAI_BASE : "",
  };
}

export function readConfig(storage: Storage = localStorage): AiConfig | null {
  try {
    const parsed = JSON.parse(
      storage.getItem(CONFIG_KEY) ?? "null",
    ) as Partial<AiConfig> | null;
    if (!parsed || !providers.includes(parsed.provider as AiProvider))
      return null;
    const base = defaultConfig(parsed.provider as AiProvider);
    return {
      provider: base.provider,
      model: typeof parsed.model === "string" ? parsed.model : base.model,
      // A page can only reach the hosts its policy names: the web has one address.
      baseUrl:
        inDesktopApp() && typeof parsed.baseUrl === "string"
          ? parsed.baseUrl
          : base.baseUrl,
    };
  } catch {
    return null;
  }
}

export function writeConfig(config: AiConfig | null, storage = localStorage) {
  try {
    if (config) storage.setItem(CONFIG_KEY, JSON.stringify(config));
    else storage.removeItem(CONFIG_KEY);
  } catch {}
}

/** The web's key for a provider; the desktop app keeps its keys out of the page. */
export function readKey(provider: AiProvider, storage = localStorage): string {
  try {
    return storage.getItem(KEY_PREFIX + provider) ?? "";
  } catch {
    return "";
  }
}

export function writeKey(
  provider: AiProvider,
  key: string | null,
  storage = localStorage,
) {
  try {
    if (key) storage.setItem(KEY_PREFIX + provider, key);
    else storage.removeItem(KEY_PREFIX + provider);
  } catch {}
}

/** The last question and its answer, kept on this device so a reload does not lose it. */
export type LastAnswer = { question: string; answer: string };

export function readLast(storage = localStorage): LastAnswer | null {
  try {
    const parsed = JSON.parse(
      storage.getItem(LAST_KEY) ?? "null",
    ) as Partial<LastAnswer> | null;
    return parsed &&
      typeof parsed.question === "string" &&
      typeof parsed.answer === "string"
      ? { question: parsed.question, answer: parsed.answer }
      : null;
  } catch {
    return null;
  }
}

export function writeLast(last: LastAnswer | null, storage = localStorage) {
  try {
    if (last) storage.setItem(LAST_KEY, JSON.stringify(last));
    else storage.removeItem(LAST_KEY);
  } catch {}
}

/** Removes everything Ask AI keeps in this browser. */
export function forgetAll(storage = localStorage) {
  writeConfig(null, storage);
  writeLast(null, storage);
  for (const provider of providers) writeKey(provider, null, storage);
}
