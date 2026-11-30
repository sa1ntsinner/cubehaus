import { useSyncExternalStore } from "react";
import type { AccountClient } from "./client";
import { accountWords } from "./words";

/**
 * The account beside Settings' title: the one shaded thing in the header. Signed out it
 * says `Sign in`; signed in, the first letter in a round mark and the email.
 */
export function AccountPill({
  client,
  language,
}: {
  client: AccountClient;
  language: "en" | "ru";
}) {
  const words = accountWords(language);
  const { account } = useSyncExternalStore(client.subscribe, client.snapshot);
  const shown = account
    ? (account.email ??
      account.methods?.flatMap((method) =>
        method.provider === "email" || method.provider === "passkey"
          ? []
          : [method.email ?? method.wcaId ?? method.name ?? ""],
      )[0] ??
      "")
    : "";
  const initial = (
    shown.match(/\p{L}|\p{N}/u)?.[0] ?? words.title.charAt(0)
  ).toUpperCase();
  return (
    <a
      href="#/settings/account"
      data-action="settings-account"
      data-signed-in={account ? "" : undefined}
      aria-label={
        account ? [words.title, shown].filter(Boolean).join(", ") : undefined
      }
    >
      <span data-part="account-pill">
        {account ? (
          <>
            <span data-part="account-initial" aria-hidden="true">
              {initial}
            </span>
            <span data-part="account-email">{shown || words.title}</span>
          </>
        ) : (
          words.login
        )}
      </span>
    </a>
  );
}
