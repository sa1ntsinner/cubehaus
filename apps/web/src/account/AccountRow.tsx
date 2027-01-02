import { useSyncExternalStore } from "react";
import type { AccountClient } from "./client";
import { signInFrom } from "./return-to";
import { accountWords } from "./words";

/**
 * Signed out, one row where a person keeps or brings their solves (Settings › Data, and
 * an empty Progress): what an account does there, and the way to it. Signed in, nothing.
 */
export function AccountRow({
  client,
  language,
  from,
  text,
  as: Tag = "li",
}: {
  client: AccountClient;
  language: "en" | "ru";
  /** Where the person goes back to once signed in. */
  from: string;
  text: "everywhere" | "elsewhere";
  as?: "li" | "p";
}) {
  const { account, available } = useSyncExternalStore(
    client.subscribe,
    client.snapshot,
  );
  if (account || !available) return null;
  const words = accountWords(language).offer;
  return (
    <Tag data-setting="account-offer" data-part="account-row">
      <span id={`account-row-${text}`}>{words[text]}</span>{" "}
      {/* biome-ignore lint/a11y/useValidAnchor: a link that also notes where it was followed from. */}
      <a
        href="#/settings/account"
        data-action="account-row"
        data-look={Tag === "p" ? "plate" : undefined}
        data-size={Tag === "p" ? "compact" : undefined}
        aria-describedby={`account-row-${text}`}
        onClick={() => signInFrom(from)}
      >
        {words.signIn}
      </a>
    </Tag>
  );
}
