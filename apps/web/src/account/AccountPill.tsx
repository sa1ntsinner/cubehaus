import { useSyncExternalStore } from "react";
import type { SocialClient } from "../social/client";
import type { AccountClient } from "./client";
import { initialOf, nicknameOf } from "./nickname";
import { accountWords } from "./words";

/**
 * The account beside Settings' title: the one shaded thing in the header. Signed out it
 * says `Sign in`; signed in, the person's picture (or the first letter in a round mark)
 * and their nickname, never the email address.
 */
export function AccountPill({
  client,
  social,
  language,
}: {
  client: AccountClient;
  social: SocialClient;
  language: "en" | "ru";
}) {
  const words = accountWords(language);
  const { account } = useSyncExternalStore(client.subscribe, client.snapshot);
  const { me, photo } = useSyncExternalStore(social.subscribe, social.snapshot);
  const shown = nicknameOf(account, me);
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
            {photo ? (
              <img
                data-part="account-picture"
                src={photo}
                alt=""
                width={28}
                height={28}
                draggable={false}
              />
            ) : (
              <span data-part="account-initial" aria-hidden="true">
                {initialOf(shown, words.title)}
              </span>
            )}
            <span data-part="account-name">{shown || words.title}</span>
          </>
        ) : (
          words.login
        )}
      </span>
    </a>
  );
}
