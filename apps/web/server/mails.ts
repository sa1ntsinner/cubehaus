/** The two letters the account sends: what the link does, how long it lives, what if not you. */
export type MailPurpose = "verify" | "reset";
type Language = "en" | "ru";

/** How long a link works, in seconds. The letter says it in words: change both. */
export const linkSeconds = { verify: 86400, reset: 1800 } as const;

const letters = {
  en: {
    verify: [
      "Verify your cubehaus email",
      "Open the link to verify your email. It works for 24 hours.",
      "If you did not create an account, you can ignore this message.",
    ],
    reset: [
      "Reset your cubehaus password",
      "Open the link to set a new password. It works for 30 minutes.",
      "If you did not ask for this, your password stays as it is.",
    ],
  },
  ru: {
    verify: [
      "Подтвердите почту для cubehaus",
      "Откройте ссылку, чтобы подтвердить почту. Она действует 24 часа.",
      "Если вы не создавали аккаунт, ничего делать не нужно.",
    ],
    reset: [
      "Новый пароль для cubehaus",
      "Откройте ссылку, чтобы задать новый пароль. Она действует 30 минут.",
      "Если вы этого не просили, пароль останется прежним.",
    ],
  },
} as const;

/**
 * The language of a letter: the app's, which it sends with the request; from a page of an
 * earlier version, the browser's first one.
 */
export function mailLanguage(request: Request, asked: unknown): Language {
  if (asked === "ru" || asked === "en") return asked;
  const first = request.headers.get("accept-language")?.trim().toLowerCase();
  return first && /^ru\b/.test(first) ? "ru" : "en";
}

export function letter(purpose: MailPurpose, language: Language, link: string) {
  const [subject, action, otherwise] = letters[language][purpose];
  return { subject, text: `${action}\n\n${link}\n\n${otherwise}` };
}
