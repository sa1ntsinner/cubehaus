/**
 * The language before any choice (2026-11-26): Russian when the browser's first language
 * is Russian, English otherwise. A stored choice always wins over it. The app, the
 * widgets (which take the app's), the pad page and the desktop app (told by the page)
 * all start from this.
 */
export function browserLanguage(
  languages: readonly string[] | undefined = globalThis.navigator?.languages,
  language: string | undefined = globalThis.navigator?.language,
): "en" | "ru" {
  const first = languages?.[0] ?? language ?? "";
  return first.toLowerCase().startsWith("ru") ? "ru" : "en";
}
